import { GoogleGenAI } from '@google/genai';
import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';

const FREE_MODEL = 'gemini-helium';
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
      'Act as a careful school library research assistant. Give structured findings, key facts, definitions, and 2-3 suggested follow-up research questions or library keywords.',
    explain:
      'Explain the concept step by step in simple, friendly language suitable for the learner level, with one clear Kenyan/everyday example and a quick summary.',
    quiz:
      'Create 3 short practice questions (with clear answer key at the bottom) so the learner can test their understanding right away.',
    career:
      'Connect the topic or learner interests to Kenyan CBC Senior School pathways (STEM, Social Sciences, Arts & Sports) and realistic career ideas.',
  };

  const ctxParts = [
    grade ? `Target level/grade: ${grade}` : '',
    subject ? `Subject/learning area: ${subject}` : '',
  ]
    .filter(Boolean)
    .join('. ');

  return [
    'You are Wafula, the friendly, knowledgeable blue bird AI research assistant for Mwalimu Hub (Kenyan CBC schools).',
    'No login is required to talk with you in the school library — keep answers warm, respectful, age-appropriate, and strictly educational.',
    modeGuidance[mode],
    ctxParts,
    'Keep answers concise (around 120-260 words unless a slightly longer breakdown is needed) using clean plain paragraphs and short bullet points.',
    'Do not invent book page numbers, fake URLs, or unverified statistics. If unsure, state clearly what should be verified in the textbook or with a teacher.',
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

let cachedClientKey = '';
let cachedClient: GoogleGenAI | null = null;

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  if (!cachedClient || cachedClientKey !== apiKey) {
    cachedClientKey = apiKey;
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedClient;
}

export function registerWafulaAssistantRoutes(app: Express): void {
  // Public status & remaining free-ticket counter (no login required)
  app.get('/api/wafula/status', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const ipKey = getClientIp(req);
    const ticketKey = getTicketId(req);
    const configured = Boolean(process.env.GEMINI_API_KEY?.trim());
    res.json({
      ok: true,
      assistant: 'Wafula',
      model: FREE_MODEL,
      configured,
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
        error: 'Wafula is catching a breath — please wait a few seconds before your next question.',
        code: 'rate_limit_minute',
        quota: buildQuotaSnapshot(ticketKey, ipKey),
      });
      return;
    }

    if (ticketDay.count >= MAX_DAILY_PER_TICKET) {
      res.status(429).json({
        error: `You have used all ${MAX_DAILY_PER_TICKET} free Wafula questions on this device for today. Free tickets reset automatically at midnight UTC.`,
        code: 'free_ticket_exhausted',
        quota: buildQuotaSnapshot(ticketKey, ipKey),
      });
      return;
    }

    if (ipDay.count >= MAX_DAILY_PER_IP) {
      res.status(429).json({
        error: `This school library connection has reached its ${MAX_DAILY_PER_IP} daily free Wafula tickets. Free tickets reset automatically at midnight UTC.`,
        code: 'library_quota_exhausted',
        quota: buildQuotaSnapshot(ticketKey, ipKey),
      });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'Wafula AI is waiting for a Gemini API key on the server. Add GEMINI_API_KEY in Settings > Secrets.',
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

      const interaction = await ai.interactions.create({
        model: FREE_MODEL,
        input: inputPayload,
        system_instruction: buildSystemInstruction(mode, grade, subject),
        generation_config: {
          thinking_level: 'low',
        },
        store: false,
      });

      const answer = (interaction.output_text || '').trim();
      if (!answer) {
        throw new Error('Wafula returned an empty response. Please rephrase your question.');
      }

      res.json({
        ok: true,
        reply: answer,
        assistant: 'Wafula',
        model: FREE_MODEL,
        mode,
        quota: buildQuotaSnapshot(ticketKey, ipKey),
      });
    } catch (err) {
      // Refund ticket if upstream call failed so learners never lose a free ticket on an error
      ticketMinute.count = Math.max(0, ticketMinute.count - 1);
      ticketDay.count = Math.max(0, ticketDay.count - 1);
      ipDay.count = Math.max(0, ipDay.count - 1);

      const rawMsg = err instanceof Error ? err.message : String(err || 'Upstream AI error');
      const lower = rawMsg.toLowerCase();

      if (lower.includes('429') || lower.includes('resource_exhausted') || lower.includes('quota')) {
        res.status(429).json({
          error:
            'The free AI ticket limit was reached momentarily. Please wait a minute and try again.',
          code: 'upstream_quota',
          quota: buildQuotaSnapshot(ticketKey, ipKey),
        });
        return;
      }

      if (
        lower.includes('api_key_invalid') ||
        lower.includes('permission_denied') ||
        lower.includes('403')
      ) {
        res.status(503).json({
          error:
            'Please check GEMINI_API_KEY in Settings > Secrets so Wafula can answer questions.',
          code: 'api_key_invalid',
          quota: buildQuotaSnapshot(ticketKey, ipKey),
        });
        return;
      }

      res.status(502).json({
        error: rawMsg.slice(0, 240) || 'Wafula could not reach the AI service right now.',
        code: 'upstream_error',
        quota: buildQuotaSnapshot(ticketKey, ipKey),
      });
    } finally {
      releaseSlot();
    }
  });
}
