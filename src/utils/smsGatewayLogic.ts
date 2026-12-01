import type { SmsLog } from '../types';

const APPS_SCRIPT_EXEC_RE =
  /^https:\/\/script\.google\.com\/(?:a\/macros\/[^/]+\/)?macros\/s\/[A-Za-z0-9_-]+\/exec$/;

export function isValidSmsRelayUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed || trimmed.length > 500) return false;
  return APPS_SCRIPT_EXEC_RE.test(trimmed);
}

export function sanitizeSmsDialNumber(phone: string): string | null {
  const cleaned = phone.trim().replace(/[\s()-]/g, '');
  if (!/^\+?\d{6,18}$/.test(cleaned)) {
    return null;
  }
  return cleaned;
}

export function buildSmsUri(phone: string, message: string): string | null {
  const dialNumber = sanitizeSmsDialNumber(phone);
  const body = message.trim();
  if (!dialNumber || !body) {
    return null;
  }
  return `sms:${dialNumber}?body=${encodeURIComponent(body)}`;
}

export function formatSmsStatusLabel(status: SmsLog['status']): string {
  if (status === 'sent') return 'Sent to Gateway';
  if (status === 'failed') return 'Failed';
  return 'Log Only (Manual)';
}

export const SMS_PROVIDER_OPTIONS = [
  'TextBee (Android SIM - Free)',
  'SMSEthiopia API',
  'AfroMessage API',
  'Custom SMS Webhook',
] as const;

