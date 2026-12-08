import crypto from 'node:crypto';

/** Validate Telegram Mini App initData using Telegram's documented HMAC scheme. */
export function validateTelegramInitData(initData, botToken, maxAgeSeconds = 86400) {
  if (typeof initData !== 'string' || !initData || !botToken) {
    return { ok: false, error: 'missing_init_data' };
  }

  const params = new URLSearchParams(initData);
  const receivedHash = params.get('hash');
  const authDate = Number(params.get('auth_date'));
  const userRaw = params.get('user');

  if (!receivedHash || !/^[a-f0-9]{64}$/i.test(receivedHash) || !Number.isFinite(authDate) || !userRaw) {
    return { ok: false, error: 'malformed_init_data' };
  }

  const now = Math.floor(Date.now() / 1000);
  if (authDate > now + 60 || now - authDate > maxAgeSeconds) {
    return { ok: false, error: 'expired_init_data' };
  }

  const dataCheckString = [...params.entries()]
    .filter(([key]) => key !== 'hash')
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, value]) => `${key}=${value}`)
    .join('\n');

  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const calculatedHash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest();
  const suppliedHash = Buffer.from(receivedHash, 'hex');

  if (suppliedHash.length !== calculatedHash.length || !crypto.timingSafeEqual(suppliedHash, calculatedHash)) {
    return { ok: false, error: 'invalid_signature' };
  }

  try {
    const user = JSON.parse(userRaw);
    if (!user?.id) return { ok: false, error: 'missing_user_id' };
    return { ok: true, user, authDate };
  } catch {
    return { ok: false, error: 'invalid_user_json' };
  }
}

export function parseAdminIds(raw = '') {
  return new Set(raw.split(',').map((value) => value.trim()).filter(Boolean));
}

export function isValidTelegramId(value) {
  return /^\d{1,20}$/.test(String(value ?? ''));
}
