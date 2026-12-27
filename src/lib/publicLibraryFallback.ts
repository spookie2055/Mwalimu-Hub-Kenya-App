import { supabase } from './supabase';
import type {
  PlatformProfitPayout,
  PublicLibraryItem,
  PublicLibraryTaxConfig,
  SellerPayoutRequest,
  SellerSalesLedgerEntry,
  SellerWalletRecord,
} from './wafulaApi';

const DEFAULT_TAX_PERCENT = 15;

function roundMoney(v: number): number {
  return Math.round((Number.isFinite(v) ? v : 0) * 100) / 100;
}

function normalizeKenyaPhone(raw: string): string | null {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (/^254[17]\d{8}$/.test(digits)) return digits;
  if (/^0[17]\d{8}$/.test(digits)) return `254${digits.slice(1)}`;
  if (/^[17]\d{8}$/.test(digits)) return `254${digits}`;
  return null;
}

function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 7) return '***';
  return `${digits.slice(0, 4)} *** ${digits.slice(-3)}`;
}

async function getCurrentSessionProfile(): Promise<{
  userId: string;
  schoolId: string;
  role: 'student' | 'teacher' | 'admin';
  name: string;
  isAdmin: boolean;
}> {
  const { data: userData, error: userErr } = await supabase.auth.getUser();
  if (userErr || !userData.user) {
    throw new Error('Please sign in again to continue.');
  }
  const { data: prof, error: profErr } = await supabase
    .from('profiles')
    .select('id, school_id, role, name, username')
    .eq('id', userData.user.id)
    .maybeSingle();

  if (profErr || !prof) {
    throw new Error('Could not load your account profile.');
  }

  const roleRaw = String(prof.role ?? '').trim().toLowerCase();
  const isAdmin =
    roleRaw === 'admin' ||
    roleRaw === 'head' ||
    roleRaw === 'headteacher' ||
    roleRaw === 'head_teacher' ||
    roleRaw === 'school_admin' ||
    roleRaw === 'super_admin';
  const role: 'student' | 'teacher' | 'admin' =
    roleRaw === 'student' ? 'student' : isAdmin ? 'admin' : 'teacher';

  if (!prof.school_id) {
    throw new Error('Select a school workspace before using Seller Wallet.');
  }

  return {
    userId: String(prof.id),
    schoolId: String(prof.school_id),
    role,
    name: String(prof.name ?? prof.username ?? 'Mwalimu Hub Educator'),
    isAdmin,
  };
}

async function readSettingsBody(schoolId: string): Promise<Record<string, unknown>> {
  const { data } = await supabase
    .from('docs')
    .select('body')
    .eq('school', schoolId)
    .eq('path', 'school/settings')
    .maybeSingle();
  return (data?.body && typeof data.body === 'object' ? data.body : {}) as Record<string, unknown>;
}

async function readSellerWallets(schoolId: string): Promise<SellerWalletRecord[]> {
  const { data, error } = await supabase
    .from('docs')
    .select('path, body')
    .eq('school', schoolId)
    .eq('coll', 'seller_wallets');
  if (error || !Array.isArray(data)) return [];
  return data
    .map((row) => row.body as unknown as SellerWalletRecord | null)
    .filter((w): w is SellerWalletRecord => Boolean(w && typeof w === 'object' && w.userId));
}

async function writeSellerWallet(schoolId: string, record: SellerWalletRecord): Promise<SellerWalletRecord> {
  const { error } = await supabase.from('docs').upsert(
    {
      school: schoolId,
      path: `seller_wallets/${record.userId}`,
      coll: 'seller_wallets',
      body: record as unknown as Record<string, unknown>,
    },
    { onConflict: 'school,path' }
  );
  if (error) {
    throw new Error(
      error.code === 'PT403' || error.code === '42501'
        ? 'Your school permissions do not allow saving Seller Wallet records yet. Ask the Head Teacher or contact support.'
        : error.message || 'Could not save Seller Wallet record.'
    );
  }
  return record;
}

