import assert from 'node:assert/strict';
import test from 'node:test';
import {
  cleanStrayAsterisks,
  isSafeHref,
  parseInlineRuns,
  parseWafulaBlocks,
  stripMarkdownForPlainText,
} from '../src/lib/wafulaFormat.ts';

test('parseInlineRuns handles bold, italic, code, and safe links without leaking asterisks', () => {
  const runs = parseInlineRuns(
    'Here is **bold**, *italic*, ***both***, `code`, and [KICD](https://kicd.ac.ke).'
  );
  assert.equal(runs.some((r) => r.kind === 'bold'), true);
  assert.equal(runs.some((r) => r.kind === 'italic'), true);
  assert.equal(runs.some((r) => r.kind === 'boldItalic'), true);
  assert.equal(runs.some((r) => r.kind === 'code' && r.text === 'code'), true);
  assert.equal(runs.some((r) => r.kind === 'link' && r.href === 'https://kicd.ac.ke'), true);

  const flatText = JSON.stringify(runs);
  assert.equal(flatText.includes('*'), false);
});

test('unmatched streaming asterisks are stripped while math multiplication stays intact', () => {
  assert.equal(cleanStrayAsterisks('**Started bold without closing'), 'Started bold without closing');
  assert.equal(cleanStrayAsterisks('Area is 5 * 3 = 15 m2'), 'Area is 5 * 3 = 15 m2');
  assert.equal(cleanStrayAsterisks('Try *this idea'), 'Try this idea');
  assert.equal(cleanStrayAsterisks('***standalone'), 'standalone');
});

test('unsafe link schemes are blocked and rendered as plain text', () => {
  assert.equal(isSafeHref('https://mwalimuhubkenya.co.ke'), true);
  assert.equal(isSafeHref('http://example.com'), true);
  assert.equal(isSafeHref('mailto:info@mwalimuhubkenya.co.ke'), true);
  assert.equal(isSafeHref('javascript:alert(1)'), false);
  assert.equal(isSafeHref('data:text/html,<script>alert(1)</script>'), false);

  const runs = parseInlineRuns('Click [bad](javascript:alert(1)) link');
  assert.equal(runs.some((r) => r.kind === 'link'), false);
  assert.equal(runs.some((r) => r.kind === 'text' && r.text.includes('bad')), true);
});

test('parseWafulaBlocks parses headings, asterisk bullets, numbered lists, tables, and code blocks', () => {
  const sample = [
    '### Photosynthesis Overview',
    '',
    'Plants convert light into food.',
    '',
    '* Chlorophyll absorbs light',
    '* Stomata take in CO2',
    '',
    '1. Light stage',
    '2. Dark stage',
    '',
    '| Term | Meaning |',
    '| --- | --- |',
    '| Xylem | Carries water |',
    '',
    '```python',
    'print("hello")',
    '```',
  ].join('\n');

  const blocks = parseWafulaBlocks(sample);
  assert.equal(blocks[0]?.kind, 'heading');
  assert.equal(blocks[1]?.kind, 'paragraph');
  assert.equal(blocks[2]?.kind, 'ul');
  assert.equal(blocks[3]?.kind, 'ol');
  assert.equal(blocks[4]?.kind, 'table');
  assert.equal(blocks[5]?.kind, 'code');
});

test('stripMarkdownForPlainText removes all formatting asterisks and markdown markers', () => {
  const raw = '## **Topic**\n* **Point one**: explain *simply*\nArea = 4 * 5\n\n`code`';
  const plain = stripMarkdownForPlainText(raw);
  assert.equal(plain.includes('##'), false);
  assert.equal(plain.includes('**'), false);
  assert.equal(plain.includes('`'), false);
  assert.match(plain, /• Point one: explain simply/);
  assert.match(plain, /Area = 4 \* 5/);
});
