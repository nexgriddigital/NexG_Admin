# Nexgrid Admin System — Firestore Security Specification (Phase 0)

## 1. Data Invariants
1. **Default Deny**: Every unspecified path in Firestore MUST return `PERMISSION_DENIED`.
2. **Verified Identity**: No authenticated read or write is allowed unless `request.auth != null && request.auth.token.email_verified == true`.
3. **Authorized Team Gate**: Operational agency collections (`customers`, `projects`, `payments`, `domains`, `expenses`, `smsLogs`, `documents`) are strictly restricted to Master Admin emails (`nexgriddigital@gmail.com`, `amanuealhailu007@gmail.com`) or active staff records in `/teamUsers/{emailKey}` where `isActive == true`. Public/unauthenticated users or arbitrary Google users MUST NEVER read or write agency collections.
4. **Master-Only Provisioning & Reset**: Only `isMasterAdmin()` can `list`, `create`, `update`, or `delete` `/teamUsers/{userKey}` or write `/meta/{metaId}`. A staff member can only `get` their own `/teamUsers/{emailDocId(request.auth.token.email)}` record.
5. **Relational Integrity**: `projects`, `payments`, `domains`, and `documents` MUST reference an existing `/customers/{customerId}` on creation and update (`exists(...)` / `existsAfter(...)`). Optional `projectId` references on `payments`, `domains`, `expenses`, and `documents` must either be omitted/`null` or point to an existing `/projects/{projectId}` document. Payments may optionally record `creditedAccountId` (`null` or positive integer) and `creditedAccountLabel` (`<= 200` chars).
6. **Public Quote Portal Isolation**: Unauthenticated clients may `get` `/publicDocuments/{publicToken}` ONLY with a valid 16–64 char token ID (never `list`). Unauthenticated `update` on `/publicDocuments/{publicToken}` is strictly limited to quotes currently in `draft` or `sent` `baseStatus` transitioning to `accepted` or `declined`, mutating ONLY `['baseStatus', 'status', 'respondedAt', 'updatedAt']`, with `respondedAt == request.time` and `updatedAt == request.time`. Once `accepted` or `declined`, public updates are locked (terminal state locking).
7. **Temporal & Structural Integrity**: Every document enforces strict `keys().hasAll(...)` + `keys().hasOnly(...)`, string `.size()` limits, bounded `items` list (`size >= 1 && size <= 50`), and server-validated `createdAt == request.time` / `updatedAt == request.time`.
8. **Master Email OTP Relay Config**: `/meta/otpConfig` contains zero PII and is only `get`-able (never `list`-able) so the activation screen can invoke the configured Google Apps Script relay URL (`https://script.google.com/.../exec`). Only `isMasterAdmin()` can create or update `/meta/otpConfig`, and `relayUrl` must match the strict Google Apps Script `/exec` pattern.
9. **SMS Delivery Relay Config**: `/meta/smsConfig` contains zero secret API keys (API keys stay inside the Master Admin's private Google Apps Script) and is `get`-able only by verified active team members (`isTeamMember()`), never unauthenticated users. Only `isMasterAdmin()` can create or update `/meta/smsConfig`, and `relayUrl` must match the strict Google Apps Script `/exec` pattern.
10. **Bank Balances Isolation & Validation**: `/bankBalances/{bankBalanceId}` is accessible strictly to `isTeamMember()` (`isMasterAdmin()` or active verified staff), enforces non-negative numeric `balance`, bounded `accountType` (`bank`, `mobile_money`, `cash`), strict `hasAll`/`hasOnly` keys, and server-validated timestamps (`createdAt == request.time`, `updatedAt == request.time`).

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated read of customers**: `GET /customers/1` with `auth = null` -> DENIED.
2. **Arbitrary Google user read of agency docs**: `LIST /documents` with `auth = { email: "stranger@gmail.com", email_verified: true }` -> DENIED.
3. **Unverified email spoof as Master**: `GET /customers/1` with `auth = { email: "nexgriddigital@gmail.com", email_verified: false }` -> DENIED.
4. **Staff privilege escalation**: `CREATE /teamUsers/hacker_at_gmail_dot_com` with `{ role: "master", ... }` by non-master staff -> DENIED.
5. **Shadow / Ghost field injection**: `CREATE /customers/999` with valid fields + `{ isVerified: true }` -> DENIED (`hasOnly` rejects).
6. **Client-forged createdAt timestamp**: `CREATE /customers/999` with `createdAt: Timestamp(2020-01-01)` instead of `request.time` -> DENIED.
7. **Orphaned payment creation**: `CREATE /payments/999` with `customerId: 999999` (non-existent customer) -> DENIED (`exists()` fails).
8. **ID Poisoning**: `CREATE /customers/` with ID `"x".repeat(200)` or `"bad/id$!"` -> DENIED (`isValidId` rejects).
9. **Unauthenticated list scraping of publicDocuments**: `LIST /publicDocuments` with `auth = null` -> DENIED.
10. **Public mutation of invoice via quote endpoint**: `UPDATE /publicDocuments/{token}` where `docType == 'invoice'` with `{ baseStatus: 'paid', status: 'paid' }` as `auth = null` -> DENIED.
11. **Public state reversal / re-vote**: `UPDATE /publicDocuments/{token}` where existing `baseStatus == 'accepted'` attempting `{ baseStatus: 'declined' }` as `auth = null` -> DENIED (terminal lock).
12. **Public price tampering**: `UPDATE /publicDocuments/{token}` attempting to change `totalAmount: 1` or `items` alongside `baseStatus: 'accepted'` as `auth = null` -> DENIED (`affectedKeys().hasOnly` rejects).
13. **Arbitrary webhook URL injection in meta/otpConfig**: `UPDATE /meta/otpConfig` with `relayUrl: "https://evil.example.com/steal"` or non-master auth -> DENIED.
14. **Unauthenticated read or arbitrary webhook injection in meta/smsConfig**: `GET /meta/smsConfig` with `auth = null` OR `UPDATE /meta/smsConfig` with `relayUrl: "https://evil.example.com/sms"` -> DENIED.
15. **Negative bank balance or shadow field injection**: `CREATE /bankBalances/999` with `balance: -100` or extra `{ reconciled: true }` -> DENIED.
16. **Unauthorized read/write of bankBalances**: `LIST /bankBalances` or `CREATE /bankBalances/999` with `auth = null` or non-team verified Google user -> DENIED.
