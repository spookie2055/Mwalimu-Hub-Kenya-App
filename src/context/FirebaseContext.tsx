import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
} from 'firebase/firestore';
import {
  OperationType,
  auth,
  db,
  handleFirestoreError,
  isQuotaExceededError,
  signInWithGooglePopup,
  signOutFirebaseAuth,
  testConnection,
  type FirestoreConnectionState,
} from '../lib/firebase';
import {
  FIREBASE_LIMITS,
  HEX_COLOR_PATTERN,
  clampText,
  isValidFirestoreId,
  validatePersonalNoteInput,
  type NoteCategory,
} from '../lib/firebaseValidation';
import { sanitizeBrandThemeConfig, type BrandThemeConfig } from '../lib/themePresets';
import type { ThemePreference } from './ThemeContext';

export interface CloudPersonalNote {
  id: string;
  ownerId: string;
  title: string;
  body: string;
  category: NoteCategory;
  pinned: boolean;
  tags: string[];
  createdAtMs: number;
  updatedAtMs: number;
}

export interface CloudUserPreferences {
  themeMode: ThemePreference;
  dataSaver: boolean;
  brandConfig: BrandThemeConfig;
}

interface FirebaseContextValue {
  authReady: boolean;
  firebaseUser: FirebaseUser | null;
  connectionState: FirestoreConnectionState;
  signingIn: boolean;
  notes: CloudPersonalNote[];
  notesLoading: boolean;
  syncError: string | null;
  quotaExceeded: boolean;
  signInWithGoogle: (schoolLink?: { schoolId?: string | null; username?: string | null }) => Promise<FirebaseUser>;
  signOutFirebase: () => Promise<void>;
  syncPreferencesToCloud: (prefs: CloudUserPreferences) => Promise<void>;
  loadPreferencesFromCloud: () => Promise<CloudUserPreferences | null>;
  createNote: (input: {
    title: string;
    body: string;
    category: NoteCategory;
    pinned?: boolean;
    tags?: string[];
  }) => Promise<string>;
  togglePinNote: (noteId: string, pinned: boolean) => Promise<void>;
  deleteNote: (noteId: string) => Promise<void>;
}

const FirebaseContext = createContext<FirebaseContextValue | null>(null);

function timestampToMs(ts: unknown): number {
  if (!ts) return 0;
  if (typeof (ts as Timestamp).toMillis === 'function') {
    return (ts as Timestamp).toMillis();
  }
  return 0;
}

function buildSafeNoteId(): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : Math.random().toString(36).slice(2, 12);
  return `note_${Date.now()}_${rand}`.slice(0, FIREBASE_LIMITS.NOTE_ID_MAX);
}

