import {
  buildTermWeeks,
  computeEndDateFromDays,
  diffDaysInclusive,
  parseIsoDateUtc,
  toIsoDateUtc,
} from './calendarHelpers';
import { getSubjectsForGrade, parseGradeNumber } from './cbc';
import { parseDateMs } from './learnHelpers';
import { formatGradeLabel, gradesMatch } from './teachHelpers';
import {
  formatApprovedDateDmy,
  formatMilestoneDateRange,
  type SchemeTemplateDocument,
  type SchemeTemplateRowEntry,
} from './schemeTemplatePdf';
import type { DocRecord } from '../types/app';

export interface SchemeRow {
  w: number;
  l: number;
  strand: string;
  sub: string;
  outcome: string;
  ex: string;
  kiq?: string;
  resources?: string;
  assess?: string;
  reflection?: string;
  lessonSpan?: 1 | 2;
  rowKind?: 'lesson' | 'double' | 'assessment' | 'revision' | 'buffer';
}

export interface SchemeSpecialItem {
  id: string;
  label: string;
  from: string;
  to: string;
  days: number;
  w: number;
  kind?: 'half-term' | 'holiday' | 'exam';
}

export interface SchemeBook {
  title: string;
  author?: string;
  publisher?: string;
}

export interface SchemeLibRef {
  path: string;
  title: string;
  kind?: string;
  url?: string;
  grade?: string;
  subj?: string;
}

export interface LessonPlanData {
  date?: string;
  time?: string;
  duration?: string;
  roll?: string;
  rollBoys?: string;
  rollGirls?: string;
  resources?: string;
  organisation?: string;
  competencies?: string;
  values?: string;
  pcis?: string;
  diffSupport?: string;
  diffCore?: string;
  diffEnrichment?: string;
  diff?: {
    support?: string;
    core?: string;
    enrichment?: string;
  };
  intro?: string;
  dev?: string;
  steps?: Array<{
    id: string;
    title: string;
    minutes: number;
    teacherActivity: string;
    learnerActivity: string;
  }>;
  conc?: string;
  extendedActivity?: string;
  assess?: string;
  assessmentTool?: string;
  refl?: string;
  updated?: number;
}

export const CBC_CORE_COMPETENCIES = [
  'Communication & collaboration',
  'Critical thinking & problem solving',
  'Creativity & imagination',
  'Citizenship',
  'Digital literacy',
  'Learning to learn',
  'Self-efficacy',
] as const;

export const CBC_VALUES = [
  'Love',
  'Responsibility',
  'Respect',
  'Unity',
  'Peace',
  'Patriotism',
  'Social justice',
  'Integrity',
] as const;

export const CBC_PCIS = [
  'Environmental conservation',
  'Health & hygiene',
  'Safety & security',
  'Financial literacy',
  'Life skills',
  'Social cohesion',
] as const;

export type SchemeStatus = 'draft' | 'approved';

export interface SchemeBody {
  owner: string;
  ownerName: string;
  grade: string;
  subj: string;
  subjName: string;
  term: string;
  year: string;
  weeks: number;
  lpw: number;
  rev: number;
  half: number;
  books: Array<string | SchemeBook>;
  noBook?: boolean;
  libRefs: Array<string | SchemeLibRef>;
  rows: SchemeRow[];
  special: SchemeSpecialItem[];
  plans: Record<string, LessonPlanData>;
  status: SchemeStatus;
  dosApprovedBy?: string | null;
  dosApprovedName?: string | null;
  dosApprovedAt?: number | null;
  rowCount?: number;
  planCount?: number;
  created: number;
  updated: number;
}

export interface SchemeSummary {
  path: string;
  updated_at?: string | null;
  owner: string;
  ownerName: string;
  grade: string;
  subj: string;
  subjName: string;
  term: string;
  year: string;
  weeks: number;
  lpw: number;
  rev: number;
  half: number;
  status: SchemeStatus;
  dosApprovedName: string | null;
  rowCount: number | null;
  planCount: number | null;
  books: Array<string | SchemeBook>;
  noBook: boolean;
  libRefs: Array<string | SchemeLibRef>;
  special: SchemeSpecialItem[];
  created: number;
  updated: number;
}

export interface TermHolidayInput {
  n?: string;
  from?: string;
  to?: string;
  days?: number;
  kind?: 'holiday' | 'exam';
}

export interface TermCalendarInput {
  open?: string;
  close?: string;
  hs?: { from?: string; to?: string; days?: number };
  hol?: TermHolidayInput[];
}

export interface GenerateSchemeParams {
  owner: string;
  ownerName: string;
  grade: string;
  subj: string;
  subjName?: string;
  term: string;
  year: string;
  lpw?: number;
  weeksFallback?: number;
  revFallback?: number;
  books?: Array<string | SchemeBook>;
  noBook?: boolean;
  libRefs?: Array<string | SchemeLibRef>;
  termCalendar?: TermCalendarInput | null;
  examDocs?: ReadonlyArray<DocRecord<Record<string, unknown>>>;
}

export interface SchemeQualityResult {
  level: 'good' | 'warn' | 'issue';
  scorePct: number;
  headline: string;
  issues: string[];
  passed: string[];
}

interface TopicTemplate {
  strand: string;
  sub: string;
  outcome: string;
  ex: string;
}

const SUBJECT_NAMES: Record<string, string> = {
  IND: 'Indigenous Language Activities',
  KIS: 'Kiswahili',
  ENG: 'English',
  MAT: 'Mathematics',
  CRE: 'Christian Religious Education',
  IRE: 'Islamic Religious Education',
  HRE: 'Hindu Religious Education',
  ENV: 'Environmental Activities',
  CRA: 'Creative Activities',
  AGR: 'Agriculture & Nutrition',
  SST: 'Social Studies',
  CAR: 'Creative Arts',
  SCT: 'Science & Technology',
  INT: 'Integrated Science',
  PRE: 'Pre-Technical Studies',
  CAS: 'Creative Arts & Sports',
  BUS: 'Business Studies',
  HEC: 'Home Science',
  CMP: 'Computer Science',
  SOC: 'Social Studies',
};

const SUBJECT_DEFAULT_LPW: Record<string, number> = {
  MAT: 5,
  ENG: 5,
  KIS: 4,
  IND: 2,
  ENV: 4,
  CRA: 5,
  CRE: 3,
  IRE: 3,
  HRE: 3,
  AGR: 4,
  SST: 3,
  CAR: 5,
  SCT: 4,
  INT: 5,
  PRE: 4,
  CAS: 5,
};

