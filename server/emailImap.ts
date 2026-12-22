import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Express, Request, Response } from 'express';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';

export type IncomingEmailPriority = 'critical' | 'urgent' | 'high' | 'normal';

export interface IncomingEmailAttachmentMeta {
  filename: string;
  contentType: string;
  size: number;
}

export interface IncomingEmailRecord {
  id: string;
  uid: number;
  messageId: string;
  fromName: string;
  fromAddress: string;
  toAddresses: string[];
  recipientAlias: string;
  subject: string;
  date: string;
  snippet: string;
  textBody: string;
  attachments: IncomingEmailAttachmentMeta[];
  autoPriority: IncomingEmailPriority;
  manualPriority: IncomingEmailPriority | null;
  classificationReason: string;
  matchedKeywords: string[];
  read: boolean;
  syncedAt: string;
}

interface IncomingEmailStore {
  lastSyncAt: string | null;
  lastSyncError: string | null;
  messages: IncomingEmailRecord[];
}

export interface ImapEnvConfig {
  configured: boolean;
  missing: string[];
  host: string;
  port: number;
  secure: boolean;
  username: string;
  password: string;
  mailboxLabel: string;
}

export interface VerifiedEmailAdminResult {
  ok: boolean;
  status: number;
  message?: string;
  user?: {
    userId: string;
    isPlatformAdmin: boolean;
    email?: string;
  };
}

export type VerifyEmailAdminFn = (req: Request) => Promise<VerifiedEmailAdminResult>;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '..', '.data');
const STORE_PATH = path.resolve(DATA_DIR, 'incoming_emails_store.json');
const MAX_STORED_MESSAGES = 500;
const MAX_FETCH_MESSAGES = 40;
const MAX_BODY_CHARS = 16_000;

const PRIORITY_ALLOWLIST = new Set<IncomingEmailPriority>(['critical', 'urgent', 'high', 'normal']);

const CRITICAL_RULES: ReadonlyArray<{ keyword: string; label: string }> = [
  { keyword: 'security breach', label: 'Security breach report' },
  { keyword: 'unauthorized access', label: 'Unauthorized access alert' },
  { keyword: 'account hacked', label: 'Compromised account report' },
  { keyword: 'hacked', label: 'Security incident mention' },
  { keyword: 'fraud', label: 'Fraud / payment dispute alert' },
  { keyword: 'data loss', label: 'Data loss report' },
  { keyword: 'system down', label: 'Platform outage report' },
  { keyword: 'outage', label: 'Service outage alert' },
  { keyword: 'server down', label: 'Server outage report' },
  { keyword: 'safeguarding', label: 'Safeguarding concern' },
  { keyword: 'child protection', label: 'Child protection concern' },
  { keyword: 'abuse', label: 'Safeguarding / abuse report' },
  { keyword: 'legal notice', label: 'Legal notice' },
  { keyword: 'court order', label: 'Legal / court matter' },
  { keyword: 'police', label: 'Law enforcement / emergency' },
  { keyword: 'emergency', label: 'Emergency notice' },
  { keyword: 'double debit', label: 'Double debit payment issue' },
  { keyword: 'payment failure', label: 'Payment failure alert' },
  { keyword: 'payment failed', label: 'Payment failure alert' },
  { keyword: 'critical', label: 'Marked critical' },
];

const URGENT_RULES: ReadonlyArray<{ keyword: string; label: string }> = [
  { keyword: 'urgent', label: 'Marked urgent' },
  { keyword: 'asap', label: 'Time-sensitive (ASAP)' },
  { keyword: 'immediately', label: 'Needs immediate attention' },
  { keyword: 'today', label: 'Same-day deadline/request' },
  { keyword: 'deadline', label: 'Deadline mentioned' },
  { keyword: 'locked out', label: 'Account lockout' },
  { keyword: 'cannot login', label: 'Sign-in blocker' },
  { keyword: "can't login", label: 'Sign-in blocker' },
  { keyword: "can't log in", label: 'Sign-in blocker' },
  { keyword: 'missing payment', label: 'Missing payment report' },
  { keyword: 'refund', label: 'Refund request' },
  { keyword: 'complaint', label: 'Customer complaint' },
  { keyword: 'escalated', label: 'Escalated issue' },
  { keyword: 'exam results wrong', label: 'Exam result discrepancy' },
  { keyword: 'results missing', label: 'Missing exam results' },
  { keyword: 'broken', label: 'Broken feature report' },
  { keyword: 'password reset', label: 'Password reset help' },
  { keyword: 'blocked', label: 'Access blocked' },
];

