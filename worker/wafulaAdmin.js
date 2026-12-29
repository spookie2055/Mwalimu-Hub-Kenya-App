import { getSearchHealthSnapshot, testTavilyConnection } from './wafulaSearch.js';

const SUPABASE_DEFAULT_URL = 'https://ljibrxmcxmnlpxvcwoxv.supabase.co';
const PROVIDER_KEYS = new Set(['gemini', 'openai', 'groq']);
const FEATURE_DEFAULTS = {
  enabled: true,
  learnerModeEnabled: true,
  teacherModeEnabled: true,
  researchModeEnabled: true,
  voiceEnabled: false,
  documentUploadEnabled: true,
  careerExplorerEnabled: true,
  libraryNoLoginEnabled: true,
};
const DEFAULT_SAFEGUARDING_POLICY = {
  enabled: true,
  notificationsEnabled: false,
  designatedOfficerName: '',
  designatedOfficerContact: '',
  schoolCounsellorContact: '',
  emergencyNote:
    'If anyone is in immediate physical danger in Kenya, contact a trusted adult immediately or call emergency services (999 / 112) or Childline Kenya (116).',
};
const PROVIDER_DEFAULTS = [
  {
    provider_key: 'gemini',
    display_name: 'Google Gemini',
    default_model: 'gemini-helium',
    base_url: '',
    secret_env_name: 'GEMINI_API_KEY',
    is_enabled: true,
    is_active: true,
    is_fallback: true,
    supports_streaming: true,
    supports_vision: true,
    timeout_ms: 25000,
    max_output_tokens: 2048,
    priority: 1,
  },
  {
    provider_key: 'openai',
    display_name: 'OpenAI',
    default_model: 'gpt-4o-mini',
    base_url: 'https://api.openai.com/v1',
    secret_env_name: 'OPENAI_API_KEY',
    is_enabled: true,
    is_active: false,
    is_fallback: true,
    supports_streaming: true,
    supports_vision: true,
    timeout_ms: 30000,
    max_output_tokens: 2048,
    priority: 2,
  },
  {
    provider_key: 'groq',
    display_name: 'Groq',
    default_model: 'llama-3.3-70b-versatile',
    base_url: 'https://api.groq.com/openai/v1',
    secret_env_name: 'GROQ_API_KEY',
    is_enabled: true,
    is_active: false,
    is_fallback: true,
    supports_streaming: true,
    supports_vision: false,
    timeout_ms: 20000,
    max_output_tokens: 2048,
    priority: 3,
  },
];

function jsonResponse(payload, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

function cleanString(value, maxLength) {
  return typeof value === 'string'
    ? value.replace(/\u0000/g, '').trim().slice(0, maxLength)
    : '';
}

function sanitizeHttpUrl(raw, maxLength = 300) {
  const value = cleanString(raw, maxLength);
  if (!value) return { ok: true, url: null };
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { ok: false, error: 'Source URL must start with http:// or https://.' };
    }
    if (parsed.username || parsed.password) {
      return { ok: false, error: 'Source URL must not contain credentials.' };
    }
    return { ok: true, url: parsed.toString() };
  } catch {
    return { ok: false, error: 'Source URL must be a valid http:// or https:// URL.' };
  }
}

function isMissingTable(status, text) {
  const lower = String(text || '').toLowerCase();
  return (
    status === 404 ||
    lower.includes('42p01') ||
    lower.includes('pgrst205') ||
    lower.includes('could not find the table') ||
    lower.includes('does not exist')
  );
}

function migrationMessage(table) {
  return `Apply the Wafula Supabase migration before using this route (missing ${table}).`;
}

function safeEnvSecret(env, name) {
  const value = typeof env?.[name] === 'string' ? env[name].trim() : '';
  if (
    value.length < 10 ||
    /^(your[_-]|replace[_-]|placeholder|changeme|example|<.*>)/i.test(value)
  ) {
    return '';
  }
  return value;
}

function providerSecret(env, key) {
  if (key === 'gemini') return safeEnvSecret(env, 'GEMINI_API_KEY') || safeEnvSecret(env, 'GOOGLE_API_KEY');
  if (key === 'openai') return safeEnvSecret(env, 'OPENAI_API_KEY');
  if (key === 'groq') return safeEnvSecret(env, 'GROQ_API_KEY');
  return '';
}

function resolveSupabaseConfig(request, env) {
  const rawUrl = cleanString(env?.SUPABASE_URL || env?.VITE_SUPABASE_URL || SUPABASE_DEFAULT_URL, 500);
  const anonKey = cleanString(
    env?.SUPABASE_ANON_KEY ||
      env?.VITE_SUPABASE_ANON_KEY ||
      request.headers.get('x-supabase-apikey') ||
      '',
    512
  );
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== 'https:' || !anonKey) return null;
    return { url: url.origin, anonKey };
  } catch {
    return null;
  }
}