export async function fallbackGetSellerWalletMe(): Promise<{
  ok: boolean;
  wallet: SellerWalletRecord | null;
  taxPercent: number;
  resources: PublicLibraryItem[];
  sales: SellerSalesLedgerEntry[];
  payouts: SellerPayoutRequest[];
}> {
  const me = await getCurrentSessionProfile();
  if (me.role === 'student') {
    throw new Error('Seller Wallets are only available to teachers and school administrators.');
  }
  const [settings, wallets, payoutsRes, libraryRes] = await Promise.all([
    readSettingsBody(me.schoolId),
    readSellerWallets(me.schoolId),
    supabase.from('docs').select('body').eq('school', me.schoolId).eq('coll', 'seller_payouts'),
    supabase.from('docs').select('body').eq('school', me.schoolId).eq('coll', 'library'),
  ]);

  const taxCfg = settings.publicLibraryTaxConfig as Partial<PublicLibraryTaxConfig> | undefined;
  const taxPercent =
    taxCfg && Number.isFinite(Number(taxCfg.taxPercent))
      ? Math.max(0, Math.min(50, roundMoney(Number(taxCfg.taxPercent))))
      : DEFAULT_TAX_PERCENT;

  const wallet = wallets.find((w) => w.userId === me.userId) ?? null;
  const payouts = Array.isArray(payoutsRes.data)
    ? payoutsRes.data
        .map((r) => r.body as unknown as SellerPayoutRequest | null)
        .filter((p): p is SellerPayoutRequest => Boolean(p && p.sellerUserId === me.userId))
        .sort((a, b) => Date.parse(b.requestedAt || '') - Date.parse(a.requestedAt || ''))
    : [];

  const resources: PublicLibraryItem[] = Array.isArray(libraryRes.data)
    ? libraryRes.data
        .map((r) => r.body as Record<string, unknown> | null)
        .filter(
          (b): b is Record<string, unknown> =>
            Boolean(
              b &&
                String(b.owner ?? '') === me.userId &&
                (b.publishDestination === 'public_library' || b.publishDestination === 'both')
            )
        )
        .map((b, idx) => ({
          id: String(b.publicResourceId ?? `pub_${idx}`),
          slug: String(b.publicResourceId ?? `pub_${idx}`),
          sellerUserId: me.userId,
          sellerName: String(b.byName ?? me.name),
          title: String(b.title ?? 'Untitled resource'),
          shortDescription: String(b.desc ?? '').slice(0, 300),
          fullDescription: String(b.desc ?? ''),
          category: 'teacher_resources',
          gradeLevel: String(b.grade ?? 'All Grades'),
          learningArea: String(b.subj ?? 'General'),
          format: b.file ? 'PDF' : b.url ? 'Video' : 'Notes',
          authorOrPublisher: String(b.byName ?? me.name),
          copyrightHolder: String(b.byName ?? me.name),
          licenseType: b.publicPricingMode === 'paid' ? 'View-Only License (Paid)' : 'View-Only Open Access',
          licenseNotes: 'View-only inside Mwalimu Hub.',
          accessModel: b.publicPricingMode === 'paid' ? 'paid_read' : 'free',
          priceKes: Number(b.publicPriceKes ?? 0) || 0,
          isDownloadable: false,
          previewText: String(b.notes ?? b.desc ?? '').slice(0, 600),
          fileName: String(b.fileName ?? ''),
          externalUrl: '',
          thumbnailUrl: '',
          isPublished: true,
          isFeatured: false,
          viewCount: 0,
          downloadCount: 0,
          previewCount: 0,
          publishedAt: b.ts ? new Date(Number(b.ts)).toISOString() : null,
          updatedAt: new Date(Number(b.updatedAt ?? b.ts ?? Date.now())).toISOString(),
        }))
    : [];

  return { ok: true, wallet, taxPercent, resources, sales: [], payouts };
}

