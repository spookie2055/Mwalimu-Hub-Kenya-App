/**
 * Permanent Kenya CBC Curriculum Defaults, Inheritance Resolver & Coverage Engine.
 *
 * Hierarchy:
 *   Country → Curriculum → Education Level → Grade → Learning Area
 *   → Strand → Sub-strand → Learning Outcomes → Suggested Learning Experiences
 *   → Lesson Allocation
 *
 * HONESTY & VERIFICATION POLICY:
 *   - Weekly lesson allocations & durations match published MoE/KICD rationalised defaults
 *     and are marked 'officially_verified'.
 *   - Starter strands/sub-strands are marked 'partially_verified' or 'pending_verification'
 *     with explicit notes instructing DOS/teachers to cross-check exact page references
 *     against their current KICD Curriculum Design PDF.
 *   - Senior School (Grades 10-12) allocations are intentionally NOT invented.
 */

import {
  MINISTRY_KICD_DEFAULTS,
  type CurriculumDesignDoc,
  type CurriculumSubStrand,
  type KicdLevelKey,
} from './kicdCurriculum';

export type VerificationStatus =
  | 'officially_verified'
  | 'partially_verified'
  | 'pending_verification'
  | 'custom_school';

export type OverrideBadge =
  | 'official_default'
  | 'school_customisation'
  | 'pending_approval'
  | 'deprecated';

export type ApprovalStatus =
  | 'official_default'
  | 'school_customisation'
  | 'pending_approval'
  | 'approved'
  | 'rejected'
  | 'deprecated';

export interface CurriculumSource {
  code: string;
  country: string;
  curriculumName: string;
  authority: string;
  documentTitle: string;
  documentUrl?: string;
  pageReference?: string;
  verificationStatus: VerificationStatus;
  notes?: string;
}

export interface CurriculumVersionMeta {
  versionTag: string;
  title: string;
  country: string;
  curriculumCode: string;
  effectiveDate: string;
  isActive: boolean;
  releaseNotes: string;
  verificationStatus: VerificationStatus;
  sourceCode: string;
}

export interface DefaultOutcome {
  code: string;
  description: string;
  verificationStatus: VerificationStatus;
}

export interface DefaultExperience {
  code: string;
  description: string;
  verificationStatus: VerificationStatus;
}

export interface DefaultSubStrand {
  key: string;
  subStrandNumber: string;
  name: string;
  suggestedLessons: number;
  outcomes: DefaultOutcome[];
  experiences: DefaultExperience[];
  keyInquiryQuestions: string[];
  coreCompetencies: string[];
  values: string[];
  pcis: string[];
  learningResources: string[];
  assessmentMethods: string[];
  sourceDocument: string;
  sourcePageRef: string;
  verificationStatus: VerificationStatus;
}

export interface DefaultStrand {
  key: string;
  strandNumber: string;
  name: string;
  strandsOrder: number;
  sourceDocument: string;
  sourcePageRef: string;
  verificationStatus: VerificationStatus;
  subStrands: DefaultSubStrand[];
}

export interface DefaultLearningArea {
  key: string; // e.g. "G7:MAT"
  gradeCode: string; // e.g. "G7"
  gradeLabel: string; // e.g. "Grade 7"
  levelCode: KicdLevelKey | 'pre_primary';
  code: string; // e.g. "MAT"
  name: string;
  isPractical: boolean;
  lessonsPerWeek: number | null;
  lessonMinutes: number;
  allocationVerificationStatus: VerificationStatus;
  verificationStatus: VerificationStatus;
  sourceDocument: string;
  sourcePageRef: string;
  effectiveDate: string;
  strands: DefaultStrand[];
}

export interface DefaultGradeDef {
  code: string;
  label: string;
  levelCode: KicdLevelKey | 'pre_primary';
  numericOrder: number;
  configured: boolean;
  verificationStatus: VerificationStatus;
}

export interface DefaultLevelDef {
  code: KicdLevelKey | 'pre_primary';
  name: string;
  displayOrder: number;
  configured: boolean;
  lessonMinutes: number;
  weeklyTotalInclPpi: number | null;
  verificationStatus: VerificationStatus;
}

export interface CurriculumDefaultCatalog {
  country: 'Kenya';
  curriculum: 'Kenya CBC';
  version: CurriculumVersionMeta;
  sources: CurriculumSource[];
  levels: DefaultLevelDef[];
  grades: DefaultGradeDef[];
  learningAreas: DefaultLearningArea[];
}

export interface SchoolCurriculumSettings {
  schoolId: string;
  activeVersionTag: string;
  customLabel?: string;
  enabledGradeCodes: string[];
  enabledLearningAreaKeys: string[];
  autoInheritDefaults: boolean;
  requireHeadteacherApproval: boolean;
  lastSyncedAt: string;
  updatedBy?: string;
  updatedAt: string;
}

export type OverrideEntityType =
  | 'learning_area'
  | 'strand'
  | 'sub_strand'
  | 'outcome'
  | 'experience'
  | 'lesson_allocation';

