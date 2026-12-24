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