async function verifySession(request, env) {
  const config = resolveSupabaseConfig(request, env);
  if (!config) {
    return { ok: false, response: jsonResponse({ error: 'Supabase URL or anon key is not configured.' }, 503) };
  }
  const authorization = request.headers.get('Authorization') || '';
  const bearer = authorization.match(/^Bearer\s+(.+)$/i)?.[1]?.trim() || '';
  if (!bearer) {
    return { ok: false, response: jsonResponse({ error: 'Sign in required.' }, 401) };
  }

  try {
    const authRes = await fetch(`${config.url}/auth/v1/user`, {
      headers: { apikey: config.anonKey, Authorization: `Bearer ${bearer}` },
      signal: AbortSignal.timeout(8000),
    });
    if (!authRes.ok) {
      return { ok: false, response: jsonResponse({ error: 'Session expired. Please sign in again.' }, 401) };
    }
    const authUser = await authRes.json();
    if (typeof authUser?.id !== 'string' || !authUser.id) {
      return { ok: false, response: jsonResponse({ error: 'Invalid user session.' }, 401) };
    }

    const profileRes = await fetch(
      `${config.url}/rest/v1/profiles?id=eq.${encodeURIComponent(authUser.id)}&select=id,role,school_id,name,username,trole&limit=1`,
      {
        headers: { apikey: config.anonKey, Authorization: `Bearer ${bearer}` },
        signal: AbortSignal.timeout(8000),
      }
    );
    if (!profileRes.ok) {
      return { ok: false, response: jsonResponse({ error: 'Could not verify profile permissions.' }, 403) };
    }
    const profiles = await profileRes.json();
    const profile = Array.isArray(profiles) ? profiles[0] : null;
    if (
      !profile ||
      !['admin', 'teacher', 'student'].includes(profile.role)
    ) {
      return { ok: false, response: jsonResponse({ error: 'Account profile not found.' }, 403) };
    }

    const schoolId = profile.school_id == null ? '' : String(profile.school_id).trim();
    const trole = String(profile.trole || '').toLowerCase();
    return {
      ok: true,
      config,
      user: {
        id: authUser.id,
        role: profile.role,
        schoolId,
        isPlatformAdmin: !schoolId,
        isSafeguardingOfficer:
          profile.role === 'admin' ||
          trole.includes('guidance') ||
          trole.includes('counsel') ||
          trole.includes('safeguard') ||
          trole.includes('head'),
        token: bearer,
      },
    };
  } catch {
    return { ok: false, response: jsonResponse({ error: 'Could not verify session with Supabase Auth.' }, 503) };
  }
}

async function supabaseRequest(auth, path, options = {}) {
  const headers = {
    apikey: auth.config.anonKey,
    Authorization: `Bearer ${auth.user.token}`,
    Accept: 'application/json',
    ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(options.headers || {}),
  };
  try {
    const response = await fetch(`${auth.config.url}/rest/v1/${path}`, {
      method: options.method || 'GET',
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: AbortSignal.timeout(10000),
    });
    const text = await response.text();
    let data;
    if (text.trim()) {
      try {
        data = JSON.parse(text);
      } catch {
        data = undefined;
      }
    }
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        missing: isMissingTable(response.status, text),
        error: text.slice(0, 240) || `Supabase returned HTTP ${response.status}.`,
      };
    }
    return { ok: true, status: response.status, data };
  } catch (error) {
    return {
      ok: false,
      status: 503,
      missing: false,
      error: error instanceof Error ? error.message : 'Supabase request failed.',
    };
  }
}

function providerFromRow(row, env) {
  const key = String(row.provider_key || '');
  const secretName =
    key === 'gemini' ? 'GEMINI_API_KEY' : key === 'openai' ? 'OPENAI_API_KEY' : 'GROQ_API_KEY';
  return {
    providerKey: key,
    displayName: String(row.display_name || ''),
    defaultModel: String(row.default_model || ''),
    baseUrl: String(row.base_url || ''),
    secretEnvName: secretName,
    isEnabled: Boolean(row.is_enabled),
    isActive: Boolean(row.is_active),
    isFallback: Boolean(row.is_fallback),
    supportsStreaming: Boolean(row.supports_streaming),
    supportsVision: Boolean(row.supports_vision),
    timeoutMs: Number(row.timeout_ms) || 25000,
    maxOutputTokens: Number(row.max_output_tokens) || 2048,
    priority: Number(row.priority) || 10,
    credentialsConfigured: Boolean(providerSecret(env, key)),
  };
}

async function readProviders(auth, env, corsHeaders = {}) {
  const result = await supabaseRequest(
    auth,
    'wafula_provider_config?select=provider_key,display_name,default_model,base_url,secret_env_name,is_enabled,is_active,is_fallback,supports_streaming,supports_vision,timeout_ms,max_output_tokens,priority&order=priority.asc'
  );
  if (!result.ok) {
    return {
      ok: false,
      response: jsonResponse(
        { error: result.missing ? migrationMessage('wafula_provider_config') : result.error },
        result.missing ? 503 : result.status,
        corsHeaders
      ),
    };
  }
  const rows = Array.isArray(result.data) ? result.data : [];
  const providers = rows.length > 0
    ? rows.map((row) => providerFromRow(row, env))
    : PROVIDER_DEFAULTS.map((row) => providerFromRow(row, env));
  return { ok: true, providers };
}

function defaultFeatures() {
  return { ...FEATURE_DEFAULTS };
}

function defaultSafeguardingPolicy() {
  return { ...DEFAULT_SAFEGUARDING_POLICY };
}

