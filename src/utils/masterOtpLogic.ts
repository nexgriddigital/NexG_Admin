export const MASTER_OTP_EMAIL = 'nexgriddigital@gmail.com';

const APPS_SCRIPT_EXEC_RE =
  /^https:\/\/script\.google\.com\/(?:a\/macros\/[^/]+\/)?macros\/s\/[A-Za-z0-9_-]+\/exec$/;

export function isValidAppsScriptWebhookUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed || trimmed.length > 500) return false;
  return APPS_SCRIPT_EXEC_RE.test(trimmed);
}

export function validateOtpCode(otp: string): boolean {
  return /^\d{6}$/.test(otp.trim());
}

export function normalizeActivationEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidEmailAddress(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizeActivationEmail(email));
}

export const GOOGLE_APPS_SCRIPT_OTP_TEMPLATE = `const MASTER_EMAIL = 'nexgriddigital@gmail.com';
const OTP_TTL_SECONDS = 600;
const MAX_ATTEMPTS = 5;

function jsonOut(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function sha256Hex(text) {
  var bytes = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    text,
    Utilities.Charset.UTF_8
  );
  return bytes
    .map(function (b) {
      var v = (b < 0 ? b + 256 : b).toString(16);
      return v.length === 1 ? '0' + v : v;
    })
    .join('');
}

function constantTimeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) {
    return false;
  }
  var diff = 0;
  for (var i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function generateSixDigitOtp(email) {
  var digest = sha256Hex(
    Utilities.getUuid() + ':' + Date.now() + ':' + Math.random() + ':' + email
  );
  var num = parseInt(digest.slice(0, 8), 16) % 900000;
  return String(100000 + num);
}

function doGet(e) {
  var action = String((e && e.parameter && e.parameter.action) || 'ping');
  if (action === 'ping') {
    return jsonOut({
      ok: true,
      masterEmail: MASTER_EMAIL,
      status: 'ready'
    });
  }
  return jsonOut({ ok: false, error: 'Use POST for OTP requests.' });
}

function doPost(e) {
  try {
    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var action = String(body.action || '');
    var email = String(body.email || '').trim().toLowerCase();
    var name = String(body.name || '').trim().slice(0, 120);
    var cache = CacheService.getScriptCache();

    if (action === 'ping') {
      return jsonOut({ ok: true, masterEmail: MASTER_EMAIL });
    }

    if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email)) {
      return jsonOut({ ok: false, error: 'Enter a valid email address.' });
    }

    var otpKey = 'otp_' + sha256Hex(email).slice(0, 32);
    var rateKey = 'rate_' + sha256Hex(email).slice(0, 32);

    if (action === 'request_otp') {
      var sentCount = Number(cache.get(rateKey) || '0');
      if (sentCount >= 5) {
        return jsonOut({
          ok: false,
          error: 'Too many OTP requests for this email. Please wait 10 minutes.'
        });
      }

      var otp = generateSixDigitOtp(email);
      var payload = {
        hash: sha256Hex(otp + ':' + email),
        attempts: 0,
        expiresAt: Date.now() + OTP_TTL_SECONDS * 1000
      };
      cache.put(otpKey, JSON.stringify(payload), OTP_TTL_SECONDS);
      cache.put(rateKey, String(sentCount + 1), OTP_TTL_SECONDS);

      MailApp.sendEmail({
        to: MASTER_EMAIL,
        subject: 'Nexgrid Admin Activation OTP: ' + otp,
        body:
          'Account activation was requested for Nexgrid Admin System.\\n\\n' +
          '6-Digit Activation OTP: ' + otp + '\\n' +
          'Requested Account Email: ' + email + '\\n' +
          (name ? 'Requested Name: ' + name + '\\n' : '') +
          'Valid For: 10 minutes\\n\\n' +
          'Only share this code if you authorized this user to activate an account.'
      });

      return jsonOut({
        ok: true,
        sentTo: MASTER_EMAIL,
        expiresInSeconds: OTP_TTL_SECONDS
      });
    }

    if (action === 'verify_otp') {
      var otpInput = String(body.otp || '').trim();
      if (!/^\\d{6}$/.test(otpInput)) {
        return jsonOut({ ok: false, error: 'Enter the 6-digit OTP sent to ' + MASTER_EMAIL + '.' });
      }

      var raw = cache.get(otpKey);
      if (!raw) {
        return jsonOut({ ok: false, error: 'OTP expired or not requested. Request a new OTP.' });
      }

      var record = JSON.parse(raw);
      if (!record || Date.now() > Number(record.expiresAt)) {
        cache.remove(otpKey);
        return jsonOut({ ok: false, error: 'OTP has expired. Request a new OTP.' });
      }

      if (Number(record.attempts) >= MAX_ATTEMPTS) {
        cache.remove(otpKey);
        return jsonOut({ ok: false, error: 'Too many incorrect OTP attempts. Request a new OTP.' });
      }

      var candidateHash = sha256Hex(otpInput + ':' + email);
      if (!constantTimeEqual(candidateHash, String(record.hash || ''))) {
        record.attempts = Number(record.attempts || 0) + 1;
        if (record.attempts >= MAX_ATTEMPTS) {
          cache.remove(otpKey);
          return jsonOut({ ok: false, error: 'Too many incorrect OTP attempts. Request a new OTP.' });
        }
        var remainingSecs = Math.max(1, Math.ceil((Number(record.expiresAt) - Date.now()) / 1000));
        cache.put(otpKey, JSON.stringify(record), remainingSecs);
        return jsonOut({
          ok: false,
          error: 'Invalid OTP. ' + (MAX_ATTEMPTS - record.attempts) + ' attempts remaining.'
        });
      }

      cache.remove(otpKey);
      return jsonOut({ ok: true, verified: true });
    }

    return jsonOut({ ok: false, error: 'Unsupported OTP action.' });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}
`;