const SUBJECT_TOPICS: Record<string, Record<string, TopicTemplate[]>> = {
  MAT: {
    'Term 1': [
      {
        strand: 'Numbers',
        sub: 'Whole numbers & place value',
        outcome: 'Identify place value and total value of digits in whole numbers.',
        ex: 'Use place value abacus and number cards to group tens, hundreds, and thousands.',
      },
      {
        strand: 'Numbers',
        sub: 'Reading and writing numbers',
        outcome: 'Read and write whole numbers in symbols and words accurately.',
        ex: 'Match number charts in words and figures during pair work drills.',
      },
      {
        strand: 'Numbers',
        sub: 'Ordering & rounding off',
        outcome: 'Compare, order, and round off numbers to the nearest ten or hundred.',
        ex: 'Plot numbers on an open number line and round to nearest 10/100.',
      },
      {
        strand: 'Operations',
        sub: 'Addition without & with regrouping',
        outcome: 'Add whole numbers correctly in everyday problem-solving contexts.',
        ex: 'Solve shopping and classroom sum tasks using place value columns.',
      },
      {
        strand: 'Operations',
        sub: 'Subtraction & word problems',
        outcome: 'Subtract multi-digit numbers and verify answers by estimation.',
        ex: 'Check subtraction answers with inverse addition in guided exercises.',
      },
    ],
    'Term 2': [
      {
        strand: 'Operations',
        sub: 'Multiplication strategies',
        outcome: 'Multiply numbers using place value tables and solve real-life tasks.',
        ex: 'Model multiplication arrays with counters and solve structured word problems.',
      },
      {
        strand: 'Operations',
        sub: 'Division with remainders',
        outcome: 'Divide whole numbers accurately and interpret remainders in context.',
        ex: 'Share classroom items equally in groups and record quotient and remainder.',
      },
      {
        strand: 'Fractions & Decimals',
        sub: 'Comparing & equivalent fractions',
        outcome: 'Represent, compare, and order fractions in practical activities.',
        ex: 'Fold paper strips to compare halves, quarters, and equivalent fractions.',
      },
      {
        strand: 'Measurement',
        sub: 'Length, mass & capacity',
        outcome: 'Estimate, measure, and convert standard metric units accurately.',
        ex: 'Measure classroom desks and containers using rulers, balances, and litres.',
      },
      {
        strand: 'Measurement',
        sub: 'Time & money',
        outcome: 'Solve problems involving duration, calendars, and Kenyan currency.',
        ex: 'Role-play shop bills and calculate change using mock Kenyan notes and coins.',
      },
    ],
    'Term 3': [
      {
        strand: 'Measurement',
        sub: 'Perimeter & area',
        outcome: 'Calculate perimeter and area of rectangles and squares.',
        ex: 'Measure garden plots or exercise books and compute perimeter and grid area.',
      },
      {
        strand: 'Geometry',
        sub: 'Lines, angles & 2D shapes',
        outcome: 'Identify and classify lines, angles, and plane figures in the environment.',
        ex: 'Trace right angles, triangles, and quadrilaterals from school objects.',
      },
      {
        strand: 'Geometry',
        sub: '3D objects & symmetry',
        outcome: 'Recognize properties of 3D solids and lines of symmetry.',
        ex: 'Fold paper shapes to test symmetry and inspect cubes, cylinders, and cones.',
      },
      {
        strand: 'Data Handling',
        sub: 'Collecting & tabulating data',
        outcome: 'Collect, tally, and organize data into simple frequency tables.',
        ex: 'Survey class favourite fruits or birth months and record tally marks.',
      },
      {
        strand: 'Data Handling',
        sub: 'Reading & drawing graphs',
        outcome: 'Represent and interpret data using pictographs and bar graphs.',
        ex: 'Draw a bar graph from class survey tallies and answer comparison questions.',
      },
    ],
  },
  ENG: {
    'Term 1': [
      {
        strand: 'Listening & Speaking',
        sub: 'Polite greetings & pronunciation',
        outcome: 'Respond appropriately in conversations using clear articulation.',
        ex: 'Practice role-play dialogues using courteous expressions in pairs.',
      },
      {
        strand: 'Reading',
        sub: 'Comprehension & vocabulary',
        outcome: 'Read short passages fluently and infer meanings of new words.',
        ex: 'Read themed passage aloud and use context clues to define target words.',
      },
      {
        strand: 'Grammar',
        sub: 'Nouns, pronouns & articles',
        outcome: 'Use singular, plural nouns, and articles correctly in sentences.',
        ex: 'Complete sentence-building cards and sort countable and uncountable nouns.',
      },
      {
        strand: 'Writing',
        sub: 'Guided sentences & punctuation',
        outcome: 'Write clear sentences with capital letters, full stops, and commas.',
        ex: 'Edit short sample sentences and compose 5 correctly punctuated sentences.',
      },
    ],
    'Term 2': [
      {
        strand: 'Listening & Speaking',
        sub: 'Oral narratives & dialogues',
        outcome: 'Listen attentively to stories and retell main events sequentially.',
        ex: 'Listen to a short story and sequence beginning, middle, and ending orally.',
      },
      {
        strand: 'Reading',
        sub: 'Extensive & silent reading',
        outcome: 'Summarize key ideas from age-appropriate storybooks and texts.',
        ex: 'Silent reading session followed by a short reader response log entry.',
      },
      {
        strand: 'Grammar',
        sub: 'Verbs & tenses',
        outcome: 'Construct sentences using present, past, and future tenses accurately.',
        ex: 'Convert diary sentences across yesterday, today, and tomorrow timelines.',
      },
      {
        strand: 'Writing',
        sub: 'Paragraph writing',
        outcome: 'Compose coherent descriptive paragraphs on familiar themes.',
        ex: 'Draft a topic sentence and three supporting sentences with peer feedback.',
      },
    ],
    'Term 3': [
      {
        strand: 'Listening & Speaking',
        sub: 'Debate & public speaking',
        outcome: 'Express personal opinions respectfully with supporting reasons.',
        ex: 'Hold mini class debates on school hygiene and environmental care.',
      },
      {
        strand: 'Reading',
        sub: 'Informational texts',
        outcome: 'Locate specific facts from notices, timetables, and charts.',
        ex: 'Scan a sample school timetable and extract times and room details.',
      },
      {
        strand: 'Grammar',
        sub: 'Adjectives, adverbs & conjunctions',
        outcome: 'Join and enrich sentences using appropriate modifiers and connectors.',
        ex: 'Combine short sentences using because, although, and, and but.',
      },
      {
        strand: 'Writing',
        sub: 'Functional & creative writing',
        outcome: 'Write simple letters, diary entries, and short imaginative stories.',
        ex: 'Write a friendly letter or one-page story with clear introduction and ending.',
      },
    ],
  },
  KIS: {
    'Term 1': [
      {
        strand: 'Kusikiliza na Kuzungumza',
        sub: 'Maamkizi na adabu',
        outcome: 'Kutumia maamkizi yanayofaa katika miktadha mbalimbali ya kijamii.',
        ex: 'Kuigiza mazungumzo ya asubuhi, mchana na jioni darasani.',
      },
      {
        strand: 'Kusoma',
        sub: 'Ufahamu wa vifungu',
        outcome: 'Kusoma kifungu kwa ufasaha na kujibu maswali ya ufahamu.',
        ex: 'Kusoma kifungu kwa zamu na kujadili msamiati mpya.',
      },
      {
        strand: 'Sarufi',
        sub: 'Ngeli na nomino',
        outcome: 'Kutambua na kutumia nomino katika ngeli zake kwa usahihi.',
        ex: 'Kuoanisha nomino za ngeli ya A-WA na KI-VI katika sentensi.',
      },
      {
        strand: 'Kuandika',
        sub: 'Uandishi wa sentensi',
        outcome: 'Kuandika sentensi sahihi kwa kuzingatia alama za uakifishaji.',
        ex: 'Kuandika sentensi tano kwa hati nadhifu na nukta sahihi.',
      },
    ],
    'Term 2': [
      {
        strand: 'Kusikiliza na Kuzungumza',
        sub: 'Masimulizi na vitendawili',
        outcome: 'Kusimulia hadithi fupi na kutega vitendawili kwa ufasaha.',
        ex: 'Kushiriki katika mchezo wa kutega na kutegua vitendawili.',
      },
      {
        strand: 'Kusoma',
        sub: 'Kusoma kwa mapana',
        outcome: 'Kueleza maadili na mafunzo kutokana na hadithi alizosoma.',
        ex: 'Kuandika muhtasari mfupi wa kitabu cha hadithi alichosoma.',
      },
      {
        strand: 'Sarufi',
        sub: 'Nyakati za vitenzi',
        outcome: 'Kubadilisha sentensi katika wakati uliopita, uliopo na ujao.',
        ex: 'Kubadilisha vitenzi kwa kutumia viambishi -li-, -na-, na -ta-.',
      },
      {
        strand: 'Kuandika',
        sub: 'Insha ya masimulizi',
        outcome: 'Kuandika aya zinazofuatana kimantiki kuhusu mada teule.',
        ex: 'Kuandika insha fupi yenye utangulizi, kiini na hitimisho.',
      },
    ],
    'Term 3': [
      {
        strand: 'Kusikiliza na Kuzungumza',
        sub: 'Mjadala na maelezo',
        outcome: 'Kujieleza kwa ujasiri na kusikiliza maoni ya wenzake.',
        ex: 'Kufanya mjadala mfupi kuhusu utunzaji wa mazingira shuleni.',
      },
      {
        strand: 'Kusoma',
        sub: 'Matumizi ya kamusi na msamiati',
        outcome: 'Kutafuta maana za maneno mapya na kuyatumia katika sentensi.',
        ex: 'Kutumia kamusi kupanga maneno kialfabeti na kutunga sentensi.',
      },
      {
        strand: 'Sarufi',
        sub: 'Vivumishi, vielezi na viunganishi',
        outcome: 'Kuunganisha sentensi kwa kutumia viunganishi mwafaka.',
        ex: 'Kukamilisha vifungu kwa vivumishi na viunganishi sahihi.',
      },
      {
        strand: 'Kuandika',
        sub: 'Barua na uandishi wa kiubunifu',
        outcome: 'Kuandika barua ya kirafiki na tungo fupi za kiubunifu.',
        ex: 'Kuandika barua ya kirafiki yenye anwani, tarehe na sahihi.',
      },
    ],
  },
  SCT: {
    'Term 1': [
      {
        strand: 'Living Things',
        sub: 'Plants & animals in our locality',
        outcome: 'Observe, classify, and care for plants and animals in the school compound.',
        ex: 'Conduct a school nature walk and record plant/animal characteristics in tables.',
      },
      {
        strand: 'Human Body',
        sub: 'Digestive & breathing systems',
        outcome: 'Describe basic functions and healthy care of body systems.',
        ex: 'Label simple body system diagrams and discuss healthy eating habits.',
      },
      {
        strand: 'Health & Hygiene',
        sub: 'Waterborne & common illnesses',
        outcome: 'Identify preventive hygiene habits and safe water practices.',
        ex: 'Demonstrate proper handwashing and water boiling/filtration steps.',
      },
    ],
    'Term 2': [
      {
        strand: 'Matter & Mixtures',
        sub: 'States of matter',
        outcome: 'Demonstrate properties of solids, liquids, and gases through simple tests.',
        ex: 'Observe ice melting and water pouring into containers of varied shapes.',
      },
      {
        strand: 'Force & Energy',
        sub: 'Light, heat & sound',
        outcome: 'Investigate sources, uses, and safe handling of light and heat energy.',
        ex: 'Test transparent, translucent, and opaque materials using a torch.',
      },
      {
        strand: 'Force & Energy',
        sub: 'Simple machines & friction',
        outcome: 'Explain how levers and slopes make everyday work easier.',
        ex: 'Demonstrate lifting a load using a ruler lever and fulcrum.',
      },
    ],
    'Term 3': [
      {
        strand: 'Environment',
        sub: 'Soil types & conservation',
        outcome: 'Compare sand, clay, and loam soils and practice soil conservation.',
        ex: 'Test water drainage through sand, clay, and loam samples in plastic funnels.',
      },
      {
        strand: 'Environment',
        sub: 'Waste management',
        outcome: 'Sort waste into reusable, recyclable, and compostable materials.',
        ex: 'Sort school compound litter into labelled bins and build a compost pit.',
      },
      {
        strand: 'Digital Literacy',
        sub: 'Using digital devices safely',
        outcome: 'Operate basic digital tools responsibly to search and record science findings.',
        ex: 'Identify input/output parts of a computer or tablet and safe posture.',
      },
    ],
  },
  INT: {
    'Term 1': [
      {
        strand: 'Scientific Investigation',
        sub: 'Laboratory safety & apparatus',
        outcome: 'Identify basic laboratory apparatus and follow safety rules during experiments.',
        ex: 'Inspect beakers, measuring cylinders, and draw hazard warning symbols.',
      },
      {
        strand: 'Mixtures, Elements & Compounds',
        sub: 'Separation of mixtures',
        outcome: 'Separate heterogeneous and homogeneous mixtures using appropriate methods.',
        ex: 'Perform filtration, decantation, and evaporation on sand-salt mixtures.',
      },
      {
        strand: 'Living Things & Environment',
        sub: 'Cell structure & functions',
        outcome: 'Compare plant and animal cells observed under a microscope or diagram.',
        ex: 'Sketch labelled plant and animal cell diagrams and compare organelles.',
      },
    ],
    'Term 2': [
      {
        strand: 'Mixtures, Elements & Compounds',
        sub: 'Acids, bases & indicators',
        outcome: 'Test common household solutions using plant and commercial indicators.',
        ex: 'Prepare hibiscus petal indicator and test lemon juice, soap, and vinegar.',
      },
      {
        strand: 'Human Systems',
        sub: 'Reproduction & excretory systems',
        outcome: 'Describe the structure and healthy care of human physiological systems.',
        ex: 'Discuss skin and kidney functions and healthy adolescent hygiene.',
      },
      {
        strand: 'Force & Energy',
        sub: 'Electrical circuits & safety',
        outcome: 'Construct simple series circuits and observe electrical safety precautions.',
        ex: 'Connect dry cells, bulb, switch, and wires to test conductors and insulators.',
      },
    ],
    'Term 3': [
      {
        strand: 'Force & Energy',
        sub: 'Magnetism & pressure',
        outcome: 'Demonstrate magnetic properties and applications of pressure in daily life.',
        ex: 'Test magnetic attraction/repulsion and map field lines with iron filings.',
      },
      {
        strand: 'Earth & Space',
        sub: 'Weather & climate patterns',
        outcome: 'Measure basic weather elements and explain local climate variations.',
        ex: 'Construct an improvised rain gauge and keep a 5-day weather log.',
      },
      {
        strand: 'Applied Science',
        sub: 'Science project & inquiry',
        outcome: 'Design and present a simple community problem-solving science model.',
        ex: 'Work in teams to prototype and present a water filter or solar heater.',
      },
    ],
  },
  AGR: {
    'Term 1': [
      {
        strand: 'Conservation of Resources',
        sub: 'Soil erosion & water harvesting',
        outcome: 'Demonstrate methods of conserving soil and harvesting rainwater on farms.',
        ex: 'Identify splash/sheet erosion signs around school and build simple bunds.',
      },
      {
        strand: 'Food Production',
        sub: 'Nursery bed preparation',
        outcome: 'Establish and manage a vegetable nursery bed using local materials.',
        ex: 'Measure, dig, and sow sukuma wiki or spinach seeds in a raised nursery bed.',
      },
      {
        strand: 'Food Production',
        sub: 'Crop care & management',
        outcome: 'Practice weeding, mulching, and safe pest control in school gardens.',
        ex: 'Apply dry grass mulch around seedlings and monitor soil moisture.',
      },
    ],
    'Term 2': [
      {
        strand: 'Animal Production',
        sub: 'Small domestic animals',
        outcome: 'Describe housing, feeding, and hygiene practices for poultry or rabbits.',
        ex: 'Observe local poultry house features and design a clean feeder layout.',
      },
      {
        strand: 'Food & Nutrition',
        sub: 'Balanced diet & food groups',
        outcome: 'Plan a balanced meal using locally available nutritious foods.',
        ex: 'Group local foods into carbohydrates, proteins, and vitamins on meal charts.',
      },
      {
        strand: 'Hygiene Practices',
        sub: 'Kitchen & food safety',
        outcome: 'Observe personal and kitchen hygiene when handling and storing food.',
        ex: 'Demonstrate safe washing of fruits and clean food storage containers.',
      },
    ],
    'Term 3': [
      {
        strand: 'Food Preparation',
        sub: 'Simple cooking methods',
        outcome: 'Prepare nutritious meals using boiling, steaming, or roasting safely.',
        ex: 'Compare nutrient retention across boiling and steaming local vegetables.',
      },
      {
        strand: 'Clothing & Textiles',
        sub: 'Stitches & garment care',
        outcome: 'Make basic hand stitches and mend simple tears in garments.',
        ex: 'Practice running and hemming stitches on scrap fabric samples.',
      },
      {
        strand: 'Agribusiness',
        sub: 'Harvesting & value addition',
        outcome: 'Record farm produce yields and explore simple preservation methods.',
        ex: 'Weigh harvested produce and calculate simple school garden income/value.',
      },
    ],
  },
  SST: {
    'Term 1': [
      {
        strand: 'Our Environment',
        sub: 'Our School and Community',
        outcome: 'Describe the school and community and explain roles of people in the community.',
        ex: 'Using maps, pictures or sources, learners are guided to describe the school and community.',
      },
      {
        strand: 'Natural & Built Environments',
        sub: 'Maps & compass directions',
        outcome: 'Locate physical features and counties in Kenya using cardinal compass points.',
        ex: 'Use an atlas and compass rose to describe county directions relative to Nairobi.',
      },
      {
        strand: 'Natural & Built Environments',
        sub: 'Drainage & relief features',
        outcome: 'Identify major rivers, lakes, mountains, and valleys and their benefits.',
        ex: 'Trace major Kenyan rivers and highlands on a physical outline map.',
      },
      {
        strand: 'People & Population',
        sub: 'Language groups & settlement',
        outcome: 'Appreciate cultural diversity and interdependence among Kenyan communities.',
        ex: 'Map major language groups and discuss shared economic and cultural ties.',
      },
    ],
    'Term 2': [
      {
        strand: 'Social Organization',
        sub: 'School & community leadership',
        outcome: 'Describe roles of family, school, and county leaders in promoting harmony.',
        ex: 'Draw an organization chart of school leadership and discuss each role.',
      },
      {
        strand: 'Resources & Economic Activities',
        sub: 'Farming, trade & tourism',
        outcome: 'Explain how sustainable economic activities support community livelihoods.',
        ex: 'List key cash crops, tourist sites, and local markets in the county.',
      },
      {
        strand: 'Resources & Economic Activities',
        sub: 'Transport & communication',
        outcome: 'Compare traditional and modern means of transport and communication.',
        ex: 'Classify road, rail, water, and digital tools in group posters.',
      },
    ],
    'Term 3': [
      {
        strand: 'Citizenship & Governance',
        sub: 'National symbols & unity',
        outcome: 'Demonstrate respect for the national flag, anthem, and civic values.',
        ex: 'Explain colours of the Kenyan flag and recite the national anthem verses.',
      },
      {
        strand: 'Citizenship & Governance',
        sub: 'Child rights & responsibilities',
        outcome: 'Identify rights of children and corresponding responsibilities at school and home.',
        ex: 'Match children’s rights with everyday responsibilities in a class charter.',
      },
      {
        strand: 'Democracy & Leadership',
        sub: 'Structure of county & national government',
        outcome: 'Outline key functions of county and national governance institutions.',
        ex: 'Compare executive, legislative, and judicial arms using simple diagrams.',
      },
    ],
  },
  CRE: {
    'Term 1': [
      {
        strand: 'Creation',
        sub: 'God as Creator & stewardship',
        outcome: 'Demonstrate responsibility in caring for God’s creation and personal talents.',
        ex: 'Read Genesis creation account and list ways to care for plants and peers.',
      },
      {
        strand: 'The Holy Bible',
        sub: 'Divisions & use of the Bible',
        outcome: 'Identify Old and New Testament books and apply moral teachings daily.',
        ex: 'Locate cited Bible verses in groups and summarize key moral lessons.',
      },
      {
        strand: 'Early Life of Jesus',
        sub: 'Birth & childhood of Jesus',
        outcome: 'Narrate key events of Jesus’ birth and model obedience and humility.',
        ex: 'Role-play the obedience of young Jesus and share examples at home.',
      },
    ],
    'Term 2': [
      {
        strand: 'Life & Ministry of Jesus',
        sub: 'Parables & miracles',
        outcome: 'Explain lessons of compassion, faith, and forgiveness from Jesus’ teachings.',
        ex: 'Discuss the Parable of the Good Samaritan and acts of kindness at school.',
      },
      {
        strand: 'Christian Values',
        sub: 'Honesty, sharing & respect',
        outcome: 'Practice honesty, kindness, and teamwork in school and community life.',
        ex: 'Analyze real-life dilemmas in pairs and propose honest responses.',
      },
      {
        strand: 'The Church',
        sub: 'Prayer & worship',
        outcome: 'Participate reverently in prayer and explain its importance to believers.',
        ex: 'Compose a short thanksgiving prayer and discuss forms of worship.',
      },
    ],
    'Term 3': [
      {
        strand: 'Christian Living',
        sub: 'Friendship & conflict resolution',
        outcome: 'Resolve disagreements peacefully using Christian principles.',
        ex: 'Role-play peaceful apology and forgiveness scenarios in class.',
      },
      {
        strand: 'Christian Living',
        sub: 'Care for the needy',
        outcome: 'Plan simple acts of service to support vulnerable members of society.',
        ex: 'Organize a class sharing or clean-up initiative for elderly neighbours.',
      },
      {
        strand: 'Digital & Social Responsibility',
        sub: 'Making wise choices',
        outcome: 'Apply Christian values when using media and interacting with peers.',
        ex: 'Draft guidelines for respectful communication offline and online.',
      },
    ],
  },
  ENV: {
    'Term 1': [
      {
        strand: 'Social Environment',
        sub: 'Home & school cleanliness',
        outcome: 'Keep classroom and home surroundings clean and safe.',
        ex: 'Sweep, dust, and organize classroom corners using a class duty chart.',
      },
      {
        strand: 'Natural Environment',
        sub: 'Weather & sky observations',
        outcome: 'Describe sunny, rainy, windy, and cloudy weather and suitable clothing.',
        ex: 'Observe daily sky conditions and paste weather symbols on a weekly chart.',
      },
    ],
    'Term 2': [
      {
        strand: 'Natural Environment',
        sub: 'Plants & animals around us',
        outcome: 'Name common plants and animals and explain how to care for them.',
        ex: 'Draw two local plants and domestic animals and water potted seedlings.',
      },
      {
        strand: 'Resources in the Environment',
        sub: 'Safe use of water & soil',
        outcome: 'Practice ways of keeping water sources clean and avoiding waste.',
        ex: 'Demonstrate closing taps tightly and storing drinking water in clean covered jugs.',
      },
    ],
    'Term 3': [
      {
        strand: 'Care for the Environment',
        sub: 'Safety at home and school',
        outcome: 'Identify common hazards and practice safe behaviour on roads and playgrounds.',
        ex: 'Practice safe road crossing drills and spot sharp objects to clear.',
      },
      {
        strand: 'Care for the Environment',
        sub: 'Tree planting & energy saving',
        outcome: 'Participate in simple environmental conservation activities.',
        ex: 'Plant a tree seedling in the school compound and turn off unused lights.',
      },
    ],
  },
  CRA: {
    'Term 1': [
      {
        strand: 'Picture Making & Craft',
        sub: 'Drawing, colouring & collage',
        outcome: 'Create expressive drawings and collages using locally available materials.',
        ex: 'Make textured collage pictures using dry leaves, seeds, and coloured paper.',
      },
      {
        strand: 'Music & Rhythm',
        sub: 'Singing games & beat',
        outcome: 'Perform Kenyan singing games while maintaining steady rhythm and posture.',
        ex: 'Clap rhythmic patterns and perform traditional children’s singing games.',
      },
    ],
    'Term 2': [
      {
        strand: 'Movement & Physical Activities',
        sub: 'Locomotor & balance skills',
        outcome: 'Execute safe running, hopping, and balancing sequences cooperatively.',
        ex: 'Practice warm-up stretches, hopping relays, and static balance poses.',
      },
      {
        strand: 'Modelling & Weaving',
        sub: 'Clay modelling & paper craft',
        outcome: 'Shape simple clay forms and weave basic patterns cleanly.',
        ex: 'Coil and pinch clay pots and weave two-colour paper mats.',
      },
    ],
    'Term 3': [
      {
        strand: 'Performance & Expression',
        sub: 'Folk songs & percussion',
        outcome: 'Accompany simple melodies using improvised shakers or drums.',
        ex: 'Craft bottle-top shakers and accompany class songs in tempo.',
      },
      {
        strand: 'Games & Safety',
        sub: 'Team play & water/field safety',
        outcome: 'Follow simple rules and fair play values in group games.',
        ex: 'Play modified dodge/ball games and review field boundary safety.',
      },
    ],
  },
  CAR: {
    'Term 1': [
      {
        strand: 'Visual Arts',
        sub: 'Drawing, shading & colour mixing',
        outcome: 'Apply tonal variation and primary/secondary colour mixing in compositions.',
        ex: 'Shade still-life drawings using hatching and blend primary paint colours.',
      },
      {
        strand: 'Performing Arts',
        sub: 'Kenyan folk songs & notation',
        outcome: 'Perform folk songs with appropriate expression and basic rhythmic notation.',
        ex: 'Clap French rhythm names and rehearse a regional folk song in groups.',
      },
    ],
    'Term 2': [
      {
        strand: 'Athletics & Track',
        sub: 'Sprints, relays & jumps',
        outcome: 'Demonstrate correct sprint starts, baton exchange, and landing techniques.',
        ex: 'Practice crouch starts and visual/non-visual baton passes on the field.',
      },
      {
        strand: 'Crafts & Design',
        sub: 'Weaving, leatherwork & beadwork',
        outcome: 'Design functional craft items using recyclable and indigenous materials.',
        ex: 'Weave a coaster or bracelet pattern using sisal or recycled yarn.',
      },
    ],
    'Term 3': [
      {
        strand: 'Ball Games',
        sub: 'Passing, dribbling & teamwork',
        outcome: 'Apply passing and spatial awareness skills in modified team games.',
        ex: 'Run chest-pass and dribbling drills before mini netball/football games.',
      },
      {
        strand: 'Exhibition & Performance',
        sub: 'Portfolio & group showcase',
        outcome: 'Present completed artwork and musical pieces for peer appreciation.',
        ex: 'Mount finished artworks for a class gallery walk and critique respectfully.',
      },
    ],
  },
};

