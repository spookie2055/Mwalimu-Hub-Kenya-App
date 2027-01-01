// Supabase Edge Function: wafula-gemini
import { createClient } from 'npm:@supabase/supabase-js@2';
// Reads AI provider keys directly from Supabase Edge Function Secrets (Deno.env)
// so Wafula AI works even on static deployments (e.g., Cloudflare Pages).
//
// Deploy:
//   supabase functions deploy wafula-gemini
// Required secrets (set in Supabase Dashboard -> Edge Functions -> Secrets):
//   At least one of: GEMINI_API_KEY, GROQ_API_KEY, OPENROUTER_API_KEY, OPENAI_API_KEY

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-wafula-ticket',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

const PLACEHOLDER_RE = /^(your[_-]|replace[_-]|placeholder|changeme|example|<.*>$)/i;

function readSecret(name: string): string {
  const raw = (Deno.env.get(name) ?? '').trim();
  if (!raw || raw.length < 10 || PLACEHOLDER_RE.test(raw)) return '';
  return raw;
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

async function callOpenAiCompatible(opts: {
  baseUrl: string;
  apiKey: string;
  model: string;
  systemInstruction: string;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  extraHeaders?: Record<string, string>;
}): Promise<string> {
  const res = await fetch(`${opts.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${opts.apiKey}`,
      ...(opts.extraHeaders ?? {}),
    },
    body: JSON.stringify({
      model: opts.model,
      max_tokens: 2000,
      messages: [{ role: 'system', content: opts.systemInstruction }, ...opts.messages],
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    choices?: Array<{ message?: { content?: string } }>;
    error?: { message?: string };
  };
  if (!res.ok) {
    throw new Error(`${res.status} ${data.error?.message || 'Upstream AI error'}`);
  }
  const text = (data.choices?.[0]?.message?.content ?? '').trim();
  if (!text) throw new Error('Empty AI response.');
  return text;
}

async function callGeminiRest(opts: {
  apiKey: string;
  model: string;
  systemInstruction: string;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
}): Promise<string> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    opts.model
  )}:generateContent`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': opts.apiKey,
    },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: opts.systemInstruction }] },
      contents: opts.messages.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      })),
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    error?: { message?: string };
  };
  if (!res.ok) {
    throw new Error(`${res.status} ${data.error?.message || 'Gemini request failed'}`);
  }
  const text = (data.candidates?.[0]?.content?.parts ?? [])
    .map((p) => p.text ?? '')
    .join('')
    .trim();
  if (!text) throw new Error('Empty Gemini response.');
  return text;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const providers = {
    gemini: Boolean(readSecret('GEMINI_API_KEY') || readSecret('GOOGLE_API_KEY')),
    groq: Boolean(readSecret('GROQ_API_KEY')),
    openrouter: Boolean(readSecret('OPENROUTER_API_KEY')),
    openai: Boolean(readSecret('OPENAI_API_KEY')),
  };

  if (req.method === 'GET') {
    return jsonResponse({
      ok: true,
      assistant: 'Wafula',
      configured: Object.values(providers).some(Boolean),
      providers,
    });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  // Only signed-in teachers and admins may spend the AI keys.
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userData } = await sb.auth.getUser(token);
  const uid = userData?.user?.id;
  if (!uid) return jsonResponse({ error: 'Please sign in.' }, 401);
  const { data: profile } = await sb.from('profiles').select('role').eq('id', uid).maybeSingle();
  if (profile?.role !== 'teacher' && profile?.role !== 'admin') {
    return jsonResponse({ error: 'Only teachers and administrators can generate notes.' }, 403);
  }

  // 30 requests per 10 minutes per user, shared with the Wafula chat function.
  const since = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const { count } = await sb.from('audit').select('id', { count: 'exact', head: true })
    .eq('actor', uid).eq('action', 'wafula_ask').gte('at', since);
  if ((count ?? 0) >= 30) return jsonResponse({ error: 'Too many requests. Please wait a few minutes.' }, 429);

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const question = typeof body.question === 'string' ? body.question.trim().slice(0, 1200) : '';
  if (!question) {
    return jsonResponse({ error: 'Please provide a question.' }, 400);
  }

  const rawHistory = Array.isArray(body.history) ? body.history : [];
  const messages: Array<{ role: 'user' | 'assistant'; content: string }> = [];
  for (const turn of rawHistory.slice(-6)) {
    if (!turn || typeof turn !== 'object') continue;
    const t = turn as Record<string, unknown>;
    const role = t.role === 'assistant' ? 'assistant' : 'user';
    const content = typeof t.content === 'string' ? t.content.trim().slice(0, 1500) : '';
    if (content) messages.push({ role, content });
  }
  messages.push({ role: 'user', content: question });
  await sb.from('audit').insert({ actor: uid, action: 'wafula_ask', level: 'info', src: 'wafula', detail: 'notes' });

  const systemInstruction =
    typeof body.systemInstruction === 'string' && body.systemInstruction.trim()
      ? body.systemInstruction.trim().slice(0, 2000)
      : 'You are Wafula, the friendly blue bird AI research assistant for Mwalimu Hub (Kenyan CBC schools). Keep answers concise, warm, and educational.';

  const errors: string[] = [];

  const geminiKey = readSecret('GEMINI_API_KEY') || readSecret('GOOGLE_API_KEY');
  if (geminiKey) {
    const models = [Deno.env.get('WAFULA_MODEL') || '', 'gemini-flash-latest', 'gemini-2.5-flash'].filter(Boolean);
    for (const model of models) {
      try {
        const reply = await callGeminiRest({ apiKey: geminiKey, model, systemInstruction, messages });
        return jsonResponse({ ok: true, reply, provider: 'gemini', model });
      } catch (err) {
        errors.push(`gemini ${model}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  const groqKey = readSecret('GROQ_API_KEY');
  if (groqKey) {
    try {
      const reply = await callOpenAiCompatible({
        baseUrl: 'https://api.groq.com/openai/v1',
        apiKey: groqKey,
        model: 'llama-3.3-70b-versatile',
        systemInstruction,
        messages,
      });
      return jsonResponse({ ok: true, reply, provider: 'groq', model: 'llama-3.3-70b-versatile' });
    } catch (err) {
      errors.push(`groq: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  const openRouterKey = readSecret('OPENROUTER_API_KEY');
  if (openRouterKey) {
    try {
      const reply = await callOpenAiCompatible({
        baseUrl: 'https://openrouter.ai/api/v1',
        apiKey: openRouterKey,
        model: 'google/gemini-2.0-flash-exp:free',
        systemInstruction,
        messages,
        extraHeaders: {
          'HTTP-Referer': 'https://mwalimuhub.app',
          'X-Title': 'Mwalimu Hub Wafula AI',
        },
      });
      return jsonResponse({
        ok: true,
        reply,
        provider: 'openrouter',
        model: 'google/gemini-2.0-flash-exp:free',
      });
    } catch (err) {
      errors.push(`openrouter: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  const openAiKey = readSecret('OPENAI_API_KEY');
  if (openAiKey) {
    try {
      const reply = await callOpenAiCompatible({
        baseUrl: 'https://api.openai.com/v1',
        apiKey: openAiKey,
        model: 'gpt-4o-mini',
        systemInstruction,
        messages,
      });
      return jsonResponse({ ok: true, reply, provider: 'openai', model: 'gpt-4o-mini' });
    } catch (err) {
      errors.push(`openai: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  if (errors.length === 0) {
    return jsonResponse(
      {
        error:
          'No AI secret found in Supabase Edge Functions. Add GEMINI_API_KEY, GROQ_API_KEY, OPENROUTER_API_KEY, or OPENAI_API_KEY.',
        code: 'ai_not_configured',
      },
      503
    );
  }

  console.log('ai_failed', errors.join(' | '));
  return jsonResponse({ error: 'All configured AI providers failed.', code: 'upstream_error' }, 502);
});
