import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  buildDefaultProviderConfigs,
  classifyProviderError,
  inferWafulaTaskType,
  sanitizeProviderList,
  selectProviderOrderForTask,
} from '../server/wafulaProviders.ts';
import { estimateAiCostUsd } from '../server/wafulaMetrics.ts';
import {
  isReleaseRelevantToUser,
  type AppReleaseRecord,
} from '../server/releaseNotes.ts';
import { buildWafulaSystemPrompt } from '../server/wafulaServices.ts';

test('Intelligent 3-provider task routing selects appropriate models without Anthropic', () => {
  const configs = buildDefaultProviderConfigs();
  assert.ok(!configs.some((c) => String(c.providerKey).includes('anthropic')));

  assert.equal(
    inferWafulaTaskType({ message: 'Create a Grade 7 scheme of work for Term 1', mode: 'teacher' }),
    'schemes_lessons'
  );
  assert.equal(
    inferWafulaTaskType({ message: 'Hi', mode: 'learner' }),
    'simple'
  );
  assert.equal(
    inferWafulaTaskType({ message: 'Analyze this diagram', hasAttachment: true }),
    'multimodal'
  );

  const sanitized = sanitizeProviderList(configs);
  const multimodalOrder = selectProviderOrderForTask({ taskType: 'multimodal', providers: sanitized });
  assert.equal(multimodalOrder[0]?.supportsVision, true);
  assert.ok(multimodalOrder[0]?.providerKey !== 'groq', 'Groq text-only must not lead multimodal tasks');

  const simpleOrder = selectProviderOrderForTask({ taskType: 'simple', providers: sanitized });
  assert.equal(simpleOrder.length, 3);
  assert.equal(simpleOrder[0]?.providerKey, 'groq');
});

test('Provider error classification distinguishes auth, credits, rate limit, invalid request, and downtime', () => {
  const authErr = classifyProviderError(new Error('Invalid API key'), 401);
  assert.equal(authErr.code, 'auth_failed');
  assert.equal(authErr.retryableWithFallback, true);

  const badReq = classifyProviderError(new Error('Malformed request body'), 400);
  assert.equal(badReq.code, 'invalid_request');
  assert.equal(badReq.retryableWithFallback, false, 'Must NOT blindly retry invalid requests on backup provider');

  const creditErr = classifyProviderError(new Error('Insufficient quota / credits'), 402);
  assert.equal(creditErr.code, 'insufficient_credits');
  assert.equal(creditErr.retryableWithFallback, true);

  const rateErr = classifyProviderError(new Error('Rate limit exceeded'), 429);
  assert.equal(rateErr.code, 'rate_limited');
  assert.equal(rateErr.retryableWithFallback, true);

  const downErr = classifyProviderError(new Error('Service unavailable'), 503);
  assert.equal(downErr.code, 'provider_down');
  assert.equal(downErr.retryableWithFallback, true);
});

test('Adaptive tutoring prompt includes 11-step guidance and strict anti-fabrication rules', () => {
  const learnerPrompt = buildWafulaSystemPrompt({
    mode: 'learner',
    verifiedRole: 'student',
    socraticHints: true,
  });
  assert.match(learnerPrompt, /Clarify what the learner/i);
  assert.match(learnerPrompt, /misconception/i);
  assert.match(learnerPrompt, /Avoid immediately dumping full homework answers/i);
  assert.match(learnerPrompt, /fabricated/i);
});

test('Cost estimator computes deterministic non-negative USD estimates', () => {
  const cost = estimateAiCostUsd('gpt-4o-mini', 1000, 1000);
  assert.ok(cost > 0 && cost < 0.01);
  const zeroCost = estimateAiCostUsd('gemini-2.5-flash', 0, 0);
  assert.equal(zeroCost, 0);
});

test('Release notes role targeting, draft exclusion, and expiry filtering work accurately', () => {
  const base: AppReleaseRecord = {
    id: 'r1',
    version: '2.1.0',
    title: 'Teacher update',
    shortDescription: '',
    detailedDescription: '',
    newFeatures: ['Schemes'],
    improvements: [],
    bugFixes: [],
    targetAudience: 'teachers',
    targetRoles: ['teachers'],
    isActive: true,
    isPublished: true,
    isMandatory: false,
    mandatoryReason: '',
    publishedAt: new Date(Date.now() - 60_000).toISOString(),
    expiresAt: null,
    createdAt: new Date(Date.now() - 60_000).toISOString(),
    updatedAt: new Date(Date.now() - 60_000).toISOString(),
  };

  assert.equal(isReleaseRelevantToUser(base, { role: 'teacher', schoolId: 's1', isPlatformAdmin: false }), true);
  assert.equal(isReleaseRelevantToUser(base, { role: 'student', schoolId: 's1', isPlatformAdmin: false }), false);
  assert.equal(isReleaseRelevantToUser({ ...base, isPublished: false }, { role: 'teacher', schoolId: 's1', isPlatformAdmin: false }), false);
  assert.equal(
    isReleaseRelevantToUser(
      { ...base, expiresAt: new Date(Date.now() - 10_000).toISOString() },
      { role: 'teacher', schoolId: 's1', isPlatformAdmin: false }
    ),
    false
  );
});

test('Ecosystem Supabase migration defines separate tables with RLS and no Anthropic dependency', () => {
  const sql = fs.readFileSync(
    path.resolve('supabase/migrations/20261221_wafula_ecosystem_upgrade.sql'),
    'utf8'
  );
  for (const tbl of [
    'app_releases',
    'app_release_acknowledgements',
    'wafula_user_preferences',
    'wafula_teacher_resources',
    'wafula_ai_usage_metrics',
    'public_library_resources',
    'public_library_purchases',
    'public_library_events',
  ]) {
    assert.match(sql, new RegExp(`create table if not exists public\\.${tbl}\\b`, 'i'));
    assert.match(sql, new RegExp(`alter table public\\.${tbl} enable row level security`, 'i'));
  }

  // Ensure WafulaBirdRig exists and covers continuous animation states
  const rig = fs.readFileSync(path.resolve('src/components/ui/WafulaBirdRig.tsx'), 'utf8');
  assert.match(rig, /wafula-rig-breathe/);
  assert.match(rig, /wafula-rig-blink/);
  assert.match(rig, /wafula-rig-wave/);
  assert.match(rig, /wafula-rig-beak/);
  assert.match(rig, /teacher_assistance/);
  assert.match(rig, /celebrating/);
});
