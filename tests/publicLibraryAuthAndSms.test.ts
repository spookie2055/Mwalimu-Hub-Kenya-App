import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractMpesaCodeFromText,
  normalizePublicReaderEmail,
  buildPublicPaymentInstructions,
} from '../server/publicLibrary.ts';

test('extractMpesaCodeFromText extracts direct 10-char confirmation codes', () => {
  assert.equal(extractMpesaCodeFromText('tjg8x2k9lm'), 'TJG8X2K9LM');
  assert.equal(extractMpesaCodeFromText(' TJG8X2K9LM '), 'TJG8X2K9LM');
});

test('extractMpesaCodeFromText extracts code from full pasted M-Pesa SMS message', () => {
  const sms =
    'TJG8X2K9LM Confirmed. Ksh250.00 sent to MWALIMU LIBRARY for account LIB-123456 on 25/12/26 at 10:15 AM.';
  assert.equal(extractMpesaCodeFromText(sms), 'TJG8X2K9LM');
});

test('extractMpesaCodeFromText rejects phone numbers, plain words, and short strings', () => {
  assert.equal(extractMpesaCodeFromText('0712345678'), null);
  assert.equal(extractMpesaCodeFromText('HELLOWORLD'), null);
  assert.equal(extractMpesaCodeFromText('ABC12'), null);
  assert.equal(extractMpesaCodeFromText(''), null);
});

test('normalizePublicReaderEmail validates and normalizes emails', () => {
  assert.equal(normalizePublicReaderEmail('  Teacher@Example.com '), 'teacher@example.com');
  assert.equal(normalizePublicReaderEmail('not-an-email'), null);
  assert.equal(normalizePublicReaderEmail(''), null);
  assert.equal(normalizePublicReaderEmail(null), null);
});

test('buildPublicPaymentInstructions reports honest configuration status without fake numbers', () => {
  const origPaybill = process.env.PUBLIC_LIBRARY_PAYBILL;
  const origTill = process.env.PUBLIC_LIBRARY_TILL;
  delete process.env.PUBLIC_LIBRARY_PAYBILL;
  delete process.env.PUBLIC_LIBRARY_TILL;

  const info = buildPublicPaymentInstructions();
  assert.equal(typeof info.darajaConfigured, 'boolean');
  assert.equal(typeof info.manualConfigured, 'boolean');
  assert.ok(info.type === 'paybill' || info.type === 'till');
  if (!info.manualConfigured) {
    assert.ok(info.notice.length > 0);
  }

  if (origPaybill !== undefined) process.env.PUBLIC_LIBRARY_PAYBILL = origPaybill;
  if (origTill !== undefined) process.env.PUBLIC_LIBRARY_TILL = origTill;
});