async function readSetting(auth, key, scopeId, fallback, corsHeaders = {}) {
  const query = `wafula_admin_settings?setting_key=eq.${encodeURIComponent(key)}&scope_id=eq.${encodeURIComponent(scopeId)}&select=setting_value&limit=1`;
  const result = await supabaseRequest(auth, query);
  if (!result.ok) {
    return {
      ok: false,
      response: jsonResponse(
        { error: result.missing ? migrationMessage('wafula_admin_settings') : result.error },
        result.missing ? 503 : result.status,
        corsHeaders
      ),
    };
  }
  const row = Array.isArray(result.data) ? result.data[0] : null;
  return { ok: true, value: row?.setting_value ? { ...fallback, ...row.setting_value } : { ...fallback } };
}

async function writeSetting(auth, key, scopeId, value, corsHeaders = {}) {
  const result = await supabaseRequest(
    auth,
    'wafula_admin_settings?on_conflict=setting_key,scope_id',
    {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
      body: {
        setting_key: key,
        scope_id: scopeId,
        setting_value: value,
        updated_by: auth.user.id,
      },
    }
  );
  if (!result.ok) {
    const status = result.status === 401 || result.status === 403 ? 403 : result.missing ? 503 : result.status;
    return {
      ok: false,
      response: jsonResponse(
        { error: result.missing ? migrationMessage('wafula_admin_settings') : status === 403 ? 'Insufficient permission to update this setting.' : result.error },
        status,
        corsHeaders
      ),
    };
  }
  return { ok: true };
}

function intRange(value, fallback, min, max) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(min, Math.min(max, Math.round(number))) : fallback;
}

async function readBody(request) {
  const text = await request.text();
  if (!text.trim()) return { ok: false, status: 400, error: 'Request body is required.' };
  if (text.length > 100000) return { ok: false, status: 413, error: 'Request body is too large.' };
  try {
    const value = JSON.parse(text);
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return { ok: false, status: 400, error: 'Expected a JSON object body.' };
    }
    return { ok: true, value };
  } catch {
    return { ok: false, status: 400, error: 'Invalid JSON request body.' };
  }
}

async function updateProvider(request, auth, env, corsHeaders) {
  if (!auth.user.isPlatformAdmin) {
    return jsonResponse({ error: 'Platform administrator access required to update providers.' }, 403, corsHeaders);
  }
  const parsed = await readBody(request);
  if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status, corsHeaders);
  const body = parsed.value;
  const providerKey = cleanString(body.providerKey, 30);
  if (!PROVIDER_KEYS.has(providerKey)) {
    return jsonResponse({ error: 'Invalid provider key.' }, 400, corsHeaders);
  }
  const current = await supabaseRequest(
    auth,
    `wafula_provider_config?provider_key=eq.${encodeURIComponent(providerKey)}&select=provider_key,display_name,default_model,base_url,secret_env_name,is_enabled,is_active,is_fallback,supports_streaming,supports_vision,timeout_ms,max_output_tokens,priority&limit=1`
  );
  if (!current.ok) {
    return jsonResponse(
      { error: current.missing ? migrationMessage('wafula_provider_config') : current.error },
      current.missing ? 503 : current.status,
      corsHeaders
    );
  }
  const row = Array.isArray(current.data) ? current.data[0] : null;
  if (!row) return jsonResponse({ error: 'Provider configuration not found. Apply the Wafula migration.' }, 404, corsHeaders);

  if (body.isActive === true) {
    const deactivate = await supabaseRequest(
      auth,
      `wafula_provider_config?provider_key=neq.${encodeURIComponent(providerKey)}`,
      {
        method: 'PATCH',
        body: { is_active: false, updated_by: auth.user.id },
      }
    );
    if (!deactivate.ok) {
      return jsonResponse({ error: deactivate.error }, deactivate.status, corsHeaders);
    }
  }

  const patch = { updated_by: auth.user.id };
  if (typeof body.defaultModel === 'string' && body.defaultModel.trim()) {
    patch.default_model = cleanString(body.defaultModel, 80);
  }
  if (typeof body.baseUrl === 'string') {
    const rawBase = cleanString(body.baseUrl, 200);
    if (!rawBase) {
      patch.base_url = '';
    } else {
      try {
        const parsedBase = new URL(rawBase);
        if (
          parsedBase.protocol !== 'https:' ||
          parsedBase.username ||
          parsedBase.password ||
          isPrivateOrLocalHostname(parsedBase.hostname)
        ) {
          return jsonResponse(
            { error: 'Provider base URL must be a public https:// URL without credentials.' },
            400,
            corsHeaders
          );
        }
        patch.base_url = parsedBase.toString().replace(/\/+$/, '');
      } catch {
        return jsonResponse({ error: 'Provider base URL must be a valid https:// URL.' }, 400, corsHeaders);
      }
    }
  }
  for (const [source, target] of [
    ['isEnabled', 'is_enabled'],
    ['isActive', 'is_active'],
    ['isFallback', 'is_fallback'],
  ]) {
    if (typeof body[source] === 'boolean') patch[target] = body[source];
  }
  if (typeof body.timeoutMs === 'number' && Number.isFinite(body.timeoutMs)) {
    patch.timeout_ms = intRange(body.timeoutMs, Number(row.timeout_ms) || 25000, 5000, 90000);
  }
  if (typeof body.maxOutputTokens === 'number' && Number.isFinite(body.maxOutputTokens)) {
    patch.max_output_tokens = intRange(body.maxOutputTokens, Number(row.max_output_tokens) || 2048, 128, 8192);
  }
  if (typeof body.priority === 'number' && Number.isFinite(body.priority)) {
    patch.priority = intRange(body.priority, Number(row.priority) || 1, 1, 10);
  }

  const saved = await supabaseRequest(
    auth,
    `wafula_provider_config?provider_key=eq.${encodeURIComponent(providerKey)}`,
    { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: patch }
  );
  if (!saved.ok) {
    const status = saved.status === 401 || saved.status === 403 ? 403 : saved.missing ? 503 : saved.status;
    return jsonResponse(
      { error: saved.missing ? migrationMessage('wafula_provider_config') : status === 403 ? 'Insufficient permission to update provider configuration.' : saved.error },
      status,
      corsHeaders
    );
  }
  const providers = await readProviders(auth, env, corsHeaders);
  if (!providers.ok) return providers.response;
  return jsonResponse({ ok: true, providers: providers.providers }, 200, corsHeaders);
}