export function getSubjectDisplayName(subj: string): string {
  const key = subj.trim().toUpperCase();
  return SUBJECT_NAMES[key] ?? subj.trim();
}

export function getDefaultLessonsPerWeek(subj: string): number {
  const key = subj.trim().toUpperCase();
  return SUBJECT_DEFAULT_LPW[key] ?? 4;
}

export function getReferenceBookChoices(grade: string, subj: string): string[] {
  const subjName = getSubjectDisplayName(subj);
  const gradeLabel = formatGradeLabel(grade);
  const key = subj.trim().toUpperCase();

  if (key === 'MAT') {
    return [
      `KLB Visionary Mathematics ${gradeLabel} Learner's Book`,
      `Oxford Everyday Mathematics ${gradeLabel} Workbook`,
      `Longhorn Mathematical Activities ${gradeLabel}`,
      `KICD ${gradeLabel} Mathematics Curriculum Design`,
    ];
  }
  if (key === 'ENG') {
    return [
      `KLB Early Grade / Primary English ${gradeLabel} Learner's Book`,
      `Moran Skills in English ${gradeLabel}`,
      `Oxford New Progressive Primary English ${gradeLabel}`,
      `KICD ${gradeLabel} English Curriculum Design`,
    ];
  }
  if (key === 'KIS') {
    return [
      `KLB Kiswahili Dadisi ${gradeLabel} Kitabu cha Mwanafunzi`,
      `Longhorn Mazoezi ya Kiswahili ${gradeLabel}`,
      `Oxford Kiswahili Mufti ${gradeLabel}`,
      `KICD ${gradeLabel} Kiswahili Curriculum Design`,
    ];
  }

  return [
    `KLB Visionary ${subjName} ${gradeLabel} Learner's Book`,
    `Spotlight ${subjName} ${gradeLabel} Practice Book`,
    `Oxford ${subjName} ${gradeLabel} Learner's Book`,
    `KICD ${gradeLabel} ${subjName} Curriculum Design`,
  ];
}

