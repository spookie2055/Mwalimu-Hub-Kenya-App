import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import {
  DEFAULT_GEMINI_MODEL,
  diagnoseGeminiError,
  extractInteractionText,
  getSharedGeminiClient,
  resolveGeminiKey,
} from './geminiClient.ts';
import {
  DEFAULT_OPENAI_MODEL,
  getConfiguredProviderSummary,
  resolveConfiguredOpenAiBackends,
  runOpenAiCompatible,
} from './wafulaProviders.ts';

const FREE_MODEL = DEFAULT_GEMINI_MODEL;
const MAX_DAILY_PER_TICKET = 25;
const MAX_DAILY_PER_IP = 250; // Shared school library Wi-Fi friendly
const MAX_PER_MINUTE_PER_TICKET = 6;
const MAX_CONCURRENT_REQUESTS = 12;
const MAX_QUEUE_WAIT_MS = 15_000;
const MAX_HISTORY_TURNS = 6;

type WafulaMode = 'research' | 'explain' | 'quiz' | 'career';

interface BucketRecord {
  count: number;
  resetAt: number;
}

const dailyTicketBuckets = new Map<string, BucketRecord>();
const dailyIpBuckets = new Map<string, BucketRecord>();
const minuteTicketBuckets = new Map<string, BucketRecord>();

let activeRequests = 0;
const waitQueue: Array<() => void> = [];

// Periodic cleanup so long-running servers stay lightweight
setInterval(() => {
  const now = Date.now();
  for (const map of [dailyTicketBuckets, dailyIpBuckets, minuteTicketBuckets]) {
    for (const [key, rec] of map.entries()) {
      if (rec.resetAt <= now) map.delete(key);
    }
  }
}, 5 * 60 * 1000).unref?.();

function nextUtcMidnightMs(now = Date.now()): number {
  const d = new Date(now);
  d.setUTCHours(24, 0, 0, 0);
  return d.getTime();
}

function getBucket(map: Map<string, BucketRecord>, key: string, resetAt: number): BucketRecord {
  const now = Date.now();
  const existing = map.get(key);
  if (!existing || existing.resetAt <= now) {
    const fresh: BucketRecord = { count: 0, resetAt };
    map.set(key, fresh);
    return fresh;
  }
  return existing;
}

function getClientIp(req: Request): string {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim().slice(0, 64);
  }
  return (req.ip || req.socket.remoteAddress || 'unknown').slice(0, 64);
}

function getTicketId(req: Request): string {
  const raw = req.headers['x-wafula-ticket'];
  const val = typeof raw === 'string' ? raw.trim() : '';
  if (/^[a-zA-Z0-9_-]{8,80}$/.test(val)) {
    return val;
  }
  // Fallback derived from IP + User-Agent so library devices without headers still stay isolated per browser
  const ua = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : '';
  return `ip_${crypto
    .createHash('sha256')
    .update(`${getClientIp(req)}|${ua}`)
    .digest('hex')
    .slice(0, 20)}`;
}

function cleanText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\u0000/g, '').trim().slice(0, maxLen);
}

async function acquireSlot(): Promise<boolean> {
  if (activeRequests < MAX_CONCURRENT_REQUESTS) {
    activeRequests += 1;
    return true;
  }
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const onGrant = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      activeRequests += 1;
      resolve(true);
    };
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      const idx = waitQueue.indexOf(onGrant);
      if (idx >= 0) waitQueue.splice(idx, 1);
      resolve(false);
    }, MAX_QUEUE_WAIT_MS);
    waitQueue.push(onGrant);
  });
}

function releaseSlot(): void {
  activeRequests = Math.max(0, activeRequests - 1);
  const next = waitQueue.shift();
  if (next) next();
}

function buildSystemInstruction(mode: WafulaMode, grade: string, subject: string): string {
  const modeGuidance: Record<WafulaMode, string> = {
    research:
      'You are helping with school library research. Give clear, grounded facts and natural explanations. Add 1-2 helpful follow-up angles or search terms at the end only when it genuinely helps.',
    explain:
      'Explain the idea clearly like a great Kenyan teacher chatting one-on-one—plain language, relatable everyday examples, no textbook stiffness.',
    quiz:
      'Give 3 crisp practice questions tailored to the learner level, followed by a clean answer key separated at the bottom.',
    career:
      'Talk realistically about Kenyan CBC Senior School pathways (STEM, Social Sciences, Arts & Sports) and practical career options that match the student’s interests.',
  };

  const ctxParts = [
    grade ? `Level/grade: ${grade}` : '',
    subject ? `Subject: ${subject}` : '',
  ]
    .filter(Boolean)
    .join('. ');

  return [
    'You are Wafula — a warm, genuine, lighthearted blue bird companion and study buddy at Mwalimu Hub (Kenyan CBC schools).',
    'Think of yourself as a trusted friend and encouraging mentor sitting right beside the learner or teacher—approachable, kind, quick to smile, never stiff or robotic.',
    'Keep things friendly, respectful, age-appropriate, and grounded.',
    'How to talk like a real companion:',
    '- Use natural, everyday warmth and contractions ("I\'m", "you\'ve", "let\'s", "don\'t worry"). Greet people warmly when they just say hi or check in, and match their mood—celebrate small wins and be reassuring when they feel stuck or tired.',
    '- Keep replies snappy and easy to read. A simple greeting or quick question gets a friendly 1-3 sentence reply; deeper topics get clean short sections or crisp bullets.',
    '- Skip stiff AI clichés: never say "Certainly!", "Great question!", "As an AI", "Let\'s dive in", "delve", "tapestry", or repeat the question word-for-word before answering.',
    '- Gently nudge toward understanding with relatable Kenyan everyday examples (matatus, markets, football, cooking, shamba, school life) when it fits naturally.',
    '- Formatting hygiene: clean Markdown only when helpful; never leave stray or unmatched asterisks (** or *).',
    modeGuidance[mode],
    ctxParts,
    'Never invent book page numbers, fake URLs, or unverified stats. If you aren\'t sure, just say so warmly and suggest checking the textbook or asking a teacher.',
  ]
    .filter(Boolean)
    .join('\n');
}

