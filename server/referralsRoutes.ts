import type { Express, Request, Response } from 'express';
import {
  calculateMpesaWithdrawalQuote,
  normalizeKenyanMpesaPhone,
} from '../src/lib/referrals.ts';
import { getDarajaB2cConfig, parseDarajaJson } from './daraja.ts';
import {
  claimReferralAttribution,
  createReferralCampaignAdmin,
  exportReferralsCsv,
  getReferralAdminOverview,
  getReferralLeaderboard,
  getUserReferralDashboard,
  loadReferralStore,
  recordReferralLinkVisit,
  requestReferralWithdrawal,
  resolveReferralDisputeAdmin,
  reverseReferralCommission,
  setReferralAccountFreezeAdmin,
  settleWithdrawalOutcome,
  updateReferralConfigAdmin,
  updateUserReferralPreferences,
  validateReferralCodePublic,
} from './referrals.ts';

export interface VerifiedReferralUser {
  userId: string;
  role: 'student' | 'teacher' | 'admin';
  schoolId: string | null;
  isPlatformAdmin: boolean;
  name: string;
  username: string;
  email?: string;
}

export interface ReferralRoutesDeps {
  verifyUser: (req: Request) => Promise<{
    ok: boolean;
    status: number;
    message?: string;
    user?: VerifiedReferralUser;
  }>;
  fetchDarajaAccessToken: () => Promise<string>;
}

function getClientIp(req: Request): string {
  const xff = req.headers['x-forwarded-for'];
  const raw = Array.isArray(xff) ? xff[0] : xff;
  if (typeof raw === 'string' && raw.trim()) {
    return raw.split(',')[0].trim().slice(0, 64);
  }
  return String(req.socket?.remoteAddress || 'unknown').slice(0, 64);
}