const HIGH_RULES: ReadonlyArray<{ keyword: string; label: string }> = [
  { keyword: 'important', label: 'Marked important' },
  { keyword: 'invoice', label: 'Billing / invoice' },
  { keyword: 'billing', label: 'Billing inquiry' },
  { keyword: 'overdue', label: 'Overdue notice' },
  { keyword: 'payment', label: 'Payment inquiry' },
  { keyword: 'issue', label: 'Issue reported' },
  { keyword: 'error', label: 'Error reported' },
  { keyword: 'bug', label: 'Bug report' },
  { keyword: 'support', label: 'Support request' },
  { keyword: 'help', label: 'Assistance requested' },
];

const KNOWN_ALIASES = [
  'admin',
  'support',
  'info',
  'billing',
  'noreply',
  'schools',
  'complaints',
  'security',
];

let syncInFlight = false;

/**
 * Resolves IMAP connection settings strictly from server environment variables.
 * Never returns credentials to API clients.
 */
export function resolveImapConfig(env: NodeJS.ProcessEnv = process.env): ImapEnvConfig {
  const username = (
    env.IMAP_USERNAME ||
    env.IMAP_USER ||
    env.SMTP_USERNAME ||
    env.SMTP_USER ||
    ''
  ).trim();
  const password = (
    env.IMAP_PASSWORD ||
    env.IMAP_PASS ||
    env.SMTP_PASSWORD ||
    env.SMTP_PASS ||
    ''
  ).trim();

  const rawHost = (env.IMAP_HOST || '').trim();
  const smtpHost = (env.SMTP_HOST || '').trim().toLowerCase();
  const inferredSpacemail =
    smtpHost.includes('spacemail') || username.toLowerCase().endsWith('@mwalimuhubkenya.co.ke');
  const host = rawHost || (inferredSpacemail ? 'mail.spacemail.com' : '');

  const parsedPort = Number.parseInt((env.IMAP_PORT || '993').trim(), 10);
  const port = Number.isFinite(parsedPort) && parsedPort > 0 && parsedPort <= 65535 ? parsedPort : 993;

  const rawSecure = (env.IMAP_SECURE || '').trim().toLowerCase();
  const secure = rawSecure === 'false' ? false : rawSecure === 'true' ? true : port === 993;

  const missing: string[] = [];
  if (!host) missing.push('IMAP_HOST');
  if (!username) missing.push('IMAP_USERNAME');
  if (!password) missing.push('IMAP_PASSWORD');

  return {
    configured: missing.length === 0,
    missing,
    host,
    port,
    secure,
    username,
    password,
    mailboxLabel: username || '',
  };
}

/**
 * Safely strips HTML tags, scripts, styles, and entities into plain readable text.
 * Never outputs raw HTML markup.
 */
export function htmlToSafePlainText(html: string): string {
  if (!html) return '';
  let text = String(html)
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|head|svg)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(br|\/p|\/div|\/li|\/tr|\/h[1-6])\b[^>]*>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, ' ');

  text = text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d{1,5});/g, (_, code: string) => {
      const n = Number.parseInt(code, 10);
      return Number.isFinite(n) && n >= 32 && n <= 126 ? String.fromCharCode(n) : ' ';
    });

  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Detects which official Mwalimu Hub alias an incoming email targeted.
 */
function extractEmailLocalPart(raw: string): string {
  const angleMatch = /<([^<>]+@[^<>]+)>/.exec(raw);
  const addr = (angleMatch ? angleMatch[1] : raw).trim().toLowerCase();
  if (!addr.includes('@')) return '';
  return addr.split('@')[0].trim();
}

export function detectRecipientAlias(toAddresses: string[]): string {
  for (const raw of toAddresses) {
    const local = extractEmailLocalPart(raw);
    if (local && KNOWN_ALIASES.includes(local)) return local;
  }
  const firstLocal = toAddresses[0] ? extractEmailLocalPart(toAddresses[0]) : '';
  if (firstLocal) return firstLocal.slice(0, 32);
  return 'inbox';
}

/**
 * Transparent rule-based priority classifier for incoming platform emails.
 */
