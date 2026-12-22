import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '..', '.data');
const METRICS_FILE = path.join(DATA_DIR, 'wafula_ai_metrics.json');
const MAX_STORED_EVENTS = 2500;

export type WafulaMetricProviderKey = 'openai' | 'gemini' | 'groq';
export type WafulaTaskType =
  | 'conversation'
  | 'simple'
  | 'reasoning'
  | 'tutoring'
  | 'multimodal'
  | 'schemes_lessons'
  | 'research'
  | 'career';

export interface WafulaAiUsageMetric {
  id: string;
  providerKey: WafulaMetricProviderKey;
  model: string;
  taskType: WafulaTaskType;
  featureName: string;
  userCategory: 'student' | 'teacher' | 'admin' | 'guest';
  success: boolean;
  errorCode: string;
  tokensIn: number;
  tokensOut: number;
  estimatedCostUsd: number;
  latencyMs: number;
  usedFallback: boolean;
  switchedFromProvider: string;
  createdAt: string;
}

/**
 * Rough, configurable published-rate USD cost estimates per 1M tokens.
 * Used strictly for internal Hart Technologies aggregated budgeting.
 */
const MODEL_COST_PER_1M_USD: Array<{ match: RegExp; inputUsd: number; outputUsd: number }> = [
  { match: /gpt-4o-mini/i, inputUsd: 0.15, outputUsd: 0.6 },
  { match: /gpt-4\.1-mini/i, inputUsd: 0.4, outputUsd: 1.6 },
  { match: /gpt-4\.1/i, inputUsd: 2.0, outputUsd: 8.0 },
  { match: /gpt-4o/i, inputUsd: 2.5, outputUsd: 10.0 },
  { match: /gemini/i, inputUsd: 0.1, outputUsd: 0.4 },
  { match: /llama-3\.3-70b/i, inputUsd: 0.59, outputUsd: 0.79 },
  { match: /llama-3\.1-8b/i, inputUsd: 0.05, outputUsd: 0.08 },
  { match: /qwen/i, inputUsd: 0.29, outputUsd: 0.39 },
];

export function estimateAiCostUsd(model: string, tokensIn: number, tokensOut: number): number {
  const pricing = MODEL_COST_PER_1M_USD.find((p) => p.match.test(model)) ?? {
    inputUsd: 0.25,
    outputUsd: 1.0,
  };
  const inCost = (Math.max(0, tokensIn) / 1_000_000) * pricing.inputUsd;
  const outCost = (Math.max(0, tokensOut) / 1_000_000) * pricing.outputUsd;
  return Number((inCost + outCost).toFixed(6));
}

function loadMetrics(): WafulaAiUsageMetric[] {
  try {
    if (fs.existsSync(METRICS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(METRICS_FILE, 'utf8'));
      return Array.isArray(parsed) ? (parsed as WafulaAiUsageMetric[]) : [];
    }
  } catch {
    // Ignore corrupt cache and start clean
  }
  return [];
}

function saveMetrics(items: WafulaAiUsageMetric[]): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const trimmed = items.slice(-MAX_STORED_EVENTS);
    const tmp = `${METRICS_FILE}.${Date.now()}.${crypto.randomBytes(2).toString('hex')}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(trimmed), 'utf8');
    fs.renameSync(tmp, METRICS_FILE);
  } catch {
    // Never break chat flows over telemetry disk write failures
  }
}

/**
 * Records strictly aggregated usage metadata — NEVER stores user messages,
 * learner prompts, or private conversation transcripts.
 */
export function recordAiUsageMetric(input: {
  providerKey: WafulaMetricProviderKey;
  model: string;
  taskType: WafulaTaskType;
  featureName: string;
  userCategory: 'student' | 'teacher' | 'admin' | 'guest';
  success: boolean;
  errorCode?: string;
  tokensIn: number;
  tokensOut: number;
  latencyMs: number;
  usedFallback?: boolean;
  switchedFromProvider?: string;
}): WafulaAiUsageMetric {
  const entry: WafulaAiUsageMetric = {
    id: `m_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
    providerKey: input.providerKey,
    model: input.model.slice(0, 80),
    taskType: input.taskType,
    featureName: input.featureName.slice(0, 60),
    userCategory: input.userCategory,
    success: input.success,
    errorCode: (input.errorCode || '').slice(0, 40),
    tokensIn: Math.max(0, Math.round(input.tokensIn)),
    tokensOut: Math.max(0, Math.round(input.tokensOut)),
    estimatedCostUsd: input.success
      ? estimateAiCostUsd(input.model, input.tokensIn, input.tokensOut)
      : 0,
    latencyMs: Math.max(0, Math.round(input.latencyMs)),
    usedFallback: Boolean(input.usedFallback),
    switchedFromProvider: (input.switchedFromProvider || '').slice(0, 40),
    createdAt: new Date().toISOString(),
  };
  const all = loadMetrics();
  all.push(entry);
  saveMetrics(all);
  return entry;
}

