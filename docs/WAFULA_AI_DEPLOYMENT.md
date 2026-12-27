# Wafula AI Deployment & Configuration Guide

Wafula AI (*"A Smarter Way to Learn. A Better Way to Teach."*) is integrated directly inside **Mwalimu Hub** using the existing authentication, roles, Cloudflare Worker, and Supabase PostgreSQL project. The Node/Express server remains available for non-Worker deployments.

## 1. Database Migration
1. Open your Supabase Dashboard → **SQL Editor** (or run `supabase db push`).
2. Execute `supabase/migrations/20261219_wafula_ai_platform.sql`.
3. Execute `supabase/migrations/20261227_wafula_worker_admin_settings.sql`.
4. Confirm the Wafula tables exist with Row Level Security enabled.
5. No existing Mwalimu Hub tables, users, balances, or school data are altered or removed.

The second migration adds persistent feature-flag and safeguarding-policy settings for the Cloudflare Worker Admin Control Centre.

## 2. Optional Private Storage Bucket
For storing binary PDF/image uploads alongside document metadata:
- Create a **private** Supabase Storage bucket named `wafula-documents`.
- Restrict access with storage policies scoped to `auth.uid()` or matching `school_id`.
- Uploaded text/markdown/CSV content is also extracted safely and chunked inside `wafula_document_chunks`.

## 3. Environment Secrets (Server-Side Only)
Never expose private API keys with a `VITE_` prefix or commit them to source control. For Cloudflare, set them as Worker secrets in **Workers & Pages → mwalimuhubtool → Settings → Variables and Secrets**:

| Variable | Purpose | Required? |
|---|---|---|
| `GEMINI_API_KEY` | Primary free-tier AI provider (`gemini-helium` via `@google/genai` Interactions API) | Recommended |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-side persistence for audit/safeguarding logs & cross-table writes | Recommended |
| `ANTHROPIC_API_KEY` | Optional Claude fallback/primary provider | Optional |
| `OPENAI_API_KEY` | Optional OpenAI-compatible provider | Optional |
| `OPENAI_BASE_URL` | Base URL for OpenAI-compatible endpoints | Optional |
| `WAFULA_SEARCH_PROVIDER` | Live search connector (`none`, `serper`, `tavily`, `custom`) | Optional |
| `WAFULA_SEARCH_API_KEY` | API key for live web research | Optional |
| `WAFULA_SEARCH_ENDPOINT` | Custom search endpoint URL | Optional |
| `WAFULA_STT_PROVIDER` / `WAFULA_STT_API_KEY` | External speech-to-text (defaults to browser Web Speech API) | Optional |
| `WAFULA_TTS_PROVIDER` / `WAFULA_TTS_API_KEY` / `WAFULA_VOICE_ID` | External text-to-speech (defaults to browser SpeechSynthesis) | Optional |

The Worker serves `/api/wafula/admin/*` directly and verifies the caller's Supabase session and role. Do not set `BACKEND_ORIGIN` to the Supabase project URL; Supabase is accessed through its Auth and REST endpoints, not as an Express `/api/*` server.

## 4. Honest Unconfigured Behavior
- If `GEMINI_API_KEY` (or another selected provider key) is missing, Wafula returns an explicit `unconfigured` status rather than fabricated responses.
- If `WAFULA_SEARCH_API_KEY` is missing, Wafula clearly marks research replies as `model_knowledge` or `knowledge_base` (never pretending live web search ran).
- If safeguarding policy contacts are not configured by the school admin, Level 2/3 events are logged safely with `notification_sent = false` and `escalation_status = 'policy_not_configured'`.
- If the Supabase `wafula_*` migration has not been applied yet, the workspace reports `migrationRequired: true` honestly while keeping the public no-login `/wafula` library assistant functional.

## 5. Verification & Rollback
- Verify Worker build & types: `npx wrangler deploy --dry-run`, `npm run build`, and `npm run lint`.
- Run automated checks: `npx tsx --test tests/*.ts`.
- Rollback: All Wafula tables are isolated under the `wafula_*` prefix. Removing or disabling the feature flag in `/teach/wafula-admin` turns off Wafula features without affecting existing Mwalimu Hub workflows.
