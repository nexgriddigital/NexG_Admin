import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { db } from './db';

export const MASTER_NAME = 'Amanueal Getahun';
export const MASTER_EMAIL = (
  process.env.MASTER_ADMIN_EMAIL || 'amanuealhailu007@gmail.com'
)
  .toLowerCase()
  .trim();

const ENV_MASTER_PASSWORD = process.env.MASTER_ADMIN_PASSWORD || '';
const SESSION_TTL_HOURS = 24;

export interface AuthenticatedUser {
  id: number;
  name: string;
  email: string;
  role: 'master' | 'staff';
  title: string;
  isActive: boolean;
  createdAt: string;
}

export interface AuthedRequest extends Request {
  user?: AuthenticatedUser;
  tokenHash?: string;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;

  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function syncMasterUserFromEnv(): void {
  if (!ENV_MASTER_PASSWORD.trim()) {
    return;
  }

  const existing = db
    .prepare('SELECT id FROM users WHERE role = ? OR email = ? LIMIT 1')
    .get('master', MASTER_EMAIL) as { id: number } | undefined;

  const passwordHash = hashPassword(ENV_MASTER_PASSWORD);

  if (existing) {
    db.prepare(
      `UPDATE users
       SET name = ?, email = ?, password_hash = ?, role = 'master', title = 'Master Admin', is_active = 1
       WHERE id = ?`
    ).run(MASTER_NAME, MASTER_EMAIL, passwordHash, existing.id);
  } else {
    db.prepare(
      `INSERT INTO users (name, email, password_hash, role, title, is_active)
       VALUES (?, ?, ?, 'master', 'Master Admin', 1)`
    ).run(MASTER_NAME, MASTER_EMAIL, passwordHash);
  }
}

export function isMasterConfigured(): boolean {
  if (ENV_MASTER_PASSWORD.trim().length > 0) {
    return true;
  }
  const row = db
    .prepare("SELECT id FROM users WHERE role = 'master' LIMIT 1")
    .get() as { id: number } | undefined;
  return Boolean(row);
}

export function createSessionForUser(userId: number): string {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashSessionToken(rawToken);
  const expiresAt = new Date(
    Date.now() + SESSION_TTL_HOURS * 60 * 60 * 1000
  ).toISOString();

  db.prepare(
    'INSERT INTO sessions (user_id, token_hash, expires_at) VALUES (?, ?, ?)'
  ).run(userId, tokenHash, expiresAt);

  return rawToken;
}

export function revokeSessionToken(tokenHash: string): void {
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
}

export function requireAuth(
  req: AuthedRequest,
  res: Response,
  next: NextFunction
): void {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const rawToken = authHeader.slice('Bearer '.length).trim();
  if (!rawToken) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const tokenHash = hashSessionToken(rawToken);
  const row = db
    .prepare(
      `SELECT u.id, u.name, u.email, u.role, u.title, u.is_active, u.created_at, s.expires_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash) as
    | {
        id: number;
        name: string;
        email: string;
        role: 'master' | 'staff';
        title: string;
        is_active: number;
        created_at: string;
        expires_at: string;
      }
    | undefined;

  if (!row) {
    res.status(401).json({ error: 'Invalid or expired session.' });
    return;
  }

  if (new Date(row.expires_at).getTime() < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    res.status(401).json({ error: 'Session expired. Please sign in again.' });
    return;
  }

  if (row.is_active !== 1) {
    res.status(403).json({ error: 'User account is disabled.' });
    return;
  }

  req.user = {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    title: row.title,
    isActive: row.is_active === 1,
    createdAt: row.created_at,
  };
  req.tokenHash = tokenHash;
  next();
}

export function requireMaster(
  req: AuthedRequest,
  res: Response,
  next: NextFunction
): void {
  if (!req.user || req.user.role !== 'master') {
    res
      .status(403)
      .json({ error: 'Only the Master User can perform this action.' });
    return;
  }
  next();
}
