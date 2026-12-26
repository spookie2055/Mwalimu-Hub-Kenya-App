import { useState, type FormEvent } from 'react';
import {
  Cloud,
  CloudOff,
  Download,
  LogOut,
  NotebookPen,
  Pin,
  PinOff,
  Plus,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { FirebaseProvider, useFirebase } from '../context/FirebaseContext';
import { useLowData } from '../context/LowDataContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { buildFirestoreConsoleUpgradeUrl } from '../lib/firebase';
import {
  FIREBASE_LIMITS,
  NOTE_CATEGORIES,
  validatePersonalNoteInput,
  type NoteCategory,
} from '../lib/firebaseValidation';
import { Chip, GlassCard, Pill, SaveButton } from './ui';

const CATEGORY_LABELS: Record<NoteCategory, string> = {
  lesson: 'Lesson Prep',
  study: 'Study Note',
  reminder: 'Reminder',
  meeting: 'Meeting',
};

export function FirebaseCloudSyncSection() {
  return (
    <FirebaseProvider>
      <FirebaseCloudSyncSectionInner />
    </FirebaseProvider>
  );
}

function FirebaseCloudSyncSectionInner() {
  const { profile, activeSchoolId } = useAuth();
  const {
    authReady,
    firebaseUser,
    connectionState,
    signingIn,
    notes,
    notesLoading,
    syncError,
    quotaExceeded,
    signInWithGoogle,
    signOutFirebase,
    syncPreferencesToCloud,
    loadPreferencesFromCloud,
    createNote,
    togglePinNote,
    deleteNote,
  } = useFirebase();
  const { preference, setPreference, effectiveBrandConfig, setUserBrandOverride } = useTheme();
  const { dataSaver, setDataSaver } = useLowData();
  const { showError, showSuccess } = useToast();

  const [syncingPrefs, setSyncingPrefs] = useState(false);
  const [loadingPrefs, setLoadingPrefs] = useState(false);

  const [noteTitle, setNoteTitle] = useState('');
  const [noteBody, setNoteBody] = useState('');
  const [noteCategory, setNoteCategory] = useState<NoteCategory>('lesson');
  const [noteTagsInput, setNoteTagsInput] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [noteError, setNoteError] = useState<string | null>(null);

  const handleConnectGoogle = async () => {
    try {
      await signInWithGoogle({
        schoolId: activeSchoolId || profile?.school_id || null,
        username: profile?.username || null,
      });
      showSuccess('Google Cloud Sync connected.');
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Could not sign in with Google.');
    }
  };

  const handleDisconnectGoogle = async () => {
    try {
      await signOutFirebase();
      showSuccess('Disconnected from Google Cloud Sync.');
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Could not sign out.');
    }
  };

  const handleSyncPreferences = async () => {
    setSyncingPrefs(true);
    try {
      await syncPreferencesToCloud({
        themeMode: preference,
        dataSaver,
        brandConfig: effectiveBrandConfig,
      });
      showSuccess('Theme, brand preset, and Data Saver preferences backed up to Firebase.');
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Could not sync preferences.');
    } finally {
      setSyncingPrefs(false);
    }
  };

  const handleLoadPreferences = async () => {
    setLoadingPrefs(true);
    try {
      const saved = await loadPreferencesFromCloud();
      if (!saved) {
        showError('No saved cloud preferences found yet.');
        return;
      }
      setPreference(saved.themeMode);
      setDataSaver(saved.dataSaver);
      setUserBrandOverride(saved.brandConfig);
      showSuccess('Restored preferences from Firebase.');
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Could not load cloud preferences.');
    } finally {
      setLoadingPrefs(false);
    }
  };

  const handleCreateNote = async (e: FormEvent) => {
    e.preventDefault();
    setNoteError(null);
    const parsedTags = noteTagsInput
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    const check = validatePersonalNoteInput({
      title: noteTitle,
      body: noteBody,
      category: noteCategory,
      tags: parsedTags,
    });
    if (!check.ok) {
      setNoteError(check.error);
      return;
    }

    setSavingNote(true);
    try {
      await createNote(check.data);
      setNoteTitle('');
      setNoteBody('');
      setNoteTagsInput('');
      showSuccess('Cloud note saved.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save note.';
      setNoteError(msg);
      showError(msg);
    } finally {
      setSavingNote(false);
    }
  };

  const connectionTone =
    connectionState === 'connected' ? 'ee' : connectionState === 'offline' ? 'be' : 'me';
  const connectionLabel =
    connectionState === 'connected'
      ? 'Firebase connected'
      : connectionState === 'offline'
      ? 'Offline'
      : 'Connecting';

  return (
    <GlassCard as="section" padding="md" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {connectionState === 'offline' ? (
            <CloudOff className="h-4 w-4 text-[var(--mh-be)] shrink-0" aria-hidden="true" />
          ) : (
            <Cloud className="h-4 w-4 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
          )}
          <h3 className="text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
            Firebase Cloud Sync &amp; Notes
          </h3>
        </div>
        <Pill tone={connectionTone}>{connectionLabel}</Pill>
      </div>

      <p className="text-xs font-semibold text-[var(--mh-muted)]">
        Connect your Google account to sync theme colors, Data Saver preferences, and personal lesson or study notes securely across devices.
      </p>

      {quotaExceeded && (
        <div className="rounded-[14px] bg-[var(--mh-ae-bg)] px-3.5 py-2.5 text-xs font-semibold text-[var(--mh-ae)] space-y-1">
          <p>
            Firestore daily free-tier quota exceeded. Quotas reset daily at midnight Pacific Time.
          </p>
          <a
            href={buildFirestoreConsoleUpgradeUrl()}
            target="_blank"
            rel="noopener noreferrer"
            className="underline font-bold inline-block"
          >
            Inspect Firestore database usage
          </a>
        </div>
      )}

      {syncError && !quotaExceeded && (
        <p role="alert" className="text-xs font-bold text-[var(--mh-be)]">
          {syncError}
        </p>
      )}

      {!authReady ? (
        <p className="text-xs font-semibold text-[var(--mh-muted)]">Checking Google cloud session...</p>
      ) : !firebaseUser ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] border border-[var(--mh-line)] bg-[var(--mh-bg)]/55 p-3.5">
          <div className="space-y-0.5">
            <p className="text-sm font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
              Not connected to Google Cloud Sync
            </p>
            <p className="text-xs font-semibold text-[var(--mh-muted)]">
              Your school login stays untouched; Google sync adds optional cloud notes and preference backup.
            </p>
          </div>
          <button
            type="button"
            disabled={signingIn}
            onClick={() => void handleConnectGoogle()}
            className="btn-primary !min-h-[44px] !px-4 text-xs shrink-0"
          >
            <Cloud className="h-4 w-4" aria-hidden="true" />
            <span>{signingIn ? 'Connecting...' : 'Connect Google Account'}</span>
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] border border-[var(--mh-line)] bg-[var(--mh-bg)]/55 p-3.5">
            <div className="flex items-center gap-3 min-w-0">
              {firebaseUser.photoURL && (
                <img
                  src={firebaseUser.photoURL}
                  alt={firebaseUser.displayName || 'Google user'}
                  referrerPolicy="no-referrer"
                  className="h-10 w-10 rounded-full object-cover border border-[var(--mh-line)] shrink-0"
                />
              )}
              <div className="min-w-0">
                <p className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate">
                  {firebaseUser.displayName || 'Google Account'}
                </p>
                <p className="text-xs font-semibold text-[var(--mh-muted)] truncate">
                  {firebaseUser.email}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={syncingPrefs}
                onClick={() => void handleSyncPreferences()}
                className="btn-tonal !min-h-[40px] !px-3 text-xs inline-flex items-center gap-1.5"
              >
                <UploadCloud className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{syncingPrefs ? 'Backing up...' : 'Save preferences'}</span>
              </button>

              <button
                type="button"
                disabled={loadingPrefs}
                onClick={() => void handleLoadPreferences()}
                className="btn-tonal !min-h-[40px] !px-3 text-xs inline-flex items-center gap-1.5"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{loadingPrefs ? 'Loading...' : 'Restore'}</span>
              </button>

              <button
                type="button"
                onClick={() => void handleDisconnectGoogle()}
                className="btn-tonal !min-h-[40px] !px-3 text-xs !bg-[var(--mh-be-bg)] !text-[var(--mh-be)] inline-flex items-center gap-1.5"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Disconnect</span>
              </button>
            </div>
          </div>

          {/* Personal Cloud Notes */}
          <div className="space-y-3 border-t border-[var(--mh-line)] pt-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <NotebookPen className="h-4 w-4 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
                <h4 className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                  Cloud Lesson &amp; Study Notes
                </h4>
              </div>
              <span className="text-[11px] font-bold text-[var(--mh-muted)] num">
                {notes.length} / 50 synced
              </span>
            </div>

            <form onSubmit={handleCreateNote} className="space-y-3" noValidate>
              <div className="flex flex-wrap gap-1.5">
                {NOTE_CATEGORIES.map((cat) => (
                  <Chip
                    key={cat}
                    selected={noteCategory === cat}
                    onClick={() => setNoteCategory(cat)}
                  >
                    {CATEGORY_LABELS[cat]}
                  </Chip>
                ))}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label htmlFor="fb-note-title" className="mh-label block">
                    Note title
                  </label>
                  <input
                    id="fb-note-title"
                    type="text"
                    maxLength={FIREBASE_LIMITS.NOTE_TITLE_MAX}
                    value={noteTitle}
                    onChange={(e) => setNoteTitle(e.target.value)}
                    placeholder="e.g., Grade 7 Fractions Revision"
                    className="w-full"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="fb-note-tags" className="mh-label block">
                    Tags (optional, comma-separated)
                  </label>
                  <input
                    id="fb-note-tags"
                    type="text"
                    maxLength={120}
                    value={noteTagsInput}
                    onChange={(e) => setNoteTagsInput(e.target.value)}
                    placeholder="math, term-2, cbc"
                    className="w-full"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label htmlFor="fb-note-body" className="mh-label block">
                  Note details
                </label>
                <textarea
                  id="fb-note-body"
                  rows={3}
                  maxLength={FIREBASE_LIMITS.NOTE_BODY_MAX}
                  value={noteBody}
                  onChange={(e) => setNoteBody(e.target.value)}
                  placeholder="Write lesson pointers, reminders, or study checklists..."
                  className="w-full"
                />
              </div>

              {noteError && (
                <p role="alert" className="text-xs font-bold text-[var(--mh-be)]">
                  {noteError}
                </p>
              )}

              <SaveButton
                type="submit"
                saving={savingNote}
                idleLabel="Add cloud note"
                savingLabel="Saving..."
                icon={<Plus className="h-4 w-4" aria-hidden="true" />}
              />
            </form>

            {notesLoading ? (
              <p className="text-xs font-semibold text-[var(--mh-muted)]">Loading your cloud notes...</p>
            ) : notes.length === 0 ? (
              <p className="text-xs font-semibold text-[var(--mh-muted)]">
                No cloud notes saved yet. Add one above to sync across your devices.
              </p>
            ) : (
              <div className="space-y-2.5">
                {notes.map((note) => (
                  <div
                    key={note.id}
                    className="rounded-[14px] border border-[var(--mh-line)] bg-[var(--mh-bg)]/55 p-3 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Pill tone={note.pinned ? 'ee' : 'me'}>
                            {CATEGORY_LABELS[note.category]}
                          </Pill>
                          {note.tags.map((tag) => (
                            <span
                              key={tag}
                              className="text-[11px] font-bold text-[var(--mh-muted)] bg-[var(--mh-surface-solid)] px-2 py-0.5 rounded-md border border-[var(--mh-line)]"
                            >
                              #{tag}
                            </span>
                          ))}
                        </div>
                        <p className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] break-words">
                          {note.title}
                        </p>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          aria-label={note.pinned ? 'Unpin note' : 'Pin note'}
                          onClick={() =>
                            void togglePinNote(note.id, !note.pinned).catch((err) =>
                              showError(err instanceof Error ? err.message : 'Could not update note.')
                            )
                          }
                          className="btn-tonal !min-h-[34px] !min-w-[34px] !p-1.5"
                        >
                          {note.pinned ? (
                            <PinOff className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : (
                            <Pin className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                        </button>
                        <button
                          type="button"
                          aria-label="Delete note"
                          onClick={() =>
                            void deleteNote(note.id).catch((err) =>
                              showError(err instanceof Error ? err.message : 'Could not delete note.')
                            )
                          }
                          className="btn-tonal !min-h-[34px] !min-w-[34px] !p-1.5 !text-[var(--mh-be)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    <p className="text-xs font-semibold text-[var(--mh-muted)] whitespace-pre-wrap break-words">
                      {note.body}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </GlassCard>
  );
}
