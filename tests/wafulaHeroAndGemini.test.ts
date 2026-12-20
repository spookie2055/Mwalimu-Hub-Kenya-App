import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import {
  DEFAULT_GEMINI_MODEL,
  diagnoseGeminiError,
  extractInteractionText,
  resolveGeminiKey,
} from '../server/geminiClient';

const ROOT = process.cwd();

test('Wafula hero animation media assets exist and fit mobile size budgets', () => {
  const assets = [
    { rel: 'public/media/wafula-hero-loop.webm', maxBytes: 1_000_000 },
    { rel: 'public/media/wafula-hero-loop.mp4', maxBytes: 1_000_000 },
    { rel: 'public/media/wafula-hero-poster.jpg', maxBytes: 250_000 },
  ];

  for (const asset of assets) {
    const full = path.join(ROOT, asset.rel);
    assert.ok(fs.existsSync(full), `Missing hero media asset: ${asset.rel}`);
    const stat = fs.statSync(full);
    assert.ok(stat.size > 5_000, `${asset.rel} unexpectedly small (${stat.size} bytes)`);
    assert.ok(
      stat.size < asset.maxBytes,
      `${asset.rel} exceeds budget (${stat.size} >= ${asset.maxBytes} bytes)`
    );
  }
});

test('public/_headers caches /media/* for repeat dashboard visits', () => {
  const headers = fs.readFileSync(path.join(ROOT, 'public/_headers'), 'utf8');
  assert.match(headers, /\/media\/\*\s*\r?\n\s*Cache-Control:\s*public,\s*max-age=\d+/i);
});

test('WafulaHeroAnimation enforces muted inline looping, reduced motion, and fallback poster', () => {
  const source = fs.readFileSync(
    path.join(ROOT, 'src/components/ui/WafulaHeroAnimation.tsx'),
    'utf8'
  );
  assert.ok(source.includes('autoPlay'), 'Expected autoPlay');
  assert.ok(source.includes('muted'), 'Expected muted');
  assert.ok(source.includes('loop'), 'Expected loop');
  assert.ok(source.includes('playsInline'), 'Expected playsInline');
  assert.ok(
    !source.includes('controls'),
    'Hero background video must not expose controls'
  );
  assert.ok(
    source.includes('prefers-reduced-motion: reduce'),
    'Expected reduced-motion check'
  );
  assert.ok(source.includes('playAttempt.catch'), 'Expected autoplay rejection fallback');
  assert.ok(source.includes('onError='), 'Expected video error fallback');
  assert.ok(source.includes('wafula-hero-loop.webm'), 'Expected WebM source');
  assert.ok(source.includes('wafula-hero-loop.mp4'), 'Expected MP4 source');
  assert.ok(source.includes('wafula-hero-poster.jpg'), 'Expected static poster');
});

test('TopHero preserves existing greeting, school badge, controls, and CTA with live WafulaHeroAnimation', () => {
  const source = fs.readFileSync(
    path.join(ROOT, 'src/components/ui/TopHero.tsx'),
    'utf8'
  );
  assert.ok(source.includes('<WafulaHeroAnimation'), 'TopHero should render WafulaHeroAnimation');
  assert.ok(source.includes('SchoolBadge'), 'TopHero must preserve SchoolBadge');
  assert.ok(source.includes('onBellClick'), 'TopHero must preserve bell notification control');
  assert.ok(source.includes('onMenuClick'), 'TopHero must preserve more-options menu control');
  assert.ok(source.includes('ctaLabel'), 'TopHero must preserve primary CTA button');
  assert.ok(source.includes('firstName'), 'TopHero must preserve personalized greeting');
  assert.ok(source.includes('subtitle'), 'TopHero must preserve date/role subtitle');
});