export function getDefaultReferenceBooks(grade: string, subj: string): string[] {
  return getReferenceBookChoices(grade, subj).slice(0, 3);
}

export function getSubjectOptionsForScheme(
  grade: string,
  assignedSubjects: ReadonlyArray<string>,
  markDocs: ReadonlyArray<DocRecord<Record<string, unknown>>>,
  restrictToAssigned = false
): string[] {
  const set = new Set<string>();
  assignedSubjects.forEach((s) => {
    const t = s.trim();
    if (t) set.add(t);
  });

  if (restrictToAssigned) {
    return Array.from(set);
  }

  getSubjectsForGrade(grade, markDocs).forEach((s) => {
    const t = s.trim();
    if (t) set.add(t);
  });

  const num = parseGradeNumber(grade);
  if (set.size === 0 && num !== null && num >= 7) {
    ['ENG', 'KIS', 'MAT', 'INT', 'AGR', 'SST', 'CRE', 'CAS', 'PRE'].forEach((s) =>
      set.add(s)
    );
  }
  return Array.from(set);
}

function resolveWeekNumberForRange(
  fromIso: string,
  toIso: string,
  termWeeks: ReadonlyArray<{ week: number; start: string; end: string }>,
  openMs: number | null,
  fallbackWeeks: number
): number {
  if (termWeeks.length > 0 && fromIso) {
    const safeTo = toIso || fromIso;
    const match = termWeeks.find((wk) => fromIso <= wk.end && safeTo >= wk.start);
    if (match) return match.week;
  }
  const dateMs = parseIsoDateUtc(fromIso) ?? parseDateMs(fromIso);
  if (dateMs === null || openMs === null) {
    return Math.max(1, Math.min(fallbackWeeks, Math.ceil(fallbackWeeks / 2)));
  }
  const diffWeeks = Math.floor((dateMs - openMs) / (7 * 86_400_000)) + 1;
  return Math.max(1, Math.min(fallbackWeeks, diffWeeks));
}

