import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { GIFTS } from './catalog.js';
import { publishPublicEvent } from './realtime.js';

const { Pool } = pg;
const currentDir = path.dirname(fileURLToPath(import.meta.url));

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : undefined,
  max: Number(process.env.DB_POOL_SIZE || 10),
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
});

export async function initializeDatabase() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required.');
  const schema = await fs.readFile(path.join(currentDir, 'schema.sql'), 'utf8');
  await pool.query(schema);
  console.log('Database schema is ready.');
}

export async function withTransaction(callback) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function ensureUser(telegramUser) {
  const id = String(telegramUser.id);
  const firstName = String(telegramUser.first_name || 'Игрок').slice(0, 80);
  const username = telegramUser.username ? String(telegramUser.username).slice(0, 64) : null;
  const photoUrl = telegramUser.photo_url ? String(telegramUser.photo_url).slice(0, 500) : null;

  let joinedEvent = null;
  await withTransaction(async (client) => {
    const inserted = await client.query(
      `INSERT INTO users (id, username, first_name, photo_url)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (id) DO NOTHING
       RETURNING id`,
      [id, username, firstName, photoUrl],
    );

    if (inserted.rowCount) {
      await client.query(
        `INSERT INTO inventory (user_id, gift_id, quantity)
         VALUES ($1, 'spark', 3)
         ON CONFLICT (user_id, gift_id) DO NOTHING`,
        [id],
      );
      const eventResult = await client.query(
        `INSERT INTO events (user_id, display_name, message, event_type, is_public)
         VALUES ($1, $2, 'присоединился к UPGRADER', 'join', TRUE)
         RETURNING id, display_name, message, event_type, created_at`,
        [id, firstName],
      );
      joinedEvent = eventResult.rows[0];
    }

    await client.query(
      `UPDATE users SET username = $2, first_name = $3, photo_url = COALESCE($4, photo_url),
       last_seen_at = NOW(), updated_at = NOW() WHERE id = $1`,
      [id, username, firstName, photoUrl],
    );
  });

  if (joinedEvent) publishPublicEvent(joinedEvent);
  const result = await pool.query('SELECT * FROM users WHERE id = $1', [id]);
  return result.rows[0];
}

export async function getUserSnapshot(userId) {
  const [userResult, inventoryResult, statsResult, ordersResult] = await Promise.all([
    pool.query(
      `SELECT id, username, first_name, photo_url, coins, xp, level, games_played,
              games_won, is_banned, created_at
       FROM users WHERE id = $1`,
      [userId],
    ),
    pool.query('SELECT gift_id, quantity FROM inventory WHERE user_id = $1 AND quantity > 0', [userId]),
    pool.query('SELECT mode, played, won, best_score FROM game_stats WHERE user_id = $1 ORDER BY mode', [userId]),
    pool.query(
      `SELECT id, product_id, amount_stars, currency, status, created_at, paid_at
       FROM orders WHERE user_id = $1 ORDER BY created_at DESC LIMIT 10`,
      [userId],
    ),
  ]);
  return {
    user: userResult.rows[0],
    inventory: inventoryResult.rows,
    stats: statsResult.rows,
    orders: ordersResult.rows,
  };
}

export async function addInventory(client, userId, giftId, quantity) {
  await client.query(
    `INSERT INTO inventory (user_id, gift_id, quantity)
     VALUES ($1, $2, $3)
     ON CONFLICT (user_id, gift_id)
     DO UPDATE SET quantity = inventory.quantity + EXCLUDED.quantity, updated_at = NOW()`,
    [userId, giftId, quantity],
  );
}

export async function removeInventory(client, userId, giftId, quantity) {
  const result = await client.query(
    `UPDATE inventory SET quantity = quantity - $3, updated_at = NOW()
     WHERE user_id = $1 AND gift_id = $2 AND quantity >= $3 RETURNING quantity`,
    [userId, giftId, quantity],
  );
  return result.rowCount === 1;
}

export async function grantProgress(client, userId, { coins = 0, xp = 0 }) {
  const result = await client.query(
    `UPDATE users
     SET coins = coins + $2,
         xp = xp + $3,
         level = GREATEST(1, FLOOR((xp + $3) / 150.0)::int + 1),
         games_played = games_played + 1,
         games_won = games_won + 1,
         updated_at = NOW()
     WHERE id = $1
     RETURNING coins, xp, level`,
    [userId, coins, xp],
  );
  return result.rows[0];
}

export async function updateGameStat(client, userId, mode, score = 0) {
  await client.query(
    `INSERT INTO game_stats (user_id, mode, played, won, best_score)
     VALUES ($1, $2, 1, 1, $3)
     ON CONFLICT (user_id, mode)
     DO UPDATE SET played = game_stats.played + 1,
                   won = game_stats.won + 1,
                   best_score = GREATEST(game_stats.best_score, EXCLUDED.best_score),
                   updated_at = NOW()`,
    [userId, mode, score],
  );
}

export async function createPublicEvent(client, userId, displayName, message, eventType) {
  const result = await client.query(
    `INSERT INTO events (user_id, display_name, message, event_type, is_public)
     VALUES ($1, $2, $3, $4, TRUE)
     RETURNING id, display_name, message, event_type, created_at`,
    [userId, displayName, message, eventType],
  );
  return result.rows[0];
}

export function giftCatalogMap() {
  return new Map(GIFTS.map((gift) => [gift.id, gift]));
}