function isPrivateOrLocalHostname(hostname) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === '::1' ||
    host === '::' ||
    host.startsWith('fc') ||
    host.startsWith('fd') ||
    host.startsWith('fe80:')
  ) {
    return true;
  }
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!ipv4) return false;
  const [a, b] = ipv4.slice(1).map(Number);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168)
  );
}

function providerTestUrl(provider, env) {
  if (provider.provider_key === 'gemini') return 'https://generativelanguage.googleapis.com/v1beta/interactions';
  const configuredBase =
    provider.provider_key === 'openai'
      ? cleanString(env.OPENAI_BASE_URL || provider.base_url || 'https://api.openai.com/v1', 500)
      : 'https://api.groq.com/openai/v1';
  const base = configuredBase.replace(/\/+$/, '');
  const endpoint = /\/chat\/completions$/i.test(base) ? base : `${base}/chat/completions`;
  try {
    const parsed = new URL(endpoint);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || isPrivateOrLocalHostname(parsed.hostname)) {
      return '';
    }
    return parsed.toString();
  } catch {
    return '';
  }
}

async function testProvider(request, auth, env, corsHeaders) {
  const parsed = await readBody(request);
  if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status, corsHeaders);
  const key = cleanString(parsed.value.providerKey, 30);
  if (!PROVIDER_KEYS.has(key)) return jsonResponse({ error: 'Invalid provider key.' }, 400, corsHeaders);
  const list = await readProviders(auth, env, corsHeaders);
  if (!list.ok) return list.response;
  const provider = list.providers.find((item) => item.providerKey === key);
  if (!provider) return jsonResponse({ error: 'Provider not found.' }, 404, corsHeaders);
  const secret = providerSecret(env, key);
  if (!secret) {
    return jsonResponse({
      ok: true,
      result: {
        providerKey: key,
        ok: false,
        configured: false,
        model: provider.defaultModel,
        latencyMs: 0,
        message: `Missing server secret ${provider.secretEnvName}. Configure it in Cloudflare Worker Secrets.`,
      },
    }, 200, corsHeaders);
  }

  const endpoint = providerTestUrl(
    { ...provider, provider_key: key, base_url: provider.baseUrl },
    env
  );
  if (!endpoint) {
    return jsonResponse({
      ok: true,
      result: {
        providerKey: key,
        ok: false,
        configured: true,
        model: provider.defaultModel,
        latencyMs: 0,
        message: 'Provider endpoint must be a public HTTPS URL.',
      },
    }, 200, corsHeaders);
  }

  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.min(provider.timeoutMs || 12000, 12000));
  try {
    const init =
      key === 'gemini'
        ? {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-goog-api-key': secret },
            body: JSON.stringify({
              model: provider.defaultModel,
              input: 'Reply with exactly: WAFULA_OK',
              store: false,
              generation_config: { thinking_level: 'minimal', max_output_tokens: 16 },
            }),
            signal: controller.signal,
          }
        : {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secret}` },
            body: JSON.stringify({
              model: provider.defaultModel,
              messages: [
                { role: 'system', content: 'Reply with exactly: WAFULA_OK' },
                { role: 'user', content: 'Connection health check.' },
              ],
              max_tokens: 16,
            }),
            signal: controller.signal,
          };
    const response = await fetch(endpoint, init);
    const latencyMs = Date.now() - startedAt;
    const message = response.ok
      ? `Connected to ${provider.displayName} (${provider.defaultModel}) in ${latencyMs}ms.`
      : `Provider returned HTTP ${response.status}. Check the configured key and model.`;
    return jsonResponse({
      ok: true,
      result: {
        providerKey: key,
        ok: response.ok,
        configured: true,
        model: provider.defaultModel,
        latencyMs,
        message,
      },
    }, 200, corsHeaders);
  } catch {
    return jsonResponse({
      ok: true,
      result: {
        providerKey: key,
        ok: false,
        configured: true,
        model: provider.defaultModel,
        latencyMs: Date.now() - startedAt,
        message: 'Could not reach the provider. Check the endpoint and try again.',
      },
    }, 200, corsHeaders);
  } finally {
    clearTimeout(timer);
  }
}

async function health(auth, env, corsHeaders) {
  const [providerRes, featureRes] = await Promise.all([
    supabaseRequest(
      auth,
      'wafula_provider_config?select=provider_key&limit=1'
    ),
    readSetting(auth, 'features', auth.user.schoolId, FEATURE_DEFAULTS, corsHeaders),
  ]);
  const sttProvider = cleanString(env.WAFULA_STT_PROVIDER || 'browser', 40).toLowerCase();
  const ttsProvider = cleanString(env.WAFULA_TTS_PROVIDER || 'browser', 40).toLowerCase();
  const voiceId = cleanString(env.WAFULA_VOICE_ID || '', 120);
  const sttConfigured = sttProvider !== 'browser' && Boolean(safeEnvSecret(env, 'WAFULA_STT_API_KEY'));
  const ttsConfigured = ttsProvider !== 'browser' && Boolean(safeEnvSecret(env, 'WAFULA_TTS_API_KEY'));
  const settingsError = featureRes.ok ? '' : featureRes.response;
  const migrationApplied = providerRes.ok && !settingsError;
  const searchHealth = getSearchHealthSnapshot(env);
  return jsonResponse({
    ok: true,
    health: {
      databaseMigrationApplied: migrationApplied,
      databaseMessage: migrationApplied
        ? 'Wafula tables are accessible.'
        : providerRes.missing || (settingsError && settingsError.status === 503)
          ? 'Apply the Wafula SQL migrations in Supabase.'
          : providerRes.error || (settingsError && 'Could not read Wafula settings.'),
      geminiConfigured: Boolean(providerSecret(env, 'gemini')),
      openaiConfigured: Boolean(providerSecret(env, 'openai')),
      groqConfigured: Boolean(providerSecret(env, 'groq')),
      serviceRoleConfigured: Boolean(safeEnvSecret(env, 'SUPABASE_SERVICE_ROLE_KEY')) && !/^sb_publishable_/i.test(env.SUPABASE_SERVICE_ROLE_KEY || ''),
      searchConfigured: Boolean(searchHealth.configured),
      search: searchHealth,
      voice: {
        sttProvider: sttConfigured ? sttProvider : 'browser_web_speech',
        ttsProvider: ttsConfigured ? ttsProvider : 'browser_speech_synthesis',
        sttExternalConfigured: sttConfigured,
        ttsExternalConfigured: ttsConfigured,
        voiceIdConfigured: Boolean(voiceId),
        ...(voiceId && ttsConfigured ? { voiceId } : {}),
        supportedLanguages: [
          { code: 'en', label: 'English (Kenya / UK)' },
          { code: 'sw', label: 'Kiswahili' },
        ],
      },
      features: featureRes.ok ? featureRes.value : defaultFeatures(),
    },
  }, 200, corsHeaders);
}

async function testSearch(request, env, corsHeaders) {
  let query = '';
  try {
    const raw = await request.text();
    if (raw.trim()) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && typeof parsed.query === 'string') {
        query = cleanString(parsed.query, 300);
      }
    }
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400, corsHeaders);
  }
  const result = await testTavilyConnection(env, query);
  return jsonResponse({ ok: true, result, search: getSearchHealthSnapshot(env) }, 200, corsHeaders);
}

async function usage(auth, corsHeaders) {
  const schoolFilter =
    auth.user.isPlatformAdmin || !auth.user.schoolId
      ? ''
      : `&school_id=eq.${encodeURIComponent(auth.user.schoolId)}`;
  const result = await supabaseRequest(
    auth,
    `wafula_ai_usage?select=provider_key,tokens_in,tokens_out,latency_ms,status,created_at&order=created_at.desc&limit=200${schoolFilter}`
  );
  if (!result.ok && !result.missing) {
    return jsonResponse({ error: result.error }, result.status, corsHeaders);
  }
  const rows = result.ok && Array.isArray(result.data) ? result.data : [];
  const totalTokensIn = rows.reduce((sum, row) => sum + (Number(row.tokens_in) || 0), 0);
  const totalTokensOut = rows.reduce((sum, row) => sum + (Number(row.tokens_out) || 0), 0);
  const avgLatencyMs = rows.length
    ? Math.round(rows.reduce((sum, row) => sum + (Number(row.latency_ms) || 0), 0) / rows.length)
    : 0;
  return jsonResponse({
    ok: true,
    migrationRequired: Boolean(result.missing),
    totals: {
      requests: rows.length,
      totalTokensIn,
      totalTokensOut,
      avgLatencyMs,
      errorCount: rows.filter((row) => row.status !== 'ok').length,
    },
    recent: rows.slice(0, 25),
  }, 200, corsHeaders);
}

async function analytics(auth, url, corsHeaders) {
  const days = Math.max(1, Math.min(365, Number(url.searchParams.get('days')) || 30));
  const cutoff = new Date(Date.now() - days * 86400000).toISOString();
  const schoolFilter =
    auth.user.isPlatformAdmin || !auth.user.schoolId
      ? ''
      : `&school_id=eq.${encodeURIComponent(auth.user.schoolId)}`;
  const result = await supabaseRequest(
    auth,
    `wafula_ai_usage?select=provider_key,model_name,feature,tokens_in,tokens_out,estimated_cost_usd,latency_ms,status,created_at&created_at=gte.${encodeURIComponent(cutoff)}&order=created_at.desc&limit=2500${schoolFilter}`
  );
  if (!result.ok) {
    return jsonResponse(
      { error: result.missing ? migrationMessage('wafula_ai_usage') : result.error },
      result.missing ? 503 : result.status,
      corsHeaders
    );
  }
  const rows = Array.isArray(result.data) ? result.data : [];
  const providers = new Map();
  const models = new Map();
  const features = new Map();
  const errors = new Map();
  let successfulRequests = 0;
  let totalTokensIn = 0;
  let totalTokensOut = 0;
  let totalEstimatedCostUsd = 0;
  let totalLatencyMs = 0;
  for (const row of rows) {
    const providerKey = String(row.provider_key || 'unknown');
    const model = String(row.model_name || 'unknown');
    const feature = String(row.feature || 'chat');
    const tokensIn = Number(row.tokens_in) || 0;
    const tokensOut = Number(row.tokens_out) || 0;
    const cost = Number(row.estimated_cost_usd) || 0;
    const latency = Number(row.latency_ms) || 0;
    const succeeded = row.status === 'ok';
    const provider = providers.get(providerKey) || {
      providerKey,
      requests: 0,
      failures: 0,
      avgLatencyMs: 0,
      tokensIn: 0,
      tokensOut: 0,
      estimatedCostUsd: 0,
    };
    provider.requests += 1;
    provider.failures += succeeded ? 0 : 1;
    provider.avgLatencyMs += latency;
    provider.tokensIn += tokensIn;
    provider.tokensOut += tokensOut;
    provider.estimatedCostUsd += cost;
    providers.set(providerKey, provider);

    const modelKey = `${providerKey}\u0000${model}`;
    const modelRow = models.get(modelKey) || { model, providerKey, requests: 0, estimatedCostUsd: 0 };
    modelRow.requests += 1;
    modelRow.estimatedCostUsd += cost;
    models.set(modelKey, modelRow);

    const featureRow = features.get(feature) || { feature, requests: 0, estimatedCostUsd: 0 };
    featureRow.requests += 1;
    featureRow.estimatedCostUsd += cost;
    features.set(feature, featureRow);

    if (succeeded) successfulRequests += 1;
    else {
      const code = String(row.status || 'error');
      errors.set(code, (errors.get(code) || 0) + 1);
    }
    totalTokensIn += tokensIn;
    totalTokensOut += tokensOut;
    totalEstimatedCostUsd += cost;
    totalLatencyMs += latency;
  }
  const providerRows = Array.from(providers.values()).map((row) => ({
    ...row,
    avgLatencyMs: row.requests ? Math.round(row.avgLatencyMs / row.requests) : 0,
    estimatedCostUsd: Number(row.estimatedCostUsd.toFixed(6)),
  }));
  return jsonResponse({
    ok: true,
    analytics: {
      windowDays: days,
      totalRequests: rows.length,
      successfulRequests,
      failedRequests: rows.length - successfulRequests,
      fallbackSwitches: 0,
      totalTokensIn,
      totalTokensOut,
      totalEstimatedCostUsd: Number(totalEstimatedCostUsd.toFixed(6)),
      avgLatencyMs: rows.length ? Math.round(totalLatencyMs / rows.length) : 0,
      byProvider: providerRows,
      byModel: Array.from(models.values()).map((row) => ({
        ...row,
        estimatedCostUsd: Number(row.estimatedCostUsd.toFixed(6)),
      })),
      byFeature: Array.from(features.values()).map((row) => ({
        ...row,
        estimatedCostUsd: Number(row.estimatedCostUsd.toFixed(6)),
      })),
      byUserCategory: [],
      byTaskType: [],
      errorsByCode: Array.from(errors, ([errorCode, count]) => ({ errorCode, count })),
    },
  }, 200, corsHeaders);
}

async function getSafeguarding(auth, corsHeaders) {
  if (!auth.user.isSafeguardingOfficer) {
    return jsonResponse({ error: 'Authorised safeguarding role required.' }, 403, corsHeaders);
  }
  const scopeId = auth.user.schoolId || '';
  const [setting, events, logs] = await Promise.all([
    readSetting(auth, 'safeguarding_policy', scopeId, DEFAULT_SAFEGUARDING_POLICY, corsHeaders),
    supabaseRequest(
      auth,
      `wafula_safeguarding_events?select=*&order=created_at.desc&limit=50${scopeId ? `&school_id=eq.${encodeURIComponent(scopeId)}` : ''}`
    ),
    supabaseRequest(
      auth,
      `wafula_safeguarding_access_logs?select=*&order=created_at.desc&limit=50${scopeId ? `&school_id=eq.${encodeURIComponent(scopeId)}` : ''}`
    ),
  ]);
  if (!setting.ok) return setting.response;
  if ((!events.ok && !events.missing) || (!logs.ok && !logs.missing)) {
    const error = !events.ok && !events.missing ? events : logs;
    return jsonResponse({ error: error.error }, error.status, corsHeaders);
  }
  if (scopeId) {
    const audit = await supabaseRequest(auth, 'wafula_safeguarding_access_logs', {
      method: 'POST',
      body: {
        school_id: scopeId,
        actor_user_id: auth.user.id,
        actor_role: auth.user.role,
        action: 'list',
        reason: 'Opened Wafula safeguarding console',
      },
    });
    if (!audit.ok) {
      return jsonResponse(
        { error: 'Could not record the safeguarding access audit; event data was not returned.' },
        audit.missing ? 503 : audit.status,
        corsHeaders
      );
    }
  }
  return jsonResponse({
    ok: true,
    policy: setting.value,
    events: events.ok && Array.isArray(events.data) ? events.data : [],
    accessLogs: logs.ok && Array.isArray(logs.data) ? logs.data : [],
    migrationRequired: Boolean(events.missing || logs.missing),
  }, 200, corsHeaders);
}

async function updateSafeguarding(request, auth, corsHeaders) {
  if (auth.user.role !== 'admin') {
    return jsonResponse({ error: 'Administrator access required.' }, 403, corsHeaders);
  }
  const parsed = await readBody(request);
  if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status, corsHeaders);
  const body = parsed.value;
  const policy = {
    enabled: body.enabled !== false,
    notificationsEnabled: Boolean(body.notificationsEnabled && cleanString(body.designatedOfficerContact, 120)),
    designatedOfficerName: cleanString(body.designatedOfficerName, 120),
    designatedOfficerContact: cleanString(body.designatedOfficerContact, 120),
    schoolCounsellorContact: cleanString(body.schoolCounsellorContact, 120),
    emergencyNote:
      cleanString(body.emergencyNote, 400) || DEFAULT_SAFEGUARDING_POLICY.emergencyNote,
  };
  const result = await writeSetting(auth, 'safeguarding_policy', auth.user.schoolId || '', policy, corsHeaders);
  if (!result.ok) return result.response;
  return jsonResponse({ ok: true, policy }, 200, corsHeaders);
}

function chunkText(text) {
  const cleaned = text.replace(/\u0000/g, '').replace(/\r\n/g, '\n').trim();
  const chunks = [];
  let cursor = 0;
  while (cursor < cleaned.length && chunks.length < 60) {
    let end = Math.min(cleaned.length, cursor + 900);
    if (end < cleaned.length) {
      const breakAt = Math.max(cleaned.lastIndexOf('\n', end), cleaned.lastIndexOf('. ', end));
      if (breakAt > cursor + 450) end = breakAt + 1;
    }
    const content = cleaned.slice(cursor, end).trim();
    if (content) chunks.push({ chunk_index: chunks.length, content, token_estimate: Math.ceil(content.length / 4) });
    if (end >= cleaned.length) break;
    cursor = Math.max(cursor + 1, end - 120);
  }
  return chunks;
}

async function listKnowledge(auth, corsHeaders) {
  const result = await supabaseRequest(
    auth,
    'wafula_knowledge_sources?select=*&order=created_at.desc&limit=80'
  );
  if (!result.ok && !result.missing) {
    return jsonResponse({ error: result.error }, result.status, corsHeaders);
  }
  return jsonResponse({
    ok: true,
    sources: result.ok && Array.isArray(result.data) ? result.data : [],
    migrationRequired: Boolean(result.missing),
  }, 200, corsHeaders);
}

async function addKnowledge(request, auth, corsHeaders) {
  const parsed = await readBody(request);
  if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status, corsHeaders);
  const body = parsed.value;
  const title = cleanString(body.title, 160);
  const content = cleanString(body.content, 20000);
  if (!title || !content) {
    return jsonResponse({ error: 'Provide both a source title and reference content.' }, 400, corsHeaders);
  }
  const allowedTypes = new Set([
    'kicd_curriculum',
    'knec_guideline',
    'school_policy',
    'textbook_summary',
    'career_pathway',
    'teacher_resource',
  ]);
  const sourceType = cleanString(body.sourceType, 40) || 'school_policy';
  if (!allowedTypes.has(sourceType)) {
    return jsonResponse({ error: 'Invalid knowledge source type.' }, 400, corsHeaders);
  }
  const parsedSourceUrl = sanitizeHttpUrl(body.sourceUrl, 300);
  if (!parsedSourceUrl.ok) {
    return jsonResponse({ error: parsedSourceUrl.error }, 400, corsHeaders);
  }
  const schoolId = auth.user.isPlatformAdmin && body.global === true ? null : auth.user.schoolId || null;
  const created = await supabaseRequest(auth, 'wafula_knowledge_sources', {
    method: 'POST',
    headers: { Prefer: 'return=representation' },
    body: {
      school_id: schoolId,
      title,
      source_type: sourceType,
      source_url: parsedSourceUrl.url,
      authority: cleanString(body.authority, 100) || 'School Library',
      subject: cleanString(body.subject, 80),
      grade_level: cleanString(body.gradeLevel, 40),
      verified_at: new Date().toISOString(),
      is_active: true,
      created_by: auth.user.id,
    },
  });
  if (!created.ok) {
    return jsonResponse(
      { ok: false, migrationRequired: created.missing, error: created.missing ? migrationMessage('wafula_knowledge_sources') : created.error },
      created.missing ? 503 : created.status,
      corsHeaders
    );
  }
  const source = Array.isArray(created.data) ? created.data[0] : null;
  if (!source?.id) return jsonResponse({ error: 'Supabase did not return the created source id.' }, 502, corsHeaders);
  const chunks = chunkText(content).map((chunk) => ({
    ...chunk,
    knowledge_source_id: source.id,
    school_id: schoolId,
    metadata: {
      title,
      authority: cleanString(body.authority, 100) || 'School Library',
      url: parsedSourceUrl.url || undefined,
      sourceType: 'knowledge_base',
    },
    embedding_status: 'keyword_only',
  }));
  if (chunks.length) {
    const chunkResult = await supabaseRequest(auth, 'wafula_document_chunks', {
      method: 'POST',
      body: chunks,
    });
    if (!chunkResult.ok) {
      return jsonResponse(
        { error: `Source saved (${source.id}), but indexing its chunks failed: ${chunkResult.error}` },
        chunkResult.status,
        corsHeaders
      );
    }
  }
  return jsonResponse({ ok: true, id: source.id, chunkCount: chunks.length }, 200, corsHeaders);
}

async function deleteKnowledge(auth, id, corsHeaders) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return jsonResponse({ error: 'Invalid knowledge source id.' }, 400, corsHeaders);
  }
  const result = await supabaseRequest(
    auth,
    `wafula_knowledge_sources?id=eq.${encodeURIComponent(id)}`,
    { method: 'DELETE' }
  );
  if (!result.ok) {
    return jsonResponse(
      { ok: false, error: result.missing ? migrationMessage('wafula_knowledge_sources') : result.error },
      result.missing ? 503 : result.status,
      corsHeaders
    );
  }
  return jsonResponse({ ok: true }, 200, corsHeaders);
}

async function getFeatures(auth, corsHeaders) {
  const result = await readSetting(auth, 'features', auth.user.schoolId || '', FEATURE_DEFAULTS, corsHeaders);
  if (!result.ok) return result.response;
  return jsonResponse({ ok: true, features: result.value }, 200, corsHeaders);
}

async function updateFeatures(request, auth, corsHeaders) {
  const parsed = await readBody(request);
  if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status, corsHeaders);
  const current = await readSetting(auth, 'features', auth.user.schoolId || '', FEATURE_DEFAULTS, corsHeaders);
  if (!current.ok) return current.response;
  const next = { ...current.value };
  for (const key of Object.keys(FEATURE_DEFAULTS)) {
    if (typeof parsed.value[key] === 'boolean') next[key] = parsed.value[key];
  }
  const saved = await writeSetting(auth, 'features', auth.user.schoolId || '', next, corsHeaders);
  if (!saved.ok) return saved.response;
  return jsonResponse({ ok: true, features: next }, 200, corsHeaders);
}

export async function handleWafulaAdminRequest(request, env, url, corsHeaders = {}) {
  const base = '/api/wafula/admin';
  if (!url.pathname.startsWith(`${base}/`)) return null;
  const auth = await verifySession(request, env);
  if (!auth.ok) {
    const body = await auth.response.json();
    return jsonResponse(body, auth.response.status, corsHeaders);
  }

  const method = request.method.toUpperCase();
  const path = url.pathname;
  const safeguardingRead = path === `${base}/safeguarding` && method === 'GET';
  if (auth.user.role !== 'admin' && !safeguardingRead) {
    return jsonResponse({ error: 'Administrator access required.' }, 403, corsHeaders);
  }
  if (path === `${base}/providers` && method === 'GET') {
    const result = await readProviders(auth, env);
    return result.ok
      ? jsonResponse({ ok: true, providers: result.providers }, 200, corsHeaders)
      : jsonResponse(await result.response.json(), result.response.status, corsHeaders);
  }
  if (path === `${base}/providers` && method === 'PUT') {
    return updateProvider(request, auth, env, corsHeaders);
  }
  if (path === `${base}/providers/test` && method === 'POST') {
    return testProvider(request, auth, env, corsHeaders);
  }
  if (path === `${base}/health` && method === 'GET') return health(auth, env, corsHeaders);
  if (path === `${base}/search/test` && method === 'POST') return testSearch(request, env, corsHeaders);
  if (path === `${base}/usage` && method === 'GET') return usage(auth, corsHeaders);
  if (path === `${base}/analytics` && method === 'GET') return analytics(auth, url, corsHeaders);
  if (path === `${base}/safeguarding` && method === 'GET') return getSafeguarding(auth, corsHeaders);
  if (path === `${base}/safeguarding` && method === 'PUT') {
    return updateSafeguarding(request, auth, corsHeaders);
  }
  if (path === `${base}/knowledge` && method === 'GET') return listKnowledge(auth, corsHeaders);
  if (path === `${base}/knowledge` && method === 'POST') {
    return addKnowledge(request, auth, corsHeaders);
  }
  const deleteMatch = path.match(/^\/api\/wafula\/admin\/knowledge\/([^/]+)$/);
  if (deleteMatch && method === 'DELETE') {
    try {
      return deleteKnowledge(auth, decodeURIComponent(deleteMatch[1]), corsHeaders);
    } catch {
      return jsonResponse({ error: 'Invalid knowledge source id.' }, 400, corsHeaders);
    }
  }
  if (path === `${base}/features` && method === 'GET') return getFeatures(auth, corsHeaders);
  if (path === `${base}/features` && method === 'PUT') {
    return updateFeatures(request, auth, corsHeaders);
  }
  return jsonResponse({ error: 'Wafula Admin route not found.', path }, 404, corsHeaders);
}