export function classifyIncomingEmail(input: {
  from?: string;
  to?: string[];
  subject?: string;
  textSnippet?: string;
}): {
  priority: IncomingEmailPriority;
  reason: string;
  matchedKeywords: string[];
} {
  const subject = String(input.subject ?? '').toLowerCase();
  const snippet = String(input.textSnippet ?? '').slice(0, 2000).toLowerCase();
  const combined = `${subject}\n${snippet}`;
  const alias = detectRecipientAlias(input.to ?? []);

  const criticalHits = CRITICAL_RULES.filter((r) => combined.includes(r.keyword));
  if (criticalHits.length > 0) {
    return {
      priority: 'critical',
      reason: criticalHits[0].label,
      matchedKeywords: criticalHits.slice(0, 4).map((r) => r.keyword),
    };
  }

  const urgentHits = URGENT_RULES.filter((r) => combined.includes(r.keyword));
  if (urgentHits.length > 0 || alias === 'complaints' || alias === 'security') {
    if (urgentHits.length > 0) {
      return {
        priority: 'urgent',
        reason: urgentHits[0].label,
        matchedKeywords: urgentHits.slice(0, 4).map((r) => r.keyword),
      };
    }
    return {
      priority: 'urgent',
      reason: alias === 'security' ? 'Sent to security mailbox' : 'Sent to complaints desk',
      matchedKeywords: [alias],
    };
  }

  const highHits = HIGH_RULES.filter((r) => combined.includes(r.keyword));
  if (highHits.length > 0 || alias === 'billing' || alias === 'support') {
    return {
      priority: 'high',
      reason:
        highHits.length > 0
          ? highHits[0].label
          : alias === 'billing'
            ? 'Sent to billing mailbox'
            : 'Sent to support desk',
      matchedKeywords: highHits.slice(0, 4).map((r) => r.keyword),
    };
  }

  return {
    priority: 'normal',
    reason: 'General incoming message',
    matchedKeywords: [],
  };
}

function getEffectivePriority(msg: IncomingEmailRecord): IncomingEmailPriority {
  return msg.manualPriority ?? msg.autoPriority;
}

export function summarizeIncomingCounts(messages: IncomingEmailRecord[]) {
  const counts = {
    total: messages.length,
    unread: 0,
    critical: 0,
    urgent: 0,
    high: 0,
    normal: 0,
  };
  for (const msg of messages) {
    if (!msg.read) counts.unread += 1;
    const p = getEffectivePriority(msg);
    counts[p] += 1;
  }
  return counts;
}

function loadStore(): IncomingEmailStore {
  try {
    if (!fs.existsSync(STORE_PATH)) {
      return { lastSyncAt: null, lastSyncError: null, messages: [] };
    }
    const parsed = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8')) as Partial<IncomingEmailStore>;
    return {
      lastSyncAt: typeof parsed.lastSyncAt === 'string' ? parsed.lastSyncAt : null,
      lastSyncError: typeof parsed.lastSyncError === 'string' ? parsed.lastSyncError : null,
      messages: Array.isArray(parsed.messages) ? parsed.messages : [],
    };
  } catch {
    return { lastSyncAt: null, lastSyncError: null, messages: [] };
  }
}

function saveStore(store: IncomingEmailStore): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const capped: IncomingEmailStore = {
    lastSyncAt: store.lastSyncAt,
    lastSyncError: store.lastSyncError,
    messages: store.messages.slice(0, MAX_STORED_MESSAGES),
  };
  const tmp = path.resolve(
    DATA_DIR,
    `incoming_emails_store.${Date.now()}.${crypto.randomBytes(2).toString('hex')}.tmp`
  );
  if (!tmp.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid storage path.');
  }
  fs.writeFileSync(tmp, JSON.stringify(capped, null, 2), 'utf8');
  fs.renameSync(tmp, STORE_PATH);
}

function buildMessageIdKey(messageId: string, uid: number, dateIso: string): string {
  const cleanId = messageId.trim();
  const seed = cleanId ? `mid:${cleanId}` : `uid:${uid}:${dateIso}`;
  return crypto.createHash('sha256').update(seed).digest('hex').slice(0, 24);
}

