import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classifyIncomingEmail,
  detectRecipientAlias,
  htmlToSafePlainText,
  resolveImapConfig,
} from '../server/emailImap.ts';

test('classifyIncomingEmail flags critical, urgent, high, and normal messages accurately', () => {
  const crit = classifyIncomingEmail({
    subject: 'URGENT: possible security breach on school portal',
    textSnippet: 'Unauthorized access noticed today.',
    to: ['admin@mwalimuhubkenya.co.ke'],
  });
  assert.equal(crit.priority, 'critical');

  const urg = classifyIncomingEmail({
    subject: 'Cannot login to mark sheet ASAP',
    textSnippet: 'Teachers are locked out before deadline.',
    to: ['support@mwalimuhubkenya.co.ke'],
  });
  assert.equal(urg.priority, 'urgent');

  const aliasUrg = classifyIncomingEmail({
    subject: 'Follow-up note',
    textSnippet: 'Please check my case.',
    to: ['complaints@mwalimuhubkenya.co.ke'],
  });
  assert.equal(aliasUrg.priority, 'urgent');

  const high = classifyIncomingEmail({
    subject: 'Invoice question for Term 3',
    textSnippet: 'Please share billing details.',
    to: ['billing@mwalimuhubkenya.co.ke'],
  });
  assert.equal(high.priority, 'high');

  const norm = classifyIncomingEmail({
    subject: 'Partnership hello',
    textSnippet: 'We would love to introduce our library books next term.',
    to: ['info@mwalimuhubkenya.co.ke'],
  });
  assert.equal(norm.priority, 'normal');
});

test('htmlToSafePlainText strips scripts, styles, comments, and HTML tags', () => {
  const html = `
    <html><head><style>body{color:red}</style><script>alert(1)</script></head>
    <body><!-- hidden --><p>Hello &amp; welcome!</p><div>Line 2<br>Line 3</div></body></html>
  `;
  const plain = htmlToSafePlainText(html);
  assert.equal(plain.includes('<script>'), false);
  assert.equal(plain.includes('alert(1)'), false);
  assert.equal(plain.includes('color:red'), false);
  assert.equal(plain.includes('hidden'), false);
  assert.match(plain, /Hello & welcome!/);
  assert.match(plain, /Line 2/);
  assert.match(plain, /Line 3/);
});

test('resolveImapConfig reports missing keys cleanly and infers Spacemail host for platform domain', () => {
  const empty = resolveImapConfig({});
  assert.equal(empty.configured, false);
  assert.deepEqual(empty.missing, ['IMAP_HOST', 'IMAP_USERNAME', 'IMAP_PASSWORD']);

  const inferred = resolveImapConfig({
    IMAP_USERNAME: 'admin@mwalimuhubkenya.co.ke',
    IMAP_PASSWORD: 'placeholder-value',
  });
  assert.equal(inferred.configured, true);
  assert.equal(inferred.host, 'mail.spacemail.com');
  assert.equal(inferred.port, 993);
  assert.equal(inferred.secure, true);
});

test('detectRecipientAlias identifies official Mwalimu Hub aliases', () => {
  assert.equal(detectRecipientAlias(['schools@mwalimuhubkenya.co.ke']), 'schools');
  assert.equal(detectRecipientAlias(['Security <security@mwalimuhubkenya.co.ke>']), 'security');
  assert.equal(detectRecipientAlias(['other@example.com']), 'other');
  assert.equal(detectRecipientAlias([]), 'inbox');
});