export function buildAggregatedAiAnalytics(days = 30) {
  const cutoff = Date.now() - Math.max(1, Math.min(365, days)) * 86_400_000;
  const rows = loadMetrics().filter((r) => Date.parse(r.createdAt) >= cutoff);

  const byProvider: Record<string, { requests: number; success: number; failed: number; tokensIn: number; tokensOut: number; costUsd: number; avgLatencyMs: number }> = {};
  const byModel: Record<string, { requests: number; success: number; tokensIn: number; tokensOut: number; costUsd: number }> = {};
  const byFeature: Record<string, { requests: number; success: number; costUsd: number }> = {};
  const byUserCategory: Record<string, { requests: number; tokensIn: number; tokensOut: number }> = {};

  let totalSuccess = 0;
  let totalFailed = 0;
  let totalTokensIn = 0;
  let totalTokensOut = 0;
  let totalCostUsd = 0;
  let totalLatencyMs = 0;
  let fallbackSwitches = 0;

  for (const r of rows) {
    if (r.success) totalSuccess += 1;
    else totalFailed += 1;
    totalTokensIn += r.tokensIn;
    totalTokensOut += r.tokensOut;
    totalCostUsd += r.estimatedCostUsd;
    totalLatencyMs += r.latencyMs;
    if (r.usedFallback) fallbackSwitches += 1;

    const p = (byProvider[r.providerKey] ??= { requests: 0, success: 0, failed: 0, tokensIn: 0, tokensOut: 0, costUsd: 0, avgLatencyMs: 0 });
    p.requests += 1;
    if (r.success) p.success += 1;
    else p.failed += 1;
    p.tokensIn += r.tokensIn;
    p.tokensOut += r.tokensOut;
    p.costUsd = Number((p.costUsd + r.estimatedCostUsd).toFixed(6));
    p.avgLatencyMs += r.latencyMs;

    const m = (byModel[r.model] ??= { requests: 0, success: 0, tokensIn: 0, tokensOut: 0, costUsd: 0 });
    m.requests += 1;
    if (r.success) m.success += 1;
    m.tokensIn += r.tokensIn;
    m.tokensOut += r.tokensOut;
    m.costUsd = Number((m.costUsd + r.estimatedCostUsd).toFixed(6));

    const f = (byFeature[r.featureName] ??= { requests: 0, success: 0, costUsd: 0 });
    f.requests += 1;
    if (r.success) f.success += 1;
    f.costUsd = Number((f.costUsd + r.estimatedCostUsd).toFixed(6));

    const u = (byUserCategory[r.userCategory] ??= { requests: 0, tokensIn: 0, tokensOut: 0 });
    u.requests += 1;
    u.tokensIn += r.tokensIn;
    u.tokensOut += r.tokensOut;
  }

  for (const p of Object.values(byProvider)) {
    p.avgLatencyMs = p.requests > 0 ? Math.round(p.avgLatencyMs / p.requests) : 0;
  }

  return {
    windowDays: days,
    totals: {
      requests: rows.length,
      success: totalSuccess,
      failed: totalFailed,
      tokensIn: totalTokensIn,
      tokensOut: totalTokensOut,
      estimatedCostUsd: Number(totalCostUsd.toFixed(6)),
      avgLatencyMs: rows.length > 0 ? Math.round(totalLatencyMs / rows.length) : 0,
      fallbackSwitches,
    },
    byProvider,
    byModel,
    byFeature,
    byUserCategory,
  };
}