export function FirebaseProvider({ children }: { children: ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [connectionState, setConnectionState] = useState<FirestoreConnectionState>('checking');
  const [signingIn, setSigningIn] = useState(false);
  const [notes, setNotes] = useState<CloudPersonalNote[]>([]);
  const [notesLoading, setNotesLoading] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [quotaExceeded, setQuotaExceeded] = useState(false);

  // Startup connection check + live online/offline updates
  useEffect(() => {
    let active = true;
    void testConnection(false, false).then((state) => {
      if (active) setConnectionState(state);
    });
    const handleOffline = () => {
      if (active) setConnectionState('offline');
    };
    const handleOnline = () => {
      void testConnection(true, Boolean(auth.currentUser)).then((state) => {
        if (active) setConnectionState(state);
      });
    };
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      active = false;
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  // Auth Readiness Gate
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (user) {
        void testConnection(true, true).then((state) => {
          setConnectionState(state);
        });
      } else {
        setNotes([]);
        setNotesLoading(false);
      }
    });
    return unsubscribe;
  }, []);

  // Live query for user-owned personal notes (only after authReady & verified user)
  const uid = firebaseUser?.uid ?? null;
  const emailVerified = Boolean(firebaseUser?.emailVerified);

  useEffect(() => {
    if (!authReady || !uid || !emailVerified) {
      setNotes([]);
      setNotesLoading(false);
      return;
    }

    setNotesLoading(true);
    const notesPath = 'personalNotes';
    const liveQuery = query(
      collection(db, notesPath),
      where('ownerId', '==', uid),
      limit(50)
    );

    const unsubscribe = onSnapshot(
      liveQuery,
      (snapshot) => {
        const items: CloudPersonalNote[] = snapshot.docs.map((snap) => {
          const data = snap.data();
          return {
            id: typeof data.id === 'string' ? data.id : snap.id,
            ownerId: typeof data.ownerId === 'string' ? data.ownerId : uid,
            title: typeof data.title === 'string' ? data.title : '',
            body: typeof data.body === 'string' ? data.body : '',
            category:
              data.category === 'study' ||
              data.category === 'reminder' ||
              data.category === 'meeting'
                ? data.category
                : 'lesson',
            pinned: Boolean(data.pinned),
            tags: Array.isArray(data.tags)
              ? data.tags.filter((t): t is string => typeof t === 'string')
              : [],
            createdAtMs: timestampToMs(data.createdAt),
            updatedAtMs: timestampToMs(data.updatedAt),
          };
        });
        items.sort((a, b) => {
          if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
          return b.updatedAtMs - a.updatedAtMs;
        });
        setNotes(items);
        setNotesLoading(false);
        setSyncError(null);
      },
      (error) => {
        setNotesLoading(false);
        if (isQuotaExceededError(error)) {
          setQuotaExceeded(true);
          setSyncError('Daily Firestore free-tier quota exceeded. Resets at midnight Pacific.');
        } else {
          setSyncError('Could not load cloud notes.');
        }
        handleFirestoreError(error, OperationType.LIST, notesPath);
      }
    );

    return unsubscribe;
  }, [authReady, uid, emailVerified]);

  const upsertUserRecords = useCallback(
    async (
      user: FirebaseUser,
      schoolLink?: { schoolId?: string | null; username?: string | null }
    ) => {
      if (!isValidFirestoreId(user.uid)) return;

      const profilePath = `userProfiles/${user.uid}`;
      const displayName =
        clampText(user.displayName || user.email?.split('@')[0] || 'Mwalimu Hub User', FIREBASE_LIMITS.DISPLAY_NAME_MAX) ||
        'Mwalimu Hub User';
      const photoUrl = user.photoURL ? clampText(user.photoURL, FIREBASE_LIMITS.PHOTO_URL_MAX) : '';
      const linkedSchoolId = schoolLink?.schoolId
        ? clampText(schoolLink.schoolId, FIREBASE_LIMITS.LINKED_SCHOOL_ID_MAX).replace(/[^a-zA-Z0-9_-]/g, '')
        : '';
      const linkedUsername = schoolLink?.username
        ? clampText(schoolLink.username, FIREBASE_LIMITS.LINKED_USERNAME_MAX)
        : '';

      try {
        const profileRef = doc(db, 'userProfiles', user.uid);
        const snap = await getDoc(profileRef);
        const payload: Record<string, unknown> = {
          uid: user.uid,
          displayName,
          updatedAt: serverTimestamp(),
        };
        if (photoUrl) payload.photoUrl = photoUrl;
        if (linkedSchoolId) payload.linkedSchoolId = linkedSchoolId;
        if (linkedUsername) payload.linkedUsername = linkedUsername;

        if (!snap.exists()) {
          await setDoc(profileRef, {
            ...payload,
            createdAt: serverTimestamp(),
          });
        } else {
          const updatePayload: Record<string, unknown> = {
            displayName,
            updatedAt: serverTimestamp(),
          };
          if (photoUrl) updatePayload.photoUrl = photoUrl;
          if (linkedSchoolId) updatePayload.linkedSchoolId = linkedSchoolId;
          if (linkedUsername) updatePayload.linkedUsername = linkedUsername;
          await updateDoc(profileRef, updatePayload);
        }
      } catch (err) {
        if (isQuotaExceededError(err)) setQuotaExceeded(true);
        handleFirestoreError(err, OperationType.WRITE, profilePath);
      }

      if (user.email) {
        const privatePath = `users/${user.uid}/private/account`;
        const cleanEmail = clampText(user.email, FIREBASE_LIMITS.EMAIL_MAX);
        try {
          const privateRef = doc(db, 'users', user.uid, 'private', 'account');
          const snap = await getDoc(privateRef);
          if (!snap.exists()) {
            await setDoc(privateRef, {
              uid: user.uid,
              email: cleanEmail,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          } else {
            await updateDoc(privateRef, {
              email: cleanEmail,
              updatedAt: serverTimestamp(),
            });
          }
        } catch (err) {
          if (isQuotaExceededError(err)) setQuotaExceeded(true);
          handleFirestoreError(err, OperationType.WRITE, privatePath);
        }
      }
    },
    []
  );

  const signInWithGoogle = useCallback(
    async (schoolLink?: { schoolId?: string | null; username?: string | null }) => {
      setSigningIn(true);
      setSyncError(null);
      try {
        const credential = await signInWithGooglePopup();
        if (credential.user.emailVerified) {
          await upsertUserRecords(credential.user, schoolLink);
        }
        return credential.user;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Google sign-in failed.';
        setSyncError(msg);
        throw err;
      } finally {
        setSigningIn(false);
      }
    },
    [upsertUserRecords]
  );

  const signOutFirebase = useCallback(async () => {
    setSyncError(null);
    await signOutFirebaseAuth();
  }, []);

  const syncPreferencesToCloud = useCallback(
    async (prefs: CloudUserPreferences) => {
      const current = auth.currentUser;
      if (!current?.uid || !isValidFirestoreId(current.uid)) {
        throw new Error('Sign in with Google first to sync preferences.');
      }
      const prefPath = `userPreferences/${current.uid}`;
      const cleanBrand = sanitizeBrandThemeConfig(prefs.brandConfig);
      const brandPresetId =
        clampText(cleanBrand.presetId || 'royal', FIREBASE_LIMITS.BRAND_PRESET_ID_MAX).replace(
          /[^a-zA-Z0-9_-]/g,
          ''
        ) || 'royal';

      try {
        const prefRef = doc(db, 'userPreferences', current.uid);
        const snap = await getDoc(prefRef);
        const baseFields: Record<string, unknown> = {
          themeMode: prefs.themeMode,
          dataSaver: Boolean(prefs.dataSaver),
          brandPresetId,
          appIconMode: cleanBrand.appIconMode === 'school' || cleanBrand.appIconMode === 'custom'
            ? cleanBrand.appIconMode
            : 'default',
          updatedAt: serverTimestamp(),
        };

        if (cleanBrand.primaryHex && HEX_COLOR_PATTERN.test(cleanBrand.primaryHex)) {
          baseFields.primaryHex = cleanBrand.primaryHex;
        } else if (snap.exists()) {
          baseFields.primaryHex = deleteField();
        }

        if (cleanBrand.accentHex && HEX_COLOR_PATTERN.test(cleanBrand.accentHex)) {
          baseFields.accentHex = cleanBrand.accentHex;
        } else if (snap.exists()) {
          baseFields.accentHex = deleteField();
        }

        if (!snap.exists()) {
          await setDoc(prefRef, {
            uid: current.uid,
            ...baseFields,
            createdAt: serverTimestamp(),
          });
        } else {
          await updateDoc(prefRef, baseFields);
        }
        setSyncError(null);
      } catch (err) {
        if (isQuotaExceededError(err)) setQuotaExceeded(true);
        handleFirestoreError(err, OperationType.WRITE, prefPath);
      }
    },
    []
  );

  const loadPreferencesFromCloud = useCallback(async (): Promise<CloudUserPreferences | null> => {
    const current = auth.currentUser;
    if (!current?.uid || !isValidFirestoreId(current.uid)) {
      throw new Error('Sign in with Google first to load cloud preferences.');
    }
    const prefPath = `userPreferences/${current.uid}`;
    try {
      const snap = await getDoc(doc(db, 'userPreferences', current.uid));
      if (!snap.exists()) return null;
      const data = snap.data();
      const themeMode: ThemePreference =
        data.themeMode === 'light' || data.themeMode === 'dark' ? data.themeMode : 'system';
      const brandConfig = sanitizeBrandThemeConfig({
        presetId: typeof data.brandPresetId === 'string' ? data.brandPresetId : 'royal',
        primaryHex: typeof data.primaryHex === 'string' ? data.primaryHex : undefined,
        accentHex: typeof data.accentHex === 'string' ? data.accentHex : undefined,
        appIconMode:
          data.appIconMode === 'school' || data.appIconMode === 'custom'
            ? data.appIconMode
            : 'default',
      });
      return {
        themeMode,
        dataSaver: Boolean(data.dataSaver),
        brandConfig,
      };
    } catch (err) {
      if (isQuotaExceededError(err)) setQuotaExceeded(true);
      handleFirestoreError(err, OperationType.GET, prefPath);
    }
  }, []);

  const createNote = useCallback(
    async (input: {
      title: string;
      body: string;
      category: NoteCategory;
      pinned?: boolean;
      tags?: string[];
    }) => {
      const current = auth.currentUser;
      if (!current?.uid || !isValidFirestoreId(current.uid)) {
        throw new Error('Sign in with Google first to save cloud notes.');
      }
      const validated = validatePersonalNoteInput(input);
      if (!validated.ok) {
        throw new Error(validated.error);
      }

      const noteId = buildSafeNoteId();
      const notePath = `personalNotes/${noteId}`;
      try {
        await setDoc(doc(db, 'personalNotes', noteId), {
          id: noteId,
          ownerId: current.uid,
          title: validated.data.title,
          body: validated.data.body,
          category: validated.data.category,
          pinned: validated.data.pinned,
          tags: validated.data.tags,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setSyncError(null);
        return noteId;
      } catch (err) {
        if (isQuotaExceededError(err)) setQuotaExceeded(true);
        handleFirestoreError(err, OperationType.CREATE, notePath);
      }
    },
    []
  );

  const togglePinNote = useCallback(async (noteId: string, pinned: boolean) => {
    if (!auth.currentUser?.uid || !isValidFirestoreId(noteId)) {
      throw new Error('Sign in with Google first.');
    }
    const notePath = `personalNotes/${noteId}`;
    try {
      await updateDoc(doc(db, 'personalNotes', noteId), {
        pinned: Boolean(pinned),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      if (isQuotaExceededError(err)) setQuotaExceeded(true);
      handleFirestoreError(err, OperationType.UPDATE, notePath);
    }
  }, []);

  const deleteNote = useCallback(async (noteId: string) => {
    if (!auth.currentUser?.uid || !isValidFirestoreId(noteId)) {
      throw new Error('Sign in with Google first.');
    }
    const notePath = `personalNotes/${noteId}`;
    try {
      await deleteDoc(doc(db, 'personalNotes', noteId));
    } catch (err) {
      if (isQuotaExceededError(err)) setQuotaExceeded(true);
      handleFirestoreError(err, OperationType.DELETE, notePath);
    }
  }, []);

  const value = useMemo<FirebaseContextValue>(
    () => ({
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
    }),
    [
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
    ]
  );

  return <FirebaseContext.Provider value={value}>{children}</FirebaseContext.Provider>;
}

export function useFirebase(): FirebaseContextValue {
  const ctx = useContext(FirebaseContext);
  if (!ctx) {
    throw new Error('useFirebase must be used within FirebaseProvider');
  }
  return ctx;
}
