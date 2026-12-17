import { useEffect, useState, type FormEvent } from 'react';
import { Send } from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import { formatServerError } from '../../lib/errors';
import { supabase } from '../../lib/supabase';
import { SaveButton, Sheet, Skeleton } from '../ui';

interface RecipientOption {
  id: string;
  name: string;
  detail?: string;
}

interface ComposeMessageModalProps {
  onClose: () => void;
  onSent: () => void;
}

function normalizeRecipient(raw: unknown): RecipientOption | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = String(r.id ?? r.user_id ?? r.uid ?? '').trim();
  if (!id) return null;
  const name = String(r.name ?? r.username ?? 'Teacher').trim();
  const detailParts: string[] = [];
  if (r.trole === 'class') detailParts.push('Class Teacher');
  else if (r.trole === 'subject') detailParts.push('Subject Teacher');
  else if (r.role === 'admin') detailParts.push('Head Teacher');
  if (r.cgrade) detailParts.push(String(r.cgrade));

  return {
    id,
    name,
    detail: detailParts.length > 0 ? detailParts.join(' · ') : undefined,
  };
}

export function ComposeMessageModal({ onClose, onSent }: ComposeMessageModalProps) {
  const { showError, showSuccess } = useToast();

  const [recipients, setRecipients] = useState<RecipientOption[]>([]);
  const [loadingRecipients, setLoadingRecipients] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [toId, setToId] = useState('');
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    const load = async (silent = false) => {
      if (!silent) {
        setLoadingRecipients(true);
        setLoadError(null);
      }
      try {
        const { data, error } = await supabase.rpc('recipients');
        if (error) throw error;
        if (!active) return;

        const list = Array.isArray(data)
          ? data.map(normalizeRecipient).filter((item): item is RecipientOption => item !== null)
          : [];

        setRecipients(list);
        setToId((prev) => (prev && list.some((r) => r.id === prev) ? prev : list[0]?.id ?? ''));
      } catch (err) {
        if (!active || silent) return;
        const msg = formatServerError(err);
        setLoadError(msg);
        showError(err);
      } finally {
        if (active && !silent) setLoadingRecipients(false);
      }
    };

    void load(false);

    const onFocus = () => {
      if (document.visibilityState === 'visible') {
        void load(true);
      }
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    const intervalId = window.setInterval(() => {
      void load(true);
    }, 45_000);

    return () => {
      active = false;
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
      window.clearInterval(intervalId);
    };
  }, [showError]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!toId) {
      setFormError('Choose a teacher to message.');
      return;
    }
    if (!title.trim()) {
      setFormError('Enter a subject for your message.');
      return;
    }
    if (!text.trim()) {
      setFormError('Write your message before sending.');
      return;
    }

    setSending(true);
    try {
      const { error } = await supabase.rpc('student_send', {
        p_to: toId,
        p_text: text.trim(),
        p_title: title.trim(),
      });
      if (error) throw error;

      showSuccess('Message sent to teacher.');
      onSent();
      onClose();
    } catch (err) {
      const msg = formatServerError(err);
      setFormError(msg);
      showError(err);
    } finally {
      setSending(false);
    }
  };

  return (
    <Sheet open onClose={onClose} title="Message a teacher">
      {loadingRecipients ? (
        <Skeleton variant="listRow" count={3} />
      ) : loadError ? (
        <p className="text-sm font-semibold text-[var(--mh-be)] py-4">{loadError}</p>
      ) : recipients.length === 0 ? (
        <p className="text-sm text-[var(--mh-muted)] py-4">
          No teachers are available to message right now.
        </p>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div className="space-y-1.5">
            <label
              htmlFor="msg-recipient"
              className="mh-label block"
            >
              Teacher
            </label>
            <select
              id="msg-recipient"
              value={toId}
              onChange={(e) => setToId(e.target.value)}
              className="w-full"
            >
              {recipients.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.detail ? `${r.name} (${r.detail})` : r.name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="msg-subject"
              className="mh-label block"
            >
              Subject
            </label>
            <input
              id="msg-subject"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Question about Grade 6 Mathematics"
              className="w-full"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="msg-body"
              className="mh-label block"
            >
              Message
            </label>
            <textarea
              id="msg-body"
              rows={4}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Write your question or note..."
              className="w-full"
            />
          </div>

          {formError && (
            <p role="alert" className="text-sm font-semibold text-[var(--mh-be)]">
              {formError}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="btn-tonal !min-h-[48px] !px-4"
            >
              Cancel
            </button>
            <SaveButton
              type="submit"
              saving={sending}
              idleLabel="Send message"
              savingLabel="Saving..."
              icon={<Send className="h-4 w-4" aria-hidden="true" />}
              className="!min-h-[48px] !px-5"
            />
          </div>
        </form>
      )}
    </Sheet>
  );
}
