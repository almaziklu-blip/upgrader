import express from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { pool, withTransaction, getUserSnapshot, addInventory, removeInventory, grantProgress, updateGameStat, createPublicEvent } from './db.js';
import { GIFTS, STORE_PRODUCTS, QUIZ_QUESTIONS, getGift, getStoreProduct, getPublicQuestion } from './catalog.js';
import { resolveIdentity, requireAdmin } from './auth.js';
import { validatePreCheckout } from './payments.js';
import { publishUserActivity } from './realtime.js';

const router = express.Router();
let botRef = null;

// Express 4 does not automatically forward rejected async route promises.
// Wrap every registered handler so database/API failures reach the central error handler.
for (const method of ['get', 'post', 'put', 'patch', 'delete', 'options', 'head']) {
  const register = router[method].bind(router);
  router[method] = (routePath, ...handlers) => register(routePath, ...handlers.map((handler) => {
    if (typeof handler !== 'function' || handler.length === 4) return handler;
    return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
  }));
}

export function attachBot(bot) { botRef = bot; }

async function auth(req, res, next) {
  try {
    req.user = await resolveIdentity({
      initData: req.get('X-Telegram-Init-Data'),
      devAuth: req.get('X-Dev-Auth'),
    });
    next();
  } catch (error) {
    res.status(error.status || 401).json({ error: error.message });
  }
}

function requireRealTelegram(req, res, next) {
  if (req.user?.isDevAuth) return res.status(403).json({ error: 'Покупки доступны только при запуске настоящего Telegram Mini App.' });
  if (!botRef) return res.status(503).json({ error: 'Telegram-бот ещё не настроен.' });
  next();
}

async function checkGameRateLimit(userId, mode, maxSessions = 5, windowMinutes = 60) {
  const result = await pool.query(
    `SELECT COUNT(*)::int AS count FROM game_sessions
     WHERE user_id = $1 AND mode = $2 AND created_at > NOW() - ($3::int * INTERVAL '1 minute')`,
    [userId, mode, windowMinutes],
  );
  return result.rows[0].count < maxSessions;
}

function shuffled(values) {
  const copy = [...values];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function publicGift(gift) {
  return { id: gift.id, name: gift.name, tier: gift.tier, emoji: gift.emoji, color: gift.color, description: gift.description };
}

router.get('/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ ok: true, database: 'connected', telegram: Boolean(botRef), time: new Date().toISOString() });
  } catch {
    res.status(503).json({ ok: false, database: 'unavailable' });
  }
});

router.get('/me', auth, async (req, res) => {
  const snapshot = await getUserSnapshot(req.user.id);
  if (!snapshot.user) return res.status(404).json({ error: 'Профиль не найден.' });
  res.json({ ...snapshot, isAdmin: req.user.isAdmin, devAuth: req.user.isDevAuth });
});

router.get('/catalog', auth, (_req, res) => {
  res.json({ gifts: GIFTS.map(publicGift), products: STORE_PRODUCTS });
});

router.get('/feed', auth, async (req, res) => {
  const limit = Math.min(60, Math.max(1, Number(req.query.limit) || 30));
  const result = await pool.query(
    `SELECT id, display_name, message, event_type, created_at
     FROM events WHERE is_public = TRUE ORDER BY created_at DESC LIMIT $1`,
    [limit],
  );
  res.json({ events: result.rows });
});

