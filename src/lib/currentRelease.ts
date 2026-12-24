export type SharedReleaseAudience =
  | 'all'
  | 'teachers'
  | 'learners'
  | 'school_admins'
  | 'platform_admins'
  | 'custom';

export interface SharedReleaseRecord {
  id: string;
  version: string;
  title: string;
  shortDescription: string;
  detailedDescription: string;
  newFeatures: string[];
  improvements: string[];
  bugFixes: string[];
  targetAudience: SharedReleaseAudience;
  targetRoles: string[];
  isActive: boolean;
  isPublished: boolean;
  isMandatory: boolean;
  mandatoryReason: string;
  publishedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export const CURRENT_RELEASE: SharedReleaseRecord = {
  id: 'rel_2026_12_24_exams_tab_popup_grade_fix',
  version: '2.6.0',
  title: 'Unified Exams Tab, Quiet Update Alerts & 2026 Term 3 Grade Fix',
  shortDescription:
    'Stops the What’s New popup from re-opening on page refreshes once minimized, renames Marks to Exams with Published / Pending release / Coming soon statuses and in-tab marks entry, and fixes 2026 Term 3 End of Term historical sat-at grades.',
  detailedDescription:
    'This update keeps the What’s New popup quiet after you dismiss or minimize it (only re-opening when a genuinely new release lands), merges viewing exams, entering marks, RATs, and DOS management into one Exams tab with clear status badges for teachers and learners, and ensures 2026 Term 3 End of Term reports always show the grade each learner actually sat the exam in (e.g. Grade 8 instead of promoted Grade 9).',
  newFeatures: [
    'Unified Exams tab in the main navigation with Published, Pending release, and Open for marks status badges for teachers, plus Coming soon badges for learners.',
    'In-tab marks entry for open exams and a Manage tab for DOS, Head Teachers, and Platform Admin — zero existing records moved or altered.',
    'Minimize button on the What’s New popup that keeps it hidden across page refreshes until the next update arrives.',
  ],
  improvements: [
    'Automatic grade snapshots saved on newly entered exam marks so future class promotions never relabel previous exam records.',
    'What’s New popup waits until you are signed in and checks per-user persistent acknowledgement before opening.',
    'All 12-hour timetable times (e.g. 8:00 am – 8:40 am) and whole-column school routine breaks (LUNCH BREAK, MORNING BREAK, ASSEMBLY, GAMES) preserved across all views.',
  ],
  bugFixes: [
    'Stopped the What’s New popup from re-appearing on every browser refresh or after an automatic reload.',
    'Fixed 2026 Term 3 End of Term exam reports showing promoted Grade 9 instead of the historical Grade 8 sat at the time of the exam (including after re-publishing).',
  ],
  targetAudience: 'all',
  targetRoles: ['all'],
  isActive: true,
  isPublished: true,
  isMandatory: false,
  mandatoryReason: '',
  publishedAt: '2026-12-24T16:50:00.000Z',
  expiresAt: null,
  createdAt: '2026-12-24T16:50:00.000Z',
  updatedAt: '2026-12-24T16:50:00.000Z',
};

const RELEASE_2_5_0: SharedReleaseRecord = {
  id: 'rel_2026_12_24_timetable_12h_popup_fix',
  version: '2.5.0',
  title: 'Unified 12-Hour Timetables, Whole-Column Breaks & Instant Update Alerts',
  shortDescription:
    'Fixes the frozen What’s New popup so new updates appear right away and close immediately, displays 12-hour times (e.g. 8:00 am – 8:40 am) across every timetable, renders full-column routine breaks like LUNCH BREAK, and adds direct controls to add or edit lessons and breaks.',
  detailedDescription:
    'This update fixes every issue that caused the What’s New popup to stall on “Saving…” or get stuck showing old notes, standardizes Master, Class, Teacher, My Timetable, Student, and PDF timetables onto the same clean 12-hour matrix layout, merges school routines into continuous full-height columns (such as LUNCH BREAK), and lets DOS and Platform Admin add or edit both lessons and breaks directly.',
  newFeatures: [
    'Direct Add lesson, Add break, and Edit times & breaks controls right on the Timetable screen — plus click any routine column to edit it.',
    'Full-height whole-column routine bands (ASSEMBLY, MORNING BREAK, LUNCH BREAK, GAMES) across every timetable view and PDF export.',
    'Platform Admin full override powers across school management and timetables for support fixes (while preserving one DOS per school).',
  ],
  improvements: [
    'Every timetable view (Master, Class, Teacher, My timetable, Student view, and PDFs) now shares the exact same matrix format with 12-hour clock times (e.g. 8:00 am – 8:40 am) instead of Period 1, Period 2.',
    'Instant What’s New popup triggers as soon as a new version lands, showing live update notes from the latest release.',
    'Live 12-hour time preview inside the Bell Times & Breaks editor for both JSS and Upper Primary schedules.',
  ],
  bugFixes: [
    'Fixed the frozen What’s New popup: closing now dismisses immediately instead of blocking on a slow or unreachable backend acknowledgement.',
    'Unified update acknowledgement keys across the app updater and popup so old release notes stop getting stuck or repeating.',
    'Added timeouts to version checks, release-notes calls, and service worker cleanup so updates never hang on slow networks.',
  ],
  targetAudience: 'all',
  targetRoles: ['all'],
  isActive: true,
  isPublished: true,
  isMandatory: false,
  mandatoryReason: '',
  publishedAt: '2026-12-24T16:35:00.000Z',
  expiresAt: null,
  createdAt: '2026-12-24T16:35:00.000Z',
  updatedAt: '2026-12-24T16:35:00.000Z',
};

const RELEASE_2_4_0: SharedReleaseRecord = {
  id: 'rel_2026_12_24_profile_audit_wafula',
  version: '2.4.0',
  title: 'Profile Sync Fix, TSC Auto-Fill & Admin Error Dictionary',
  shortDescription:
    'Stops PT403 permission errors when saving profiles, tracks exact per-field profile completion, auto-fills TSC numbers in schemes and lesson plans, and adds a searchable Error Code Dictionary for admins.',
  detailedDescription:
    'This update fixes profile saving across all roles, recalculates completion from each required field and hides the banner once you hit 100%, carries saved TSC numbers into Schemes of Work and Lesson Plans (including PDF and Word exports), and adds an Error Code Dictionary in System Audit.',
  newFeatures: [
    'Searchable Error Code Dictionary in System Audit explaining codes like PT403, 42501, and PGRST301 with causes and recommended admin actions.',
    'Role-based Email OTP password resets for Head Teachers, DOS, Directors, Managers, and Platform Admins.',
    'Searchable Address Book tab inside Communications combining staff and learner contacts.',
  ],
  improvements: [
    'Exact per-field profile completion percentage (5 required fields at 20% each for staff, 6 for learners) that disappears cleanly at 100%.',
    'Saved TSC numbers automatically populate Schemes of Work and Lesson Plans, plus PDF and Word exports.',
    'Stronger learner privacy: learners see teacher role labels (for example, Mathematics Teacher) outside staff profiles.',
    'Refreshed SEO metadata, dynamic sitemap, and full-screen Library layout.',
  ],
  bugFixes: [
    'Eliminated PT403 permission errors when teachers save their own phone, email, TSC number, or profile details.',
    'Fixed the unexpected error on /teach/wafula when API routes are unavailable on static hosting.',
    'Fixed profile photo upload and resizing, and prevented the Ask Wafula button from overlapping Add buttons.',
    'Connected the What’s New popup directly to the latest release notes so stale old announcements stop appearing.',
  ],
  targetAudience: 'all',
  targetRoles: ['all'],
  isActive: true,
  isPublished: true,
  isMandatory: false,
  mandatoryReason: '',
  publishedAt: '2026-12-24T15:55:00.000Z',
  expiresAt: null,
  createdAt: '2026-12-24T15:55:00.000Z',
  updatedAt: '2026-12-24T15:55:00.000Z',
};

export const RELEASE_ARCHIVE: ReadonlyArray<SharedReleaseRecord> = [
  CURRENT_RELEASE,
  RELEASE_2_5_0,
  RELEASE_2_4_0,
  {
    id: 'rel_2026_12_wafula_ecosystem',
    version: '2.0.0',
    title: 'Wafula AI, Teacher Planning & Public Library',
    shortDescription:
      'Multi-provider Wafula AI routing, Schemes & Lesson Plans generators, and the standalone Public Learning Library.',
    detailedDescription:
      'Earlier release introducing intelligent task routing across OpenAI, Google Gemini, and Groq, structured CBC Schemes of Work and Lesson Plan generators with PDF/Word export, and the standalone Public Learning Library at /library.',
    newFeatures: [
      'Three-provider Wafula AI routing across OpenAI, Google Gemini, and Groq with automatic fallback.',
      'CBC Schemes of Work and 12-section Lesson Plan generators with PDF/Word export.',
      'Standalone Public Learning Library accessible at /library.',
    ],
    improvements: [
      'Adaptive tutoring guidance that helps learners work through problems step by step.',
      'Aggregated AI usage and cost monitoring for administrators.',
    ],
    bugFixes: [
      'Stopped repeated popup prompts after dismissing a release.',
    ],
    targetAudience: 'all',
    targetRoles: ['all'],
    isActive: true,
    isPublished: true,
    isMandatory: false,
    mandatoryReason: '',
    publishedAt: '2026-12-21T12:00:00.000Z',
    expiresAt: null,
    createdAt: '2026-12-21T12:00:00.000Z',
    updatedAt: '2026-12-21T12:00:00.000Z',
  },
];

export const CURRENT_RELEASE_VERSION = CURRENT_RELEASE.version;

export const CURRENT_RELEASE_SUMMARY_NOTES = [
  CURRENT_RELEASE.newFeatures[0],
  CURRENT_RELEASE.improvements[0],
  CURRENT_RELEASE.improvements[1],
  CURRENT_RELEASE.bugFixes[0],
  CURRENT_RELEASE.bugFixes[1],
]
  .filter(Boolean)
  .join(' · ');