export async function fallbackApplySellerWallet(payload: {
  displayName: string;
  phone: string;
  bio?: string;
}): Promise<{ ok: boolean; wallet: SellerWalletRecord }> {
  const me = await getCurrentSessionProfile();
  if (me.role === 'student') {
    throw new Error('Only teachers and administrators can apply for a Seller Wallet.');
  }
  const displayName = payload.displayName.trim().slice(0, 120);
  if (!displayName) throw new Error('Enter your educator / publisher display name.');
  const phone = normalizeKenyaPhone(payload.phone);
  if (!phone) throw new Error('Enter a valid Kenyan M-Pesa phone number (e.g. 0712345678).');

  const wallets = await readSellerWallets(me.schoolId);
  const existing = wallets.find((w) => w.userId === me.userId);
  const now = new Date().toISOString();
  const record: SellerWalletRecord = existing
    ? {
        ...existing,
        displayName,
        phoneMasked: maskPhone(phone),
        bio: (payload.bio ?? '').trim().slice(0, 400),
        status: existing.status === 'rejected' ? (me.isAdmin ? 'approved' : 'pending') : existing.status,
        appliedAt: existing.status === 'rejected' ? now : existing.appliedAt,
        reviewNote: existing.status === 'rejected' ? '' : existing.reviewNote,
      }
    : {
        userId: me.userId,
        displayName,
        schoolId: me.schoolId,
        phoneMasked: maskPhone(phone),
        bio: (payload.bio ?? '').trim().slice(0, 400),
        status: me.isAdmin ? 'approved' : 'pending',
        balanceKes: 0,
        grossEarningsKes: 0,
        taxWithheldKes: 0,
        netEarningsKes: 0,
        totalSalesCount: 0,
        appliedAt: now,
        reviewedAt: me.isAdmin ? now : null,
        reviewedBy: me.isAdmin ? me.userId : null,
        reviewNote: me.isAdmin ? 'Auto-approved school administrator.' : '',
      };

  const saved = await writeSellerWallet(me.schoolId, record);
  return { ok: true, wallet: saved };
}

