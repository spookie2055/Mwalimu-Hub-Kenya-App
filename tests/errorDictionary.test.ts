import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ERROR_DICTIONARY,
  lookupErrorCode,
  searchErrorDictionary,
} from '../src/lib/errorDictionary';
import { formatServerError } from '../src/lib/errors';

test('error dictionary includes PT403 with actionable admin guidance', () => {
  const pt403 = lookupErrorCode('PT403');
  assert.ok(pt403);
  assert.equal(pt403.category, 'permissions');
  assert.match(pt403.adminAction, /role|profile/i);

  const lower = lookupErrorCode('pt403');
  assert.equal(lower?.code, 'PT403');
});

test('error dictionary supports numeric HTTP code lookup and search filtering', () => {
  assert.equal(lookupErrorCode('403')?.code, 'HTTP 403');
  assert.equal(lookupErrorCode('500')?.code, 'HTTP 500');
  assert.equal(lookupErrorCode('NO_SUCH_CODE'), null);

  const dbMatches = searchErrorDictionary('column', 'database');
  assert.ok(dbMatches.length >= 2);
  assert.ok(dbMatches.every((e) => e.category === 'database'));

  assert.ok(ERROR_DICTIONARY.length >= 20);
});

test('formatServerError references Error Code Dictionary for PT403', () => {
  const msg = formatServerError({ code: 'PT403', message: 'Forbidden' });
  assert.match(msg, /PT403/);
  assert.match(msg, /Error Code Dictionary/i);
});
