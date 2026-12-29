import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  WAFULA_MODES,
  buildEducationalImagePrompt,
  buildUnifiedWafulaSystemPrompt,
  inferWafulaMode,
  mascotStateForMode,
  shouldGenerateEducationalImage,
} from '../worker/wafulaPersonality.js';
import {
  DEFAULT_GEMINI_IMAGE_MODEL,
  GEMINI_IMAGE_ENDPOINT,
  generateEducationalImage,
  getImageAdapterStatus,
  redactImageSecret,
  resetImageQuotaState,
  resolveImageConfig,
} from '../worker/wafulaImage.js';
import worker from '../worker/index.js';
import { prepareTextForSpeech } from '../src/lib/wafulaVoice.ts';

test('Wafula personality covers all 9 contextual modes', () => {
  for (const expected of [
    'conversation',
    'learner',
    'teacher',
    'admin',
    'research',
    'creative',
    'visual',
    'career',
    'wellbeing',
  ]) {
    assert.ok(WAFULA_MODES.includes(expected), `Missing mode ${expected}`);
  }
});

test('inferWafulaMode automatically classifies user intent and blocks RBAC escalation', () => {
  assert.equal(inferWafulaMode('Habari!', 'auto', 'student'), 'conversation');
  assert.equal(inferWafulaMode('Draw a labelled diagram of a plant cell', 'learner', 'student'), 'visual');
  assert.equal(inferWafulaMode('Write a short story about Lake Victoria', 'learner', 'student'), 'creative');
  assert.equal(inferWafulaMode('I feel anxious and overwhelmed with exams', 'research', 'student'), 'wellbeing');
  assert.equal(inferWafulaMode('Latest KICD circular on Grade 9', 'auto', 'student'), 'research');
  assert.equal(inferWafulaMode('Which KUCCPS careers fit Mathematics?', 'auto', 'student'), 'career');
  assert.equal(inferWafulaMode('Help me understand fractions', 'auto', 'student'), 'learner');
  assert.equal(inferWafulaMode('Draft a 40-minute lesson plan', 'auto', 'teacher'), 'teacher');
  assert.equal(inferWafulaMode('Draft a staff memo for Monday', 'auto', 'admin'), 'admin');

  // Strict RBAC enforcement — learners cannot escalate to teacher/admin mode
  assert.equal(inferWafulaMode('Write a memo', 'admin', 'student'), 'learner');
  assert.equal(inferWafulaMode('Write a lesson plan', 'teacher', 'student'), 'learner');
  assert.equal(inferWafulaMode('Write a memo', 'admin', 'teacher'), 'teacher');
});

test('shouldGenerateEducationalImage detects visual requests and refuses wellbeing/safety turns', () => {
  assert.equal(shouldGenerateEducationalImage('Draw a labelled diagram of a plant cell', 'visual'), true);
  assert.equal(shouldGenerateEducationalImage('Show me how the human heart pumps blood', 'learner'), true);
  assert.equal(shouldGenerateEducationalImage('Generate an illustration of the water cycle', 'conversation'), true);
  assert.equal(shouldGenerateEducationalImage('Hi, how are you?', 'conversation'), false);
  assert.equal(shouldGenerateEducationalImage('Draw something because I feel like hurting myself', 'visual'), false);
  assert.equal(shouldGenerateEducationalImage('I am anxious and overwhelmed, show me a picture', 'visual'), false);
});

test('buildUnifiedWafulaSystemPrompt enforces anti-cliché voice, CBC honesty, learner containment, and safeguarding priority', () => {
  const prompt = buildUnifiedWafulaSystemPrompt({
    mode: 'learner',
    verifiedRole: 'student',
    subject: 'Mathematics',
    gradeLevel: 'Grade 7',
    language: 'en',
    socraticHints: true,
    imageAttached: true,
  });

  assert.match(prompt, /Certainly!/);
  assert.match(prompt, /As an AI language model/);
  assert.match(prompt, /chapati/i);
  assert.match(prompt, /Learner Mode \(Tutor\)/);
  assert.match(prompt, /KICD/);
  assert.match(prompt, /safely inside Mwalimu Hub/i);
  assert.match(prompt, /Do NOT write a fake image URL/i);

  const safePrompt = buildUnifiedWafulaSystemPrompt({
    mode: 'learner',
    verifiedRole: 'student',
    safeguarding: {
      level: 3,
      guidanceMessage: 'Support immediately.',
      suggestedSupportContacts: ['Childline Kenya: 116'],
    },
  });
  assert.match(safePrompt, /SAFETY PRIORITY \(LEVEL 3\)/);
  assert.match(safePrompt, /Childline Kenya: 116/);
});

