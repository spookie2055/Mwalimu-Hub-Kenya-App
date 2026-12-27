# Mwalimu Hub — Cloudflare Workers + Supabase Backend Setup

This setup eliminates the `BACKEND_ORIGIN` dependency for the **Wafula Public Library**, **Seller Wallets**, **Reader Accounts**, **Admin Moderation**, and **M-Pesa checkout** using only the existing free stack:

- **GitHub** — source code & deploy workflow
- **Cloudflare Workers** (`worker/index.js`, `worker/publicLibrary.js`) — frontend static hosting + API gateway
- **Supabase** — PostgreSQL database, Auth verification, and private file Storage (`public-library-files`)
- **Gemini API** — server-side AI via `GEMINI_API_KEY` Worker secret

> Never set `BACKEND_ORIGIN` to a bare `*.supabase.co` URL. The Worker ignores `*.supabase.co` values in `BACKEND_ORIGIN` and routes all Public Library endpoints directly to Supabase via `worker/publicLibrary.js`.

---

## 1. Run the Supabase Migration (One Time)

Open your Supabase Dashboard → **SQL Editor** → run:

```
supabase/migrations/20261227_public_library_backend.sql
```

This migration is backward-compatible (`CREATE TABLE IF NOT EXISTS`). It does not alter or remove any existing school tables, users, or balances. It creates:

- `public.public_library_resources` (public `SELECT` RLS for visible published rows only)
- `public.public_library_reader_accounts` & `public.public_library_reader_sessions` (service-role only)
- `public.public_library_purchases` (service-role only, unique indexes preventing receipt/checkout reuse)
- `public.public_library_seller_wallets`, `public.public_library_sales_ledger`, `public.public_library_payout_requests` (service-role only)
- `public.public_library_config` (`tax_config`, seeded to 15% if absent)
- `public.public_library_events` (privacy-safe discovery metrics, zero PII)
- Atomic RPCs: `credit_public_library_sale_atomic`, `request_seller_payout_atomic` (granted to `service_role` only)
- Private Storage bucket: `public-library-files` (`public = false`, 12 MB max, PDF/TXT/MD/PNG/JPG/WEBP)

---

## 2. Configure Cloudflare Worker Secrets & Variables

In **Cloudflare Dashboard → Workers & Pages → `mwalimuhubtool` → Settings → Variables and Secrets (Production)** (or via `wrangler secret put <NAME>`):

### Required (Secrets — Encrypted)
| Name | Purpose |
| --- | --- |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-side DB & private Storage access inside the Worker. **Never** prefix with `VITE_` or expose to the browser. |
| `GEMINI_API_KEY` | Powers `/api/gemini`, `/api/wafula/chat`, and `/api/wafula/chat/stream`. |

### Required (Variables)
| Name | Purpose |
| --- | --- |
| `SUPABASE_URL` | Your Supabase project URL (`https://<project-ref>.supabase.co`). |
| `SUPABASE_ANON_KEY` | Used by the Worker to verify school user JWTs via `/auth/v1/user`. |

### Optional — M-Pesa Daraja STK Push & Manual Paybill/Till
| Name | Kind | Purpose |
| --- | --- | --- |
| `MPESA_ENV` | Variable | `production` or `sandbox` |
| `MPESA_CONSUMER_KEY` | Secret | Safaricom Daraja Consumer Key |
| `MPESA_CONSUMER_SECRET` | Secret | Safaricom Daraja Consumer Secret |
| `MPESA_SHORTCODE` | Variable | Paybill / Till shortcode |
| `MPESA_PASSKEY` | Secret | Lipa na M-Pesa passkey |
| `MPESA_PARTY_B` | Variable | Till number (if Buy Goods) |
| `MPESA_TRANSACTION_TYPE` | Variable | `CustomerPayBillOnline` or `CustomerBuyGoodsOnline` |
| `MPESA_CALLBACK_URL` | Variable | `https://www.mwalimuhubtool.online/api/public-library/mpesa/callback` |
| `PUBLIC_LIBRARY_PAYBILL` | Variable | Shown in manual SMS verification instructions |
| `PUBLIC_LIBRARY_TILL` | Variable | Shown if using Till instead of Paybill |
| `PUBLIC_LIBRARY_TAX_PERCENT` | Variable | Fallback platform tax % (default `15`) |
| `PUBLIC_LIBRARY_ACCOUNT_NAME` | Variable | Account label (default `MWALIMU LIBRARY`) |

---

## 3. Deploy Frontend + Worker

```bash
npm run build
npx wrangler deploy
```

> Remove any stale `BACKEND_ORIGIN` variable pointing at `supabase.co` after deploying.

---

## 4. Verify Live Endpoints

- `GET https://www.mwalimuhubtool.online/api/wafula/status` → `"configured": true`
- `GET https://www.mwalimuhubtool.online/api/public-library/resources` → `200` with JSON catalogue
- `GET https://www.mwalimuhubtool.online/api/public-library/payment-instructions` → `200` with Daraja/Paybill config status
- `GET https://www.mwalimuhubtool.online/api/public-library/resources/test/download` → `403` (downloads permanently disabled)
- `GET https://www.mwalimuhubtool.online/api/seo/public` → `200` JSON
- `GET https://www.mwalimuhubtool.online/api/app/release-approval` → `200` JSON
- `GET https://www.mwalimuhubtool.online/api/app/release-info` → `200` JSON

---

## 5. Migrating Legacy Local JSON Data (If Present)

If an older Express server created `.data/public_library_store.json` and `.data/public_library_files/`:

1. Upload each file from `.data/public_library_files/` into Supabase Storage bucket `public-library-files` keeping the exact filename.
2. Upsert rows from `resources`, `purchases`, `sellerWallets`, `salesLedger`, `payoutRequests`, and `taxConfig` into the matching `public_library_*` tables using `ON CONFLICT (id) DO NOTHING` so existing Supabase rows are never overwritten.