function isExamHolidayName(name: string): boolean {
  return /\b(exam|exams|assessment|cat|mid[- ]?term|end[- ]?term|end of term)\b/i.test(name);
}

export function normalizeTermCalendarInfo(params: GenerateSchemeParams): {
  weeks: number;
  half: number;
  rev: number;
  special: SchemeSpecialItem[];
} {
  const cal = params.termCalendar ?? {};
  const openIso = typeof cal.open === 'string' ? cal.open.trim() : '';
  const closeIso = typeof cal.close === 'string' ? cal.close.trim() : '';
  const openMs = parseIsoDateUtc(openIso);
  const closeMs = parseIsoDateUtc(closeIso);

  const termWeeks =
    openIso && closeIso ? buildTermWeeks(openIso, closeIso, []) : [];

  let weeks =
    params.weeksFallback && params.weeksFallback >= 4 ? params.weeksFallback : 12;
  if (termWeeks.length > 0) {
    weeks = Math.max(4, Math.min(20, termWeeks.length));
  } else if (openMs !== null && closeMs !== null && closeMs >= openMs) {
    const spanDays = Math.round((closeMs - openMs) / 86_400_000) + 1;
    weeks = Math.max(4, Math.min(20, Math.ceil(spanDays / 7)));
  }

  const special: SchemeSpecialItem[] = [];
  let half = 0;

  if (cal.hs?.from) {
    const hsMs = parseIsoDateUtc(cal.hs.from) ?? parseDateMs(cal.hs.from);
    if (hsMs !== null) {
      const fromStr = cal.hs.from.slice(0, 10);
      const hsDays =
        typeof cal.hs.days === 'number' && cal.hs.days >= 1
          ? Math.round(cal.hs.days)
          : cal.hs.to
          ? diffDaysInclusive(fromStr, cal.hs.to.slice(0, 10))
          : 4;
      const toStr =
        cal.hs.to && cal.hs.to.trim()
          ? cal.hs.to.slice(0, 10)
          : computeEndDateFromDays(fromStr, hsDays) || fromStr;
      const w = resolveWeekNumberForRange(fromStr, toStr, termWeeks, openMs, weeks);
      half = w;
      special.push({
        id: 'half-term',
        label: 'Half-term break',
        from: fromStr,
        to: toStr,
        days: diffDaysInclusive(fromStr, toStr),
        w,
        kind: 'half-term',
      });
    }
  }

  const examWeeks = new Set<number>();

  if (Array.isArray(cal.hol)) {
    cal.hol.forEach((h, idx) => {
      if (!h?.n || !h?.from) return;
      const hMs = parseIsoDateUtc(h.from) ?? parseDateMs(h.from);
      if (hMs === null) return;
      const fromStr = h.from.slice(0, 10);
      const itemDays =
        typeof h.days === 'number' && h.days >= 1
          ? Math.round(h.days)
          : h.to
          ? diffDaysInclusive(fromStr, h.to.slice(0, 10))
          : 1;
      const toStr =
        h.to && h.to.trim()
          ? h.to.slice(0, 10)
          : computeEndDateFromDays(fromStr, itemDays) || fromStr;
      const w = resolveWeekNumberForRange(fromStr, toStr, termWeeks, openMs, weeks);
      const kind: 'exam' | 'holiday' =
        h.kind === 'exam' || isExamHolidayName(h.n) ? 'exam' : 'holiday';
      if (kind === 'exam') {
        examWeeks.add(w);
      }
      special.push({
        id: kind === 'exam' ? `cal-exam-${idx}` : `hol-${idx}`,
        label: h.n.trim(),
        from: fromStr,
        to: toStr,
        days: diffDaysInclusive(fromStr, toStr),
        w,
        kind,
      });
    });
  }

  if (Array.isArray(params.examDocs)) {
    params.examDocs.forEach((doc, idx) => {
      const b = doc.body ?? {};
      const dateRaw = b.date ?? b.from ?? b.start ?? b.created;
      const ms = parseDateMs(dateRaw);
      if (ms === null) return;

      let belongsToTerm = false;
      if (openMs !== null && closeMs !== null) {
        belongsToTerm = ms >= openMs - 86_400_000 && ms <= closeMs + 86_400_000;
      } else {
        const examYear = String(new Date(ms).getFullYear());
        const examTitle = String(b.title ?? b.name ?? '').toLowerCase();
        const termMatch = examTitle.includes(params.term.toLowerCase());
        belongsToTerm =
          examYear === params.year && (termMatch || !/term\s*[123]/i.test(examTitle));
      }

      if (!belongsToTerm) return;

      const fromStr = toIsoDateUtc(ms);
      const toStr =
        typeof b.to === 'string' && b.to.trim() ? b.to.slice(0, 10) : fromStr;
      const w = resolveWeekNumberForRange(fromStr, toStr, termWeeks, openMs, weeks);
      const label = String(b.title ?? b.name ?? 'School Exam').trim();

      // Avoid duplicating an exam already listed on the same week & date from cal.hol
      const duplicate = special.some(
        (existing) =>
          existing.kind === 'exam' &&
          existing.from === fromStr &&
          existing.label.toLowerCase() === label.toLowerCase()
      );
      if (duplicate) return;

      examWeeks.add(w);
      special.push({
        id: `exam-${idx}`,
        label,
        from: fromStr,
        to: toStr,
        days: diffDaysInclusive(fromStr, toStr),
        w,
        kind: 'exam',
      });
    });
  }

  const sortedSpecial = sortSpecialByDate(special);

  const rev =
    examWeeks.size > 0
      ? Math.min(3, examWeeks.size)
      : Math.max(0, Math.min(3, params.revFallback ?? 1));

  return { weeks, half, rev, special: sortedSpecial };
}

export function sortSpecialByDate(
  items: ReadonlyArray<SchemeSpecialItem>
): SchemeSpecialItem[] {
  return [...items].sort((a, b) => {
    const aMs = parseDateMs(a.from);
    const bMs = parseDateMs(b.from);
    if (aMs !== null && bMs !== null && aMs !== bMs) return aMs - bMs;
    if (aMs !== null && bMs === null) return -1;
    if (aMs === null && bMs !== null) return 1;
    const cmpFrom = (a.from || '').localeCompare(b.from || '');
    if (cmpFrom !== 0) return cmpFrom;
    const cmpTo = (a.to || '').localeCompare(b.to || '');
    if (cmpTo !== 0) return cmpTo;
    return a.w - b.w;
  });
}

export function getLessonPlanKey(w: number, l: number): string {
  return `${w}-${l}`;
}

export function getLessonPlan(
  plans: Record<string, unknown> | null | undefined,
  w: number,
  l: number
): LessonPlanData | null {
  if (!plans || typeof plans !== 'object') return null;
  const candidates = [`${w}-${l}`, `${w}_${l}`, `w${w}_l${l}`, `w${w}-l${l}`];
  for (const key of candidates) {
    const val = plans[key];
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      return val as LessonPlanData;
    }
  }
  return null;
}

export function hasLessonPlanContent(plan: LessonPlanData | null | undefined): boolean {
  if (!plan) return false;
  return Boolean(
    plan.date?.trim() ||
      plan.resources?.trim() ||
      plan.competencies?.trim() ||
      plan.values?.trim() ||
      plan.pcis?.trim() ||
      plan.diffSupport?.trim() ||
      plan.diffCore?.trim() ||
      plan.diffEnrichment?.trim() ||
      plan.diff?.support?.trim() ||
      plan.diff?.core?.trim() ||
      plan.diff?.enrichment?.trim() ||
      plan.intro?.trim() ||
      plan.dev?.trim() ||
      plan.conc?.trim() ||
      plan.assess?.trim() ||
      plan.refl?.trim()
  );
}

function getTopicTemplates(subj: string, term: string, subjName: string): TopicTemplate[] {
  const rawKey = subj.trim().toUpperCase();
  const key = rawKey === 'SOC' ? 'SST' : rawKey;
  const bySubj = SUBJECT_TOPICS[key];
  if (bySubj) {
    return bySubj[term] ?? bySubj['Term 1'] ?? [];
  }

  return [
    {
      strand: `${subjName} Foundations`,
      sub: 'Core concepts & vocabulary',
      outcome: `Identify and explain foundational concepts in ${subjName}.`,
      ex: `Brainstorm core ${subjName} concepts and record key terms in notebooks.`,
    },
    {
      strand: `${subjName} Practice`,
      sub: 'Guided inquiry & skill building',
      outcome: `Apply key ${subjName} skills in structured classroom tasks.`,
      ex: `Complete teacher-guided group tasks and peer-check examples.`,
    },
    {
      strand: `${subjName} Application`,
      sub: 'Problem solving & projects',
      outcome: `Solve everyday challenges using knowledge gained in ${subjName}.`,
      ex: `Apply ${subjName} skills to real-life school or home scenarios.`,
    },
    {
      strand: `${subjName} Consolidation`,
      sub: 'Peer review & competency checks',
      outcome: `Demonstrate mastery of ${term} learning outcomes in ${subjName}.`,
      ex: `Present group findings and complete short competency check tasks.`,
    },
  ];
}