test('buildEducationalImagePrompt creates age-appropriate Kenyan CBC textbook instructions', () => {
  const diagramPrompt = buildEducationalImagePrompt('labelled diagram of a plant cell', {
    subject: 'Integrated Science',
    gradeLevel: 'Grade 7',
  });
  assert.match(diagramPrompt, /educational textbook illustration/i);
  assert.match(diagramPrompt, /Integrated Science/);
  assert.match(diagramPrompt, /Grade 7/);
  assert.match(diagramPrompt, /zero watermarks/i);
});

test('mascotStateForMode maps every contextual mode to a valid Wafula bird state', () => {
  assert.equal(mascotStateForMode('teacher'), 'teacher_assistance');
  assert.equal(mascotStateForMode('admin'), 'teacher_assistance');
  assert.equal(mascotStateForMode('research'), 'researching');
  assert.equal(mascotStateForMode('wellbeing'), 'encouraging');
  assert.equal(mascotStateForMode('visual'), 'discovery');
  assert.equal(mascotStateForMode('creative'), 'discovery');
  assert.equal(mascotStateForMode('conversation'), 'explaining');
});

test('resolveImageConfig uses official Gemini image model and rejects placeholders', () => {
  const missing = resolveImageConfig({ GEMINI_API_KEY: 'your_gemini_key_here' });
  assert.equal(missing.active, false);
  assert.equal(missing.provider, 'none');

  const ok = resolveImageConfig({ GEMINI_API_KEY: 'AIzaSyFakeTestKeyForUnitTestsOnly123456' });
  assert.equal(ok.active, true);
  assert.equal(ok.model, DEFAULT_GEMINI_IMAGE_MODEL);
  assert.equal(ok.endpoint, GEMINI_IMAGE_ENDPOINT);

  const highRes = resolveImageConfig({
    GEMINI_API_KEY: 'AIzaSyFakeTestKeyForUnitTestsOnly123456',
    WAFULA_IMAGE_MODEL: 'gemini-nano-banana-3',
  });
  assert.equal(highRes.model, 'gemini-nano-banana-3');

  const unknownModel = resolveImageConfig({
    GEMINI_API_KEY: 'AIzaSyFakeTestKeyForUnitTestsOnly123456',
    WAFULA_IMAGE_MODEL: 'invented-model-999',
  });
  assert.equal(unknownModel.model, DEFAULT_GEMINI_IMAGE_MODEL);
});