export interface SchoolCurriculumOverride {
  id: string;
  schoolId: string;
  baseVersionTag: string;
  entityType: OverrideEntityType;
  targetKey: string;
  parentKey?: string;
  gradeCode: string;
  learningAreaCode: string;
  operation: 'create' | 'update' | 'disable';
  payload: Record<string, unknown>;
  reason?: string;
  badge: OverrideBadge;
  approvalStatus: ApprovalStatus;
  createdBy: string;
  createdByName: string;
  approvedBy?: string;
  approvedByName?: string;
  approvedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CurriculumChangeRequest {
  id: string;
  schoolId: string;
  requestType: 'dos_major_change' | 'teacher_suggestion' | 'error_report' | 'csv_import';
  entityType: OverrideEntityType | 'general';
  targetKey?: string;
  gradeCode?: string;
  learningAreaCode?: string;
  title: string;
  description: string;
  proposedPayload: Record<string, unknown>;
  status: 'pending' | 'approved' | 'rejected';
  submittedBy: string;
  submittedByName: string;
  submittedByRole: string;
  reviewedBy?: string;
  reviewedByName?: string;
  reviewNote?: string;
  reviewedAt?: string;
  createdAt: string;
}

export interface CurriculumAuditLog {
  id: string;
  schoolId: string;
  actorId: string;
  actorName: string;
  actorRole: string;
  action: string;
  entityType: string;
  targetKey?: string;
  beforeSnapshot?: unknown;
  afterSnapshot?: unknown;
  reason?: string;
  createdAt: string;
}

export interface CurriculumTeachingRecord {
  id: string;
  schoolId: string;
  gradeCode: string;
  learningAreaCode: string;
  strandName: string;
  subStrandKey: string;
  subStrandName: string;
  teacherId: string;
  teacherName: string;
  taughtDate: string;
  schemeId?: string;
  lessonKey?: string;
  notes?: string;
  createdAt: string;
}

export interface EffectiveSubStrand extends DefaultSubStrand {
  badge: OverrideBadge;
  approvalStatus: ApprovalStatus;
  overrideId?: string;
  modifiedBy?: string;
  modifiedAt?: string;
  disabled?: boolean;
}

export interface EffectiveStrand {
  key: string;
  strandNumber: string;
  name: string;
  strandsOrder: number;
  sourceDocument: string;
  sourcePageRef: string;
  verificationStatus: VerificationStatus;
  badge: OverrideBadge;
  approvalStatus: ApprovalStatus;
  overrideId?: string;
  subStrands: EffectiveSubStrand[];
}

export interface EffectiveLearningArea {
  key: string;
  gradeCode: string;
  gradeLabel: string;
  levelCode: KicdLevelKey | 'pre_primary';
  code: string;
  name: string;
  isPractical: boolean;
  lessonsPerWeek: number | null;
  defaultLessonsPerWeek: number | null;
  lessonMinutes: number;
  allocationVerificationStatus: VerificationStatus;
  verificationStatus: VerificationStatus;
  sourceDocument: string;
  sourcePageRef: string;
  effectiveDate: string;
  badge: OverrideBadge;
  strands: EffectiveStrand[];
  enabled: boolean;
}

export interface EffectiveCurriculumView {
  country: string;
  curriculum: string;
  officialVersionTag: string;
  activeSchoolVersionTag: string;
  updateAvailable: boolean;
  lastSyncedAt: string;
  schoolSettings: SchoolCurriculumSettings;
  levels: DefaultLevelDef[];
  grades: DefaultGradeDef[];
  learningAreas: EffectiveLearningArea[];
  counts: {
    gradesCount: number;
    learningAreasCount: number;
    strandsCount: number;
    subStrandsCount: number;
    officiallyVerified: number;
    partiallyVerified: number;
    pendingVerification: number;
    customSchool: number;
    schoolOverrides: number;
    pendingRequests: number;
  };
}

export interface CurriculumDiffItem {
  targetKey: string;
  entityType: OverrideEntityType;
  gradeCode: string;
  learningAreaCode: string;
  operation: 'create' | 'update' | 'disable';
  badge: OverrideBadge;
  approvalStatus: ApprovalStatus;
  summary: string;
  defaultValue?: string;
  schoolValue?: string;
  reason?: string;
  modifiedBy?: string;
  updatedAt: string;
}

export interface CoverageSummary {
  totalSubStrands: number;
  taughtSubStrands: number;
  coveragePercent: number;
  byGrade: Array<{ gradeCode: string; gradeLabel: string; total: number; taught: number; percent: number }>;
  byLearningArea: Array<{
    key: string;
    gradeCode: string;
    gradeLabel: string;
    learningArea: string;
    total: number;
    taught: number;
    percent: number;
    strands: Array<{ strandName: string; total: number; taught: number; percent: number }>;
  }>;
  byTeacher: Array<{ teacherId: string; teacherName: string; lessonsLogged: number; subStrandsCovered: number }>;
}

// ============================================================================
// SUBJECT CODE MAP & VERIFIED MOEKICD DEFAULTS
// ============================================================================

const SUBJECT_CODES: Record<string, { code: string; practical: boolean }> = {
  'Indigenous Language': { code: 'IND', practical: false },
  'Kiswahili/KSL': { code: 'KIS', practical: false },
  English: { code: 'ENG', practical: false },
  Mathematics: { code: 'MAT', practical: false },
  'Religious Education': { code: 'REL', practical: false },
  'Environmental Activities': { code: 'ENV', practical: false },
  'Creative Activities': { code: 'CRE', practical: true },
  'Science and Technology': { code: 'SCI', practical: true },
  Agriculture: { code: 'AGR', practical: true },
  'Social Studies': { code: 'SST', practical: false },
  'Creative Arts': { code: 'CRA', practical: true },
  'Integrated Science': { code: 'ISC', practical: true },
  'Pre-Technical Studies': { code: 'PTS', practical: true },
  'Creative Arts and Sports': { code: 'CAS', practical: true },
  PPI: { code: 'PPI', practical: false },
};

const SOURCE_NOTE_PENDING = 'Pending exact page confirmation against current KICD Curriculum Design PDF';

interface StarterSpec {
  strandNumber: string;
  name: string;
  subStrands: Array<{
    num: string;
    name: string;
    lessons: number;
    outcomes: string[];
    experiences: string[];
    kiqs: string[];
    competencies: string[];
    values: string[];
    pcis: string[];
    resources: string[];
    assessments: string[];
  }>;
}

/**
 * Starter curriculum blueprint per subject code (never claims unverified KICD page citations).
 * All marked 'partially_verified' so schools can generate schemes immediately without CSV import
 * while clearly prompting DOS/Headteacher to confirm exact KICD Curriculum Design wording.
 */
function buildStarterStrands(gradeCode: string, subjectCode: string, subjectName: string): DefaultStrand[] {
  const specs: Record<string, StarterSpec[]> = {
    MAT: [
      {
        strandNumber: '1.0',
        name: 'Numbers',
        subStrands: [
          {
            num: '1.1',
            name: gradeCode.startsWith('G7') || gradeCode.startsWith('G8') || gradeCode.startsWith('G9')
              ? 'Whole Numbers & Integers'
              : 'Whole Numbers & Place Value',
            lessons: 6,
            outcomes: [
              'Identify place value and total value of digits in whole numbers',
              'Read, write and compare numbers accurately in numerals and words',
              'Solve routine and non-routine problems involving numbers in daily life',
            ],
            experiences: [
              'Work in groups with place value charts and number cards',
              'Discuss and compare real-life figures (population, prices, temperatures)',
              'Practice guided exercises and peer-check solutions',
            ],
            kiqs: ['How do we use large numbers and place value in daily life?'],
            competencies: ['Critical thinking and problem solving', 'Communication and collaboration'],
            values: ['Responsibility', 'Unity'],
            pcis: ['Financial literacy'],
            resources: ['Place value chart', 'Number cards', 'Coursebook', 'Digital calculator'],
            assessments: ['Oral questions', 'Written exercise', 'Observation checklist'],
          },
          {
            num: '1.2',
            name: 'Factors, Multiples & Fractions',
            lessons: 6,
            outcomes: [
              'Determine factors and multiples of given numbers',
              'Simplify and perform basic operations on fractions',
              'Apply fractions to solve everyday sharing and measurement tasks',
            ],
            experiences: [
              'Model fractions using paper strips, grids, and concrete objects',
              'Collaborate to solve word problems involving sharing and recipes',
            ],
            kiqs: ['Where do we encounter fractions and multiples at home and school?'],
            competencies: ['Critical thinking and problem solving', 'Learning to learn'],
            values: ['Fairness', 'Cooperation'],
            pcis: ['Financial literacy'],
            resources: ['Fraction strips', 'Grid paper', 'Coursebook'],
            assessments: ['Written quiz', 'Group task', 'Peer assessment'],
          },
        ],
      },
      {
        strandNumber: '2.0',
        name: 'Algebra & Measurements',
        subStrands: [
          {
            num: '2.1',
            name: 'Patterns, Length, Perimeter & Area',
            lessons: 6,
            outcomes: [
              'Recognise and extend number and shape patterns',
              'Estimate and measure length, perimeter, and area using standard units',
              'Calculate perimeter and area of simple plane figures',
            ],
            experiences: [
              'Measure classroom objects using rulers and tape measures',
              'Draw labelled diagrams and calculate perimeter and area in pairs',
            ],
            kiqs: ['How can measurements help us plan spaces accurately?'],
            competencies: ['Creativity and imagination', 'Critical thinking and problem solving'],
            values: ['Integrity', 'Responsibility'],
            pcis: ['Environmental conservation'],
            resources: ['Rulers', 'Measuring tape', 'Squared paper', 'Realia'],
            assessments: ['Practical measurement task', 'Written exercise'],
          },
        ],
      },
    ],
    ENG: [
      {
        strandNumber: '1.0',
        name: 'Listening, Speaking & Reading',
        subStrands: [
          {
            num: '1.1',
            name: 'Polite Communication & Oral Comprehension',
            lessons: 5,
            outcomes: [
              'Listen actively to short spoken texts and identify main ideas',
              'Use polite expressions and appropriate turn-taking in conversations',
              'Pronounce target vocabulary clearly and accurately',
            ],
            experiences: [
              'Listen to short dialogues read aloud or recorded',
              'Role-play everyday school and community conversations in pairs',
            ],
            kiqs: ['Why is polite and clear communication important?'],
            competencies: ['Communication and collaboration', 'Self-efficacy'],
            values: ['Respect', 'Peace'],
            pcis: ['Social cohesion and peace education'],
            resources: ['Audio clips', 'Dialogue cards', 'Coursebook'],
            assessments: ['Oral presentation', 'Observation checklist'],
          },
          {
            num: '1.2',
            name: 'Reading Fluency & Comprehension',
            lessons: 5,
            outcomes: [
              'Read age-appropriate passages fluently with expression',
              'Infer meanings of unfamiliar words using context clues',
              'Answer literal and inferential comprehension questions',
            ],
            experiences: [
              'Guided silent and choral reading of thematic passages',
              'Vocabulary mapping and group discussion of story themes',
            ],
            kiqs: ['How can we understand a passage better when we read?'],
            competencies: ['Learning to learn', 'Critical thinking and problem solving'],
            values: ['Responsibility', 'Unity'],
            pcis: ['Citizenship'],
            resources: ['Reader passages', 'Dictionary', 'Storybooks'],
            assessments: ['Reading aloud check', 'Written comprehension questions'],
          },
        ],
      },
      {
        strandNumber: '2.0',
        name: 'Grammar in Use & Writing',
        subStrands: [
          {
            num: '2.1',
            name: 'Sentence Structure & Functional Writing',
            lessons: 6,
            outcomes: [
              'Construct grammatically correct sentences using appropriate tenses',
              'Plan, draft, and edit short functional texts (notes, letters, notices)',
              'Apply accurate punctuation and spelling conventions',
            ],
            experiences: [
              'Identify parts of speech and tense forms in sample paragraphs',
              'Draft and peer-review a short guided composition',
            ],
            kiqs: ['How does correct grammar improve our writing?'],
            competencies: ['Communication and collaboration', 'Digital literacy'],
            values: ['Integrity', 'Excellence'],
            pcis: ['Life skills'],
            resources: ['Writing templates', 'Charts', 'Coursebook'],
            assessments: ['Written composition', 'Peer editing rubric'],
          },
        ],
      },
    ],
    KIS: [
      {
        strandNumber: '1.0',
        name: 'Kusikiliza, Kuzungumza na Kusoma',
        subStrands: [
          {
            num: '1.1',
            name: 'Maamkizi, Adabu na Ufahamu',
            lessons: 5,
            outcomes: [
              'Kutumia maamkizi na lugha ya adabu katika mawasiliano ya kila siku',
              'Kusoma kifungu kwa ufasaha na kuelewa maudhui makuu',
              'Kujibu maswali ya ufahamu kwa usahihi',
            ],
            experiences: [
              'Kuigiza mazungumzo ya adabu katika vikundi',
              'Kusoma vifungu kwa sauti na kimya kisha kujadili msamiati',
            ],
            kiqs: ['Kwa nini ni muhimu kutumia lugha ya adabu?'],
            competencies: ['Communication and collaboration', 'Citizenship'],
            values: ['Heshima', 'Umoja'],
            pcis: ['Social cohesion and peace education'],
            resources: ['Kitabu cha mwanafunzi', 'Kadi za maneno', 'Chati'],
            assessments: ['Maswali ya mdomo', 'Zoezi la kuandika'],
          },
        ],
      },
      {
        strandNumber: '2.0',
        name: 'Sarufi na Kuandika',
        subStrands: [
          {
            num: '2.1',
            name: 'Matumizi ya Sarufi na Insha Fupi',
            lessons: 5,
            outcomes: [
              'Kutumia ngeli na nyakati sahihi katika sentensi',
              'Kuandika sentensi na aya fupi kwa mtiririko mzuri',
            ],
            experiences: [
              'Kujaza nafasi zilizoachwa kwa maneno sahihi',
              'Kuandika na kuhariri insha fupi darasani',
            ],
            kiqs: ['Sarufi sahihi husaidiaje mawasiliano?'],
            competencies: ['Learning to learn', 'Self-efficacy'],
            values: ['Uwajibikaji'],
            pcis: ['Cultural diversity'],
            resources: ['Chati za sarufi', 'Kamusi', 'Daftari'],
            assessments: ['Uandishi wa insha', 'Tathmini ya rika'],
          },
        ],
      },
    ],
    SST: [
      {
        strandNumber: '1.0',
        name: 'Our Environment & Community',
        subStrands: [
          {
            num: '1.1',
            name: 'Our School and Community',
            lessons: 6,
            outcomes: [
              'Describe the physical and social features of the school and surrounding community',
              'Explain roles of key people and institutions within the community',
              'Appreciate the importance of cooperation in maintaining a healthy community',
            ],
            experiences: [
              'Use maps, atlases, and pictures to locate key landmarks',
              'Discuss and role-play roles of people in the community in groups',
              'Explore immediate school environment to note resources and responsibilities',
            ],
            kiqs: [
              'How can we describe our school and community using maps?',
              'What roles do different people play in our community?',
            ],
            competencies: ['Communication and collaboration', 'Citizenship'],
            values: ['Cooperation', 'Respect', 'Patriotism'],
            pcis: ['Social cohesion and peace education', 'Environmental conservation'],
            resources: ['Maps and atlas', 'Globe', 'Charts', 'Pictures', 'Resource persons'],
            assessments: ['Oral questions', 'Observation checklist', 'Written exercise', 'Peer assessment'],
          },
          {
            num: '1.2',
            name: 'Weather, Climate & Sustainable Resources',
            lessons: 6,
            outcomes: [
              'Identify elements of weather and tools used to record them',
              'Relate climate conditions to human activities in Kenya',
              'Propose practical ways to conserve local natural resources',
            ],
            experiences: [
              'Observe daily weather changes and keep a simple class weather log',
              'Brainstorm ways learners can reduce waste and conserve water',
            ],
            kiqs: ['How does weather affect our daily activities and livelihoods?'],
            competencies: ['Critical thinking and problem solving', 'Digital literacy'],
            values: ['Responsibility', 'Love for environment'],
            pcis: ['Climate change education', 'Environmental conservation'],
            resources: ['Weather chart', 'Atlas', 'Pictures', 'Digital devices'],
            assessments: ['Weather log review', 'Short quiz', 'Group presentation'],
          },
        ],
      },
    ],
    ISC: [
      {
        strandNumber: '1.0',
        name: 'Scientific Investigation & Matter',
        subStrands: [
          {
            num: '1.1',
            name: 'Laboratory Safety & Basic Apparatus',
            lessons: 5,
            outcomes: [
              'Identify common laboratory apparatus and state their safe uses',
              'Explain basic safety rules and hazard symbols in the science lab',
              'Demonstrate safe handling of equipment during simple investigations',
            ],
            experiences: [
              'Guided tour and identification of apparatus in groups',
              'Design a safety poster showing key laboratory precautions',
            ],
            kiqs: ['Why is safety critical when carrying out scientific investigations?'],
            competencies: ['Critical thinking and problem solving', 'Communication and collaboration'],
            values: ['Responsibility', 'Safety'],
            pcis: ['Health promotion', 'Safety education'],
            resources: ['Common lab apparatus', 'Hazard chart', 'Protective gear'],
            assessments: ['Practical observation', 'Written safety quiz'],
          },
          {
            num: '1.2',
            name: 'Mixtures, Elements & Separation Methods',
            lessons: 7,
            outcomes: [
              'Classify materials as pure substances or mixtures',
              'Select appropriate methods to separate common mixtures',
              'Carry out simple separation experiments and record observations',
            ],
            experiences: [
              'Separate sand/water and iron/sand mixtures in guided lab teams',
              'Record procedure, observations, and conclusions in science journals',
            ],
            kiqs: ['How do we choose the best method to separate a mixture?'],
            competencies: ['Critical thinking and problem solving', 'Learning to learn'],
            values: ['Cooperation', 'Integrity'],
            pcis: ['Environmental conservation'],
            resources: ['Filter paper', 'Funnel', 'Magnet', 'Beakers', 'Water'],
            assessments: ['Practical rubric', 'Lab report', 'Oral questions'],
          },
        ],
      },
    ],
    SCI: [
      {
        strandNumber: '1.0',
        name: 'Living Things & Environment',
        subStrands: [
          {
            num: '1.1',
            name: 'Plants, Animals & Conservation',
            lessons: 6,
            outcomes: [
              'Classify common local plants and animals by observable features',
              'Explain ways living things depend on their environment',
              'Participate in simple school conservation activities',
            ],
            experiences: [
              'Guided nature walk to observe and sketch plants safely',
              'Group discussion on caring for local habitats and clean water',
            ],
            kiqs: ['How can we protect living things in our school environment?'],
            competencies: ['Critical thinking and problem solving', 'Citizenship'],
            values: ['Respect', 'Responsibility'],
            pcis: ['Environmental conservation'],
            resources: ['Charts', 'Realia', 'Pictures', 'Digital devices'],
            assessments: ['Observation checklist', 'Written exercise', 'Oral questions'],
          },
        ],
      },
    ],
    AGR: [
      {
        strandNumber: '1.0',
        name: 'Conservation of Resources',
        subStrands: [
          {
            num: '1.1',
            name: 'Soil Conservation & Water Harvesting',
            lessons: 6,
            outcomes: [
              'Identify causes of soil erosion in the locality',
              'Demonstrate simple soil and water conservation practices',
              'Appreciate the value of conserving soil and water for food production',
            ],
            experiences: [
              'Inspect school compound for signs of erosion and discuss remedies',
              'Construct a simple mulching or water-retention demonstration plot',
            ],
            kiqs: ['How can we conserve soil and water around our school?'],
            competencies: ['Critical thinking and problem solving', 'Creativity and imagination'],
            values: ['Responsibility', 'Hard work'],
            pcis: ['Climate change education', 'Food security'],
            resources: ['Garden tools', 'Mulch', 'Watering can', 'Charts'],
            assessments: ['Practical assessment', 'Observation checklist', 'Oral questions'],
          },
        ],
      },
    ],
    PTS: [
      {
        strandNumber: '1.0',
        name: 'Foundations of Pre-Technical Studies',
        subStrands: [
          {
            num: '1.1',
            name: 'Workshop Safety & Technical Drawing',
            lessons: 6,
            outcomes: [
              'Explain personal and workshop safety practices',
              'Identify basic drawing instruments and their correct care',
              'Sketch clear freehand and instrument-assisted lines and shapes',
            ],
            experiences: [
              'Group demonstration of safe tool handling and tidy workspace rules',
              'Practice drawing parallel lines, borders, and simple orthographic sketches',
            ],
            kiqs: ['How does technical drawing help turn ideas into useful items?'],
            competencies: ['Creativity and imagination', 'Critical thinking and problem solving'],
            values: ['Responsibility', 'Precision'],
            pcis: ['Safety education'],
            resources: ['Drawing board', 'Ruler', 'Set squares', 'Pencils', 'Safety charts'],
            assessments: ['Drawing portfolio', 'Observation checklist', 'Written quiz'],
          },
        ],
      },
    ],
    CAS: [
      {
        strandNumber: '1.0',
        name: 'Foundations of Creative Arts & Sports',
        subStrands: [
          {
            num: '1.1',
            name: 'Visual Composition, Rhythm & Physical Fitness',
            lessons: 6,
            outcomes: [
              'Identify basic elements of visual art, music rhythm, and movement',
              'Perform warm-up and fitness routines safely in groups',
              'Create a simple rhythmic or visual piece expressing a local theme',
            ],
            experiences: [
              'Clap and perform short rhythmic patterns in groups',
              'Practice supervised warm-up, coordination, and teamwork drills',
              'Sketch and shade a simple still-life composition',
            ],
            kiqs: ['How do creative arts and sports promote wellbeing and teamwork?'],
            competencies: ['Creativity and imagination', 'Self-efficacy', 'Communication and collaboration'],
            values: ['Respect', 'Unity', 'Discipline'],
            pcis: ['Health promotion', 'Social cohesion and peace education'],
            resources: ['Drawing paper', 'Percussion items', 'Sports cones', 'Balls'],
            assessments: ['Performance rubric', 'Portfolio piece', 'Observation checklist'],
          },
        ],
      },
    ],
    REL: [
      {
        strandNumber: '1.0',
        name: 'Foundations of Moral Values & Faith',
        subStrands: [
          {
            num: '1.1',
            name: 'Respect, Integrity & Stewardship',
            lessons: 4,
            outcomes: [
              'Explain key values of respect, honesty, and caring for others',
              'Apply moral teachings to everyday decisions at school and home',
              'Appreciate harmonious living with people of diverse backgrounds',
            ],
            experiences: [
              'Storytelling and group reflection on everyday ethical scenarios',
              'Role-play peaceful conflict resolution and kindness',
            ],
            kiqs: ['How do good values guide our choices every day?'],
            competencies: ['Citizenship', 'Self-efficacy'],
            values: ['Integrity', 'Respect', 'Love', 'Peace'],
            pcis: ['Social cohesion and peace education', 'Guidance and counselling'],
            resources: ['Approved religious education text', 'Story cards', 'Charts'],
            assessments: ['Oral questions', 'Reflection journal', 'Group discussion'],
          },
        ],
      },
    ],
  };

  const fallbackSpecs: StarterSpec[] = [
    {
      strandNumber: '1.0',
      name: `${subjectName} Foundations`,
      subStrands: [
        {
          num: '1.1',
          name: `Core Concepts in ${subjectName}`,
          lessons: 4,
          outcomes: [
            `Identify key concepts and vocabulary introduced in ${subjectName}`,
            'Participate actively in guided class and group learning activities',
            'Apply core ideas to simple everyday examples',
          ],
          experiences: [
            'Teacher-guided introduction using charts and familiar local examples',
            'Collaborative pair/group discussion and short practice tasks',
          ],
          kiqs: [`How does ${subjectName} help us in daily life?`],
          competencies: ['Communication and collaboration', 'Learning to learn'],
          values: ['Responsibility', 'Respect'],
          pcis: ['Life skills'],
          resources: ['Approved coursebook', 'Charts', 'Exercise books'],
          assessments: ['Oral questions', 'Observation checklist', 'Short written exercise'],
        },
      ],
    },
  ];

  const chosen = specs[subjectCode] ?? fallbackSpecs;
  return chosen.map((s, sIdx) => ({
    key: `${gradeCode}:${subjectCode}:${s.strandNumber}`,
    strandNumber: s.strandNumber,
    name: s.name,
    strandsOrder: sIdx + 1,
    sourceDocument: 'Kenya CBC Starter Repository (verify against official KICD PDF)',
    sourcePageRef: SOURCE_NOTE_PENDING,
    verificationStatus: 'partially_verified',
    subStrands: s.subStrands.map((ss) => ({
      key: `${gradeCode}:${subjectCode}:${ss.num}`,
      subStrandNumber: ss.num,
      name: ss.name,
      suggestedLessons: ss.lessons,
      outcomes: ss.outcomes.map((desc, oIdx) => ({
        code: `${ss.num}.${oIdx + 1}`,
        description: desc,
        verificationStatus: 'partially_verified',
      })),
      experiences: ss.experiences.map((desc, eIdx) => ({
        code: `${ss.num}.E${eIdx + 1}`,
        description: desc,
        verificationStatus: 'partially_verified',
      })),
      keyInquiryQuestions: ss.kiqs,
      coreCompetencies: ss.competencies,
      values: ss.values,
      pcis: ss.pcis,
      learningResources: ss.resources,
      assessmentMethods: ss.assessments,
      sourceDocument: 'Kenya CBC Starter Repository (verify against official KICD PDF)',
      sourcePageRef: SOURCE_NOTE_PENDING,
      verificationStatus: 'partially_verified',
    })),
  }));
}

export function buildOfficialCbcCatalog(versionTag = 'KE-CBC-2025.1'): CurriculumDefaultCatalog {
  const levels: DefaultLevelDef[] = [
    {
      code: 'pre_primary',
      name: 'Pre-Primary',
      displayOrder: 1,
      configured: true,
      lessonMinutes: 30,
      weeklyTotalInclPpi: null,
      verificationStatus: 'pending_verification',
    },
    {
      code: 'lower_primary',
      name: MINISTRY_KICD_DEFAULTS.lower_primary.label,
      displayOrder: 2,
      configured: MINISTRY_KICD_DEFAULTS.lower_primary.configured,
      lessonMinutes: MINISTRY_KICD_DEFAULTS.lower_primary.lessonMinutes,
      weeklyTotalInclPpi: MINISTRY_KICD_DEFAULTS.lower_primary.weeklyTotalInclPpi,
      verificationStatus: 'officially_verified',
    },
    {
      code: 'upper_primary',
      name: MINISTRY_KICD_DEFAULTS.upper_primary.label,
      displayOrder: 3,
      configured: MINISTRY_KICD_DEFAULTS.upper_primary.configured,
      lessonMinutes: MINISTRY_KICD_DEFAULTS.upper_primary.lessonMinutes,
      weeklyTotalInclPpi: MINISTRY_KICD_DEFAULTS.upper_primary.weeklyTotalInclPpi,
      verificationStatus: 'officially_verified',
    },
    {
      code: 'junior_school',
      name: MINISTRY_KICD_DEFAULTS.junior_school.label,
      displayOrder: 4,
      configured: MINISTRY_KICD_DEFAULTS.junior_school.configured,
      lessonMinutes: MINISTRY_KICD_DEFAULTS.junior_school.lessonMinutes,
      weeklyTotalInclPpi: MINISTRY_KICD_DEFAULTS.junior_school.weeklyTotalInclPpi,
      verificationStatus: 'officially_verified',
    },
    {
      code: 'senior_school',
      name: MINISTRY_KICD_DEFAULTS.senior_school.label,
      displayOrder: 5,
      configured: MINISTRY_KICD_DEFAULTS.senior_school.configured,
      lessonMinutes: MINISTRY_KICD_DEFAULTS.senior_school.lessonMinutes,
      weeklyTotalInclPpi: MINISTRY_KICD_DEFAULTS.senior_school.weeklyTotalInclPpi,
      verificationStatus: 'pending_verification',
    },
  ];

  const grades: DefaultGradeDef[] = [
    { code: 'PP1', label: 'PP1', levelCode: 'pre_primary', numericOrder: -1, configured: true, verificationStatus: 'pending_verification' },
    { code: 'PP2', label: 'PP2', levelCode: 'pre_primary', numericOrder: 0, configured: true, verificationStatus: 'pending_verification' },
    { code: 'G1', label: 'Grade 1', levelCode: 'lower_primary', numericOrder: 1, configured: true, verificationStatus: 'officially_verified' },
    { code: 'G2', label: 'Grade 2', levelCode: 'lower_primary', numericOrder: 2, configured: true, verificationStatus: 'officially_verified' },
    { code: 'G3', label: 'Grade 3', levelCode: 'lower_primary', numericOrder: 3, configured: true, verificationStatus: 'officially_verified' },
    { code: 'G4', label: 'Grade 4', levelCode: 'upper_primary', numericOrder: 4, configured: true, verificationStatus: 'officially_verified' },
    { code: 'G5', label: 'Grade 5', levelCode: 'upper_primary', numericOrder: 5, configured: true, verificationStatus: 'officially_verified' },
    { code: 'G6', label: 'Grade 6', levelCode: 'upper_primary', numericOrder: 6, configured: true, verificationStatus: 'officially_verified' },
    { code: 'G7', label: 'Grade 7', levelCode: 'junior_school', numericOrder: 7, configured: true, verificationStatus: 'officially_verified' },
    { code: 'G8', label: 'Grade 8', levelCode: 'junior_school', numericOrder: 8, configured: true, verificationStatus: 'officially_verified' },
    { code: 'G9', label: 'Grade 9', levelCode: 'junior_school', numericOrder: 9, configured: true, verificationStatus: 'officially_verified' },
    { code: 'G10', label: 'Grade 10', levelCode: 'senior_school', numericOrder: 10, configured: false, verificationStatus: 'pending_verification' },
    { code: 'G11', label: 'Grade 11', levelCode: 'senior_school', numericOrder: 11, configured: false, verificationStatus: 'pending_verification' },
    { code: 'G12', label: 'Grade 12', levelCode: 'senior_school', numericOrder: 12, configured: false, verificationStatus: 'pending_verification' },
  ];

  const learningAreas: DefaultLearningArea[] = [];

  for (const grade of grades) {
    if (grade.levelCode === 'senior_school') {
      // Do NOT invent Senior School allocations.
      continue;
    }
    if (grade.levelCode === 'pre_primary') {
      const ppAreas = ['Language Activities', 'Mathematical Activities', 'Environmental Activities', 'Psychomotor and Creative Activities', 'Religious Education Activities'];
      for (const name of ppAreas) {
        const code = name.slice(0, 3).toUpperCase();
        learningAreas.push({
          key: `${grade.code}:${code}`,
          gradeCode: grade.code,
          gradeLabel: grade.label,
          levelCode: 'pre_primary',
          code,
          name,
          isPractical: name.includes('Psychomotor'),
          lessonsPerWeek: null,
          lessonMinutes: 30,
          allocationVerificationStatus: 'pending_verification',
          verificationStatus: 'pending_verification',
          sourceDocument: 'Pending official Pre-Primary KICD Curriculum Design PDF verification',
          sourcePageRef: SOURCE_NOTE_PENDING,
          effectiveDate: '2025-01-06',
          strands: buildStarterStrands(grade.code, code, name).map((st) => ({
            ...st,
            verificationStatus: 'pending_verification',
            subStrands: st.subStrands.map((ss) => ({ ...ss, verificationStatus: 'pending_verification' })),
          })),
        });
      }
      continue;
    }

    const levelAlloc = MINISTRY_KICD_DEFAULTS[grade.levelCode];
    for (const [subjName, lpw] of Object.entries(levelAlloc.subjects)) {
      const meta = SUBJECT_CODES[subjName] ?? {
        code: subjName.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase(),
        practical: false,
      };
      learningAreas.push({
        key: `${grade.code}:${meta.code}`,
        gradeCode: grade.code,
        gradeLabel: grade.label,
        levelCode: grade.levelCode,
        code: meta.code,
        name: subjName,
        isPractical: meta.practical,
        lessonsPerWeek: lpw,
        lessonMinutes: levelAlloc.lessonMinutes,
        allocationVerificationStatus: 'officially_verified',
        verificationStatus: 'partially_verified',
        sourceDocument: 'MoE/KICD Rationalised Framework (allocations verified; confirm syllabus pages)',
        sourcePageRef: SOURCE_NOTE_PENDING,
        effectiveDate: '2025-01-06',
        strands: buildStarterStrands(grade.code, meta.code, subjName),
      });
    }
  }

  return {
    country: 'Kenya',
    curriculum: 'Kenya CBC',
    version: {
      versionTag,
      title: `Kenya CBC Rationalised Baseline (${versionTag.replace('KE-CBC-', '')})`,
      country: 'Kenya',
      curriculumCode: 'KE-CBC',
      effectiveDate: '2025-01-06',
      isActive: true,
      releaseNotes:
        'Permanent Kenya CBC baseline with verified MoE/KICD weekly lesson allocations for Lower Primary, Upper Primary, and Junior School, plus starter strands/sub-strands clearly marked by verification status.',
      verificationStatus: 'partially_verified',
      sourceCode: 'MOE-RATIONALISED-2024',
    },
    sources: [
      {
        code: 'MOE-RATIONALISED-2024',
        country: 'Kenya',
        curriculumName: 'Kenya CBC',
        authority: 'Ministry of Education Kenya / KICD',
        documentTitle: 'Rationalised Learning Areas & Weekly Lesson Allocations',
        verificationStatus: 'officially_verified',
        notes: 'Weekly lesson counts and lesson durations match published MoE/KICD allocations.',
      },
      {
        code: 'KICD-CBC-STARTER',
        country: 'Kenya',
        curriculumName: 'Kenya CBC',
        authority: 'KICD (pending exact PDF page confirmation)',
        documentTitle: 'Kenya CBC Starter Strands & Sub-strands',
        verificationStatus: 'partially_verified',
        notes: 'Enables immediate scheme generation without CSV import. Verify exact page references against current KICD Curriculum Design PDFs.',
      },
      {
        code: 'KICD-SENIOR-PENDING',
        country: 'Kenya',
        curriculumName: 'Kenya CBC',
        authority: 'KICD Senior School Framework',
        documentTitle: 'Senior School (Grades 10-12) Pathway Allocations',
        verificationStatus: 'pending_verification',
        notes: 'Left intentionally unconfigured until verified pathway allocations are set.',
      },
    ],
    levels,
    grades,
    learningAreas,
  };
}

export function normalizeGradeToCode(input: string | number | null | undefined): string {
  const s = String(input ?? '').trim().toUpperCase();
  if (!s) return '';
  if (s === 'PP1' || s === 'PP 1') return 'PP1';
  if (s === 'PP2' || s === 'PP 2') return 'PP2';
  const gMatch = s.match(/^G(\d{1,2})$/);
  if (gMatch) return `G${Number(gMatch[1])}`;
  const numMatch = s.match(/\b(\d{1,2})\b/);
  if (numMatch) {
    const n = Number(numMatch[1]);
    if (n >= 1 && n <= 12) return `G${n}`;
  }
  return s;
}

export function matchLearningAreaName(a: string, b: string): boolean {
  const na = a.trim().toLowerCase();
  const nb = b.trim().toLowerCase();
  if (!na || !nb) return false;
  if (na === nb) return true;
  if (na.includes(nb) || nb.includes(na)) return true;
  const aliases: Record<string, string[]> = {
    kis: ['kiswahili', 'kiswahili/ksl', 'ksl'],
    rel: ['cre', 'ire', 'hre', 'religious education', 'religious'],
    mat: ['math', 'maths', 'mathematics'],
    eng: ['english', 'english language'],
    sst: ['social studies', 'social'],
    isc: ['integrated science', 'int science', 'science'],
    sci: ['science and technology', 'science & technology', 'science'],
    pts: ['pre-technical studies', 'pre-technical', 'pretech'],
    agr: ['agriculture', 'agriculture and nutrition'],
    cas: ['creative arts and sports', 'creative arts & sports', 'creative arts'],
    cra: ['creative arts', 'art'],
    cre: ['creative activities'],
    env: ['environmental activities', 'environmental'],
  };
  for (const [code, list] of Object.entries(aliases)) {
    const aHit = na === code || list.some((x) => na.includes(x));
    const bHit = nb === code || list.some((x) => nb.includes(x));
    if (aHit && bHit) return true;
  }
  return false;
}

/**
 * Resolve effective curriculum:
 *   SYSTEM DEFAULT -> SCHOOL CONFIGURATION -> TEACHER USAGE
 * Never mutates the official default catalog object!
 */
export function resolveEffectiveCurriculum(
  defaults: CurriculumDefaultCatalog,
  settings: SchoolCurriculumSettings,
  overrides: ReadonlyArray<SchoolCurriculumOverride>,
  pendingRequestsCount = 0
): EffectiveCurriculumView {
  const enabledGrades =
    settings.enabledGradeCodes.length > 0 ? new Set(settings.enabledGradeCodes) : null;
  const enabledLaKeys =
    settings.enabledLearningAreaKeys.length > 0 ? new Set(settings.enabledLearningAreaKeys) : null;

  const approvedOverrides = overrides.filter(
    (o) => o.approvalStatus === 'approved' || o.approvalStatus === 'school_customisation'
  );
  const pendingOverrides = overrides.filter((o) => o.approvalStatus === 'pending_approval');

  // Deep clone default learning areas into effective structures
  const areaMap = new Map<string, EffectiveLearningArea>();
  for (const la of defaults.learningAreas) {
    const isEnabled =
      (!enabledGrades || enabledGrades.has(la.gradeCode)) &&
      (!enabledLaKeys || enabledLaKeys.has(la.key));
    areaMap.set(la.key, {
      key: la.key,
      gradeCode: la.gradeCode,
      gradeLabel: la.gradeLabel,
      levelCode: la.levelCode,
      code: la.code,
      name: la.name,
      isPractical: la.isPractical,
      lessonsPerWeek: la.lessonsPerWeek,
      defaultLessonsPerWeek: la.lessonsPerWeek,
      lessonMinutes: la.lessonMinutes,
      allocationVerificationStatus: la.allocationVerificationStatus,
      verificationStatus: la.verificationStatus,
      sourceDocument: la.sourceDocument,
      sourcePageRef: la.sourcePageRef,
      effectiveDate: la.effectiveDate,
      badge: 'official_default',
      enabled: isEnabled,
      strands: la.strands.map((st) => ({
        key: st.key,
        strandNumber: st.strandNumber,
        name: st.name,
        strandsOrder: st.strandsOrder,
        sourceDocument: st.sourceDocument,
        sourcePageRef: st.sourcePageRef,
        verificationStatus: st.verificationStatus,
        badge: 'official_default',
        approvalStatus: 'official_default',
        subStrands: st.subStrands.map((ss) => ({
          ...ss,
          outcomes: ss.outcomes.map((o) => ({ ...o })),
          experiences: ss.experiences.map((e) => ({ ...e })),
          keyInquiryQuestions: [...ss.keyInquiryQuestions],
          coreCompetencies: [...ss.coreCompetencies],
          values: [...ss.values],
          pcis: [...ss.pcis],
          learningResources: [...ss.learningResources],
          assessmentMethods: [...ss.assessmentMethods],
          badge: 'official_default',
          approvalStatus: 'official_default',
        })),
      })),
    });
  }

  // Apply approved school overrides (never mutating official defaults)
  for (const ov of approvedOverrides) {
    const areaKey = `${ov.gradeCode}:${ov.learningAreaCode}`;
    const p = ov.payload ?? {};

    if (ov.entityType === 'learning_area') {
      if (ov.operation === 'create') {
        const gradeDef = defaults.grades.find((g) => g.code === ov.gradeCode);
        areaMap.set(areaKey, {
          key: areaKey,
          gradeCode: ov.gradeCode,
          gradeLabel: gradeDef?.label ?? ov.gradeCode,
          levelCode: gradeDef?.levelCode ?? 'junior_school',
          code: ov.learningAreaCode,
          name: String(p.name ?? ov.learningAreaCode),
          isPractical: Boolean(p.isPractical),
          lessonsPerWeek: typeof p.lessonsPerWeek === 'number' ? p.lessonsPerWeek : 4,
          defaultLessonsPerWeek: null,
          lessonMinutes: typeof p.lessonMinutes === 'number' ? p.lessonMinutes : 40,
          allocationVerificationStatus: 'custom_school',
          verificationStatus: 'custom_school',
          sourceDocument: `School customisation (${ov.createdByName})`,
          sourcePageRef: ov.reason || 'School-authored curriculum entry',
          effectiveDate: ov.updatedAt.slice(0, 10),
          badge: 'school_customisation',
          enabled: true,
          strands: [],
        });
      } else {
        const existing = areaMap.get(areaKey);
        if (existing) {
          if (ov.operation === 'disable') {
            existing.enabled = false;
            existing.badge = 'deprecated';
          } else {
            if (typeof p.name === 'string' && p.name.trim()) existing.name = p.name.trim();
            if (typeof p.isPractical === 'boolean') existing.isPractical = p.isPractical;
            existing.badge = 'school_customisation';
          }
        }
      }
      continue;
    }

    const area = areaMap.get(areaKey);
    if (!area) continue;

    if (ov.entityType === 'lesson_allocation') {
      if (typeof p.lessonsPerWeek === 'number' && p.lessonsPerWeek >= 0) {
        area.lessonsPerWeek = p.lessonsPerWeek;
      }
      if (typeof p.lessonMinutes === 'number' && p.lessonMinutes > 0) {
        area.lessonMinutes = p.lessonMinutes;
      }
      area.allocationVerificationStatus = 'custom_school';
      area.badge = 'school_customisation';
      continue;
    }

    if (ov.entityType === 'strand') {
      const existingStrand = area.strands.find((s) => s.key === ov.targetKey);
      if (ov.operation === 'create' && !existingStrand) {
        area.strands.push({
          key: ov.targetKey,
          strandNumber: String(p.strandNumber ?? area.strands.length + 1),
          name: String(p.name ?? 'Custom Strand'),
          strandsOrder: area.strands.length + 1,
          sourceDocument: `School customisation (${ov.createdByName})`,
          sourcePageRef: ov.reason || 'School-specific strand',
          verificationStatus: 'custom_school',
          badge: 'school_customisation',
          approvalStatus: ov.approvalStatus,
          overrideId: ov.id,
          subStrands: [],
        });
        area.badge = 'school_customisation';
      } else if (existingStrand) {
        if (ov.operation === 'disable') {
          existingStrand.badge = 'deprecated';
          existingStrand.approvalStatus = 'deprecated';
        } else {
          if (typeof p.name === 'string' && p.name.trim()) existingStrand.name = p.name.trim();
          if (typeof p.strandNumber === 'string' && p.strandNumber.trim()) {
            existingStrand.strandNumber = p.strandNumber.trim();
          }
          existingStrand.badge = 'school_customisation';
          existingStrand.verificationStatus = 'custom_school';
          existingStrand.overrideId = ov.id;
        }
        area.badge = 'school_customisation';
      }
      continue;
    }

    if (ov.entityType === 'sub_strand') {
      const parentStrand =
        area.strands.find((s) => s.key === ov.parentKey) ??
        area.strands.find((s) => s.name.toLowerCase() === String(p.strandName ?? '').trim().toLowerCase()) ??
        area.strands[0];

      const existingSub = area.strands
        .flatMap((s) => s.subStrands)
        .find((ss) => ss.key === ov.targetKey);

      const toList = (v: unknown, fallback: string[]) =>
        Array.isArray(v)
          ? v.map((x) => String(x).trim()).filter(Boolean)
          : typeof v === 'string' && v.trim()
          ? v.split(/[;\n]/).map((x) => x.trim()).filter(Boolean)
          : fallback;

      if (ov.operation === 'create' && !existingSub && parentStrand) {
        const subNum = String(p.subStrandNumber ?? `${parentStrand.strandNumber}.${parentStrand.subStrands.length + 1}`);
        const outcomesRaw = toList(p.outcomes, []);
        const expRaw = toList(p.experiences, []);
        parentStrand.subStrands.push({
          key: ov.targetKey,
          subStrandNumber: subNum,
          name: String(p.name ?? 'Custom Sub-strand'),
          suggestedLessons:
            typeof p.suggestedLessons === 'number' && p.suggestedLessons > 0 ? p.suggestedLessons : 4,
          outcomes: outcomesRaw.map((desc, idx) => ({
            code: `${subNum}.${idx + 1}`,
            description: desc,
            verificationStatus: 'custom_school',
          })),
          experiences: expRaw.map((desc, idx) => ({
            code: `${subNum}.E${idx + 1}`,
            description: desc,
            verificationStatus: 'custom_school',
          })),
          keyInquiryQuestions: toList(p.keyInquiryQuestions, []),
          coreCompetencies: toList(p.coreCompetencies, []),
          values: toList(p.values, []),
          pcis: toList(p.pcis, []),
          learningResources: toList(p.learningResources, []),
          assessmentMethods: toList(p.assessmentMethods, []),
          sourceDocument: `School customisation (${ov.createdByName})`,
          sourcePageRef: ov.reason || 'School-specific sub-strand',
          verificationStatus: 'custom_school',
          badge: 'school_customisation',
          approvalStatus: ov.approvalStatus,
          overrideId: ov.id,
          modifiedBy: ov.createdByName,
          modifiedAt: ov.updatedAt,
        });
        area.badge = 'school_customisation';
      } else if (existingSub) {
        if (ov.operation === 'disable') {
          existingSub.disabled = true;
          existingSub.badge = 'deprecated';
          existingSub.approvalStatus = 'deprecated';
        } else {
          if (typeof p.name === 'string' && p.name.trim()) existingSub.name = p.name.trim();
          if (typeof p.suggestedLessons === 'number' && p.suggestedLessons > 0) {
            existingSub.suggestedLessons = p.suggestedLessons;
          }
          if (p.outcomes !== undefined) {
            existingSub.outcomes = toList(p.outcomes, []).map((desc, idx) => ({
              code: `${existingSub.subStrandNumber}.${idx + 1}`,
              description: desc,
              verificationStatus: 'custom_school',
            }));
          }
          if (p.experiences !== undefined) {
            existingSub.experiences = toList(p.experiences, []).map((desc, idx) => ({
              code: `${existingSub.subStrandNumber}.E${idx + 1}`,
              description: desc,
              verificationStatus: 'custom_school',
            }));
          }
          if (p.keyInquiryQuestions !== undefined) {
            existingSub.keyInquiryQuestions = toList(p.keyInquiryQuestions, existingSub.keyInquiryQuestions);
          }
          if (p.coreCompetencies !== undefined) {
            existingSub.coreCompetencies = toList(p.coreCompetencies, existingSub.coreCompetencies);
          }
          if (p.values !== undefined) existingSub.values = toList(p.values, existingSub.values);
          if (p.pcis !== undefined) existingSub.pcis = toList(p.pcis, existingSub.pcis);
          if (p.learningResources !== undefined) {
            existingSub.learningResources = toList(p.learningResources, existingSub.learningResources);
          }
          if (p.assessmentMethods !== undefined) {
            existingSub.assessmentMethods = toList(p.assessmentMethods, existingSub.assessmentMethods);
          }
          existingSub.badge = 'school_customisation';
          existingSub.verificationStatus = 'custom_school';
          existingSub.overrideId = ov.id;
          existingSub.modifiedBy = ov.createdByName;
          existingSub.modifiedAt = ov.updatedAt;
        }
        area.badge = 'school_customisation';
      }
    }
  }

  // Flag pending overrides visibly without activating them
  for (const ov of pendingOverrides) {
    const area = areaMap.get(`${ov.gradeCode}:${ov.learningAreaCode}`);
    if (!area) continue;
    const sub = area.strands.flatMap((s) => s.subStrands).find((ss) => ss.key === ov.targetKey);
    if (sub && sub.badge === 'official_default') sub.badge = 'pending_approval';
  }

  const learningAreas = Array.from(areaMap.values());
  let strandsCount = 0;
  let subStrandsCount = 0;
  let officiallyVerified = 0;
  let partiallyVerified = 0;
  let pendingVerification = 0;
  let customSchool = 0;

  for (const la of learningAreas) {
    if (!la.enabled) continue;
    if (la.allocationVerificationStatus === 'officially_verified') officiallyVerified += 1;
    for (const st of la.strands) {
      if (st.badge === 'deprecated') continue;
      strandsCount += 1;
      for (const ss of st.subStrands) {
        if (ss.disabled) continue;
        subStrandsCount += 1;
        if (ss.verificationStatus === 'officially_verified') officiallyVerified += 1;
        else if (ss.verificationStatus === 'partially_verified') partiallyVerified += 1;
        else if (ss.verificationStatus === 'pending_verification') pendingVerification += 1;
        else customSchool += 1;
      }
    }
  }

  return {
    country: defaults.country,
    curriculum: defaults.curriculum,
    officialVersionTag: defaults.version.versionTag,
    activeSchoolVersionTag: settings.activeVersionTag,
    updateAvailable: settings.activeVersionTag !== defaults.version.versionTag,
    lastSyncedAt: settings.lastSyncedAt,
    schoolSettings: settings,
    levels: defaults.levels,
    grades: defaults.grades,
    learningAreas,
    counts: {
      gradesCount: defaults.grades.length,
      learningAreasCount: learningAreas.filter((a) => a.enabled).length,
      strandsCount,
      subStrandsCount,
      officiallyVerified,
      partiallyVerified,
      pendingVerification,
      customSchool,
      schoolOverrides: approvedOverrides.length,
      pendingRequests: pendingRequestsCount,
    },
  };
}

export function compareSchoolAgainstDefaults(
  defaults: CurriculumDefaultCatalog,
  overrides: ReadonlyArray<SchoolCurriculumOverride>
): CurriculumDiffItem[] {
  return overrides.map((ov) => {
    const la = defaults.learningAreas.find(
      (a) => a.gradeCode === ov.gradeCode && a.code === ov.learningAreaCode
    );
    let defaultValue: string | undefined;
    let schoolValue: string | undefined;
    let summary = `${ov.operation} ${ov.entityType}`;

    if (ov.entityType === 'lesson_allocation') {
      defaultValue = la?.lessonsPerWeek !== null && la?.lessonsPerWeek !== undefined ? `${la.lessonsPerWeek} lessons/wk` : 'Not set';
      schoolValue = typeof ov.payload.lessonsPerWeek === 'number' ? `${ov.payload.lessonsPerWeek} lessons/wk` : undefined;
      summary = `Lesson allocation override for ${ov.gradeCode} ${la?.name ?? ov.learningAreaCode}`;
    } else if (ov.entityType === 'sub_strand') {
      const defSub = la?.strands.flatMap((s) => s.subStrands).find((ss) => ss.key === ov.targetKey);
      defaultValue = defSub ? `${defSub.name} (${defSub.suggestedLessons} lessons)` : 'None (school-added)';
      schoolValue = `${String(ov.payload.name ?? defSub?.name ?? 'Sub-strand')}${
        typeof ov.payload.suggestedLessons === 'number' ? ` (${ov.payload.suggestedLessons} lessons)` : ''
      }`;
      summary = `${ov.operation === 'create' ? 'Added' : ov.operation === 'disable' ? 'Disabled' : 'Modified'} sub-strand in ${ov.gradeCode} ${la?.name ?? ov.learningAreaCode}`;
    } else if (ov.entityType === 'strand') {
      const defStrand = la?.strands.find((s) => s.key === ov.targetKey);
      defaultValue = defStrand?.name ?? 'None (school-added)';
      schoolValue = String(ov.payload.name ?? defStrand?.name ?? 'Strand');
      summary = `${ov.operation === 'create' ? 'Added' : 'Modified'} strand in ${ov.gradeCode} ${la?.name ?? ov.learningAreaCode}`;
    } else if (ov.entityType === 'learning_area') {
      defaultValue = la?.name ?? 'None (school-added)';
      schoolValue = String(ov.payload.name ?? la?.name ?? ov.learningAreaCode);
      summary = `${ov.operation === 'create' ? 'Added' : ov.operation === 'disable' ? 'Disabled' : 'Modified'} learning area in ${ov.gradeCode}`;
    }

    return {
      targetKey: ov.targetKey,
      entityType: ov.entityType,
      gradeCode: ov.gradeCode,
      learningAreaCode: ov.learningAreaCode,
      operation: ov.operation,
      badge: ov.badge,
      approvalStatus: ov.approvalStatus,
      summary,
      defaultValue,
      schoolValue,
      reason: ov.reason,
      modifiedBy: ov.createdByName,
      updatedAt: ov.updatedAt,
    };
  });
}

/**
 * Computes Curriculum Coverage STRICTLY from actual completed teaching records.
 * Generated schemes of work do NOT count as taught lessons.
 */
export function computeCurriculumCoverage(
  effective: EffectiveCurriculumView,
  teachingRecords: ReadonlyArray<CurriculumTeachingRecord>
): CoverageSummary {
  const taughtKeys = new Set(teachingRecords.map((r) => r.subStrandKey));
  const gradeTotals = new Map<string, { label: string; total: number; taught: number }>();
  const byLearningArea: CoverageSummary['byLearningArea'] = [];

  let totalSubStrands = 0;
  let taughtSubStrands = 0;

  for (const la of effective.learningAreas) {
    if (!la.enabled) continue;
    let laTotal = 0;
    let laTaught = 0;
    const strandStats: Array<{ strandName: string; total: number; taught: number; percent: number }> = [];

    for (const st of la.strands) {
      if (st.badge === 'deprecated') continue;
      let stTotal = 0;
      let stTaught = 0;
      for (const ss of st.subStrands) {
        if (ss.disabled) continue;
        stTotal += 1;
        if (taughtKeys.has(ss.key)) stTaught += 1;
      }
      if (stTotal > 0) {
        strandStats.push({
          strandName: st.name,
          total: stTotal,
          taught: stTaught,
          percent: Math.round((stTaught / stTotal) * 100),
        });
      }
      laTotal += stTotal;
      laTaught += stTaught;
    }

    if (laTotal > 0) {
      byLearningArea.push({
        key: la.key,
        gradeCode: la.gradeCode,
        gradeLabel: la.gradeLabel,
        learningArea: la.name,
        total: laTotal,
        taught: laTaught,
        percent: Math.round((laTaught / laTotal) * 100),
        strands: strandStats,
      });
    }

    const gEntry = gradeTotals.get(la.gradeCode) ?? { label: la.gradeLabel, total: 0, taught: 0 };
    gEntry.total += laTotal;
    gEntry.taught += laTaught;
    gradeTotals.set(la.gradeCode, gEntry);

    totalSubStrands += laTotal;
    taughtSubStrands += laTaught;
  }

  const teacherMap = new Map<string, { teacherName: string; lessonsLogged: number; subs: Set<string> }>();
  for (const rec of teachingRecords) {
    const t = teacherMap.get(rec.teacherId) ?? {
      teacherName: rec.teacherName || 'Teacher',
      lessonsLogged: 0,
      subs: new Set<string>(),
    };
    t.lessonsLogged += 1;
    t.subs.add(rec.subStrandKey);
    teacherMap.set(rec.teacherId, t);
  }

  return {
    totalSubStrands,
    taughtSubStrands,
    coveragePercent: totalSubStrands > 0 ? Math.round((taughtSubStrands / totalSubStrands) * 100) : 0,
    byGrade: Array.from(gradeTotals.entries()).map(([gradeCode, v]) => ({
      gradeCode,
      gradeLabel: v.label,
      total: v.total,
      taught: v.taught,
      percent: v.total > 0 ? Math.round((v.taught / v.total) * 100) : 0,
    })),
    byLearningArea,
    byTeacher: Array.from(teacherMap.entries()).map(([teacherId, v]) => ({
      teacherId,
      teacherName: v.teacherName,
      lessonsLogged: v.lessonsLogged,
      subStrandsCovered: v.subs.size,
    })),
  };
}

/**
 * Adapts an EffectiveLearningArea directly into CurriculumDesignDoc so existing
 * generateKicdSchemeRows() works immediately with ZERO CSV import required.
 */
export function toCurriculumDesignDoc(area: EffectiveLearningArea): CurriculumDesignDoc {
  const numMatch = area.gradeCode.match(/\d+/);
  const gradeNum = numMatch ? Number(numMatch[0]) : 0;
  const subStrands: CurriculumSubStrand[] = [];

  for (const st of area.strands) {
    if (st.badge === 'deprecated') continue;
    for (const ss of st.subStrands) {
      if (ss.disabled) continue;
      subStrands.push({
        id: ss.key,
        strand: st.name,
        subStrand: ss.name,
        suggestedLessons: ss.suggestedLessons,
        outcomes: ss.outcomes.map((o) => o.description),
        keyInquiryQuestions: ss.keyInquiryQuestions,
        learningExperiences: ss.experiences.map((e) => e.description),
        learningResources: ss.learningResources,
        assessmentMethods: ss.assessmentMethods,
        coreCompetencies: ss.coreCompetencies,
        values: ss.values,
        pcis: ss.pcis,
      });
    }
  }

  return {
    grade: gradeNum,
    gradeLabel: area.gradeLabel,
    learningArea: area.name,
    subjectCode: area.code,
    source: 'paste',
    status: 'approved',
    updatedAt: area.effectiveDate,
    subStrands,
  };
}

/**
 * Neutralize spreadsheet formula injection on CSV export (=, +, -, @, \t, \r).
 */
export function neutralizeCsvCell(value: unknown): string {
  const raw = String(value ?? '');
  const trimmedStart = raw.replace(/\r?\n/g, ' ');
  const safe = /^[=+\-@\t\r]/.test(trimmedStart) ? `'${trimmedStart}` : trimmedStart;
  return `"${safe.replace(/"/g, '""')}"`;
}