function formatBookName(book: string | SchemeBook): string {
  if (typeof book === 'string') return book.trim();
  return [book.title, book.author, book.publisher].filter(Boolean).join(' · ');
}

function formatLibRefTitle(ref: string | SchemeLibRef): string {
  if (typeof ref === 'string') return ref.trim();
  return String(ref.title ?? ref.path ?? '').trim();
}

const ROTATING_RESOURCES: Record<string, string[][]> = {
  SST: [
    ['Realia', 'Globe'],
    ['Maps and atlas', 'Charts'],
    ['Globe', 'Pictures'],
    ['Charts', 'Digital devices'],
    ['Pictures', 'Resource persons'],
    ['Digital devices', 'Realia'],
    ['Resource persons', 'Maps and atlas'],
  ],
  DEFAULT: [
    ['Charts', 'Realia'],
    ['Pictures', 'Textbooks'],
    ['Digital devices', 'Charts'],
    ['Flash cards', 'Learner workbook'],
    ['Resource persons', 'Realia'],
    ['Posters', 'Digital devices'],
  ],
};

const CORE_COMP_PAIRS = [
  'Communication and collaboration, Learning to learn',
  'Communication and collaboration, Critical thinking and problem solving',
  'Communication and collaboration, Self-efficacy',
  'Communication and collaboration, Citizenship',
];

function getRotatingValuesForSubj(subj: string): { value: string; pci: string } {
  const key = subj.trim().toUpperCase();
  if (key === 'SST' || key === 'SOC') {
    return { value: 'Cooperation', pci: 'Social cohesion and peace education' };
  }
  if (key === 'MAT') {
    return { value: 'Responsibility', pci: 'Financial literacy' };
  }
  if (key === 'SCT' || key === 'INT' || key === 'ENV') {
    return { value: 'Respect', pci: 'Environmental conservation' };
  }
  if (key === 'CRE' || key === 'IRE' || key === 'HRE') {
    return { value: 'Love and respect', pci: 'Social cohesion and peace education' };
  }
  if (key === 'AGR') {
    return { value: 'Responsibility', pci: 'Food security and environmental conservation' };
  }
  return { value: 'Cooperation', pci: 'Life skills and social cohesion' };
}

function buildPrototypeLessonRow(params: {
  w: number;
  l: number;
  subj: string;
  subjName: string;
  tpl: TopicTemplate;
  stepIdx: number;
  primaryBook: string;
  firstLibRef: string;
  noBook?: boolean;
}): SchemeRow {
  const { w, l, subj, tpl, stepIdx, primaryBook, firstLibRef, noBook } = params;
  const topicPhrase = tpl.sub.toLowerCase();
  const outcomeStems = [
    `a) Recall and state the key ideas on ${topicPhrase}\nb) Record the key points on ${topicPhrase} neatly\nc) Complete a short class task on ${topicPhrase} correctly`,
    `a) Demonstrate understanding of ${topicPhrase}\nb) Complete a short class task on ${topicPhrase} correctly\nc) Take part actively in the group activity on ${topicPhrase}`,
    `a) Apply, in practical tasks, knowledge on ${topicPhrase}\nb) Take part actively in the group activity on ${topicPhrase}\nc) Answer oral questions on ${topicPhrase} correctly`,
    `a) Practise and improve on ${topicPhrase}\nb) Answer oral questions on ${topicPhrase} correctly\nc) Appreciate the importance of ${topicPhrase} in daily life`,
    `a) Work out and present, in own words, key ideas on ${topicPhrase}\nb) Appreciate the importance of ${topicPhrase} in daily life\nc) Share what was learnt about ${topicPhrase} with a partner`,
    `a) Evaluate own work on ${topicPhrase}\nb) Explain, in own words, what has been learnt about ${topicPhrase}\nc) Share what was learnt about ${topicPhrase} with a partner`,
    `a) Consolidate what has been learnt on ${topicPhrase}\nb) Record the key points on ${topicPhrase} neatly\nc) Complete a short class task on ${topicPhrase} correctly`,
  ];

  const kiqBank = [
    `How can we explain ${topicPhrase} in our own words?\nWhere do we meet ${topicPhrase} in our daily life?`,
    `What steps do we follow when learning ${topicPhrase}?\nHow can we use what we learnt on ${topicPhrase} to solve a problem at home or at school?`,
    `How can we use what we have learnt on ${topicPhrase} in a real situation?\nWhat would happen if we did not know about ${topicPhrase}?`,
    `How do we check that we understand ${topicPhrase}?\nWhere do we meet ${topicPhrase} in our community?`,
    `What mistakes should we avoid when working on ${topicPhrase}?\nHow can we explain ${topicPhrase} to a friend?`,
  ];

  const assessBank = [
    `Peer assessment of tasks on ${topicPhrase}\nObservation checklist: group work on ${topicPhrase}\nLearner demonstrates ${topicPhrase}`,
    `Oral questions on ${topicPhrase}\nWritten exercise on ${topicPhrase}\nLearner explains ${topicPhrase}`,
    `Observation checklist: group work on ${topicPhrase}\nLearner demonstrates ${topicPhrase}\nShort quiz on ${topicPhrase}`,
    `Written exercise on ${topicPhrase}\nLearner explains ${topicPhrase}\nPeer assessment of tasks on ${topicPhrase}`,
    `Learner demonstrates ${topicPhrase}\nShort quiz on ${topicPhrase}\nOral questions on ${topicPhrase}`,
    `Short quiz on ${topicPhrase}\nOral questions on ${topicPhrase}\nWritten exercise on ${topicPhrase}`,
  ];

  const resPool = ROTATING_RESOURCES[subj.trim().toUpperCase()] ?? ROTATING_RESOURCES.DEFAULT;
  const baseRes = resPool[stepIdx % resPool.length];
  const resLines = [...baseRes];
  if (stepIdx % 4 === 0 && primaryBook && !noBook) {
    resLines.unshift(primaryBook);
  } else if (stepIdx % 5 === 0 && firstLibRef) {
    resLines.push(firstLibRef);
  }

  const { value, pci } = getRotatingValuesForSubj(subj);
  const comp = CORE_COMP_PAIRS[stepIdx % CORE_COMP_PAIRS.length];
  const exParts = [
    tpl.ex.trim(),
    `In groups, learners discuss and complete a short class task on ${topicPhrase} correctly.`,
    `Learners share and explain, in own words, what has been learnt about ${topicPhrase}.`,
    `Core competency: ${comp}. Value: ${value}. PCI: ${pci}.`,
  ];

  return {
    w,
    l,
    strand: tpl.strand,
    sub: tpl.sub,
    outcome: `By the end of the lesson, the learner should be able to:\n${
      outcomeStems[stepIdx % outcomeStems.length]
    }`,
    ex: exParts.filter(Boolean).join('\n'),
    kiq: kiqBank[stepIdx % kiqBank.length],
    resources: resLines.join('\n'),
    assess: assessBank[stepIdx % assessBank.length],
    reflection: '',
    rowKind: 'lesson',
  };
}

