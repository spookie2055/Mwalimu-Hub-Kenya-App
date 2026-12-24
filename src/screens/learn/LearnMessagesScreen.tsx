import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCheck, Mail, MailOpen, PenSquare } from 'lucide-react';
import { ProductLogo } from '../../components/brand/ProductLogo';
import { ComposeMessageModal } from '../../components/learn/ComposeMessageModal';
import { M3PullToRefresh } from '../../components/m3/M3PullToRefresh';
import {
  EmptyState,
  Fab,
  GlassCard,
  Pill,
  Sheet,
  Skeleton,
  StatGrid,
  StatTile,
} from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useDocs } from '../../hooks/useDocs';
import { formatShortDate, isNoticeRead, parseDateMs } from '../../lib/learnHelpers';
import { markNoticesAsRead, useReadReceiptsVersion } from '../../lib/readStateStore';
import { fetchAllRows, supabase } from '../../lib/supabase';
import { getStaffRolesMap } from '../../lib/staffRoles';
import { getRoleInitials, resolveTeacherRoleLabel } from '../../lib/teacherRoleLabel';
import type { DocRecord, UserProfile } from '../../types/app';

function formatDayHeader(ms: number): string {
  const d = new Date(ms);
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const dStart = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  if (dStart === todayStart) return 'Today';
  if (dStart === todayStart - 86_400_000) return 'Yesterday';
  return d.toLocaleDateString('en-KE', { weekday: 'short', day: 'numeric', month: 'short' });
}

function formatTimeOnly(ms: number): string {
  return new Date(ms).toLocaleTimeString('en-KE', { hour: '2-digit', minute: '2-digit' });
}

