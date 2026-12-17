// [2] Guided Tour & Role-Based Guide data (Wafula Animated Cartoon Assistant)

export type GuideRoleId = 'admin' | 'dos' | 'teacher' | 'learner' | 'parent';

export interface TourBubbleStep {
  title: string;
  message: string;
  actionHint?: string;
  to?: string;
  tryLabel?: string;
}

export interface RoleGuideSection {
  id: GuideRoleId;
  label: string;
  tagline: string;
  steps: Array<{
    title: string;
    detail: string;
  }>;
}

export function extractFirstName(fullName?: string | null, username?: string | null): string {
  const raw = (fullName || username || 'Friend').trim();
  const token = raw.split(/[\s._@]+/).filter(Boolean)[0] || 'Friend';
  return token.charAt(0).toUpperCase() + token.slice(1);
}

// [2] Friendly cartoon scripts addressing user strictly by first name (e.g., "Hey Mark!")
export function getWafulaTourStepsForRole(
  role: string,
  firstName: string,
  isDos = false
): TourBubbleStep[] {
  const friendlyName = firstName || 'Friend';

  if (role === 'student') {
    return [
      {
        title: `Hey ${friendlyName}! I'm Wafula`,
        message: `Hey ${friendlyName}! I'm Wafula, your Mwalimu Hub buddy. Think of me as your pocket guide for results, quizzes, live classes, and saving bundles!`,
        actionHint: 'Tap Try it now on any step to jump straight in',
        to: '/learn',
        tryLabel: 'Try home overview',
      },
      {
        title: 'Results, Study Tips & Career Guidance',
        message: `Hey ${friendlyName}, explore your Senior School CBC pathway matches in Career Guidance or check released scores inside Results.`,
        actionHint: 'Home > Career guidance or More > Career guidance',
        to: '/learn/career',
        tryLabel: 'Open Career guidance',
      },
      {
        title: 'Quizzes, Work & Live Classes',
        message: `Open Work to answer interactive Google Forms-style quizzes with timers, or hop into Live Class for slide-synced lessons and audio.`,
        actionHint: 'Home > Work or Live Class',
        to: '/learn/assignments',
        tryLabel: 'Try assignments',
      },
      {
        title: 'Notices, Data Saver & Support',
        message: `Read teacher messages without blowing your bundles thanks to Data Saver, and reach our Support Centre anytime you need help!`,
        actionHint: 'More > Wafula Guide replays this tour',
        to: '/learn/support',
        tryLabel: 'Try support centre',
      },
    ];
  }

  if (isDos && role !== 'admin') {
    return [
      {
        title: `Hey ${friendlyName}! I'm Wafula`,
        message: `Hey ${friendlyName}! Welcome aboard Mwalimu Hub. I'll show you how smoothly you can coordinate academics, approvals, and live insights.`,
        to: '/teach',
        tryLabel: 'Try home dashboard',
      },
      {
        title: 'One-Tap Signatory & Document Approvals',
        message: `${friendlyName}, save your signature once and stamp approved schemes, letters, and official school documents automatically with date and role!`,
        actionHint: 'More > Documents / My Account',
        to: '/teach/documents',
        tryLabel: 'Try it now',
      },
      {
        title: 'Smart CBC Trends & Shareable Results Links',
        message: `Explore Results analysis for whole-school subject trends and practical teaching ideas, plus share KNEC-style PDF result links straight to parents.`,
        actionHint: 'Home > Results',
        to: '/teach/results',
        tryLabel: 'Try results now',
      },
      {
        title: 'Live Classes, Register & Support Centre',
        message: `Launch interactive slide-synced Live Classes, check daily Class Registers, and chat directly with Platform Admin in the Support Centre!`,
        actionHint: 'More > Support Centre',
        to: '/teach/support',
        tryLabel: 'Try support centre',
      },
    ];
  }

  if (role === 'admin') {
    return [
      {
        title: `Hey ${friendlyName}! I'm Wafula`,
        message: `Hey ${friendlyName}! Welcome to Mwalimu Hub. I'm your friendly guide to running marks, attendance registers, parent result links, and finances cleanly!`,
        to: '/teach',
        tryLabel: 'Try home dashboard',
      },
      {
        title: 'KNEC-Style Parent Results Portal & Insights',
        message: `${friendlyName}, release exam alerts with a shareable parent link so mums and dads enter Admission & Assessment Numbers to view and download PDFs!`,
        actionHint: 'Home > Results or More > Finance Insights',
        to: '/teach/results',
        tryLabel: 'Try results portal',
      },
      {
        title: 'Class Register, School Wallet & Communications',
        message: `Track daily attendance in Class Register, manage your School Wallet with M-Pesa, and send Bulk SMS or day-grouped Notices!`,
        actionHint: 'More > School Wallet / Communications',
        to: '/teach/wallet',
        tryLabel: 'Open wallet',
      },
      {
        title: 'Settings, Data Saver & Support Centre',
        message: `${friendlyName}, admission numbers stay protected in Settings, Data Saver guards bundles, and Platform Admin is one tap away in Support Centre!`,
        actionHint: 'More > Support Centre',
        to: '/teach/support',
        tryLabel: 'Try support centre',
      },
    ];
  }

  return [
    {
      title: `Hey ${friendlyName}! I'm Wafula`,
      message: `Hey ${friendlyName}! Good to see you! I'm Wafula, and I'm here to help you glide through marks, class registers, quizzes, and live classes.`,
      to: '/teach',
      tryLabel: 'Try home dashboard',
    },
    {
      title: 'Daily Class Register & Marks Entry',
      message: `${friendlyName}, mark daily class attendance in seconds with Class Register, then key in CBC marks cleanly under Marks and share PDFs!`,
      actionHint: 'More > Class register',
      to: '/teach/register',
      tryLabel: 'Try class register',
    },
    {
      title: 'Google Forms Quizzes & Live Meet Classes',
      message: `Build multi-type quizzes with auto-marking and timers in Assignments, or start an in-app Live Class with PDF/PPTX slides and live polls.`,
      actionHint: 'More > Assignments / Live class',
      to: '/teach/live',
      tryLabel: 'Try live class',
    },
    {
      title: 'Role-Safe Staffroom & Support Centre',
      message: `Save your signature once, chat safely in Staffroom using your role label, and message Platform Admin anytime inside Support Centre!`,
      actionHint: 'More > Wafula Guide replays this tour',
      to: '/teach/support',
      tryLabel: 'Try support centre',
    },
  ];
}