export const GOOGLE_APPS_SCRIPT_SMS_TEMPLATE = `// Choose one provider: 'TEXTBEE', 'SMSETHIOPIA', 'AFROMESSAGE', or 'CUSTOM_WEBHOOK'
var SMS_PROVIDER = 'TEXTBEE';

// 1) TEXTBEE (100% Free using your Android phone & SIM — https://textbee.dev)
var TEXTBEE_DEVICE_ID = 'PASTE_YOUR_TEXTBEE_DEVICE_ID';
var TEXTBEE_API_KEY = 'PASTE_YOUR_TEXTBEE_API_KEY';
var TEXTBEE_SIM_SLOT = null; // Optional: set 0 for SIM 1 or 1 for SIM 2 on Dual-SIM phones

// 2) SMSETHIOPIA (https://smsethiopia.com)
var SMSETHIOPIA_API_KEY = 'PASTE_YOUR_SMSETHIOPIA_KEY';
var SMSETHIOPIA_ENDPOINT = 'https://smsethiopia.com/api/sms/send';

// 3) AFROMESSAGE (https://afromessage.com)
var AFROMESSAGE_TOKEN = 'PASTE_YOUR_AFROMESSAGE_TOKEN';
var AFROMESSAGE_SENDER = 'Nexgrid';

// 4) CUSTOM_WEBHOOK (any HTTPS SMS gateway endpoint you control)
var CUSTOM_WEBHOOK_URL = '';
var CUSTOM_WEBHOOK_TOKEN = '';

function jsonOut(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function normalizeMsisdn(phone) {
  var digits = String(phone || '').replace(/[^\\d]/g, '');
  if (!digits) return '';
  if (digits.indexOf('251') === 0 && digits.length >= 12) return digits;
  if (digits.charAt(0) === '0' && digits.length === 10) return '251' + digits.slice(1);
  if ((digits.charAt(0) === '9' || digits.charAt(0) === '7') && digits.length === 9) {
    return '251' + digits;
  }
  return digits;
}

function isConfigured() {
  if (SMS_PROVIDER === 'TEXTBEE') {
    return TEXTBEE_DEVICE_ID.indexOf('PASTE_') !== 0 && TEXTBEE_API_KEY.indexOf('PASTE_') !== 0;
  }
  if (SMS_PROVIDER === 'SMSETHIOPIA') {
    return SMSETHIOPIA_API_KEY.indexOf('PASTE_') !== 0;
  }
  if (SMS_PROVIDER === 'AFROMESSAGE') {
    return AFROMESSAGE_TOKEN.indexOf('PASTE_') !== 0;
  }
  if (SMS_PROVIDER === 'CUSTOM_WEBHOOK') {
    return CUSTOM_WEBHOOK_URL.indexOf('https://') === 0;
  }
  return false;
}

function doGet(e) {
  var action = String((e && e.parameter && e.parameter.action) || 'ping');
  if (action === 'ping') {
    return jsonOut({
      ok: true,
      provider: SMS_PROVIDER,
      configured: isConfigured(),
      status: 'ready'
    });
  }
  return jsonOut({ ok: false, error: 'Use POST for SMS dispatch.' });
}

function doPost(e) {
  try {
    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var action = String(body.action || 'send_sms');

    if (action === 'ping') {
      return jsonOut({
        ok: true,
        provider: SMS_PROVIDER,
        configured: isConfigured()
      });
    }

    if (action !== 'send_sms') {
      return jsonOut({ ok: false, error: 'Unsupported SMS action.' });
    }

    if (!isConfigured()) {
      return jsonOut({
        ok: false,
        error: 'Replace the placeholder API key/token in your SMS Code.gs for ' + SMS_PROVIDER + ' and deploy a New version.'
      });
    }

    var rawPhone = String(body.phone || '').trim();
    var msisdn = normalizeMsisdn(body.msisdn || rawPhone);
    var message = String(body.message || '').trim();
    var recipientName = String(body.recipientName || 'Client').trim();

    if (!msisdn || !message) {
      return jsonOut({ ok: false, error: 'Phone number and SMS message are required.' });
    }

    var e164 = '+' + msisdn;
    var resp;

    if (SMS_PROVIDER === 'TEXTBEE') {
      var textbeePayload = {
        recipients: [e164],
        message: message
      };
      if (TEXTBEE_SIM_SLOT === 0 || TEXTBEE_SIM_SLOT === 1) {
        textbeePayload.simSlotIndex = TEXTBEE_SIM_SLOT;
      }
      resp = UrlFetchApp.fetch(
        'https://api.textbee.dev/api/v1/gateway/devices/' + encodeURIComponent(TEXTBEE_DEVICE_ID) + '/send-sms',
        {
          method: 'post',
          contentType: 'application/json',
          headers: { 'x-api-key': TEXTBEE_API_KEY },
          payload: JSON.stringify(textbeePayload),
          muteHttpExceptions: true
        }
      );
    } else if (SMS_PROVIDER === 'SMSETHIOPIA') {
      resp = UrlFetchApp.fetch(SMSETHIOPIA_ENDPOINT, {
        method: 'post',
        contentType: 'application/json',
        headers: { KEY: SMSETHIOPIA_API_KEY },
        payload: JSON.stringify({
          msisdn: msisdn,
          text: message
        }),
        muteHttpExceptions: true
      });
    } else if (SMS_PROVIDER === 'AFROMESSAGE') {
      resp = UrlFetchApp.fetch('https://api.afromessage.com/api/send', {
        method: 'post',
        contentType: 'application/json',
        headers: { Authorization: 'Bearer ' + AFROMESSAGE_TOKEN },
        payload: JSON.stringify({
          to: e164,
          message: message,
          sender: AFROMESSAGE_SENDER
        }),
        muteHttpExceptions: true
      });
    } else if (SMS_PROVIDER === 'CUSTOM_WEBHOOK') {
      var headers = {};
      if (CUSTOM_WEBHOOK_TOKEN) {
        headers.Authorization = 'Bearer ' + CUSTOM_WEBHOOK_TOKEN;
      }
      resp = UrlFetchApp.fetch(CUSTOM_WEBHOOK_URL, {
        method: 'post',
        contentType: 'application/json',
        headers: headers,
        payload: JSON.stringify({
          phone: e164,
          msisdn: msisdn,
          recipientName: recipientName,
          message: message
        }),
        muteHttpExceptions: true
      });
    }

    var code = resp.getResponseCode();
    var text = resp.getContentText() || '';
    if (code >= 200 && code < 300) {
      var detail = '';
      try {
        var parsed = JSON.parse(text);
        var batchId =
          (parsed && parsed.data && parsed.data.smsBatchId) ||
          (parsed && parsed.smsBatchId) ||
          '';
        if (batchId) {
          detail = ' · batch ' + String(batchId).slice(0, 16);
        }
      } catch (ignoreErr) {}
      return jsonOut({
        ok: true,
        provider: SMS_PROVIDER + ' (HTTP ' + code + detail + ')'
      });
    }

    return jsonOut({
      ok: false,
      error: SMS_PROVIDER + ' returned HTTP ' + code + (text ? ': ' + text.slice(0, 140) : '')
    });
  } catch (err) {
    return jsonOut({
      ok: false,
      error: String(err && err.message ? err.message : err)
    });
  }
}
`;