export function registerEmailImapRoutes(app: Express, verifyAdmin: VerifyEmailAdminFn): void {
  const requirePlatformAdmin = async (req: Request, res: Response): Promise<boolean> => {
    const auth = await verifyAdmin(req);
    if (!auth.ok) {
      res.status(auth.status).json({ error: auth.message || 'Sign in required.' });
      return false;
    }
    if (!auth.user?.isPlatformAdmin) {
      res.status(403).json({ error: 'Platform Admin access required.' });
      return false;
    }
    return true;
  };

  app.get('/api/email/imap/status', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!(await requirePlatformAdmin(req, res))) return;

    const cfg = resolveImapConfig();
    const store = loadStore();
    res.json({
      ok: true,
      configured: cfg.configured,
      missing: cfg.missing,
      host: cfg.host || 'mail.spacemail.com',
      port: cfg.port,
      secure: cfg.secure,
      mailbox: cfg.mailboxLabel,
      lastSyncAt: store.lastSyncAt,
      lastSyncError: store.lastSyncError,
      counts: summarizeIncomingCounts(store.messages),
    });
  });

  app.get('/api/email/imap/messages', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!(await requirePlatformAdmin(req, res))) return;

    const store = loadStore();
    const counts = summarizeIncomingCounts(store.messages);
    const priorityFilter = typeof req.query.priority === 'string' ? req.query.priority.toLowerCase().trim() : 'all';
    const unreadOnly = req.query.unread === 'true' || req.query.unread === '1';
    const aliasFilter = typeof req.query.alias === 'string' ? req.query.alias.toLowerCase().trim() : 'all';
    const q = typeof req.query.q === 'string' ? req.query.q.toLowerCase().trim().slice(0, 120) : '';

    const filtered = store.messages
      .filter((msg) => {
        const eff = getEffectivePriority(msg);
        if (priorityFilter !== 'all' && PRIORITY_ALLOWLIST.has(priorityFilter as IncomingEmailPriority)) {
          if (eff !== priorityFilter) return false;
        }
        if (unreadOnly && msg.read) return false;
        if (aliasFilter !== 'all' && msg.recipientAlias.toLowerCase() !== aliasFilter) return false;
        if (q) {
          const hay = `${msg.fromName} ${msg.fromAddress} ${msg.subject} ${msg.snippet} ${msg.recipientAlias}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
      .map((msg) => ({
        ...msg,
        priority: getEffectivePriority(msg),
      }));

    res.json({
      ok: true,
      messages: filtered,
      counts,
      lastSyncAt: store.lastSyncAt,
      lastSyncError: store.lastSyncError,
    });
  });

  app.post('/api/email/imap/sync', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!(await requirePlatformAdmin(req, res))) return;

    const cfg = resolveImapConfig();
    if (!cfg.configured) {
      res.status(400).json({
        ok: false,
        error: `IMAP is not configured on the app server yet. Add ${cfg.missing.join(', ')} in Settings > Secrets.`,
        missing: cfg.missing,
      });
      return;
    }

    if (syncInFlight) {
      res.status(409).json({
        ok: false,
        error: 'An inbox sync is already running. Please wait a moment.',
      });
      return;
    }

    syncInFlight = true;
    const store = loadStore();
    const existingById = new Map(store.messages.map((m) => [m.id, m]));
    let client: ImapFlow | null = null;
    let added = 0;

    try {
      client = new ImapFlow({
        host: cfg.host,
        port: cfg.port,
        secure: cfg.secure,
        auth: {
          user: cfg.username,
          pass: cfg.password,
        },
        logger: false,
        connectionTimeout: 15_000,
        greetingTimeout: 15_000,
        socketTimeout: 25_000,
      });

      await client.connect();
      const lock = await client.getMailboxLock('INBOX');
      try {
        const exists = client.mailbox && typeof client.mailbox === 'object' ? client.mailbox.exists : 0;
        if (exists > 0) {
          const startSeq = Math.max(1, exists - MAX_FETCH_MESSAGES + 1);
          const range = `${startSeq}:*`;
          const fetched: IncomingEmailRecord[] = [];

          for await (const message of client.fetch(range, {
            uid: true,
            envelope: true,
            flags: true,
            source: true,
          })) {
            if (!message.source) continue;
            const parsed = await simpleParser(message.source);
            const fromEntry = parsed.from?.value?.[0];
            const fromAddress = (fromEntry?.address || message.envelope?.from?.[0]?.address || '').trim();
            const fromName = (fromEntry?.name || message.envelope?.from?.[0]?.name || fromAddress || 'Unknown sender').trim();

            const toList: string[] = [];
            const toField = parsed.to;
            const toGroups = Array.isArray(toField) ? toField : toField ? [toField] : [];
            for (const grp of toGroups) {
              for (const item of grp.value ?? []) {
                if (item.address) toList.push(item.address.trim());
              }
            }
            if (toList.length === 0 && Array.isArray(message.envelope?.to)) {
              for (const addr of message.envelope.to) {
                if (addr.address) toList.push(addr.address.trim());
              }
            }

            const subject = (parsed.subject || message.envelope?.subject || '(No subject)').trim().slice(0, 260);
            const rawDate = parsed.date ?? message.envelope?.date ?? new Date();
            const dateIso = rawDate instanceof Date && !Number.isNaN(rawDate.getTime())
              ? rawDate.toISOString()
              : new Date().toISOString();
            const messageId = String(parsed.messageId || message.envelope?.messageId || '').trim();
            const id = buildMessageIdKey(messageId, message.uid, dateIso);

            const plainFromText = typeof parsed.text === 'string' ? parsed.text.trim() : '';
            const plainFromHtml = typeof parsed.html === 'string' ? htmlToSafePlainText(parsed.html) : '';
            const textBody = (plainFromText || plainFromHtml || '').slice(0, MAX_BODY_CHARS);
            const snippet = textBody.replace(/\s+/g, ' ').trim().slice(0, 220);

            const attachments: IncomingEmailAttachmentMeta[] = Array.isArray(parsed.attachments)
              ? parsed.attachments.slice(0, 20).map((att) => ({
                  filename: String(att.filename || 'attachment').slice(0, 120),
                  contentType: String(att.contentType || 'application/octet-stream').slice(0, 80),
                  size: Number.isFinite(att.size) ? att.size : 0,
                }))
              : [];

            const classification = classifyIncomingEmail({
              from: fromAddress,
              to: toList,
              subject,
              textSnippet: textBody,
            });

            const existing = existingById.get(id);
            const imapSeen = message.flags?.has('\\Seen') ?? false;
            const record: IncomingEmailRecord = {
              id,
              uid: message.uid,
              messageId,
              fromName,
              fromAddress,
              toAddresses: toList,
              recipientAlias: detectRecipientAlias(toList),
              subject,
              date: dateIso,
              snippet,
              textBody,
              attachments,
              autoPriority: classification.priority,
              manualPriority: existing?.manualPriority ?? null,
              classificationReason: classification.reason,
              matchedKeywords: classification.matchedKeywords,
              read: existing ? existing.read : imapSeen,
              syncedAt: new Date().toISOString(),
            };

            if (!existing) added += 1;
            existingById.set(id, record);
            fetched.push(record);
          }

          void fetched;
        }
      } finally {
        lock.release();
      }

      const merged = Array.from(existingById.values()).sort(
        (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
      );
      const nextStore: IncomingEmailStore = {
        lastSyncAt: new Date().toISOString(),
        lastSyncError: null,
        messages: merged.slice(0, MAX_STORED_MESSAGES),
      };
      saveStore(nextStore);

      res.json({
        ok: true,
        added,
        total: nextStore.messages.length,
        lastSyncAt: nextStore.lastSyncAt,
        counts: summarizeIncomingCounts(nextStore.messages),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'IMAP sync failed.';
      saveStore({
        ...store,
        lastSyncError: msg.slice(0, 260),
      });
      res.status(502).json({
        ok: false,
        error: `Could not sync mailbox: ${msg}`,
      });
    } finally {
      syncInFlight = false;
      if (client) {
        try {
          await client.logout();
        } catch {
          try {
            client.close();
          } catch {
            // Ignore close errors
          }
        }
      }
    }
  });

  app.patch('/api/email/imap/messages/:id', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!(await requirePlatformAdmin(req, res))) return;

    const id = String(req.params.id || '').trim();
    if (!/^[a-f0-9]{12,32}$/.test(id)) {
      res.status(400).json({ error: 'Invalid message ID.' });
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const store = loadStore();
    const idx = store.messages.findIndex((m) => m.id === id);
    if (idx < 0) {
      res.status(404).json({ error: 'Message not found.' });
      return;
    }

    const target = { ...store.messages[idx] };
    if (typeof body.read === 'boolean') {
      target.read = body.read;
    }
    if (body.manualPriority === null) {
      target.manualPriority = null;
    } else if (
      typeof body.manualPriority === 'string' &&
      PRIORITY_ALLOWLIST.has(body.manualPriority as IncomingEmailPriority)
    ) {
      target.manualPriority = body.manualPriority as IncomingEmailPriority;
    } else if (body.manualPriority !== undefined) {
      res.status(400).json({ error: 'Invalid priority value.' });
      return;
    }

    store.messages[idx] = target;
    saveStore(store);

    res.json({
      ok: true,
      message: {
        ...target,
        priority: getEffectivePriority(target),
      },
      counts: summarizeIncomingCounts(store.messages),
    });
  });
}