router.post('/games/upgrade', auth, async (req, res) => {
  const schema = z.object({ giftId: z.string().min(1) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Выбери подарок для улучшения.' });
  const currentGift = getGift(parsed.data.giftId);
  if (!currentGift || currentGift.tier >= GIFTS.length) return res.status(400).json({ error: 'Этот подарок нельзя улучшить дальше.' });

  const nextGift = GIFTS[currentGift.tier];
  const cost = currentGift.tier * 25;
  let event;
  try {
    await withTransaction(async (client) => {
      const userResult = await client.query('SELECT coins FROM users WHERE id = $1 FOR UPDATE', [req.user.id]);
      const refundLock = await client.query("SELECT 1 FROM orders WHERE user_id = $1 AND status = 'refunding' LIMIT 1", [req.user.id]);
      if (refundLock.rowCount) { const error = new Error('Выполняется возврат по заказу. Попробуй позже.'); error.status = 409; throw error; }
      if (!userResult.rowCount || userResult.rows[0].coins < cost) {
        const error = new Error(`Нужно ${cost} монет для гарантированного улучшения.`);
        error.status = 400;
        throw error;
      }
      const removed = await removeInventory(client, req.user.id, currentGift.id, 1);
      if (!removed) {
        const error = new Error('У тебя нет этого подарка в нужном количестве.');
        error.status = 400;
        throw error;
      }
      await client.query('UPDATE users SET coins = coins - $2, xp = xp + 20, level = GREATEST(1, FLOOR((xp + 20) / 150.0)::int + 1), games_played = games_played + 1, games_won = games_won + 1, updated_at = NOW() WHERE id = $1', [req.user.id, cost]);
      await addInventory(client, req.user.id, nextGift.id, 1);
      await updateGameStat(client, req.user.id, 'upgrade', nextGift.tier);
      event = await createPublicEvent(client, req.user.id, req.user.firstName, `улучшил подарок до уровня ${nextGift.tier}`, 'upgrade');
    });
    publishUserActivity(event, req.user.id);
    res.json({ ok: true, from: publicGift(currentGift), to: publicGift(nextGift), cost, profile: await getUserSnapshot(req.user.id) });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message || 'Не удалось выполнить улучшение.' });
  }
});

router.post('/games/merge', auth, async (req, res) => {
  const parsed = z.object({ giftId: z.string().min(1) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Выбери подарок для слияния.' });
  const currentGift = getGift(parsed.data.giftId);
  if (!currentGift || currentGift.tier >= GIFTS.length) return res.status(400).json({ error: 'Этот подарок нельзя объединить дальше.' });
  const nextGift = GIFTS[currentGift.tier];
  let event;
  try {
    await withTransaction(async (client) => {
      await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [req.user.id]);
      const refundLock = await client.query("SELECT 1 FROM orders WHERE user_id = $1 AND status = 'refunding' LIMIT 1", [req.user.id]);
      if (refundLock.rowCount) { const error = new Error('Выполняется возврат по заказу. Попробуй позже.'); error.status = 409; throw error; }
      const removed = await removeInventory(client, req.user.id, currentGift.id, 3);
      if (!removed) {
        const error = new Error('Для слияния нужны ровно три одинаковых подарка.');
        error.status = 400;
        throw error;
      }
      await addInventory(client, req.user.id, nextGift.id, 1);
      await grantProgress(client, req.user.id, { coins: 5, xp: 30 });
      await updateGameStat(client, req.user.id, 'merge', nextGift.tier);
      event = await createPublicEvent(client, req.user.id, req.user.firstName, `объединил три подарка в «${nextGift.name}»`, 'merge');
    });
    publishUserActivity(event, req.user.id);
    res.json({ ok: true, from: publicGift(currentGift), to: publicGift(nextGift), profile: await getUserSnapshot(req.user.id) });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message || 'Не удалось выполнить слияние.' });
  }
});

router.post('/games/memory/start', auth, async (req, res) => {
  if (!(await checkGameRateLimit(req.user.id, 'memory', 10, 60))) return res.status(429).json({ error: 'Лимит запусков на этот час достигнут. Попробуй позже.' });
  const pairs = GIFTS.slice(0, 6).map((gift) => gift.id);
  const board = shuffled([...pairs, ...pairs]);
  const id = crypto.randomUUID();
  const state = { board, matched: [], firstFlip: null, mismatch: [], lockedUntil: 0, moves: 0, startedAt: Date.now() };
  await pool.query(
    `INSERT INTO game_sessions (id, user_id, mode, state) VALUES ($1, $2, 'memory', $3::jsonb)`,
    [id, req.user.id, JSON.stringify(state)],
  );
  res.json({ sessionId: id, cards: board.map((_value, index) => ({ index })), pairs: pairs.length });
});