export async function fallbackRequestSellerPayout(payload: {
  amountKes: number;
  phone: string;
}): Promise<{ ok: boolean; payout: SellerPayoutRequest; wallet: SellerWalletRecord }> {
  const me = await getCurrentSessionProfile();
  const amountKes = roundMoney(Number(payload.amountKes));
  const phone = normalizeKenyaPhone(payload.phone);
  if (!phone) throw new Error('Enter a valid Kenyan M-Pesa number for payout.');
  if (!Number.isFinite(amountKes) || amountKes < 50) {
    throw new Error('Minimum payout request is KSh 50.');
  }
  const wallets = await readSellerWallets(me.schoolId);
  const wallet = wallets.find((w) => w.userId === me.userId);
  if (!wallet || wallet.status !== 'approved') {
    throw new Error('An approved Seller Wallet is required to request a payout.');
  }
  if (amountKes > wallet.balanceKes) {
    throw new Error(`Requested amount exceeds your available balance (KSh ${wallet.balanceKes}).`);
  }

  const nextWallet: SellerWalletRecord = {
    ...wallet,
    balanceKes: roundMoney(wallet.balanceKes - amountKes),
  };
  const payout: SellerPayoutRequest = {
    id: `pay_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    sellerUserId: wallet.userId,
    sellerName: wallet.displayName,
    amountKes,
    phoneMasked: maskPhone(phone),
    status: 'pending',
    requestedAt: new Date().toISOString(),
    processedAt: null,
    processedBy: null,
  };

  await writeSellerWallet(me.schoolId, nextWallet);
  const { error } = await supabase.from('docs').upsert(
    {
      school: me.schoolId,
      path: `seller_payouts/${payout.id}`,
      coll: 'seller_payouts',
      body: payout as unknown as Record<string, unknown>,
    },
    { onConflict: 'school,path' }
  );
  if (error) throw new Error(error.message || 'Could not submit payout request.');

  return { ok: true, payout, wallet: nextWallet };
}

export async function fallbackGetAdminSellerWalletOverview(): Promise<{
  ok: boolean;
  isPlatformAdmin?: boolean;
  platformPayoutsMigrationRequired?: boolean;
  taxConfig: PublicLibraryTaxConfig;
  totals: {
    totalSellers: number;
    approvedSellers: number;
    pendingApplications: number;
    totalSellerBalanceKes: number;
    grossSalesKes: number;
    totalTaxWithheldKes: number;
    netCreditedSellersKes: number;
    totalSalesCount: number;
    pendingPayoutsKes: number;
    platformWithdrawnKes?: number;
    platformAvailableProfitKes?: number;
  };
  wallets: SellerWalletRecord[];
  salesLedger: SellerSalesLedgerEntry[];
  payoutRequests: SellerPayoutRequest[];
  platformPayouts?: PlatformProfitPayout[];
}> {
  const me = await getCurrentSessionProfile();
  if (!me.isAdmin) throw new Error('Administrator access required.');

  const [settings, wallets, payoutsRes] = await Promise.all([
    readSettingsBody(me.schoolId),
    readSellerWallets(me.schoolId),
    supabase.from('docs').select('body').eq('school', me.schoolId).eq('coll', 'seller_payouts'),
  ]);

  const rawTax = settings.publicLibraryTaxConfig as Partial<PublicLibraryTaxConfig> | undefined;
  const taxConfig: PublicLibraryTaxConfig = {
    taxPercent:
      rawTax && Number.isFinite(Number(rawTax.taxPercent))
        ? Math.max(0, Math.min(50, roundMoney(Number(rawTax.taxPercent))))
        : DEFAULT_TAX_PERCENT,
    updatedAt: rawTax?.updatedAt || new Date().toISOString(),
    updatedBy: rawTax?.updatedBy || 'system',
  };

  const payoutRequests = Array.isArray(payoutsRes.data)
    ? payoutsRes.data
        .map((r) => r.body as unknown as SellerPayoutRequest | null)
        .filter((p): p is SellerPayoutRequest => Boolean(p && p.id))
    : [];

  return {
    ok: true,
    isPlatformAdmin: false,
    platformPayoutsMigrationRequired: false,
    taxConfig,
    totals: {
      totalSellers: wallets.length,
      approvedSellers: wallets.filter((w) => w.status === 'approved').length,
      pendingApplications: wallets.filter((w) => w.status === 'pending').length,
      totalSellerBalanceKes: roundMoney(wallets.reduce((s, w) => s + w.balanceKes, 0)),
      grossSalesKes: roundMoney(wallets.reduce((s, w) => s + w.grossEarningsKes, 0)),
      totalTaxWithheldKes: roundMoney(wallets.reduce((s, w) => s + w.taxWithheldKes, 0)),
      netCreditedSellersKes: roundMoney(wallets.reduce((s, w) => s + w.netEarningsKes, 0)),
      totalSalesCount: wallets.reduce((s, w) => s + w.totalSalesCount, 0),
      pendingPayoutsKes: roundMoney(
        payoutRequests.filter((p) => p.status === 'pending').reduce((s, p) => s + p.amountKes, 0)
      ),
      platformWithdrawnKes: 0,
      platformAvailableProfitKes: 0,
    },
    wallets,
    salesLedger: [],
    payoutRequests,
    platformPayouts: [],
  };
}

export async function fallbackReviewSellerApplication(
  userId: string,
  status: 'approved' | 'rejected',
  note?: string
): Promise<{ ok: boolean; wallet: SellerWalletRecord }> {
  const me = await getCurrentSessionProfile();
  if (!me.isAdmin) throw new Error('Administrator access required.');
  const wallets = await readSellerWallets(me.schoolId);
  const existing = wallets.find((w) => w.userId === userId);
  if (!existing) throw new Error('Seller wallet application not found.');

  const updated: SellerWalletRecord = {
    ...existing,
    status,
    reviewedAt: new Date().toISOString(),
    reviewedBy: me.userId,
    reviewNote: (note ?? '').trim().slice(0, 280),
  };
  await writeSellerWallet(me.schoolId, updated);
  return { ok: true, wallet: updated };
}

export async function fallbackUpdateTaxConfig(taxPercent: number): Promise<{
  ok: boolean;
  taxConfig: PublicLibraryTaxConfig;
}> {
  const me = await getCurrentSessionProfile();
  if (!me.isAdmin) throw new Error('Administrator access required.');
  const pct = roundMoney(Number(taxPercent));
  if (!Number.isFinite(pct) || pct < 0 || pct > 50) {
    throw new Error('Tax percentage must be between 0% and 50%.');
  }
  const existing = await readSettingsBody(me.schoolId);
  const taxConfig: PublicLibraryTaxConfig = {
    taxPercent: pct,
    updatedAt: new Date().toISOString(),
    updatedBy: me.userId,
  };
  const { error } = await supabase.from('docs').upsert(
    {
      school: me.schoolId,
      path: 'school/settings',
      coll: 'school',
      body: { ...existing, publicLibraryTaxConfig: taxConfig },
    },
    { onConflict: 'school,path' }
  );
  if (error) throw new Error(error.message || 'Could not update tax rate.');
  return { ok: true, taxConfig };
}

export async function fallbackPublishTeacherPublicLibrary(
  payload: Record<string, unknown>
): Promise<{ ok: boolean; resource: PublicLibraryItem; taxPercent: number }> {
  const me = await getCurrentSessionProfile();
  if (me.role === 'student') {
    throw new Error('Only teachers and administrators can publish to the Public Library.');
  }
  const pricingMode = String(payload.pricingMode ?? '').toLowerCase() === 'paid' ? 'paid' : 'free';
  const priceKes = pricingMode === 'paid' ? roundMoney(Number(payload.priceKes)) : 0;

  const settings = await readSettingsBody(me.schoolId);
  const rawTax = settings.publicLibraryTaxConfig as Partial<PublicLibraryTaxConfig> | undefined;
  const taxPercent =
    rawTax && Number.isFinite(Number(rawTax.taxPercent))
      ? Math.max(0, Math.min(50, roundMoney(Number(rawTax.taxPercent))))
      : DEFAULT_TAX_PERCENT;

  if (priceKes > 0) {
    const wallets = await readSellerWallets(me.schoolId);
    const wallet = wallets.find((w) => w.userId === me.userId);
    if (!wallet || wallet.status !== 'approved') {
      throw new Error(
        'An approved Seller Wallet is required to publish a paid resource. Apply in My Wallet → Seller Wallet first, or publish it as Free.'
      );
    }
  }

  const now = new Date().toISOString();
  const title = String(payload.title ?? 'Untitled resource').trim().slice(0, 180);
  const sourcePath = String(payload.sourceSchoolDocPath ?? '').trim();
  const id = `pl_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  if (sourcePath) {
    const { data: existingDoc } = await supabase
      .from('docs')
      .select('body')
      .eq('school', me.schoolId)
      .eq('path', sourcePath)
      .maybeSingle();
    if (existingDoc?.body && typeof existingDoc.body === 'object') {
      await supabase.from('docs').upsert(
        {
          school: me.schoolId,
          path: sourcePath,
          coll: 'library',
          body: {
            ...(existingDoc.body as Record<string, unknown>),
            publicResourceId: id,
            publicPublishedAt: now,
            publicPublishMode: 'school_synced',
          },
        },
        { onConflict: 'school,path' }
      );
    }
  }

  const resource: PublicLibraryItem = {
    id,
    slug: id,
    sellerUserId: me.userId,
    sellerName: String(payload.sellerName ?? me.name),
    title,
    shortDescription: String(payload.shortDescription ?? '').slice(0, 320),
    fullDescription: String(payload.fullDescription ?? ''),
    category: 'teacher_resources',
    gradeLevel: String(payload.gradeLevel ?? 'All Grades'),
    learningArea: String(payload.learningArea ?? 'General'),
    format: String(payload.format ?? 'PDF'),
    authorOrPublisher: String(payload.sellerName ?? me.name),
    copyrightHolder: String(payload.sellerName ?? me.name),
    licenseType: priceKes > 0 ? 'View-Only License (Paid)' : 'View-Only Open Access',
    licenseNotes: 'Protected view-only access inside Mwalimu Hub.',
    accessModel: priceKes > 0 ? 'paid_read' : 'free',
    priceKes,
    isDownloadable: false,
    previewText: String(payload.previewText ?? '').slice(0, 600),
    fileName: String(payload.fileName ?? ''),
    externalUrl: '',
    thumbnailUrl: '',
    isPublished: true,
    isFeatured: false,
    viewCount: 0,
    downloadCount: 0,
    previewCount: 0,
    publishedAt: now,
    updatedAt: now,
  };

  return { ok: true, resource, taxPercent };
}