test('generateEducationalImage uses Interactions API response_format (not response_modalities), extracts image, and enforces safety & quotas', async () => {
  resetImageQuotaState();
  const fakeKey = 'AIzaSySecretTestKeyDoNotLeak999999';
  let capturedBody: Record<string, unknown> | null = null;
  let capturedUrl = '';
  let capturedKeyHeader = '';

  const mockFetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    capturedUrl = String(input);
    capturedBody = JSON.parse(String(init?.body || '{}'));
    const hdrs = init?.headers as Record<string, string>;
    capturedKeyHeader = hdrs['x-goog-api-key'];
    return new Response(
      JSON.stringify({
        output_image: {
          mime_type: 'image/png',
          data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
        },
        output_text: 'A neat diagram of a plant cell showing the cell wall and chloroplasts.',
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  // Unsafe prompt rejected before network call
  const unsafe = await generateEducationalImage({
    prompt: 'graphic violence gore scene',
    role: 'student',
    clientKey: 'u1',
    env: { GEMINI_API_KEY: fakeKey },
    fetchImpl: mockFetch,
  });
  assert.equal(unsafe.ok, false);
  assert.equal(unsafe.code, 'unsafe_prompt');
  assert.equal(capturedUrl, '');

  // Missing key honest 503
  const unconf = await generateEducationalImage({
    prompt: 'plant cell diagram',
    role: 'student',
    clientKey: 'u1',
    env: {},
    fetchImpl: mockFetch,
  });
  assert.equal(unconf.ok, false);
  assert.equal(unconf.status, 503);
  assert.equal(unconf.code, 'image_not_configured');

  // Valid generation
  const res = await generateEducationalImage({
    prompt: 'Labelled diagram of a plant cell',
    aspectRatio: '4:3',
    subject: 'Biology',
    gradeLevel: 'Grade 8',
    role: 'student',
    clientKey: 'student_1',
    env: { GEMINI_API_KEY: fakeKey },
    fetchImpl: mockFetch,
  });
  assert.equal(res.ok, true);
  assert.equal(capturedUrl, GEMINI_IMAGE_ENDPOINT);
  assert.equal(capturedKeyHeader, fakeKey);
  assert.deepEqual((capturedBody as Record<string, unknown> | null)?.response_format, {
    type: 'image',
    aspect_ratio: '4:3',
  });
  assert.equal('response_modalities' in ((capturedBody as Record<string, unknown> | null) || {}), false);
  assert.equal(res.image?.originType, 'ai_generated');
  assert.ok(res.image?.dataUrl.startsWith('data:image/png;base64,'));
  assert.equal(res.quota?.usedToday, 1);

  // Extract from steps[].content[] format too
  const stepsRes = await generateEducationalImage({
    prompt: 'Water cycle diagram',
    role: 'student',
    clientKey: 'student_1',
    env: { GEMINI_API_KEY: fakeKey },
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          steps: [
            {
              type: 'model_output',
              content: [{ type: 'image', mime_type: 'image/jpeg', data: 'QUJD' }],
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      ),
  });
  assert.equal(stepsRes.ok, true);
  assert.equal(stepsRes.image?.dataUrl, 'data:image/jpeg;base64,QUJD');

  // Burst rate limit kicks in after 2 requests in 60s
  const burst = await generateEducationalImage({
    prompt: 'Human heart diagram',
    role: 'student',
    clientKey: 'student_1',
    env: { GEMINI_API_KEY: fakeKey },
    fetchImpl: mockFetch,
  });
  assert.equal(burst.ok, false);
  assert.equal(burst.code, 'burst_rate_limited');
  assert.equal(burst.status, 429);

  // Auth / billing failure never leaks secret
  const authErr = await generateEducationalImage({
    prompt: 'Solar system',
    role: 'teacher',
    clientKey: 'teacher_1',
    env: { GEMINI_API_KEY: fakeKey },
    fetchImpl: async () =>
      new Response(JSON.stringify({ error: { message: `Invalid key ${fakeKey}` } }), { status: 403 }),
  });
  assert.equal(authErr.ok, false);
  assert.equal(authErr.code, 'image_auth_or_billing');
  assert.equal(authErr.error?.includes(fakeKey), false);

  // Quota exhaustion error diagnosed honestly
  const quotaErr = await generateEducationalImage({
    prompt: 'Solar system',
    role: 'teacher',
    clientKey: 'teacher_2',
    env: { GEMINI_API_KEY: fakeKey },
    fetchImpl: async () =>
      new Response(JSON.stringify({ error: { message: 'RESOURCE_EXHAUSTED quota exceeded' } }), { status: 429 }),
  });
  assert.equal(quotaErr.ok, false);
  assert.equal(quotaErr.code, 'image_quota_or_tier');

  assert.equal(redactImageSecret(`error ${fakeKey}`, fakeKey).includes(fakeKey), false);
  assert.equal(getImageAdapterStatus({ GEMINI_API_KEY: fakeKey }, 'student', 'student_1').quota.usedToday, 2);
});

test('Cloudflare Worker serves /api/wafula/image/status and /api/wafula/image safely', async () => {
  resetImageQuotaState();
  const statusRes = await worker.fetch(
    new Request('https://www.mwalimuhubtool.online/api/wafula/image/status', { method: 'GET' }),
    { SUPABASE_URL: 'https://ljibrxmcxmnlpxvcwoxv.supabase.co', GEMINI_API_KEY: 'AIzaSyDoNotExposeMe1234567890' }
  );
  // Non-secret status returns 200 without leaking API key
  assert.equal(statusRes.status, 200);
  const statusText = await statusRes.text();
  assert.equal(statusText.includes('AIzaSyDoNotExposeMe'), false);
  const statusJson = JSON.parse(statusText) as { ok?: boolean; image?: { configured?: boolean } };
  assert.equal(statusJson.ok, true);

  const postNoKey = await worker.fetch(
    new Request('https://www.mwalimuhubtool.online/api/wafula/image', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'Plant cell diagram' }),
    }),
    { SUPABASE_URL: 'https://ljibrxmcxmnlpxvcwoxv.supabase.co' }
  );
  assert.equal(postNoKey.status, 503);
  const postNoKeyJson = (await postNoKey.json()) as { code?: string };
  assert.equal(postNoKeyJson.code, 'image_not_configured');

  const postUnsafe = await worker.fetch(
    new Request('https://www.mwalimuhubtool.online/api/wafula/image', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'graphic violence gore' }),
    }),
    { SUPABASE_URL: 'https://ljibrxmcxmnlpxvcwoxv.supabase.co', GEMINI_API_KEY: 'AIzaSyDoNotExposeMe1234567890' }
  );
  assert.equal(postUnsafe.status, 400);
  const postUnsafeJson = (await postUnsafe.json()) as { code?: string };
  assert.equal(postUnsafeJson.code, 'unsafe_prompt');
});

test('prepareTextForSpeech strips markdown symbols and raw URLs for natural playback', () => {
  const cleaned = prepareTextForSpeech('**Fractions** are fun! Check [KICD](https://kicd.ac.ke/guide) and https://example.com/a.');
  assert.equal(cleaned.includes('**'), false);
  assert.equal(cleaned.includes('https://'), false);
  assert.match(cleaned, /Fractions are fun!/);
  assert.match(cleaned, /the linked source/);
});
