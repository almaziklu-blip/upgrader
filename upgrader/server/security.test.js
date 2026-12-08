import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { validateTelegramInitData, parseAdminIds, isValidTelegramId } from './security.js';
import { GIFTS, STORE_PRODUCTS } from './catalog.js';

function makeInitData(botToken, user, authDate = Math.floor(Date.now() / 1000)) {
  const params = new URLSearchParams({ auth_date: String(authDate), user: JSON.stringify(user), query_id: 'test-query' });
  const dataCheckString = [...params.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([key, value]) => `${key}=${value}`).join('\n');
  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const hash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');
  params.set('hash', hash);
  return params.toString();
}

test('valid Telegram Mini App initData is accepted', () => {
  const token = '123456:example-test-token';
  const user = { id: 987654321, first_name: 'Test' };
  const result = validateTelegramInitData(makeInitData(token, user), token);
  assert.equal(result.ok, true);
  assert.equal(result.user.id, user.id);
});

test('tampered Telegram Mini App initData is rejected', () => {
  const token = '123456:example-test-token';
  const data = makeInitData(token, { id: 987654321, first_name: 'Test' }).replace('first_name', 'first_namf');
  assert.equal(validateTelegramInitData(data, token).ok, false);
});

test('expired Telegram Mini App initData is rejected', () => {
  const token = '123456:example-test-token';
  const oldDate = Math.floor(Date.now() / 1000) - 90000;
  assert.equal(validateTelegramInitData(makeInitData(token, { id: 987654321 }, oldDate), token).error, 'expired_init_data');
});

test('the first release has exactly eleven unique gift types', () => {
  assert.equal(GIFTS.length, 11);
  assert.equal(new Set(GIFTS.map((gift) => gift.id)).size, 11);
  assert.deepEqual(GIFTS.map((gift) => gift.tier), Array.from({ length: 11 }, (_, i) => i + 1));
});

test('every Stars product discloses a fixed, valid grant list', () => {
  const giftIds = new Set(GIFTS.map((gift) => gift.id));
  assert.equal(STORE_PRODUCTS.length, 3);
  for (const product of STORE_PRODUCTS) {
    assert.ok(product.amount > 0);
    assert.ok(product.grants.length > 0);
    for (const grant of product.grants) {
      assert.ok(giftIds.has(grant.giftId));
      assert.ok(Number.isInteger(grant.quantity) && grant.quantity > 0);
    }
  }
});

test('Telegram IDs and admin allowlist are parsed safely', () => {
  assert.equal(isValidTelegramId('123456'), true);
  assert.equal(isValidTelegramId('abc123'), false);
  assert.deepEqual([...parseAdminIds('123, 456,,123')], ['123', '456']);
});
