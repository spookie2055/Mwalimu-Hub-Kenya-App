import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { formatServerError, isNetworkError, isSessionExpiredError } from '../lib/errors';
import { subscribeCollection } from '../lib/docs';
import { notifySessionExpired } from '../lib/sessionEvents';
import { fetchAllRows, supabase } from '../lib/supabase';
import { notifySaveStatus } from '../context/SaveStatusContext';
import type { DocRecord } from '../types/app';

// [3] Low data use: delta sync cache + longer poll interval when Data Saver is enabled
const STANDARD_POLL_MS = 45_000;
const DATA_SAVER_POLL_MS = 120_000;

interface UseDocsResult<T extends Record<string, unknown>> {
  docs: DocRecord<T>[];
  loading: boolean;
  error: string | null;
  refetch: () => Promise<void>;
}

interface RawDocRow<T extends Record<string, unknown>> {
  path: string;
  body: T | null;
  updated_at?: string | null;
}

function isDataSaverActive(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem('mh_data_saver');
    return raw !== 'false' && raw !== '0';
  } catch {
    return true;
  }
}

export function useDocs<T extends Record<string, unknown> = Record<string, unknown>>(
  coll: string
): UseDocsResult<T> {
  const { activeSchoolId, schoolsLoading } = useAuth();
  const { showError } = useToast();
  const [docs, setDocs] = useState<DocRecord<T>[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const lastFetchAtRef = useRef<number>(0);
  const maxUpdatedAtRef = useRef<string | null>(null);
  const docsByPathRef = useRef<Map<string, DocRecord<T>>>(new Map());
  const fullSyncCountRef = useRef<number>(0);

  const fetchDocs = useCallback(
    async (silent = false, forceFull = false) => {
      if (!activeSchoolId || !coll) {
        setDocs([]);
        docsByPathRef.current.clear();
        maxUpdatedAtRef.current = null;
        setError(null);
        setLoading(schoolsLoading);
        return;
      }

      if (!silent) {
        setLoading(true);
      }

      try {
        // [3] Use delta sync (updated_at > maxUpdatedAt) on silent background polls
        // when we already have cached docs in memory; run a full reconcile periodically.
        const canDeltaSync =
          silent &&
          !forceFull &&
          Boolean(maxUpdatedAtRef.current) &&
          docsByPathRef.current.size > 0 &&
          fullSyncCountRef.current % 6 !== 5;

        if (canDeltaSync && maxUpdatedAtRef.current) {
          const deltaRows = await fetchAllRows<RawDocRow<T>>((from, to) =>
            supabase
              .from('docs')
              .select('path, body, updated_at')
              .eq('school', activeSchoolId)
              .eq('coll', coll)
              .gt('updated_at', maxUpdatedAtRef.current)
              .range(from, to)
          );

          fullSyncCountRef.current += 1;
          lastFetchAtRef.current = Date.now();

          if (deltaRows.length > 0) {
            let newest = maxUpdatedAtRef.current;
            for (const row of deltaRows) {
              docsByPathRef.current.set(row.path, {
                school: activeSchoolId,
                path: row.path,
                coll,
                body: (row.body ?? {}) as T,
                updated_at: row.updated_at ?? null,
              });
              if (row.updated_at && (!newest || row.updated_at > newest)) {
                newest = row.updated_at;
              }
            }
            maxUpdatedAtRef.current = newest;
            setDocs(Array.from(docsByPathRef.current.values()));
          }
          setError(null);
          return;
        }

        const rows = await fetchAllRows<RawDocRow<T>>((from, to) =>
          supabase
            .from('docs')
            .select('path, body, updated_at')
            .eq('school', activeSchoolId)
            .eq('coll', coll)
            .range(from, to)
        );

        lastFetchAtRef.current = Date.now();
        fullSyncCountRef.current += 1;

        const nextMap = new Map<string, DocRecord<T>>();
        let newest: string | null = null;
        const mapped = rows.map((row) => {
          const rec: DocRecord<T> = {
            school: activeSchoolId,
            path: row.path,
            coll,
            body: (row.body ?? {}) as T,
            updated_at: row.updated_at ?? null,
          };
          nextMap.set(row.path, rec);
          if (row.updated_at && (!newest || row.updated_at > newest)) {
            newest = row.updated_at;
          }
          return rec;
        });

        docsByPathRef.current = nextMap;
        maxUpdatedAtRef.current = newest;
        setDocs(mapped);
        setError(null);
      } catch (err) {
        if (isSessionExpiredError(err)) {
          notifySessionExpired();
          return;
        }
        const formatted = formatServerError(err);
        setError(formatted);
        if (isNetworkError(err)) {
          notifySaveStatus('offline');
        } else if (!silent) {
          showError(err);
        }
      } finally {
        setLoading(false);
      }
    },
    [activeSchoolId, schoolsLoading, coll, showError]
  );

  useEffect(() => {
    void fetchDocs(false, true);
  }, [fetchDocs]);

  // Refetch when local saveDoc writes to this collection
  useEffect(() => {
    if (!coll) return;
    return subscribeCollection(coll, () => {
      void fetchDocs(true, false);
    });
  }, [coll, fetchDocs]);

  // Refetch on window focus and periodic delta interval
  useEffect(() => {
    if (!activeSchoolId || !coll) return;

    const handleFocus = () => {
      if (Date.now() - lastFetchAtRef.current > 4000) {
        void fetchDocs(true, false);
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        handleFocus();
      }
    };

    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibility);

    const pollMs = isDataSaverActive() ? DATA_SAVER_POLL_MS : STANDARD_POLL_MS;
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void fetchDocs(true, false);
      }
    }, pollMs);

    return () => {
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.clearInterval(intervalId);
    };
  }, [activeSchoolId, coll, fetchDocs]);

  return {
    docs,
    loading,
    error,
    refetch: () => fetchDocs(false, true),
  };
}
