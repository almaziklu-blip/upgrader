import { withTransaction, addInventory, createPublicEvent } from './db.js';
import { getStoreProduct } from './catalog.js';
import { publishUserActivity } from './realtime.js';

export async function validatePreCheckout(query) {
  const payload = query.invoice_payload;
  if (!payload || query.currency !== 'XTR' || !Number.isInteger(query.total_amount)) {
    return { ok: false, message: 'Некорректные данные счёта.' };
  }

  const result = await (await import('./db.js')).pool.query('SELECT * FROM orders WHERE id = $1', [payload]);
  const order = result.rows[0];
  if (!order) return { ok: false, message: 'Заказ не найден.' };
  if (order.user_id !== String(query.from.id)) return { ok: false, message: 'Этот счёт создан для другого аккаунта.' };
  if (order.status !== 'pending') return { ok: false, message: 'Заказ уже обработан или больше не доступен.' };
  if (order.currency !== query.currency || order.amount_stars !== query.total_amount) {
    return { ok: false, message: 'Сумма или валюта счёта не совпадает.' };
  }
  const createdAt = new Date(order.created_at).getTime();
  if (Date.now() - createdAt > 30 * 60 * 1000) return { ok: false, message: 'Срок действия счёта истёк. Создай новый заказ.' };
  return { ok: true, order };
}

/**
 * Process only the actual successful_payment update from Telegram.
 * Unknown, mismatched, expired and repeated charges are recorded and refunded where possible.
 */
export async function processSuccessfulPayment(payment, telegramUser, bot) {
  const chargeId = payment.telegram_payment_charge_id;
  let shouldRefund = false;
  let resultKind = 'rejected';
  let publicEvent = null;
  let paidUserId = null;

  await withTransaction(async (client) => {
    const existingCharge = await client.query(
      'SELECT id FROM payment_records WHERE telegram_payment_charge_id = $1',
      [chargeId],
    );
    if (existingCharge.rowCount) {
      resultKind = 'duplicate_update';
      return;
    }

    const orderResult = await client.query('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [payment.invoice_payload]);
    const order = orderResult.rows[0];
    // Re-check after acquiring the order lock: another worker may have committed this same charge meanwhile.
    const chargeAfterLock = await client.query(
      'SELECT id FROM payment_records WHERE telegram_payment_charge_id = $1',
      [chargeId],
    );
    if (chargeAfterLock.rowCount) {
      resultKind = 'duplicate_update';
      return;
    }
    const product = order ? getStoreProduct(order.product_id) : null;
    const matches = Boolean(
      order && product &&
      order.status === 'pending' &&
      order.user_id === String(telegramUser.id) &&
      payment.currency === 'XTR' &&
      payment.total_amount === order.amount_stars &&
      order.currency === 'XTR' &&
      Date.now() - new Date(order.created_at).getTime() <= 30 * 60 * 1000
    );

    if (!matches) {
      await client.query(
        `INSERT INTO payment_records (order_id, user_id, telegram_payment_charge_id, amount_stars, currency, status, note)
         VALUES ($1, $2, $3, $4, $5, 'rejected', $6)
         ON CONFLICT (telegram_payment_charge_id) DO NOTHING`,
        [order?.id ?? null, String(telegramUser.id), chargeId, payment.total_amount, payment.currency, 'Не прошла серверная проверка заказа'],
      );
      shouldRefund = true;
      resultKind = 'rejected_and_refund';
      return;
    }

    await client.query(
      `INSERT INTO payment_records (order_id, user_id, telegram_payment_charge_id, amount_stars, currency, status, note)
       VALUES ($1, $2, $3, $4, $5, 'accepted', 'Платёж подтверждён Telegram')`,
      [order.id, String(telegramUser.id), chargeId, payment.total_amount, payment.currency],
    );

    await client.query(
      `UPDATE orders SET status = 'paid', telegram_payment_charge_id = $2, paid_at = NOW()
       WHERE id = $1`,
      [order.id, chargeId],
    );

    for (const grant of product.grants) {
      await addInventory(client, order.user_id, grant.giftId, grant.quantity);
    }

    publicEvent = await createPublicEvent(
      client,
      order.user_id,
      String(telegramUser.first_name || 'Игрок').slice(0, 80),
      `получил набор «${product.title.replace(/[«»]/g, '')}»`,
      'purchase',
    );
    paidUserId = order.user_id;
    resultKind = 'accepted';
  });

  if (resultKind === 'accepted') publishUserActivity(publicEvent, paidUserId);

  if (shouldRefund) {
    try {
      await bot.telegram.callApi('refundStarPayment', {
        user_id: telegramUser.id,
        telegram_payment_charge_id: chargeId,
      });
      await (await import('./db.js')).pool.query(
        `UPDATE payment_records SET status = 'refunded', note = 'Автоматический возврат: заказ не прошёл проверку'
         WHERE telegram_payment_charge_id = $1`,
        [chargeId],
      );
      resultKind = 'refunded';
    } catch (error) {
      console.error('Automatic Stars refund failed. Check Telegram payment records:', error.message);
    }
  }

  return resultKind;
}
