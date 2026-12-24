import { saveDoc } from './docs';
import type { DocRecord } from '../types/app';

export interface AddressBookEntry {
  id: string;
  username: string;
  name: string;
  kind: 'staff' | 'learner';
  role?: string;
  phone?: string;
  email?: string;
  tsc?: string;
  county?: string;
  roleDetail?: string;
  emergencyContact?: string;
  guardianName?: string;
  guardianPhone?: string;
  upi?: string;
  photo?: string;
  updatedAt: number;
}

export function cleanEmailValue(raw: unknown): string {
  const val = String(raw ?? '').trim().toLowerCase();
  if (!val || val.endsWith('@mwalimuhub.app')) return '';
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val) ? val : '';
}

export function buildAddressBookEntry(input: {
  id: string;
  username?: string | null;
  name?: string | null;
  kind: 'staff' | 'learner';
  role?: string | null;
  phone?: string | null;
  email?: string | null;
  tsc?: string | null;
  county?: string | null;
  roleDetail?: string | null;
  emergencyContact?: string | null;
  guardianName?: string | null;
  guardianPhone?: string | null;
  upi?: string | null;
  photo?: string | null;
}): AddressBookEntry {
  const entry: AddressBookEntry = {
    id: String(input.id).trim(),
    username: String(input.username ?? '').trim(),
    name: String(input.name ?? input.username ?? 'Contact').trim(),
    kind: input.kind,
    updatedAt: Date.now(),
  };

  const setIf = (key: keyof AddressBookEntry, value: unknown) => {
    const text = String(value ?? '').trim();
    if (text) {
      (entry as unknown as Record<string, unknown>)[key] = text;
    }
  };

  setIf('role', input.role);
  setIf('phone', input.phone);
  setIf('email', cleanEmailValue(input.email));
  setIf('tsc', input.tsc);
  setIf('county', input.county);
  setIf('roleDetail', input.roleDetail);
  setIf('emergencyContact', input.emergencyContact);
  setIf('guardianName', input.guardianName);
  setIf('guardianPhone', input.guardianPhone);
  setIf('upi', input.upi);
  setIf('photo', input.photo);

  return entry;
}

export function getStaffContactField(
  staffContactsDocs: ReadonlyArray<DocRecord<Record<string, unknown>>>,
  field: 'phones' | 'emails' | 'tscs' | 'counties',
  userId?: string | null,
  username?: string | null
): string {
  const main =
    staffContactsDocs.find((d) => d.path === 'staff_contacts/main') ?? staffContactsDocs[0];
  const map = main?.body?.[field];
  if (!map || typeof map !== 'object' || Array.isArray(map)) return '';
  const rec = map as Record<string, unknown>;
  for (const key of [userId, username]) {
    if (!key) continue;
    const val = rec[key];
    if (typeof val === 'string' && val.trim()) return val.trim();
  }
  return '';
}

export async function syncContactToAddressBook(entry: AddressBookEntry): Promise<void> {
  if (!entry.id) return;
  await saveDoc('address_book/main', {
    entries: {
      [entry.id]: entry,
    },
    updatedAt: Date.now(),
  });
}

export async function syncStaffContactMaps(params: {
  id: string;
  username?: string | null;
  phone?: string | null;
  email?: string | null;
  tsc?: string | null;
  county?: string | null;
  entry?: AddressBookEntry;
}): Promise<void> {
  const id = params.id.trim();
  if (!id) return;

  const patch: Record<string, unknown> = { updatedAt: Date.now() };
  if (params.phone !== undefined && params.phone !== null && params.phone.trim()) {
    patch.phones = { [id]: params.phone.trim() };
  }
  const email = cleanEmailValue(params.email);
  if (email) {
    patch.emails = { [id]: email };
  }
  if (params.tsc !== undefined && params.tsc !== null && params.tsc.trim()) {
    patch.tscs = { [id]: params.tsc.trim() };
  }
  if (params.county !== undefined && params.county !== null && params.county.trim()) {
    patch.counties = { [id]: params.county.trim() };
  }
  if (params.entry) {
    patch.addressBook = { [id]: params.entry };
  }

  await saveDoc('staff_contacts/main', patch);
}