export function generateSchemeRows(params: {
  subj: string;
  subjName: string;
  term: string;
  weeks: number;
  lpw: number;
  rev: number;
  half: number;
  special: SchemeSpecialItem[];
  books: Array<string | SchemeBook>;
  noBook?: boolean;
  libRefs?: Array<string | SchemeLibRef>;
}): SchemeRow[] {
  const {
    subj,
    subjName,
    term,
    weeks,
    lpw,
    rev,
    half,
    special,
    books,
    noBook,
    libRefs = [],
  } = params;

  const templates = getTopicTemplates(subj, term, subjName);
  const examWeekSet = new Set(
    special
      .filter((s) => s.kind === 'exam' || s.id.startsWith('exam-') || s.id.startsWith('cal-exam-'))
      .map((s) => s.w)
  );
  const holidayMap = new Map<number, SchemeSpecialItem[]>();
  for (const item of special) {
    if (item.kind === 'holiday' || item.id.startsWith('hol-')) {
      const list = holidayMap.get(item.w) ?? [];
      list.push(item);
      holidayMap.set(item.w, list);
    }
  }

  const primaryBook = !noBook && books.length > 0 ? formatBookName(books[0]) : '';
  const firstLibRef = libRefs.length > 0 ? formatLibRefTitle(libRefs[0]) : '';

  const rows: SchemeRow[] = [];
  let topicCursor = 0;

  for (let w = 1; w <= weeks; w += 1) {
    const isOpeningWeek = w === 1 && weeks >= 4;
    const isClosingWeek = w === weeks && weeks >= 4;
    const isTrailingRevision = rev > 0 && w > weeks - rev && !isClosingWeek;
    const isExamWeek = examWeekSet.has(w) && !isClosingWeek && !isOpeningWeek;
    const isHalfTerm = half > 0 && w === half && !isClosingWeek && !isOpeningWeek;
    const weekHolidays = holidayMap.get(w) ?? [];

    for (let l = 1; l <= lpw; l += 1) {
      if (isOpeningWeek) {
        if (l === 1) {
          rows.push({
            w,
            l,
            strand: 'Revision and assessment',
            sub: 'Opening and revision',
            outcome: `By the end of the lesson, the learner should be able to:\na) State the school rules and routines for the term\nb) Recall the main ideas in ${subjName} learnt in the previous grade`,
            ex: 'Learners are welcomed, go through the school rules and routines and discuss their goals for the term.',
            kiq: 'What did I learn in the previous grade?',
            resources: primaryBook || '',
            assess: 'Oral questions on the school rules and past work',
            reflection: '',
            rowKind: 'revision',
          });
        } else if (l === 2) {
          rows.push({
            w,
            l,
            strand: 'Revision and assessment',
            sub: 'Revision',
            outcome: `By the end of the lesson, the learner should be able to:\na) Revise the work in ${subjName} covered in the previous grade\nb) Answer revision questions correctly`,
            ex: 'Learners revise the work of the previous grade in groups and attempt revision questions.',
            kiq: 'What did I learn in the previous grade?',
            resources: primaryBook || 'Past papers',
            assess: 'Written revision exercise',
            reflection: '',
            rowKind: 'revision',
          });
        } else {
          rows.push({
            w,
            l,
            strand: 'Revision and assessment',
            sub: 'Revision',
            outcome: `By the end of the lesson, the learner should be able to:\na) Revise the work in ${subjName} covered in the previous grade\nb) Answer revision questions correctly`,
            ex: 'Learners work through past questions on the previous grade and correct their answers with the teacher.',
            kiq: 'What did I learn in the previous grade?',
            resources: primaryBook || 'Past papers',
            assess: 'Marked past-paper questions',
            reflection: '',
            rowKind: 'revision',
          });
        }
        continue;
      }

      if (isClosingWeek) {
        if (l === 1) {
          rows.push({
            w,
            l,
            strand: 'Revision and assessment',
            sub: 'Closing week',
            outcome:
              'By the end of the lesson, the learner should be able to:\na) Reflect on own performance this term\nb) Set one goal for the next term',
            ex: 'Learners go through their results with the teacher, write one goal for the next term and take part in the closing activities.',
            kiq: 'What will I do to prepare for the next term?',
            resources: 'Past papers',
            assess: 'Teacher observation and discussion',
            reflection: '',
            rowKind: 'revision',
          });
        } else {
          rows.push({
            w,
            l,
            strand: 'Revision and assessment',
            sub: 'Closing week',
            outcome:
              'By the end of the lesson, the learner should be able to:\na) Take part in the school closing activities\nb) Return all books and school property',
            ex: 'Learners return books and school property, tidy the classroom and take part in the closing activities.',
            kiq: 'What will I do to prepare for the next term?',
            resources: 'Past papers',
            assess: 'Teacher observation and discussion',
            reflection: '',
            rowKind: 'revision',
          });
        }
        continue;
      }

      if (isExamWeek) {
        const examLabel =
          special.find(
            (s) =>
              (s.kind === 'exam' ||
                s.id.startsWith('exam-') ||
                s.id.startsWith('cal-exam-')) &&
              s.w === w
          )?.label ?? 'Term Assessment';
        rows.push({
          w,
          l,
          strand: 'Assessment',
          sub: examLabel,
          outcome: `By the end of the lesson, the learner should be able to:\na) Attempt all ${subjName} assessment questions accurately\nb) Demonstrate mastery of competencies covered this term`,
          ex: 'Administer written/practical assessment tasks and mark learner rubrics.',
          kiq: `What key ideas in ${subjName} have I mastered?`,
          resources: 'Assessment papers\nMarking scheme',
          assess: 'Marked examination papers\nTeacher rubric',
          reflection: '',
          rowKind: 'assessment',
        });
        continue;
      }

      if (isTrailingRevision) {
        rows.push({
          w,
          l,
          strand: 'Revision and assessment',
          sub: `${term} Review`,
          outcome: `By the end of the lesson, the learner should be able to:\na) Revise key ${subjName} strands covered this term\nb) Complete end-of-term revision questions correctly`,
          ex: primaryBook
            ? `Review key exercises from ${primaryBook} and complete end-of-term revision papers.`
            : 'Review class notes, work through oral/written revision prompts, and check learner portfolios.',
          kiq: `Which ${subjName} areas need more revision before exams?`,
          resources: primaryBook ? `${primaryBook}\nPast papers` : 'Past papers\nClass notes',
          assess: 'Oral revision questions\nMarked past papers',
          reflection: '',
          rowKind: 'revision',
        });
        continue;
      }

      if (isHalfTerm && l > Math.ceil(lpw / 2)) {
        rows.push({
          w,
          l,
          strand: 'Half-Term Break',
          sub: 'Mid-term recess',
          outcome: 'Learners on half-term break as scheduled in the term calendar.',
          ex: 'Assigned light holiday reading / observation reflection.',
          kiq: 'How can I revise independently during half term?',
          resources: primaryBook || 'Learner workbook',
          assess: 'Holiday reflection check',
          reflection: '',
          rowKind: 'buffer',
        });
        continue;
      }

      if (weekHolidays.length > 0 && l === lpw) {
        rows.push({
          w,
          l,
          strand: 'Public Holiday / Consolidation',
          sub: weekHolidays.map((h) => h.label).join(', '),
          outcome: 'Adjust lesson pacing around the scheduled holiday and review work.',
          ex: 'Consolidate previous lessons and catch up on learner assignments.',
          kiq: 'What key points from this week do I still remember?',
          resources: primaryBook || 'Class notes',
          assess: 'Teacher observation and recap quiz',
          reflection: '',
          rowKind: 'buffer',
        });
        continue;
      }

      const tpl = templates[topicCursor % templates.length];
      const stepIdx = topicCursor;
      topicCursor += 1;

      rows.push(
        buildPrototypeLessonRow({
          w,
          l,
          subj,
          subjName,
          tpl,
          stepIdx,
          primaryBook,
          firstLibRef,
          noBook,
        })
      );
    }
  }

  return rows;
}

export function generateSchemeBody(params: GenerateSchemeParams): SchemeBody {
  const now = Date.now();
  const subjCode = params.subj.trim().toUpperCase() || params.subj.trim();
  const subjName = params.subjName?.trim() || getSubjectDisplayName(subjCode);
  const lpw = Math.max(
    1,
    Math.min(10, Math.round(params.lpw ?? getDefaultLessonsPerWeek(subjCode)))
  );

  const { weeks, half, rev, special } = normalizeTermCalendarInfo(params);
  const noBook = params.noBook === true;
  const books = noBook
    ? []
    : params.books && params.books.length > 0
    ? params.books
        .map((b) => (typeof b === 'string' ? b.trim() : b))
        .filter((b) => (typeof b === 'string' ? Boolean(b) : Boolean(b.title)))
    : [];

  const libRefs = Array.isArray(params.libRefs) ? params.libRefs : [];

  const rows = generateSchemeRows({
    subj: subjCode,
    subjName,
    term: params.term,
    weeks,
    lpw,
    rev,
    half,
    special,
    books,
    noBook,
    libRefs,
  });

  return {
    owner: params.owner,
    ownerName: params.ownerName,
    grade: params.grade,
    subj: subjCode,
    subjName,
    term: params.term,
    year: params.year,
    weeks,
    lpw,
    rev,
    half,
    books,
    noBook,
    libRefs,
    rows,
    special,
    plans: {},
    status: 'draft',
    dosApprovedBy: null,
    dosApprovedName: null,
    dosApprovedAt: null,
    rowCount: rows.length,
    planCount: 0,
    created: now,
    updated: now,
  };
}