export const ROLE_GUIDES: RoleGuideSection[] = [
  {
    id: 'admin',
    label: 'Admin',
    tagline: 'School setup, Finance Insights, and Parent Result Links',
    steps: [
      {
        title: 'Setting up your school & badge',
        detail: 'Go to More, tap Settings, update your school details and KEMIS code, then tap Save.',
      },
      {
        title: 'Configuring admission numbers',
        detail: 'In More > Settings > Admission Numbers, set your prefix and starting sequence.',
      },
      {
        title: 'Viewing Finance Insights',
        detail: 'Go to More > Finance Insights to see wallet balances, weekly/monthly spend, and export CSV.',
      },
      {
        title: 'Sharing KNEC-style Parent Result Links',
        detail: 'When releasing an exam or viewing Results, tap Share parent link so parents enter Admission & Assessment Numbers for PDF reports.',
      },
      {
        title: 'Messaging Platform Admin for support or updates',
        detail: 'Open More > Support Centre to send tickets directly to the Platform Admin. Platform Admin also approves new app version rollouts.',
      },
    ],
  },
  {
    id: 'dos',
    label: 'DOS',
    tagline: 'Quality assurance, Signatories, and Academic Trends',
    steps: [
      {
        title: 'Saving your signature once',
        detail: 'Go to More > My Account (or Teachers), draw or upload your signature, and tap Save.',
      },
      {
        title: 'Approving schemes & documents',
        detail: 'Open More > Documents or Schemes, review the submission, and tap Approve & Stamp.',
      },
      {
        title: 'Reviewing school trends',
        detail: 'Open Results to inspect top subjects, learners needing support, and realistic adaptations.',
      },
    ],
  },
  {
    id: 'teacher',
    label: 'Teacher',
    tagline: 'Class Register, Marks entry, Forms quizzes, and Live Classes',
    steps: [
      {
        title: 'Marking daily Class Register',
        detail: 'Open More > Class register (or Quick Actions), mark Present/Absent/Late/Excused in one tap, Save, and export PDF.',
      },
      {
        title: 'Creating assignments & quizzes',
        detail: 'Go to More > Assignments, tap New assignment, add question types and answer keys.',
      },
      {
        title: 'Running a Live Class',
        detail: 'Go to More > Live class, upload PDF/PPTX slides, launch live questions, and toggle Low-Bandwidth mode if needed.',
      },
      {
        title: 'Staffroom & Notice communications',
        detail: 'Go to More > Communications. Facilitator messages show your role label safely.',
      },
    ],
  },
  {
    id: 'learner',
    label: 'Learner',
    tagline: 'Results, Assignments, and Live Classroom',
    steps: [
      {
        title: 'Checking exam results & Wafula career guidance',
        detail: 'Open More > Career guidance (or tap Wafula Career Guidance on Home) for your Senior School CBC pathways, and check Results for CBC levels and points.',
      },
      {
        title: 'Completing quizzes & work',
        detail: 'Tap Work to open assignments or timed quizzes. Look for pulsing deadlines so you never miss submission.',
      },
      {
        title: 'Saving mobile data bundles',
        detail: 'Go to More > My Account and keep Data Saver ON to minimize background bundle usage.',
      },
    ],
  },
  {
    id: 'parent',
    label: 'Parent',
    tagline: 'KNEC-style Results PDF Portal, Notices, and Approved Docs',
    steps: [
      {
        title: 'Checking results via shared link',
        detail: 'Open the shared results portal link, enter your child’s Admission Number and Assessment Number, then view and download their PDF report card.',
      },
      {
        title: 'Reading school notices',
        detail: 'Tap Messages on Home to read official school announcements; unread badges clear automatically when opened.',
      },
      {
        title: 'Viewing signed documents',
        detail: 'Check More > Library / Documents for fee structures, newsletters, and DOS-stamped reports.',
      },
    ],
  },
];