export interface SaveCompleteProfilePayload {
  userId: string;
  username?: string | null;
  role?: string | null;
  schoolId?: string | null;
  learnerId?: string | null;
  fullName: string;
  phone: string;
  email: string;
  county: string;
  roleDetail: string;
  guardianName: string;
  guardianPhone: string;
  tsc: string;
  photo: string;
  bio: string;
  kemisCode?: string;
  upiOrTsc?: string;
  completed: boolean;
  deferred: boolean;
  pct: number;
}

export interface SaveCompleteProfileResult {
  ok: boolean;
  updated: {
    profile: boolean;
    completion: boolean;
    staffContacts: boolean;
    addressBook: boolean;
    learner: boolean;
  };
  warnings: string[];
}

export async function saveCompleteProfile(
  payload: SaveCompleteProfilePayload
): Promise<SaveCompleteProfileResult> {
  const { SUPABASE_ANON_KEY, supabase } = await import('./supabase');
  const { callEdgeFunction } = await import('./api');

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (SUPABASE_ANON_KEY) {
    headers['x-supabase-apikey'] = SUPABASE_ANON_KEY;
  }
  try {
    const { data } = await supabase.auth.getSession();
    if (data.session?.access_token) {
      headers.Authorization = `Bearer ${data.session.access_token}`;
    }
  } catch {
    // Fallback handled below
  }

  const isStudent = payload.role === 'student';
  const updated = {
    profile: false,
    completion: false,
    staffContacts: false,
    addressBook: false,
    learner: false,
  };
  const warnings: string[] = [];

  // Primary path: authoritative server endpoint that updates profiles, auth metadata,
  // profile_completion, staff_contacts/main, address_book/main, and learner record.
  if (headers.Authorization) {
    try {
      const res = await fetch('/api/profile/complete', {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const json = (await res.json()) as SaveCompleteProfileResult;
        if (json.updated) {
          updated.profile = Boolean(json.updated.profile);
          updated.completion = Boolean(json.updated.completion);
          updated.staffContacts = Boolean(json.updated.staffContacts);
          updated.addressBook = Boolean(json.updated.addressBook);
          updated.learner = Boolean(json.updated.learner);
        }
        const needsSchoolDocs = Boolean(payload.schoolId);
        const allExpectedUpdated =
          updated.profile &&
          (!needsSchoolDocs ||
            (updated.completion &&
              updated.addressBook &&
              (isStudent ? !payload.learnerId || updated.learner : updated.staffContacts)));
        if (json.ok && allExpectedUpdated) {
          return json;
        }
      } else if (res.status === 400) {
        const errJson = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errJson.error || 'Please check the details you entered.');
      }
    } catch (err) {
      if (err instanceof Error && /unsupported|oversized|valid email|check the details/i.test(err.message)) {
        throw err;
      }
      // Fall through to client-side Supabase fallback for any unfinished targets
    }
  }

  const cleanEmail = cleanEmailValue(payload.email);

  const entry = buildAddressBookEntry({
    id: payload.userId,
    username: payload.username,
    name: payload.fullName,
    kind: isStudent ? 'learner' : 'staff',
    role: payload.role,
    phone: payload.phone,
    email: cleanEmail,
    tsc: isStudent ? undefined : payload.tsc,
    county: payload.county,
    roleDetail: payload.roleDetail,
    emergencyContact: isStudent ? undefined : payload.guardianName,
    guardianName: isStudent ? payload.guardianName : undefined,
    guardianPhone: isStudent ? payload.guardianPhone : undefined,
    upi: isStudent ? payload.upiOrTsc : undefined,
    photo: payload.photo,
  });

  // Update main profile via Supabase Edge Function or direct patch (works even when schoolId is null)
  if (!updated.profile) {
    if (!isStudent) {
      try {
        await callEdgeFunction('api', {
          action: 'update_me',
          name: payload.fullName.trim(),
          username: payload.username || undefined,
          photo: payload.photo.trim() || null,
          tsc: payload.tsc.trim() || null,
        });
        updated.profile = true;
      } catch {
        try {
          const patch: Record<string, unknown> = {};
          if (payload.fullName.trim()) patch.name = payload.fullName.trim();
          patch.photo = payload.photo.trim() || null;
          if (payload.tsc.trim()) patch.tsc = payload.tsc.trim();
          if (cleanEmail) patch.recovery_email = cleanEmail;
          const { error } = await supabase
            .from('profiles')
            .update(patch)
            .eq('id', payload.userId);
          if (!error) {
            updated.profile = true;
          } else {
            warnings.push('Could not update profile record.');
          }
        } catch {
          warnings.push('Could not update profile record.');
        }
      }
    } else if (payload.photo.trim() || cleanEmail || payload.fullName.trim()) {
      try {
        const patch: Record<string, unknown> = {};
        if (payload.photo.trim()) patch.photo = payload.photo.trim();
        if (cleanEmail) patch.recovery_email = cleanEmail;
        const { error } = await supabase.from('profiles').update(patch).eq('id', payload.userId);
        if (!error) updated.profile = true;
      } catch {
        // Non-fatal for learner profile patch
      }
    }
  }

  // School-scoped documents: only run fallback for targets that were NOT already updated server-side
  if (payload.schoolId) {
    if (!updated.completion) {
      try {
        await saveDoc(`profile_completion/user_${payload.userId}`, {
          fullName: payload.fullName.trim(),
          phone: payload.phone.trim(),
          email: cleanEmail,
          county: payload.county.trim(),
          roleDetail: payload.roleDetail.trim(),
          guardianName: payload.guardianName.trim(),
          guardianPhone: payload.guardianPhone.trim(),
          tsc: payload.tsc.trim(),
          photo: payload.photo.trim(),
          bio: payload.bio.trim(),
          kemisCode: isStudent ? (payload.kemisCode ?? '').trim() : '',
          upiOrTsc: isStudent ? (payload.upiOrTsc ?? '').trim() : '',
          completed: payload.completed,
          deferred: payload.deferred,
          pct: payload.pct,
          completedAt: payload.completed ? Date.now() : null,
          updatedAt: Date.now(),
        });
        updated.completion = true;
      } catch {
        warnings.push('Could not save profile completion progress.');
      }
    }

    if (!isStudent && !updated.staffContacts) {
      try {
        await syncStaffContactMaps({
          id: payload.userId,
          username: payload.username,
          phone: payload.phone,
          email: cleanEmail,
          tsc: payload.tsc,
          county: payload.county,
          entry,
        });
        updated.staffContacts = true;
      } catch {
        warnings.push('Could not update staff contacts.');
      }
    }

    if (!updated.addressBook) {
      try {
        await syncContactToAddressBook(entry);
        updated.addressBook = true;
      } catch {
        warnings.push('Could not add contact to school address book.');
      }
    }

    if (isStudent && payload.learnerId && !updated.learner) {
      try {
        await saveDoc(`learners/${payload.learnerId}`, {
          ...(payload.guardianPhone.trim() || payload.phone.trim()
            ? { phone: payload.guardianPhone.trim() || payload.phone.trim() }
            : {}),
          ...(payload.guardianName.trim() ? { guardian: payload.guardianName.trim() } : {}),
          ...(cleanEmail ? { email: cleanEmail } : {}),
          ...(payload.county.trim() ? { county: payload.county.trim() } : {}),
          ...(payload.upiOrTsc?.trim() ? { upi: payload.upiOrTsc.trim() } : {}),
          ...(payload.photo.trim() ? { photo: payload.photo.trim() } : {}),
          updatedAt: Date.now(),
        });
        updated.learner = true;
      } catch {
        warnings.push('Learner record sync requires teacher approval.');
      }
    }
  }

  return {
    ok:
      updated.profile ||
      updated.completion ||
      updated.staffContacts ||
      updated.addressBook ||
      updated.learner,
    updated,
    warnings,
  };
}