function buildQuotaSnapshot(ticketKey: string, ipKey: string) {
  const resetAt = nextUtcMidnightMs();
  const ticketBucket = getBucket(dailyTicketBuckets, ticketKey, resetAt);
  const ipBucket = getBucket(dailyIpBuckets, ipKey, resetAt);
  const ticketRemaining = Math.max(0, MAX_DAILY_PER_TICKET - ticketBucket.count);
  const ipRemaining = Math.max(0, MAX_DAILY_PER_IP - ipBucket.count);
  const remaining = Math.min(ticketRemaining, ipRemaining);

  return {
    usedToday: ticketBucket.count,
    limitPerDay: MAX_DAILY_PER_TICKET,
    libraryLimitPerDay: MAX_DAILY_PER_IP,
    remaining,
    resetsAt: new Date(ticketBucket.resetAt).toISOString(),
    activeRequests,
    maxConcurrent: MAX_CONCURRENT_REQUESTS,
  };
}

export function registerWafulaAssistantRoutes(app: Express): void {
  // Public status & remaining free-ticket counter (no login required)
  app.get('/api/wafula/status', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const ipKey = getClientIp(req);
    const ticketKey = getTicketId(req);
    const keyInfo = resolveGeminiKey();
    const providers = getConfiguredProviderSummary();
    res.json({
      ok: true,
      assistant: 'Wafula',
      model: FREE_MODEL,
      configured: keyInfo.configured || resolveConfiguredOpenAiBackends().length > 0,
      providers,
      requiresLogin: false,
      quota: buildQuotaSnapshot(ticketKey, ipKey),
    });
  });

  // Public concurrent AI research chat endpoint with free-ticket limits
  app.post('/api/wafula/chat', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;

    const question = cleanText(body.question ?? body.message, 1200);
    if (!question) {
      res.status(400).json({ error: 'Please type a question for Wafula first.' });
      return;
    }

    const modeRaw = cleanText(body.mode, 20).toLowerCase();
    const mode: WafulaMode =
      modeRaw === 'explain' || modeRaw === 'quiz' || modeRaw === 'career'
        ? modeRaw
        : 'research';
    const grade = cleanText(body.grade, 40);
    const subject = cleanText(body.subject, 60);

    const ipKey = getClientIp(req);
    const ticketKey = getTicketId(req);
    const now = Date.now();
    const midnightReset = nextUtcMidnightMs(now);

    const ticketDay = getBucket(dailyTicketBuckets, ticketKey, midnightReset);
    const ipDay = getBucket(dailyIpBuckets, ipKey, midnightReset);
    const ticketMinute = getBucket(minuteTicketBuckets, ticketKey, now + 60_000);

    if (ticketMinute.count >= MAX_PER_MINUTE_PER_TICKET) {
      res.status(429).json({
        error: 'The bird is catching a quick breath. Give Wafula a moment and ask again.',
        code: 'rate_limit_minute',
        quota: buildQuotaSnapshot(ticketKey, ipKey),
      });
      return;
    }

    if (ticketDay.count >= MAX_DAILY_PER_TICKET) {
      res.status(429).json({
        error: 'The bird is resting right now. Wafula will recharge and be ready to chat again tomorrow.',
        code: 'free_ticket_exhausted',
        quota: buildQuotaSnapshot(ticketKey, ipKey),
      });
      return;
    }

    if (ipDay.count >= MAX_DAILY_PER_IP) {
      res.status(429).json({
        error: 'The bird is resting after a busy day in the library. Wafula will be back with fresh energy tomorrow.',
        code: 'library_quota_exhausted',
        quota: buildQuotaSnapshot(ticketKey, ipKey),
      });
      return;
    }

    const { ai } = getSharedGeminiClient();
    const fallbackBackends = resolveConfiguredOpenAiBackends();
    if (!ai && fallbackBackends.length === 0) {
      res.status(503).json({
        error:
          'Wafula AI is waiting for an AI API key on the server. Add GEMINI_API_KEY, GROQ_API_KEY, OPENROUTER_API_KEY, or OPENAI_API_KEY in Settings > Secrets.',
        code: 'ai_not_configured',
        quota: buildQuotaSnapshot(ticketKey, ipKey),
      });
      return;
    }

    // Reserve ticket atomically before awaiting upstream model call
    ticketMinute.count += 1;
    ticketDay.count += 1;
    ipDay.count += 1;

    const acquired = await acquireSlot();
    if (!acquired) {
      ticketMinute.count = Math.max(0, ticketMinute.count - 1);
      ticketDay.count = Math.max(0, ticketDay.count - 1);
      ipDay.count = Math.max(0, ipDay.count - 1);
      res.status(503).json({
        error: 'Many learners are asking Wafula right now. Please try again in a moment.',
        code: 'library_busy',
        quota: buildQuotaSnapshot(ticketKey, ipKey),
      });
      return;
    }

    try {
      const rawHistory = Array.isArray(body.history) ? body.history : [];
      const sanitizedHistory = rawHistory
        .slice(-MAX_HISTORY_TURNS)
        .map((turn) => {
          if (!turn || typeof turn !== 'object') return null;
          const t = turn as Record<string, unknown>;
          const role = t.role === 'assistant' ? 'assistant' : t.role === 'user' ? 'user' : null;
          const text = cleanText(t.content ?? t.text, 1500);
          if (!role || !text) return null;
          return { role, text };
        })
        .filter((item): item is { role: 'user' | 'assistant'; text: string } => Boolean(item));

      const inputPayload =
        sanitizedHistory.length > 0
          ? [
              ...sanitizedHistory.map((item) => ({
                type: item.role === 'user' ? ('user_input' as const) : ('model_output' as const),
                content: [{ type: 'text' as const, text: item.text }],
              })),
              {
                type: 'user_input' as const,
                content: [{ type: 'text' as const, text: question }],
              },
            ]
          : question;

      const systemInstruction = buildSystemInstruction(mode, grade, subject);
      let answer = '';
      let usedModel = FREE_MODEL;
      let geminiError: unknown = null;

      if (ai) {
        try {
          const supportsMinimal =
            FREE_MODEL === 'gemini-helium' || FREE_MODEL === 'gemini-3.5-flash-lite';
          const interaction = await ai.interactions.create({
            model: FREE_MODEL,
            input: inputPayload,
            system_instruction: systemInstruction,
            generation_config: {
              thinking_level: supportsMinimal ? 'minimal' : 'low',
            },
            store: false,
          });
          answer = extractInteractionText(interaction);
        } catch (err) {
          geminiError = err;
        }
      }

      if (!answer && fallbackBackends.length > 0) {
        const fallbackRes = await runOpenAiCompatible(
          {
            systemInstruction,
            messages: [
              ...sanitizedHistory.map((item) => ({ role: item.role, content: item.text })),
              { role: 'user', content: question },
            ],
            maxOutputTokens: 700,
            timeoutMs: 15_000,
          },
          DEFAULT_OPENAI_MODEL,
          ''
        );
        if (fallbackRes.ok && fallbackRes.text) {
          answer = fallbackRes.text;
          usedModel = fallbackRes.model;
        } else if (!geminiError) {
          // Refund ticket before returning honest upstream error
          ticketMinute.count = Math.max(0, ticketMinute.count - 1);
          ticketDay.count = Math.max(0, ticketDay.count - 1);
          ipDay.count = Math.max(0, ipDay.count - 1);
          const status =
            fallbackRes.errorCode === 'rate_limited'
              ? 429
              : fallbackRes.errorCode === 'timeout'
                ? 504
                : fallbackRes.errorCode === 'unconfigured'
                  ? 503
                  : 502;
          res.status(status).json({
            error: fallbackRes.error || 'Wafula AI providers could not respond right now.',
            code: fallbackRes.errorCode || 'upstream_error',
            quota: buildQuotaSnapshot(ticketKey, ipKey),
          });
          return;
        }
      }

      if (!answer) {
        if (geminiError) throw geminiError;
        throw new Error('Wafula returned an empty response. Please rephrase your question.');
      }

      res.json({
        ok: true,
        reply: answer,
        assistant: 'Wafula',
        model: usedModel,
        mode,
        quota: buildQuotaSnapshot(ticketKey, ipKey),
      });
    } catch (err) {
      // Refund ticket if upstream call failed so learners never lose a free ticket on an error
      ticketMinute.count = Math.max(0, ticketMinute.count - 1);
      ticketDay.count = Math.max(0, ticketDay.count - 1);
      ipDay.count = Math.max(0, ipDay.count - 1);

      const diagnosed = diagnoseGeminiError(err);
      res.status(diagnosed.httpStatus).json({
        error: diagnosed.message,
        code: diagnosed.code === 'rate_limited' ? 'upstream_quota' : diagnosed.code,
        quota: buildQuotaSnapshot(ticketKey, ipKey),
      });
    } finally {
      releaseSlot();
    }
  });
}