export function evaluateSchemeQuality(
  scheme: {
    weeks: number;
    lpw: number;
    books: Array<string | SchemeBook>;
    noBook?: boolean;
    libRefs?: Array<string | SchemeLibRef>;
    rows: SchemeRow[];
    special: SchemeSpecialItem[];
    plans: Record<string, LessonPlanData>;
    status?: string;
    dosApprovedName?: string | null;
  },
  hasCalendarDates: boolean
): SchemeQualityResult {
  const issues: string[] = [];
  const passed: string[] = [];

  const expectedRows = Math.max(1, scheme.weeks * scheme.lpw);
  if (scheme.rows.length === 0) {
    issues.push('No lesson rows exist in this scheme yet.');
  } else if (scheme.rows.length < expectedRows) {
    issues.push(
      `Only ${scheme.rows.length} of ${expectedRows} expected lessons (${scheme.weeks} wks × ${scheme.lpw}/wk) are present.`
    );
  } else {
    passed.push(`Full ${scheme.rows.length}-lesson coverage across ${scheme.weeks} weeks.`);
  }

  const coveredWeeks = new Set(scheme.rows.map((r) => r.w));
  const missingWeeks: number[] = [];
  for (let w = 1; w <= scheme.weeks; w += 1) {
    if (!coveredWeeks.has(w)) missingWeeks.push(w);
  }
  if (missingWeeks.length > 0) {
    issues.push(`Missing lessons for week(s): ${missingWeeks.join(', ')}.`);
  }

  let incompleteRows = 0;
  for (const r of scheme.rows) {
    if (!r.strand?.trim() || !r.sub?.trim() || !r.outcome?.trim()) {
      incompleteRows += 1;
    }
  }
  if (incompleteRows > 0) {
    issues.push(
      `${incompleteRows} lesson ${incompleteRows === 1 ? 'row is' : 'rows are'} missing a strand, sub-strand, or learning outcome.`
    );
  } else if (scheme.rows.length > 0) {
    passed.push('All lessons have strands, sub-strands, and learning outcomes.');
  }

  const missingEx = scheme.rows.filter((r) => !r.ex?.trim()).length;
  if (missingEx > 0) {
    issues.push(
      `${missingEx} lesson ${missingEx === 1 ? 'row is' : 'rows are'} missing learning experiences / exercises.`
    );
  } else if (scheme.rows.length > 0) {
    passed.push('Learning experiences and activities filled in for every lesson.');
  }

  const hasRefs =
    scheme.books.length > 0 ||
    scheme.noBook === true ||
    (scheme.libRefs && scheme.libRefs.length > 0);
  if (!hasRefs) {
    issues.push(
      'No reference books or library resources attached (add a book or mark no textbook).'
    );
  } else {
    passed.push(
      scheme.noBook && scheme.books.length === 0
        ? 'Marked as teacher-guided without textbook.'
        : `${scheme.books.length} reference ${scheme.books.length === 1 ? 'book' : 'books'} and ${scheme.libRefs?.length ?? 0} library resource(s) linked.`
    );
  }

  if (!hasCalendarDates) {
    issues.push('Term opening/closing dates are not yet set in Term calendar for this term.');
  } else {
    passed.push(`Aligned to school term calendar (${scheme.special.length} calendar events).`);
  }

  const planCount = Object.values(scheme.plans ?? {}).filter(hasLessonPlanContent).length;
  if (planCount > 0) {
    passed.push(`${planCount} detailed lesson ${planCount === 1 ? 'plan' : 'plans'} prepared.`);
  }

  if (scheme.status === 'approved') {
    passed.push(
      scheme.dosApprovedName
        ? `Approved by DOS (${scheme.dosApprovedName}).`
        : 'Approved by DOS.'
    );
  }

  const totalChecks = 5;
  const passedCore = Math.max(0, totalChecks - issues.length);
  const scorePct = Math.round((passedCore / totalChecks) * 100);

  if (scheme.rows.length === 0) {
    return {
      level: 'issue',
      scorePct,
      headline: 'Scheme requires attention',
      issues,
      passed,
    };
  }
  if (issues.length === 0) {
    return {
      level: 'good',
      scorePct: 100,
      headline: 'Ready for DOS review & teaching',
      issues,
      passed,
    };
  }
  return {
    level: 'warn',
    scorePct,
    headline: `${issues.length} quality ${issues.length === 1 ? 'check' : 'checks'} to review`,
    issues,
    passed,
  };
}

export function isSameSchemeKey(
  body: Record<string, unknown> | null | undefined,
  grade: string,
  subj: string,
  term: string,
  year: string
): boolean {
  if (!body) return false;
  const bGrade = body.grade ? String(body.grade) : '';
  const bSubj = body.subj ? String(body.subj).trim().toUpperCase() : '';
  const bTerm = body.term ? String(body.term).trim() : '';
  const bYear = body.year ? String(body.year).trim() : '';

  return (
    gradesMatch(bGrade, grade) &&
    bSubj === subj.trim().toUpperCase() &&
    bTerm === term.trim() &&
    bYear === year.trim()
  );
}

export function parseSchemeTimestamp(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return 0;
    const asNum = Number(trimmed);
    if (Number.isFinite(asNum)) return asNum;
    const ms = Date.parse(trimmed);
    return Number.isFinite(ms) ? ms : 0;
  }
  return 0;
}

function normalizeMilestoneTitle(raw: string, kind?: SchemeSpecialItem['kind']): string {
  const clean = raw.trim().toUpperCase();
  if (clean.includes('HALF') && clean.includes('TERM')) return 'HALF TERM';
  if (clean.includes('MID') && clean.includes('EXAM')) return 'MID OF TERM EXAMS';
  if (clean.includes('END') && clean.includes('EXAM')) return 'END OF TERM EXAMS';
  if (clean.includes('REVISION')) return 'REVISION WEEK';
  if (kind === 'half-term') return 'HALF TERM';
  if (kind === 'exam') return 'EXAMS';
  return clean || 'SCHOOL EVENT';
}

/**
 * Converts a Mwalimu Hub school scheme into the exact 10-column A4 Landscape template model,
 * weaving chronological term milestones (exams, half-term, revision, holidays) as merged gray bands.
 */
export function buildSchemeTemplateFromSchoolScheme(params: {
  schoolName: string;
  schoolLogoUrl?: string | null;
  schoolInitials?: string;
  teacherName: string;
  teacherTsc?: string;
  learningArea: string;
  gradeLabel: string;
  term: string;
  year: string;
  rows: ReadonlyArray<SchemeRow>;
  special?: ReadonlyArray<SchemeSpecialItem>;
  books?: ReadonlyArray<string>;
  approverLabel?: string;
  approverName?: string | null;
  approvedAt?: number | string | null;
  approverSignatureUrl?: string | null;
  preparedDate?: string;
}): SchemeTemplateDocument {
  const orderedRows = [...params.rows].sort((a, b) => a.w - b.w || a.l - b.l);
  const orderedSpecial = sortSpecialByDate(params.special ?? []);
  const fallbackResources = (params.books ?? []).filter(Boolean).join('\n');

  const specialByWeek = new Map<number, SchemeSpecialItem[]>();
  for (const s of orderedSpecial) {
    const wk = Math.max(1, Math.round(Number(s.w) || 1));
    const list = specialByWeek.get(wk) ?? [];
    list.push(s);
    specialByWeek.set(wk, list);
  }

  const rowsByWeek = new Map<number, SchemeRow[]>();
  for (const r of orderedRows) {
    const wk = Math.max(1, Math.round(Number(r.w) || 1));
    const list = rowsByWeek.get(wk) ?? [];
    list.push(r);
    rowsByWeek.set(wk, list);
  }

  const allWeeks = Array.from(
    new Set([...Array.from(rowsByWeek.keys()), ...Array.from(specialByWeek.keys())])
  ).sort((a, b) => a - b);

  const entries: SchemeTemplateRowEntry[] = [];

  for (const wk of allWeeks) {
    const wkRows = rowsByWeek.get(wk) ?? [];
    const wkSpecials = specialByWeek.get(wk) ?? [];
    const hasFullBreakOrExam = wkSpecials.some(
      (s) =>
        s.days >= 4 ||
        s.kind === 'half-term' ||
        s.kind === 'exam' ||
        /exam|half[- ]?term|revision/i.test(s.label)
    );

    const emittedSpecials = new Set<string>();
    const emitWeekSpecials = () => {
      for (const s of wkSpecials) {
        if (emittedSpecials.has(s.id)) continue;
        emittedSpecials.add(s.id);
        entries.push({
          kind: 'milestone',
          week: wk,
          title: normalizeMilestoneTitle(s.label, s.kind),
          dateRange: formatMilestoneDateRange(s.from, s.to, s.days),
        });
      }
    };

    // If this week holds a milestone event, emit its gray band cleanly (and skip auto-generated placeholder rows for it)
    const filteredRows = hasFullBreakOrExam
      ? wkRows.filter((r) => {
          const isAutoPlaceholder =
            r.rowKind === 'assessment' ||
            r.rowKind === 'buffer' ||
            /^Half-Term Break$/i.test(r.strand.trim());
          return !isAutoPlaceholder;
        })
      : wkRows;

    for (const r of filteredRows) {
      entries.push({
        kind: 'lesson',
        week: wk,
        lesson: r.lessonSpan === 2 ? `${r.l}-${r.l + 1}` : String(r.l),
        strand: r.strand || '',
        subStrand: r.sub || '',
        outcomes: r.outcome || '',
        experience: r.ex || '',
        kiq: r.kiq || '',
        resources: r.resources ?? fallbackResources,
        assessment: r.assess || '',
        reflection: r.reflection || '',
      });
    }

    emitWeekSpecials();
  }

  return {
    schoolName: params.schoolName || 'Mwalimu Hub School',
    schoolLogoUrl: params.schoolLogoUrl ?? null,
    schoolInitials: params.schoolInitials,
    teacherName: params.teacherName || '',
    teacherTsc: params.teacherTsc || '',
    learningArea: params.learningArea,
    gradeLabel: params.gradeLabel,
    term: params.term,
    year: params.year,
    rows: entries,
    preparedDate: params.preparedDate || '',
    approverLabel: params.approverLabel || 'DOS',
    approverName: params.approverName || '',
    approvedDate: formatApprovedDateDmy(params.approvedAt),
    approverSignatureUrl: params.approverSignatureUrl ?? null,
  };
}