test('resolveGeminiKey prioritizes GEMINI_API_KEY, supports GOOGLE_API_KEY alias, and rejects placeholders', () => {
  const prevGemini = process.env.GEMINI_API_KEY;
  const prevGoogle = process.env.GOOGLE_API_KEY;
  try {
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_API_KEY;
    assert.deepEqual(resolveGeminiKey(), {
      apiKey: '',
      configured: false,
      source: 'none',
    });

    process.env.GEMINI_API_KEY = 'YOUR_GEMINI_API_KEY_HERE';
    assert.equal(resolveGeminiKey().configured, false);

    process.env.GOOGLE_API_KEY = 'valid-google-alias-key-123456';
    const aliasResult = resolveGeminiKey();
    assert.equal(aliasResult.configured, true);
    assert.equal(aliasResult.source, 'GOOGLE_API_KEY');

    process.env.GEMINI_API_KEY = 'valid-primary-gemini-key-987654';
    const primaryResult = resolveGeminiKey();
    assert.equal(primaryResult.configured, true);
    assert.equal(primaryResult.source, 'GEMINI_API_KEY');
    assert.equal(primaryResult.apiKey, 'valid-primary-gemini-key-987654');
  } finally {
    if (prevGemini === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevGemini;
    if (prevGoogle === undefined) delete process.env.GOOGLE_API_KEY;
    else process.env.GOOGLE_API_KEY = prevGoogle;
  }
});

test('extractInteractionText reads output_text and nested outputs arrays cleanly', () => {
  assert.equal(extractInteractionText({ output_text: '  Hello Wafula  ' }), 'Hello Wafula');
  assert.equal(
    extractInteractionText({
      outputs: [{ text: 'Part 1 ' }, { content: [{ type: 'text', text: 'Part 2' }] }],
    }),
    'Part 1 Part 2'
  );
  assert.equal(extractInteractionText(null), '');
});

test('diagnoseGeminiError maps status codes and redacts leaked API keys', () => {
  assert.equal(diagnoseGeminiError(new Error('401 API_KEY_INVALID')).code, 'api_key_invalid');
  assert.equal(diagnoseGeminiError(new Error('429 RESOURCE_EXHAUSTED')).httpStatus, 429);
  assert.equal(diagnoseGeminiError(new Error('timeout waiting')).httpStatus, 504);

  const modelErr = diagnoseGeminiError(new Error('404 model not found'));
  assert.equal(modelErr.code, 'model_error');
  assert.ok(modelErr.message.includes(DEFAULT_GEMINI_MODEL));

  const leaked = diagnoseGeminiError(new Error('boom AIzaSyFakeKeyValueForTesting123456789'));
  assert.ok(!leaked.message.includes('AIzaSyFakeKeyValueForTesting123456789'));
  assert.ok(leaked.message.includes('[redacted]'));
});

test('server uses unified Gemini Interactions API and exposes /api/gemini/health', () => {
  const serverSrc = fs.readFileSync(path.join(ROOT, 'server.ts'), 'utf8');
  const providersSrc = fs.readFileSync(path.join(ROOT, 'server/wafulaProviders.ts'), 'utf8');

  assert.ok(serverSrc.includes('/api/gemini/health'), 'Expected /api/gemini/health endpoint');
  assert.ok(
    serverSrc.includes('interactions.create'),
    'Expected Interactions API in server.ts'
  );
  assert.ok(
    !serverSrc.includes('generateContent'),
    'Legacy generateContent should be migrated away in server.ts'
  );
  assert.match(
    providersSrc,
    /from\s+'\.\/geminiClient(?:\.ts)?'/,
    'wafulaProviders should share server/geminiClient.ts'
  );
  assert.ok(
    !providersSrc.includes('function getGeminiClient'),
    'Duplicate getGeminiClient should be removed from wafulaProviders.ts'
  );
});

test('multi-provider OpenAI-compatible fallback supports Groq, OpenRouter, and OpenAI without hardcoded secrets', async () => {
  const { getConfiguredProviderSummary, resolveConfiguredOpenAiBackends } = await import(
    '../server/wafulaProviders.ts'
  );
  const prev = {
    GROQ_API_KEY: process.env.GROQ_API_KEY,
    OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
    OPENAI_API_KEY: process.env.OPENAI_API_KEY,
  };
  try {
    delete process.env.GROQ_API_KEY;
    delete process.env.OPENROUTER_API_KEY;
    delete process.env.OPENAI_API_KEY;
    assert.equal(resolveConfiguredOpenAiBackends().length, 0);

    process.env.GROQ_API_KEY = 'YOUR_GROQ_KEY';
    assert.equal(resolveConfiguredOpenAiBackends().length, 0);

    process.env.GROQ_API_KEY = 'valid-groq-test-placeholder-value';
    process.env.OPENROUTER_API_KEY = 'valid-openrouter-test-placeholder-value';
    process.env.OPENAI_API_KEY = 'valid-openai-test-placeholder-value';

    const backends = resolveConfiguredOpenAiBackends();
    assert.deepEqual(
      backends.map((b) => b.id),
      ['groq', 'openrouter', 'openai']
    );

    const summary = getConfiguredProviderSummary();
    assert.equal(summary.groq, true);
    assert.equal(summary.openrouter, true);
    assert.equal(summary.openai, true);
    assert.equal(summary.anyConfigured, true);
    assert.ok(!Object.values(summary).some((v) => typeof v === 'string'));
  } finally {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }

  const edgeSrc = fs.readFileSync(
    path.join(ROOT, 'supabase/functions/wafula-gemini/index.ts'),
    'utf8'
  );
  assert.ok(edgeSrc.includes("readSecret('GROQ_API_KEY')"));
  assert.ok(edgeSrc.includes("readSecret('OPENROUTER_API_KEY')"));
  assert.ok(edgeSrc.includes("readSecret('OPENAI_API_KEY')"));
  assert.ok(edgeSrc.includes("readSecret('GEMINI_API_KEY')"));
  assert.equal(/gsk_[0-9A-Za-z]{20,}/.test(edgeSrc), false);
  assert.equal(/sk-[0-9A-Za-z_-]{20,}/.test(edgeSrc), false);
  assert.equal(/AIza[0-9A-Za-z_-]{20,}/.test(edgeSrc), false);
});