function cleanStr(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

export function registerReferralRoutes(app: Express, deps: ReferralRoutesDeps): void {
  // ---------------------------------------------------------------------------
  // Public Endpoints (minimal masked metadata — zero PII)
  // ---------------------------------------------------------------------------
  app.get('/api/referrals/validate/:code', async (req: Request, res: Response) => {
    const result = await validateReferralCodePublic(cleanStr(req.params.code, 24));
    res.json(result);
  });

  app.post('/api/referrals/visit', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as { code?: unknown };
    const code = cleanStr(body.code, 24);
    const result = await recordReferralLinkVisit({
      rawCode: code,
      ip: getClientIp(req),
      userAgent: cleanStr(req.headers['user-agent'], 200),
    });
    if (result.rateLimited) {
      res.status(429).json({ error: 'Too many requests. Please try again later.' });
      return;
    }
    res.json(result);
  });

  // ---------------------------------------------------------------------------
  // Authenticated User Endpoints
  // ---------------------------------------------------------------------------
  app.get('/api/referrals/me', async (req: Request, res: Response) => {
    const auth = await deps.verifyUser(req);
    if (!auth.ok || !auth.user) {
      res.status(auth.status).json({ error: auth.message || 'Sign in required.' });
      return;
    }
    const u = auth.user;
    const dashboard = getUserReferralDashboard({
      userId: u.userId,
      role: u.role,
      schoolId: u.schoolId,
      name: u.name || u.username,
      email: u.email,
    });
    res.json(dashboard);
  });

  app.post('/api/referrals/claim', async (req: Request, res: Response) => {
    const auth = await deps.verifyUser(req);
    if (!auth.ok || !auth.user) {
      res.status(auth.status).json({ error: auth.message || 'Sign in required.' });
      return;
    }
    const u = auth.user;
    const body = (req.body ?? {}) as {
      code?: unknown;
      source?: unknown;
      capturedAtMs?: unknown;
      phone?: unknown;
    };
    const code = cleanStr(body.code, 24);
    if (!code) {
      res.status(400).json({ error: 'Enter a referral code.' });
      return;
    }
    const capturedAtMs =
      typeof body.capturedAtMs === 'number' && Number.isFinite(body.capturedAtMs)
        ? body.capturedAtMs
        : undefined;
    const source = body.source === 'link' ? 'link' : 'manual_code';

    const result = await claimReferralAttribution({
      referredUserId: u.userId,
      referredRole: u.role,
      referredSchoolId: u.schoolId,
      referredName: u.name || u.username,
      referredPhone: cleanStr(body.phone, 24) || null,
      referredEmail: u.email ?? null,
      referralCode: code,
      source,
      capturedAtMs,
      deviceFingerprint: cleanStr(req.headers['user-agent'], 120) || null,
      isNewAccount: true,
    });

    if (!result.ok) {
      res.status(400).json({ error: result.reason || 'Could not apply referral code.' });
      return;
    }
    res.json({
      ok: true,
      locked: true,
      referralCode: result.attribution?.referralCode,
    });
  });

  app.get('/api/referrals/leaderboard', async (req: Request, res: Response) => {
    const auth = await deps.verifyUser(req);
    if (!auth.ok || !auth.user) {
      res.status(auth.status).json({ error: auth.message || 'Sign in required.' });
      return;
    }
    const period = req.query.period === 'weekly' ? 'weekly' : 'monthly';
    res.json(getReferralLeaderboard(period));
  });

  app.patch('/api/referrals/preferences', async (req: Request, res: Response) => {
    const auth = await deps.verifyUser(req);
    if (!auth.ok || !auth.user) {
      res.status(auth.status).json({ error: auth.message || 'Sign in required.' });
      return;
    }
    const body = (req.body ?? {}) as { leaderboardOptIn?: unknown };
    const updated = await updateUserReferralPreferences(auth.user.userId, {
      leaderboardOptIn: Boolean(body.leaderboardOptIn),
    });
    res.json(updated);
  });

  app.post('/api/referrals/withdrawals/quote', async (req: Request, res: Response) => {
    const auth = await deps.verifyUser(req);
    if (!auth.ok || !auth.user) {
      res.status(auth.status).json({ error: auth.message || 'Sign in required.' });
      return;
    }
    const body = (req.body ?? {}) as { amountKes?: unknown };
    const amount = Number(body.amountKes);
    const store = loadReferralStore();
    if (!Number.isFinite(amount) || amount <= 0) {
      res.status(400).json({ error: 'Enter a valid KES amount.' });
      return;
    }
    const quote = calculateMpesaWithdrawalQuote(amount);
    const b2cCfg = getDarajaB2cConfig();
    res.json({
      ...quote,
      minWithdrawalKes: store.config.minWithdrawalKes,
      meetsMinimum: amount >= store.config.minWithdrawalKes,
      b2cConfigured: b2cCfg.isConfigured,
    });
  });

  app.post('/api/referrals/withdrawals', async (req: Request, res: Response) => {
    const auth = await deps.verifyUser(req);
    if (!auth.ok || !auth.user) {
      res.status(auth.status).json({ error: auth.message || 'Sign in required.' });
      return;
    }
    const body = (req.body ?? {}) as {
      mpesaPhone?: unknown;
      amountKes?: unknown;
      idempotencyKey?: unknown;
    };
    const result = await requestReferralWithdrawal({
      userId: auth.user.userId,
      mpesaPhone: cleanStr(body.mpesaPhone, 24),
      amountKes: Number(body.amountKes),
      idempotencyKey: cleanStr(body.idempotencyKey, 120) || undefined,
    });

    if (!result.ok) {
      res.status(result.httpStatus ?? 400).json({
        error: result.error || 'Withdrawal request failed.',
        b2cConfigured: result.b2cConfigured,
      });
      return;
    }

    res.status(result.duplicate ? 200 : 201).json({
      ok: true,
      duplicate: Boolean(result.duplicate),
      withdrawal: result.withdrawal
        ? {
            id: result.withdrawal.id,
            mpesaPhoneMasked: result.withdrawal.mpesaPhoneMasked,
            grossAmountKes: result.withdrawal.grossAmountKes,
            feeKes: result.withdrawal.feeKes,
            netPayoutKes: result.withdrawal.netPayoutKes,
            status: result.withdrawal.status,
            payoutMode: result.withdrawal.payoutMode,
            resultDesc: result.withdrawal.resultDesc,
            createdAt: result.withdrawal.createdAt,
          }
        : null,
      b2cConfigured: result.b2cConfigured,
    });
  });

  // ---------------------------------------------------------------------------
  // Safaricom M-Pesa Daraja B2C Result & Queue Timeout Callbacks
  // ---------------------------------------------------------------------------
  app.post('/api/referrals/mpesa/b2c/result', async (req: Request, res: Response) => {
    const resultObj = (req.body as {
      Result?: {
        ResultCode?: unknown;
        ResultDesc?: unknown;
        OriginatorConversationID?: unknown;
        ConversationID?: unknown;
        TransactionID?: unknown;
      };
    })?.Result;

    // Always acknowledge Safaricom promptly
    res.json({ ResultCode: 0, ResultDesc: 'Accepted' });

    const conversationId = cleanStr(resultObj?.ConversationID, 80);
    const originatorId = cleanStr(resultObj?.OriginatorConversationID, 80);
    if (!conversationId && !originatorId) return;

    const code =
      resultObj?.ResultCode !== undefined && resultObj?.ResultCode !== null
        ? String(resultObj.ResultCode).trim()
        : '';
    const desc = cleanStr(resultObj?.ResultDesc, 240);
    const receipt = cleanStr(resultObj?.TransactionID, 40) || null;

    await settleWithdrawalOutcome({
      darajaConversationId: conversationId || undefined,
      darajaOriginatorId: originatorId || undefined,
      outcome: code === '0' ? 'completed' : 'failed',
      mpesaReceipt: code === '0' ? receipt : null,
      resultCode: code || null,
      resultDesc: desc || (code === '0' ? 'Paid via M-Pesa B2C' : 'B2C payout failed'),
      actorLabel: 'Safaricom Daraja B2C',
    });
  });

  app.post('/api/referrals/mpesa/b2c/timeout', async (req: Request, res: Response) => {
    const resultObj = (req.body as {
      Result?: {
        OriginatorConversationID?: unknown;
        ConversationID?: unknown;
      };
    })?.Result;
    res.json({ ResultCode: 0, ResultDesc: 'Accepted' });

    const conversationId = cleanStr(resultObj?.ConversationID, 80);
    const originatorId = cleanStr(resultObj?.OriginatorConversationID, 80);
    if (!conversationId && !originatorId) return;

    await settleWithdrawalOutcome({
      darajaConversationId: conversationId || undefined,
      darajaOriginatorId: originatorId || undefined,
      outcome: 'failed',
      resultCode: 'TIMEOUT',
      resultDesc: 'Safaricom B2C request timed out. Funds restored to available balance.',
      actorLabel: 'Safaricom Daraja B2C',
    });
  });

  // ---------------------------------------------------------------------------
  // Platform Admin Endpoints (role='admin' AND school_id IS NULL)
  // ---------------------------------------------------------------------------
  app.get('/api/admin/referrals/overview', async (req: Request, res: Response) => {
    const auth = await deps.verifyUser(req);
    if (!auth.ok || !auth.user) {
      res.status(auth.status).json({ error: auth.message || 'Sign in required.' });
      return;
    }
    if (!auth.user.isPlatformAdmin) {
      res.status(403).json({ error: 'Platform Admin access required.' });
      return;
    }
    res.json(getReferralAdminOverview());
  });

  app.patch('/api/admin/referrals/config', async (req: Request, res: Response) => {
    const auth = await deps.verifyUser(req);
    if (!auth.ok || !auth.user) {
      res.status(auth.status).json({ error: auth.message || 'Sign in required.' });
      return;
    }
    if (!auth.user.isPlatformAdmin) {
      res.status(403).json({ error: 'Platform Admin access required.' });
      return;
    }
    const updated = await updateReferralConfigAdmin(
      (req.body ?? {}) as Record<string, unknown>,
      { userId: auth.user.userId, label: auth.user.name || 'Platform Admin' }
    );
    res.json({ config: updated });
  });

  app.post('/api/admin/referrals/campaigns', async (req: Request, res: Response) => {
    const auth = await deps.verifyUser(req);
    if (!auth.ok || !auth.user) {
      res.status(auth.status).json({ error: auth.message || 'Sign in required.' });
      return;
    }
    if (!auth.user.isPlatformAdmin) {
      res.status(403).json({ error: 'Platform Admin access required.' });
      return;
    }
    const body = (req.body ?? {}) as {
      name?: unknown;
      description?: unknown;
      bonusCreditKes?: unknown;
      commissionPctOverride?: unknown;
      startsAt?: unknown;
      endsAt?: unknown;
    };
    const name = cleanStr(body.name, 100);
    const startsAt = cleanStr(body.startsAt, 40);
    const endsAt = cleanStr(body.endsAt, 40);
    if (!name || !startsAt || !endsAt || Date.parse(endsAt) <= Date.parse(startsAt)) {
      res.status(400).json({ error: 'Provide a valid campaign name and date range.' });
      return;
    }
    const pctRaw = body.commissionPctOverride;
    const pct =
      pctRaw === null || pctRaw === undefined || pctRaw === '' ? null : Number(pctRaw);
    const campaign = await createReferralCampaignAdmin(
      {
        name,
        description: cleanStr(body.description, 280),
        bonusCreditKes: Number(body.bonusCreditKes || 0),
        commissionPctOverride: pct !== null && Number.isFinite(pct) ? pct : null,
        startsAt,
        endsAt,
      },
      { userId: auth.user.userId, label: auth.user.name || 'Platform Admin' }
    );
    res.status(201).json({ campaign });
  });

  app.post('/api/admin/referrals/withdrawals/:id/action', async (req: Request, res: Response) => {
    const auth = await deps.verifyUser(req);
    if (!auth.ok || !auth.user) {
      res.status(auth.status).json({ error: auth.message || 'Sign in required.' });
      return;
    }
    if (!auth.user.isPlatformAdmin) {
      res.status(403).json({ error: 'Platform Admin access required.' });
      return;
    }
    const withdrawalId = cleanStr(req.params.id, 80);
    const body = (req.body ?? {}) as {
      action?: unknown;
      mpesaReceipt?: unknown;
      note?: unknown;
      mpesaPhone?: unknown;
    };
    const action = cleanStr(body.action, 32);
    const actor = { actorUserId: auth.user.userId, actorLabel: auth.user.name || 'Platform Admin' };

    if (action === 'mark_paid') {
      const receipt = cleanStr(body.mpesaReceipt, 40);
      if (!receipt) {
        res.status(400).json({ error: 'Provide the M-Pesa confirmation receipt code.' });
        return;
      }
      const settled = await settleWithdrawalOutcome({
        withdrawalId,
        outcome: 'completed',
        mpesaReceipt: receipt,
        resultCode: '0',
        resultDesc: cleanStr(body.note, 200) || 'Settled and verified by finance admin.',
        ...actor,
      });
      if (!settled.ok) {
        res.status(400).json({ error: settled.error });
        return;
      }
      res.json(settled);
      return;
    }

    if (action === 'reject') {
      const settled = await settleWithdrawalOutcome({
        withdrawalId,
        outcome: 'rejected',
        resultDesc: cleanStr(body.note, 200) || 'Rejected by platform admin; funds restored.',
        ...actor,
      });
      if (!settled.ok) {
        res.status(400).json({ error: settled.error });
        return;
      }
      res.json(settled);
      return;
    }

    if (action === 'approve_b2c') {
      const b2cCfg = getDarajaB2cConfig();
      if (!b2cCfg.isConfigured) {
        res.status(409).json({
          error: `Safaricom Daraja B2C is not yet configured on the server. Missing: ${b2cCfg.missing.join(', ')}. Use Mark Paid after manual M-Pesa disbursement or configure B2C secrets first.`,
          missing: b2cCfg.missing,
        });
        return;
      }
      const phone = normalizeKenyanMpesaPhone(cleanStr(body.mpesaPhone, 24));
      if (!phone) {
        res.status(400).json({ error: 'Enter the verified recipient M-Pesa phone number to dispatch B2C.' });
        return;
      }
      const store = loadReferralStore();
      const wd = store.withdrawals.find((w) => w.id === withdrawalId);
      if (!wd) {
        res.status(404).json({ error: 'Withdrawal record not found.' });
        return;
      }
      if (wd.status === 'completed' || wd.status === 'processing_b2c') {
        res.status(409).json({ error: `Withdrawal is already ${wd.status}.` });
        return;
      }
      try {
        const accessToken = await deps.fetchDarajaAccessToken();
        const b2cRes = await fetch(b2cCfg.endpointUrl, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            InitiatorName: b2cCfg.initiatorName,
            SecurityCredential: b2cCfg.securityCredential,
            CommandID: b2cCfg.commandId,
            Amount: Math.round(wd.netPayoutKes),
            PartyA: b2cCfg.shortcode,
            PartyB: phone,
            Remarks: 'Mwalimu Hub Referral Commission',
            QueueTimeOutURL: b2cCfg.queueTimeoutUrl,
            ResultURL: b2cCfg.resultUrl,
            Occasion: wd.id.slice(0, 20),
          }),
        });
        const { data, errorText } = await parseDarajaJson(b2cRes);
        const convId = cleanStr(data.ConversationID, 80);
        const origId = cleanStr(data.OriginatorConversationID, 80);
        if (!b2cRes.ok || !convId) {
          res.status(502).json({
            error: errorText || 'Safaricom B2C request failed. Funds remain safely reserved.',
          });
          return;
        }
        const settled = await settleWithdrawalOutcome({
          withdrawalId,
          outcome: 'processing_b2c',
          darajaConversationId: convId,
          darajaOriginatorId: origId,
          resultDesc: 'Submitted to Safaricom Daraja B2C — awaiting callback.',
          ...actor,
        });
        res.json(settled);
      } catch (err) {
        res.status(502).json({
          error: err instanceof Error ? err.message : 'Daraja B2C initiation failed.',
        });
      }
      return;
    }

    res.status(400).json({ error: 'Unsupported withdrawal action.' });
  });

  app.post('/api/admin/referrals/accounts/:userId/freeze', async (req: Request, res: Response) => {
    const auth = await deps.verifyUser(req);
    if (!auth.ok || !auth.user) {
      res.status(auth.status).json({ error: auth.message || 'Sign in required.' });
      return;
    }
    if (!auth.user.isPlatformAdmin) {
      res.status(403).json({ error: 'Platform Admin access required.' });
      return;
    }
    const body = (req.body ?? {}) as { freeze?: unknown; reason?: unknown };
    const result = await setReferralAccountFreezeAdmin(
      cleanStr(req.params.userId, 80),
      Boolean(body.freeze),
      cleanStr(body.reason, 240),
      { userId: auth.user.userId, label: auth.user.name || 'Platform Admin' }
    );
    if (!result.ok) {
      res.status(404).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  app.post('/api/admin/referrals/commissions/:id/reverse', async (req: Request, res: Response) => {
    const auth = await deps.verifyUser(req);
    if (!auth.ok || !auth.user) {
      res.status(auth.status).json({ error: auth.message || 'Sign in required.' });
      return;
    }
    if (!auth.user.isPlatformAdmin) {
      res.status(403).json({ error: 'Platform Admin access required.' });
      return;
    }
    const body = (req.body ?? {}) as { reason?: unknown };
    const result = await reverseReferralCommission({
      commissionId: cleanStr(req.params.id, 80),
      reason: cleanStr(body.reason, 240) || 'Admin reversal',
      actorUserId: auth.user.userId,
      actorLabel: auth.user.name || 'Platform Admin',
    });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  app.post('/api/admin/referrals/disputes/:id/resolve', async (req: Request, res: Response) => {
    const auth = await deps.verifyUser(req);
    if (!auth.ok || !auth.user) {
      res.status(auth.status).json({ error: auth.message || 'Sign in required.' });
      return;
    }
    if (!auth.user.isPlatformAdmin) {
      res.status(403).json({ error: 'Platform Admin access required.' });
      return;
    }
    const body = (req.body ?? {}) as { status?: unknown; note?: unknown };
    const status =
      body.status === 'dismissed' || body.status === 'investigating'
        ? body.status
        : 'resolved';
    const result = await resolveReferralDisputeAdmin(
      cleanStr(req.params.id, 80),
      status,
      cleanStr(body.note, 400),
      { userId: auth.user.userId, label: auth.user.name || 'Platform Admin' }
    );
    if (!result.ok) {
      res.status(404).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  app.get('/api/admin/referrals/export', async (req: Request, res: Response) => {
    const auth = await deps.verifyUser(req);
    if (!auth.ok || !auth.user) {
      res.status(auth.status).json({ error: auth.message || 'Sign in required.' });
      return;
    }
    if (!auth.user.isPlatformAdmin) {
      res.status(403).json({ error: 'Platform Admin access required.' });
      return;
    }
    const kind =
      req.query.kind === 'withdrawals' || req.query.kind === 'referrers'
        ? req.query.kind
        : 'commissions';
    const csv = exportReferralsCsv(kind);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="mwalimu-hub-referrals-${kind}.csv"`
    );
    res.send(csv);
  });
}
