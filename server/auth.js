import { ensureUser } from './db.js';
import { validateTelegramInitData, parseAdminIds, isValidTelegramId } from './security.js';

const adminIds = parseAdminIds(process.env.ADMIN_TELEGRAM_IDS || '');

export async function resolveIdentity({ initData, devAuth }) {
  let telegramUser;
  let isDevAuth = false;

  if (initData && process.env.BOT_TOKEN) {
    const verified = validateTelegramInitData(initData, process.env.BOT_TOKEN);
    if (!verified.ok) {
      const error = new Error(`Telegram authentication failed: ${verified.error}`);
      error.status = 401;
      throw error;
    }
    telegramUser = verified.user;
  } else if (
    process.env.NODE_ENV !== 'production' &&
    process.env.DEV_AUTH_ENABLED === 'true' &&
    devAuth === 'local'
  ) {
    const id = process.env.DEV_USER_ID || '100000001';
    if (!isValidTelegramId(id)) throw new Error('DEV_USER_ID must contain only digits.');
    telegramUser = { id: Number(id), first_name: 'Локальный игрок', username: 'local_player' };
    isDevAuth = true;
  } else {
    const error = new Error('Открой приложение через Telegram или включи локальный режим разработки.');
    error.status = 401;
    throw error;
  }

  if (!isValidTelegramId(telegramUser.id)) {
    const error = new Error('Invalid Telegram user ID.');
    error.status = 401;
    throw error;
  }

  const dbUser = await ensureUser(telegramUser);
  if (dbUser.is_banned) {
    const error = new Error('Доступ к аккаунту ограничен.');
    error.status = 403;
    throw error;
  }

  return {
    id: String(telegramUser.id),
    firstName: dbUser.first_name,
    username: dbUser.username,
    isAdmin: adminIds.has(String(telegramUser.id)),
    isDevAuth,
    photoUrl: dbUser.photo_url,
  };
}

export function requireAdmin(req, res, next) {
  if (!req.user?.isAdmin) return res.status(403).json({ error: 'Доступ только для администратора.' });
  next();
}