router.post('/games/memory/flip', auth, async (req, res) => {
  const parsed = z.object({ sessionId: z.string().uuid(), index: z.number().int().min(0).max(11) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Некорректный ход.' });
  let payload;
  try {
    payload = await withTransaction(async (client) => {
      const result = await client.query('SELECT * FROM game_sessions WHERE id = $1 AND user_id = $2 FOR UPDATE', [parsed.data.sessionId, req.user.id]);
      const session = result.rows[0];
      if (!session || session.mode !== 'memory') {
        const error = new Error('Игровая сессия не найдена.'); error.status = 404; throw error;
      }
      if (session.status !== 'active') {
        const error = new Error('Эта игра уже завершена.'); error.status = 409; throw error;
      }
      const state = session.state;
      if (Date.now() - state.startedAt > 5 * 60 * 1000) {
        await client.query("UPDATE game_sessions SET status = 'expired', updated_at = NOW() WHERE id = $1", [session.id]);
        const error = new Error('Время игровой сессии истекло. Запусти новую игру.'); error.status = 410; throw error;
      }
      if (state.lockedUntil && Date.now() < state.lockedUntil) {
        const error = new Error('Подожди, пока карточки скроются.'); error.status = 409; error.retryAfterMs = state.lockedUntil - Date.now(); throw error;
      }
      if (state.lockedUntil && Date.now() >= state.lockedUntil) {
        state.mismatch = [];
        state.lockedUntil = 0;
      }
      const index = parsed.data.index;
      if (state.matched.includes(index) || state.firstFlip === index || state.mismatch.includes(index)) {
        const error = new Error('Эта карточка сейчас недоступна.'); error.status = 409; throw error;
      }

      if (state.firstFlip === null) {
        state.firstFlip = index;
        await client.query('UPDATE game_sessions SET state = $2::jsonb, updated_at = NOW() WHERE id = $1', [session.id, JSON.stringify(state)]);
        return { index, value: state.board[index], phase: 'first', moves: state.moves };
      }

      const firstIndex = state.firstFlip;
      const firstValue = state.board[firstIndex];
      const secondValue = state.board[index];
      state.firstFlip = null;
      state.moves += 1;

      if (firstValue === secondValue) {
        state.matched.push(firstIndex, index);
        const completed = state.matched.length === state.board.length;
        if (completed) {
          const elapsedSeconds = Math.floor((Date.now() - state.startedAt) / 1000);
          const score = Math.max(1, 120 - state.moves * 3 - Math.floor(elapsedSeconds / 5));
          const coins = 18 + Math.max(0, 10 - state.moves);
          await grantProgress(client, req.user.id, { coins, xp: 25 });
          await updateGameStat(client, req.user.id, 'memory', score);
          const event = await createPublicEvent(client, req.user.id, req.user.firstName, 'завершил режим Memory', 'memory');
          await client.query("UPDATE game_sessions SET status = 'completed', state = $2::jsonb, updated_at = NOW() WHERE id = $1", [session.id, JSON.stringify(state)]);
          return { index, value: secondValue, firstIndex, firstValue, phase: 'match', matched: state.matched, moves: state.moves, completed: true, reward: { coins, xp: 25, score }, event };
        }
        await client.query('UPDATE game_sessions SET state = $2::jsonb, updated_at = NOW() WHERE id = $1', [session.id, JSON.stringify(state)]);
        return { index, value: secondValue, firstIndex, firstValue, phase: 'match', matched: state.matched, moves: state.moves, completed: false };
      }

      state.mismatch = [firstIndex, index];
      state.lockedUntil = Date.now() + 850;
      await client.query('UPDATE game_sessions SET state = $2::jsonb, updated_at = NOW() WHERE id = $1', [session.id, JSON.stringify(state)]);
      return { index, value: secondValue, firstIndex, firstValue, phase: 'miss', moves: state.moves, hideAfterMs: 850 };
    });
  } catch (error) {
    return res.status(error.status || 500).json({ error: error.message || 'Ошибка игры.', retryAfterMs: error.retryAfterMs });
  }
  if (payload.completed && payload.event) publishUserActivity(payload.event, req.user.id);
  res.json(payload);
});

router.post('/games/quiz/start', auth, async (req, res) => {
  if (!(await checkGameRateLimit(req.user.id, 'quiz', 10, 60))) return res.status(429).json({ error: 'Лимит запусков на этот час достигнут. Попробуй позже.' });
  const chosen = shuffled(QUIZ_QUESTIONS).slice(0, 5);
  const id = crypto.randomUUID();
  const state = { questionIds: chosen.map((question) => question.id), index: 0, score: 0, answers: [], startedAt: Date.now() };
  await pool.query("INSERT INTO game_sessions (id, user_id, mode, state) VALUES ($1, $2, 'quiz', $3::jsonb)", [id, req.user.id, JSON.stringify(state)]);
  res.json({ sessionId: id, total: state.questionIds.length, question: getPublicQuestion(state.questionIds[0]) });
});

router.post('/games/quiz/answer', auth, async (req, res) => {
  const parsed = z.object({ sessionId: z.string().uuid(), answer: z.number().int().min(0).max(3), questionIndex: z.number().int().min(0).max(4) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Выбери один из вариантов ответа.' });
  try {
    const payload = await withTransaction(async (client) => {
      const result = await client.query('SELECT * FROM game_sessions WHERE id = $1 AND user_id = $2 FOR UPDATE', [parsed.data.sessionId, req.user.id]);
      const session = result.rows[0];
      if (!session || session.mode !== 'quiz') { const error = new Error('Игровая сессия не найдена.'); error.status = 404; throw error; }
      if (session.status !== 'active') { const error = new Error('Эта викторина уже завершена.'); error.status = 409; throw error; }
      const state = session.state;
      if (Date.now() - state.startedAt > 5 * 60 * 1000) { await client.query("UPDATE game_sessions SET status = 'expired' WHERE id = $1", [session.id]); const error = new Error('Время игровой сессии истекло.'); error.status = 410; throw error; }
      if (parsed.data.questionIndex !== state.index) { const error = new Error('Этот ответ уже принят или вопрос изменился.'); error.status = 409; throw error; }
      const questionId = state.questionIds[state.index];
      const question = QUIZ_QUESTIONS.find((item) => item.id === questionId);
      if (!question) throw new Error('Вопрос не найден.');
      const correct = parsed.data.answer === question.answer;
      if (correct) state.score += 1;
      state.answers.push({ questionId, answer: parsed.data.answer, correct });
      state.index += 1;
      const resultBase = { correct, correctAnswer: question.answer, explanation: question.explanation, score: state.score, index: state.index, total: state.questionIds.length };
      if (state.index >= state.questionIds.length) {
        const coins = 10 + state.score * 5;
        const xp = 10 + state.score * 10;
        const finalScore = state.score * 20;
        await grantProgress(client, req.user.id, { coins, xp });
        await updateGameStat(client, req.user.id, 'quiz', finalScore);
        const event = await createPublicEvent(client, req.user.id, req.user.firstName, `завершил Quiz: ${state.score}/5`, 'quiz');
        await client.query("UPDATE game_sessions SET status = 'completed', state = $2::jsonb, updated_at = NOW() WHERE id = $1", [session.id, JSON.stringify(state)]);
        return { ...resultBase, completed: true, reward: { coins, xp }, finalScore, event };
      }
      await client.query('UPDATE game_sessions SET state = $2::jsonb, updated_at = NOW() WHERE id = $1', [session.id, JSON.stringify(state)]);
      return { ...resultBase, completed: false, nextQuestion: getPublicQuestion(state.questionIds[state.index]) };
    });
    if (payload.completed && payload.event) publishUserActivity(payload.event, req.user.id);
    res.json(payload);
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message || 'Ошибка викторины.' });
  }
});

router.post('/store/checkout', auth, requireRealTelegram, async (req, res) => {
  const parsed = z.object({ productId: z.string().min(1) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Выбери товар.' });
  const product = getStoreProduct(parsed.data.productId);
  if (!product) return res.status(404).json({ error: 'Товар не найден.' });
  const orderId = crypto.randomUUID();
  await pool.query(
    `INSERT INTO orders (id, user_id, product_id, amount_stars, currency, status)
     VALUES ($1, $2, $3, $4, 'XTR', 'pending')`,
    [orderId, req.user.id, product.id, product.amount],
  );
  try {
    const invoiceUrl = await botRef.telegram.createInvoiceLink({
      title: product.title,
      description: product.description,
      payload: orderId,
      currency: 'XTR',
      prices: [{ label: product.title, amount: product.amount }],
    });
    res.json({ orderId, invoiceUrl, amount: product.amount, currency: 'XTR' });
  } catch (error) {
    await pool.query("UPDATE orders SET status = 'failed' WHERE id = $1 AND status = 'pending'", [orderId]);
    console.error('Could not create Telegram Stars invoice:', error.message);
    res.status(502).json({ error: 'Telegram не смог создать счёт. Заказ отменён; попробуй ещё раз позже.' });
  }
});

router.get('/store/orders', auth, async (req, res) => {
  const result = await pool.query(
    `SELECT id, product_id, amount_stars, currency, status, created_at, paid_at, refunded_at
     FROM orders WHERE user_id = $1 ORDER BY created_at DESC LIMIT 20`,
    [req.user.id],
  );
  res.json({ orders: result.rows });
});

router.get('/admin/overview', auth, requireAdmin, async (_req, res) => {
  const [users, orders, recent, activity, audit] = await Promise.all([
    pool.query('SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE last_seen_at > NOW() - INTERVAL \'24 hours\')::int AS active_24h FROM users'),
    pool.query("SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE status = 'paid')::int AS paid, COALESCE(SUM(amount_stars) FILTER (WHERE status = 'paid'), 0)::int AS stars FROM orders"),
    pool.query(`SELECT o.id, o.user_id, u.first_name, o.product_id, o.amount_stars, o.status, o.created_at
                FROM orders o JOIN users u ON u.id = o.user_id ORDER BY o.created_at DESC LIMIT 12`),
    pool.query(`SELECT id, display_name, message, event_type, created_at FROM events ORDER BY created_at DESC LIMIT 8`),
    pool.query(`SELECT id, admin_user_id, action, target_user_id, details, created_at FROM admin_audit ORDER BY created_at DESC LIMIT 20`),
  ]);
  res.json({ users: users.rows[0], orders: orders.rows[0], recentOrders: recent.rows, recentEvents: activity.rows, audit: audit.rows });
});

router.get('/admin/users', auth, requireAdmin, async (req, res) => {
  const query = String(req.query.q || '').trim().slice(0, 80);
  if (!query) return res.json({ users: [] });
  const pattern = `%${query.replace(/[\\%_]/g, '\\$&')}%`;
  const result = await pool.query(
    `SELECT id, username, first_name, coins, xp, level, games_played, games_won, is_banned, created_at, last_seen_at
     FROM users WHERE id = $1 OR username ILIKE $2 OR first_name ILIKE $2
     ORDER BY last_seen_at DESC LIMIT 20`,
    [query, pattern],
  );
  res.json({ users: result.rows });
});

router.post('/admin/users/:id/ban', auth, requireAdmin, async (req, res) => {
  const parsed = z.object({ banned: z.boolean() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Некорректное значение блокировки.' });
  const targetId = String(req.params.id);
  if (targetId === req.user.id) return res.status(400).json({ error: 'Нельзя заблокировать собственный аккаунт.' });
  const result = await pool.query('UPDATE users SET is_banned = $2, updated_at = NOW() WHERE id = $1 RETURNING id, is_banned', [targetId, parsed.data.banned]);
  if (!result.rowCount) return res.status(404).json({ error: 'Пользователь не найден.' });
  await pool.query('INSERT INTO admin_audit (admin_user_id, action, target_user_id, details) VALUES ($1, $2, $3, $4::jsonb)', [req.user.id, parsed.data.banned ? 'ban_user' : 'unban_user', targetId, JSON.stringify({ banned: parsed.data.banned })]);
  res.json({ ok: true, user: result.rows[0] });
});

router.post('/admin/users/:id/adjust', auth, requireAdmin, async (req, res) => {
  const parsed = z.object({ coinsDelta: z.number().int().min(-100000).max(100000), reason: z.string().min(3).max(200) }).safeParse(req.body);
  if (!parsed.success || parsed.data.coinsDelta === 0) return res.status(400).json({ error: 'Укажи ненулевое целое изменение монет и причину.' });
  const targetId = String(req.params.id);
  try {
    const updated = await withTransaction(async (client) => {
      const result = await client.query('UPDATE users SET coins = coins + $2, updated_at = NOW() WHERE id = $1 AND coins + $2 >= 0 RETURNING id, coins', [targetId, parsed.data.coinsDelta]);
      if (!result.rowCount) { const error = new Error('Пользователь не найден или баланс не может быть отрицательным.'); error.status = 400; throw error; }
      await client.query('INSERT INTO admin_audit (admin_user_id, action, target_user_id, details) VALUES ($1, \'adjust_coins\', $2, $3::jsonb)', [req.user.id, targetId, JSON.stringify({ delta: parsed.data.coinsDelta, reason: parsed.data.reason })]);
      return result.rows[0];
    });
    res.json({ ok: true, user: updated });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});


router.get('/admin/payments', auth, requireAdmin, async (_req, res) => {
  const result = await pool.query(
    `SELECT pr.id, pr.order_id, pr.user_id, u.first_name, pr.telegram_payment_charge_id,
            pr.amount_stars, pr.currency, pr.status, pr.note, pr.created_at
     FROM payment_records pr LEFT JOIN users u ON u.id = pr.user_id
     ORDER BY pr.created_at DESC LIMIT 100`,
  );
  res.json({ payments: result.rows });
});

router.post('/admin/payments/:chargeId/refund', auth, requireAdmin, async (req, res) => {
  if (!botRef) return res.status(503).json({ error: 'Telegram-бот не настроен.' });
  const chargeId = String(req.params.chargeId || '').slice(0, 256);
  if (!chargeId) return res.status(400).json({ error: 'Не указан Telegram charge ID.' });

  let payment;
  try {
    payment = await withTransaction(async (client) => {
      const result = await client.query(
        `SELECT * FROM payment_records WHERE telegram_payment_charge_id = $1 FOR UPDATE`,
        [chargeId],
      );
      const record = result.rows[0];
      if (!record || record.status !== 'rejected') {
        const error = new Error('Повторный возврат доступен только для отклонённого платежа.');
        error.status = 409;
        throw error;
      }
      await client.query(
        `UPDATE payment_records SET status = 'refunding', note = 'Администратор повторно запросил возврат' WHERE id = $1`,
        [record.id],
      );
      return record;
    });
  } catch (error) {
    return res.status(error.status || 500).json({ error: error.message || 'Не удалось подготовить возврат.' });
  }

  try {
    await botRef.telegram.callApi('refundStarPayment', {
      user_id: Number(payment.user_id),
      telegram_payment_charge_id: payment.telegram_payment_charge_id,
    });
  } catch (error) {
    await pool.query(
      `UPDATE payment_records SET status = 'rejected', note = $2 WHERE id = $1 AND status = 'refunding'`,
      [payment.id, `Повторный возврат не подтверждён: ${String(error.message || 'ошибка Telegram').slice(0, 160)}`],
    ).catch(() => {});
    return res.status(502).json({ error: 'Telegram не подтвердил возврат. Запись оставлена для повторной проверки.' });
  }

  await withTransaction(async (client) => {
    await client.query(
      `UPDATE payment_records SET status = 'refunded', note = 'Возврат подтверждён администратором' WHERE id = $1 AND status = 'refunding'`,
      [payment.id],
    );
    await client.query(
      `INSERT INTO admin_audit (admin_user_id, action, target_user_id, details)
       VALUES ($1, 'retry_rejected_stars_refund', $2, $3::jsonb)`,
      [req.user.id, payment.user_id, JSON.stringify({ chargeId, amount: payment.amount_stars })],
    );
  });
  res.json({ ok: true, status: 'refunded' });
});

router.get('/admin/orders', auth, requireAdmin, async (_req, res) => {
  const result = await pool.query(
    `SELECT o.id, o.user_id, u.first_name, o.product_id, o.amount_stars, o.currency, o.status,
            o.telegram_payment_charge_id, o.created_at, o.paid_at, o.refunded_at
     FROM orders o JOIN users u ON u.id = o.user_id ORDER BY o.created_at DESC LIMIT 100`,
  );
  res.json({ orders: result.rows });
});

router.post('/admin/orders/:id/refund', auth, requireAdmin, async (req, res) => {
  if (!botRef) return res.status(503).json({ error: 'Telegram-бот не настроен.' });
  let order;
  const productResult = await pool.query('SELECT * FROM orders WHERE id = $1', [req.params.id]);
  const candidate = productResult.rows[0];
  if (!candidate || candidate.status !== 'paid' || !candidate.telegram_payment_charge_id) {
    return res.status(400).json({ error: 'Возврат доступен только для подтверждённых платежей.' });
  }
  const product = getStoreProduct(candidate.product_id);
  if (!product) return res.status(400).json({ error: 'Состав заказа не найден; возврат остановлен для ручной проверки.' });

  try {
    order = await withTransaction(async (client) => {
      await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [candidate.user_id]);
      const locked = await client.query('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [candidate.id]);
      const current = locked.rows[0];
      if (!current || current.status !== 'paid' || current.telegram_payment_charge_id !== candidate.telegram_payment_charge_id) {
        const error = new Error('Статус заказа изменился. Обнови список и попробуй снова.'); error.status = 409; throw error;
      }
      for (const grant of product.grants) {
        const available = await client.query('SELECT quantity FROM inventory WHERE user_id = $1 AND gift_id = $2 FOR UPDATE', [current.user_id, grant.giftId]);
        if (!available.rowCount || available.rows[0].quantity < grant.quantity) {
          const error = new Error('Возврат остановлен: часть предметов из набора уже использована. Нужна ручная проверка.'); error.status = 409; throw error;
        }
      }
      await client.query("UPDATE orders SET status = 'refunding' WHERE id = $1", [current.id]);
      return current;
    });
  } catch (error) {
    return res.status(error.status || 500).json({ error: error.message || 'Не удалось подготовить возврат.' });
  }

  try {
    await botRef.telegram.callApi('refundStarPayment', {
      user_id: Number(order.user_id),
      telegram_payment_charge_id: order.telegram_payment_charge_id,
    });
  } catch (error) {
    console.error('Telegram Stars refund failed:', error.message);
    await pool.query("UPDATE orders SET status = 'paid' WHERE id = $1 AND status = 'refunding'", [order.id]).catch(() => {});
    return res.status(502).json({ error: 'Telegram не подтвердил возврат. Статус заказа восстановлен.' });
  }

  try {
    await withTransaction(async (client) => {
      await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [order.user_id]);
      for (const grant of product.grants) {
        const removed = await removeInventory(client, order.user_id, grant.giftId, grant.quantity);
        if (!removed) throw new Error('Inventory changed during refund finalization; investigate payment record.');
      }
      await client.query("UPDATE orders SET status = 'refunded', refunded_at = NOW() WHERE id = $1", [order.id]);
      await client.query("UPDATE payment_records SET status = 'refunded', note = 'Возврат выполнен администратором' WHERE telegram_payment_charge_id = $1", [order.telegram_payment_charge_id]);
      await client.query('INSERT INTO admin_audit (admin_user_id, action, target_user_id, details) VALUES ($1, \'refund_stars\', $2, $3::jsonb)', [req.user.id, order.user_id, JSON.stringify({ orderId: order.id, chargeId: order.telegram_payment_charge_id, amount: order.amount_stars })]);
    });
    res.json({ ok: true, status: 'refunded' });
  } catch (error) {
    console.error('Telegram refund succeeded, but local inventory finalization needs manual reconciliation:', error.message);
    return res.status(500).json({ error: 'Telegram подтвердил возврат, но локальное обновление не завершилось. Заказ оставлен в статусе refunding для ручной сверки.' });
  }
});

export function createApiRouter() {
  return router;
}

export { validatePreCheckout };
