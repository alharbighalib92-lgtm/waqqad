import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../src/config.js';
import { priceOrder, saleSplit, refundSplit, bpsOf } from '../src/lib/money.js';
import { safeEqual } from '../src/modules/payments/service.js';
import { ENV } from './helpers.js';

test('config rejects swapped or missing keys and insecure production URLs', () => {
  assert.throws(() => loadConfig({ ...ENV, TAP_SECRET_KEY: 'pk_test_x' }), /TAP_SECRET_KEY/);
  assert.throws(() => loadConfig({ ...ENV, TAP_SECRET_KEY: undefined }), /TAP_SECRET_KEY: required when PAYMENT_PROVIDER=tap/);
  assert.throws(() => loadConfig({ ...ENV, PAYMENT_PROVIDER: 'moyasar', MOYASAR_SECRET_KEY: 'pk_test_x' }), /MOYASAR_SECRET_KEY/);
  assert.throws(() => loadConfig({ ...ENV, PAYMENT_PROVIDER: 'moyasar', MOYASAR_WEBHOOK_SECRET: undefined }), /MOYASAR_WEBHOOK_SECRET: required/);
  assert.throws(() => loadConfig({ ...ENV, BODYGRAM_API_KEY: '' }), /BODYGRAM_API_KEY/);
  assert.throws(() => loadConfig({ ...ENV, NODE_ENV: 'production', PUBLIC_API_URL: 'http://api.fasily.sa' }), /https/);
  assert.throws(() => loadConfig({ ...ENV, NODE_ENV: 'production', PUBLIC_API_URL: 'https://api.fasily.sa', APP_RETURN_URL: 'https://fasily.sa/r', TAP_SECRET_KEY: 'sk_live_x' }), /both be test or both be live/);
  const c = loadConfig({ ...ENV, CORS_ORIGINS: 'https://fasily.sa, https://admin.fasily.sa' });
  assert.deepEqual(c.corsOrigins, ['https://fasily.sa', 'https://admin.fasily.sa']);
  assert.equal(c.paymentLive, false);
  assert.equal(c.VAT_BPS, 1500);
  assert.equal(c.COMMISSION_BPS, 1200);
});

test('money: VAT, 12% commission split and proportional refunds always balance', () => {
  assert.equal(bpsOf(333, 1500), 50);
  const p = priceOrder([{ unitPrice: 19999, quantity: 3 }], 1500);
  assert.deepEqual(p, { subtotal: 59997, vat: 9000, total: 68997 });
  const split = saleSplit(p, 1200);
  assert.equal(split.platform_commission + split.store_payable + split.vat_payable, p.total);
  for (const refund of [1, 333, 10000, p.total]) {
    const r = refundSplit(split, p.total, refund);
    assert.equal(Object.values(r).reduce((a, b) => a + b, 0), -refund);
  }
});

test('webhook token comparison is exact', () => {
  assert.equal(safeEqual('abc', 'abc'), true);
  assert.equal(safeEqual('abc', 'abd'), false);
  assert.equal(safeEqual('', ''), false);
  assert.equal(safeEqual(undefined, 'abc'), false);
});