// [5] Communications (Google Messages / WhatsApp style): day-grouped bubbles, avatars, verification ticks,
// role-label-only teacher display (never real teacher name), immediate unread badge clearance.
export function LearnMessagesScreen() {
  const { profile, activeSchoolId } = useAuth();
  const { showError } = useToast();
  const { docs: noticeDocs, loading, refetch } = useDocs('notices');
  const { docs: schoolDocs } = useDocs('school');
  const { docs: staffContactsDocs } = useDocs('staff_contacts');
  const readVersion = useReadReceiptsVersion();

  const [staffProfiles, setStaffProfiles] = useState<Map<string, UserProfile>>(() => new Map());
  const [optimisticRead, setOptimisticRead] = useState<Set<string>>(() => new Set());
  const [selectedNotice, setSelectedNotice] = useState<DocRecord<Record<string, unknown>> | null>(
    null
  );
  const [composeOpen, setComposeOpen] = useState(false);

  const loadStaff = useCallback(async () => {
    if (!activeSchoolId) return;
    try {
      const rows = await fetchAllRows<UserProfile>(async (from, to) => {
        const res = await supabase
          .from('profiles')
          .select('id, username, role, trole, cgrade, assign')
          .eq('school_id', activeSchoolId)
          .in('role', ['teacher', 'admin'])
          .range(from, to);
        return {
          data: (res.data ?? null) as unknown as UserProfile[] | null,
          error: res.error,
        };
      });
      const map = new Map<string, UserProfile>();
      for (const r of rows) map.set(r.id, r);
      setStaffProfiles(map);
    } catch {
      // Non-fatal fallback
    }
  }, [activeSchoolId]);

  useEffect(() => {
    void loadStaff();
  }, [loadStaff]);

  const dosIdSet = useMemo(() => {
    const sb = schoolDocs.find((d) => d.path === 'school/settings')?.body ?? {};
    const s = new Set<string>();
    if (typeof sb.dos === 'string' && sb.dos.trim()) s.add(sb.dos.trim());
    if (Array.isArray(sb.dosIds)) sb.dosIds.forEach((v) => v && s.add(String(v)));
    return s;
  }, [schoolDocs]);

  const staffRolesMap = useMemo(
    () => getStaffRolesMap(staffContactsDocs),
    [staffContactsDocs]
  );

  const sortedNotices = useMemo(() => {
    return [...noticeDocs].sort((a, b) => {
      const ta = parseDateMs(a.body?.created_at ?? a.body?.date ?? a.body?.ts) ?? 0;
      const tb = parseDateMs(b.body?.created_at ?? b.body?.date ?? b.body?.ts) ?? 0;
      return tb - ta;
    });
  }, [noticeDocs]);

  // Group chronologically (oldest->newest inside day groups) in Google Messages style
  const groupedDays = useMemo(() => {
    const chronological = [...sortedNotices].reverse();
    const groups: Array<{ day: string; items: DocRecord<Record<string, unknown>>[] }> = [];
    for (const doc of chronological) {
      const ms = parseDateMs(doc.body?.ts ?? doc.body?.created_at ?? doc.body?.date) ?? Date.now();
      const dayLabel = formatDayHeader(ms);
      const last = groups[groups.length - 1];
      if (!last || last.day !== dayLabel) {
        groups.push({ day: dayLabel, items: [doc] });
      } else {
        last.items.push(doc);
      }
    }
    return groups;
  }, [sortedNotices]);

  const getSenderRoleLabel = (body: Record<string, unknown>): string => {
    const byId = String(body.by ?? body.senderId ?? '');
    const senderProf = staffProfiles.get(byId);
    if (body.byRoleLabel && typeof body.byRoleLabel === 'string') {
      return body.byRoleLabel.replace(/\bfacilitator\b/gi, 'Teacher');
    }
    return resolveTeacherRoleLabel(senderProf, dosIdSet, body.role, staffRolesMap);
  };

  const handleOpenNotice = async (doc: DocRecord<Record<string, unknown>>) => {
    setSelectedNotice(doc);
    const alreadyRead =
      readVersion >= 0 && isNoticeRead(doc, profile, optimisticRead);
    if (alreadyRead) return;

    // [UX] Mark read immediately in local store + server RPC
    setOptimisticRead((prev) => {
      const next = new Set(prev);
      next.add(doc.path);
      return next;
    });
    void markNoticesAsRead(profile?.id, [doc]);

    try {
      const { error } = await supabase.rpc('mark_read', { p_notice: doc.path });
      if (error) throw error;
      void refetch();
    } catch (err) {
      showError(err);
    }
  };

  const unreadCount = useMemo(
    () =>
      readVersion >= 0
        ? sortedNotices.filter((d) => !isNoticeRead(d, profile, optimisticRead)).length
        : 0,
    [sortedNotices, profile, optimisticRead, readVersion]
  );

  return (
    <M3PullToRefresh onRefresh={refetch}>
      <div className="space-y-4 pb-24">
        {!loading && sortedNotices.length > 0 && (
          <StatGrid>
            <StatTile icon={MailOpen} label="Messages & notices" value={sortedNotices.length} />
            <StatTile
              icon={Mail}
              label="Unread"
              value={unreadCount}
              delta={unreadCount > 0 ? 'New' : undefined}
              deltaTone="gold"
              gradientClass="bg-gradient-to-b from-[#d9a21b] to-[#b58107]"
            />
          </StatGrid>
        )}

        {loading ? (
          <Skeleton variant="listRow" count={4} />
        ) : sortedNotices.length === 0 ? (
          <EmptyState
            icon={MailOpen}
            title="No messages yet"
            description="Notices from your school and replies from teachers will appear here."
            actionLabel="Message teacher"
            onAction={() => setComposeOpen(true)}
          />
        ) : (
          <GlassCard padding="md" className="space-y-4">
            {groupedDays.map((group) => (
              <div key={group.day} className="space-y-3">
                <div className="flex justify-center">
                  <span className="px-3 py-0.5 rounded-full bg-[var(--mh-bg-2)] text-[11px] font-bold text-[var(--mh-muted)]">
                    {group.day}
                  </span>
                </div>

                {group.items.map((doc) => {
                  const body = doc.body ?? {};
                  const read = isNoticeRead(doc, profile, optimisticRead);
                  const isMine = body.by === profile?.id;
                  const title = String(body.title ?? body.subject ?? 'School notice');
                  // [5] NEVER show teacher's real name — role label only!
                  const senderLabel = isMine ? 'You' : getSenderRoleLabel(body);
                  const initials = getRoleInitials(senderLabel);
                  const ms =
                    parseDateMs(body.ts ?? body.created_at ?? body.date) ?? Date.now();
                  const preview = String(body.text ?? body.message ?? body.body ?? '').trim();

                  return (
                    <div
                      key={doc.path}
                      className={`flex items-end gap-2.5 ${
                        isMine ? 'justify-end' : 'justify-start'
                      }`}
                    >
                      {!isMine && (
                        <div className="h-9 w-9 rounded-full bg-[var(--mh-primary)] text-white text-xs font-extrabold flex items-center justify-center shrink-0">
                          {initials}
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => void handleOpenNotice(doc)}
                        className={`max-w-[85%] sm:max-w-[75%] text-left rounded-[20px] px-4 py-3 space-y-1.5 border transition-colors ${
                          isMine
                            ? 'rounded-br-[6px] bg-[var(--mh-primary)] text-white border-transparent'
                            : read
                            ? 'rounded-bl-[6px] bg-[var(--mh-surface-solid)] border-[var(--mh-line)] text-[var(--mh-text)]'
                            : 'rounded-bl-[6px] bg-[var(--mh-me-bg)] border-[var(--mh-primary)]/35 text-[var(--mh-text)]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-3 text-[11px]">
                          <span
                            className={`font-extrabold ${
                              isMine ? 'text-white/95' : 'text-[var(--mh-primary)]'
                            }`}
                          >
                            {senderLabel}
                          </span>
                          {!read && !isMine && (
                            <Pill tone="ae" className="!text-[10px]">
                              New
                            </Pill>
                          )}
                        </div>

                        <p className="text-sm font-extrabold font-[var(--font-head)] break-words">
                          {title}
                        </p>

                        {preview && (
                          <p
                            className={`text-xs sm:text-sm line-clamp-3 break-words ${
                              isMine ? 'text-white/90' : 'text-[var(--mh-muted)]'
                            }`}
                          >
                            {preview}
                          </p>
                        )}

                        <div
                          className={`flex items-center justify-end gap-1.5 text-[10.5px] num ${
                            isMine ? 'text-white/80' : 'text-[var(--mh-muted)]'
                          }`}
                        >
                          <span>{formatTimeOnly(ms)}</span>
                          <CheckCheck
                            className={`h-3.5 w-3.5 ${
                              read ? 'text-sky-500 dark:text-sky-400' : 'opacity-65'
                            }`}
                            aria-label={read ? 'Read' : 'Delivered'}
                          />
                        </div>
                      </button>
                    </div>
                  );
                })}
              </div>
            ))}
          </GlassCard>
        )}

        <Fab
          icon={PenSquare}
          label="Message teacher"
          onClick={() => setComposeOpen(true)}
        />

        {/* Notice Detail Bottom Sheet */}
        <Sheet
          open={Boolean(selectedNotice)}
          onClose={() => setSelectedNotice(null)}
          title={
            selectedNotice
              ? String(selectedNotice.body?.title ?? selectedNotice.body?.subject ?? 'Notice')
              : 'Notice'
          }
          subtitle={
            selectedNotice
              ? [
                  getSenderRoleLabel(selectedNotice.body ?? {}),
                  formatShortDate(
                    selectedNotice.body?.created_at ??
                      selectedNotice.body?.date ??
                      selectedNotice.body?.ts
                  ) || null,
                ]
                  .filter(Boolean)
                  .join(' · ')
              : undefined
          }
        >
          {selectedNotice && (
            <div className="space-y-4">
              <p className="text-sm font-semibold text-[var(--mh-text)] leading-relaxed whitespace-pre-line break-words">
                {String(
                  selectedNotice.body?.text ??
                    selectedNotice.body?.message ??
                    selectedNotice.body?.body ??
                    'No content.'
                )}
              </p>

              <div className="pt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--mh-line)]">
                <ProductLogo
                  variant="wide"
                  className="!py-1 !px-2"
                  imgClassName="h-5 w-auto object-contain select-none"
                />
                <button
                  type="button"
                  onClick={() => setSelectedNotice(null)}
                  className="btn-primary !min-h-[48px] !px-5"
                >
                  Close
                </button>
              </div>
            </div>
          )}
        </Sheet>

        {composeOpen && (
          <ComposeMessageModal
            onClose={() => setComposeOpen(false)}
            onSent={() => {
              void refetch();
            }}
          />
        )}
      </div>
    </M3PullToRefresh>
  );
}
