import {
  BRAND_OWNER,
  BRAND_SITE_NAME,
  CANONICAL_ORIGIN,
  DEFAULT_OG_IMAGE,
} from './seoConfig';

export const MARKETPLACE_NAME = 'Mwalimu Hub Library';
export const MARKETPLACE_TAGLINE =
  "Kenya's Verified Marketplace for Teaching and Learning Resources.";
export const MARKETPLACE_DESCRIPTION =
  'Discover, access and share verified teaching and learning resources. Find CBC schemes of work, lesson plans, teaching notes, textbooks, set books, past papers, examinations and revision materials from the Mwalimu Hub community.';
export const MARKETPLACE_POSITIONING = `${MARKETPLACE_NAME} — ${MARKETPLACE_TAGLINE}`;

export type MarketplaceAudienceId = 'teaching' | 'learning';

export type MarketplaceCategoryId =
  | 'schemes_of_work'
  | 'lesson_plans'
  | 'teaching_notes'
  | 'records_of_work'
  | 'teaching_aids'
  | 'cbc_curriculum'
  | 'teacher_development'
  | 'teacher_courses'
  | 'online_courses'
  | 'teacher_resources'
  | 'digital_textbooks'
  | 'set_books'
  | 'past_papers'
  | 'examinations'
  | 'learner_revision'
  | 'marking_schemes'
  | 'study_notes'
  | 'ebooks'
  | 'learner_courses'
  | 'general_education';

export interface MarketplaceCategoryFaq {
  question: string;
  answer: string;
}

export interface MarketplaceAudienceConfig {
  id: MarketplaceAudienceId;
  slug: string;
  path: string;
  label: string;
  shortLabel: string;
  ctaLabel: string;
  seoTitle: string;
  seoDescription: string;
  h1: string;
  intro: string;
  highlights: string[];
  faqs: MarketplaceCategoryFaq[];
}

export interface MarketplaceCategorySection {
  heading: string;
  paragraphs: string[];
  bullets?: string[];
}

export interface MarketplaceCategoryConfig {
  id: MarketplaceCategoryId;
  audience: MarketplaceAudienceId;
  slug: string;
  path: string;
  label: string;
  shortLabel: string;
  seoTitle: string;
  seoDescription: string;
  h1: string;
  intro: string;
  whoBenefits: string[];
  cbcGradesSummary: string;
  learningAreasSummary: string;
  purchaseHowTo: string;
  alwaysIndexable?: boolean;
  sections?: MarketplaceCategorySection[];
  faqs: MarketplaceCategoryFaq[];
  relatedCategorySlugs: string[];
  keywordsHint: string[];
}

export const CORE_INDEXABLE_CATEGORY_SLUGS = new Set<string>([
  'schemes-of-work',
  'lesson-plans',
  'revision-resources',
  'marking-schemes',
  'study-notes',
  'ebooks',
  'learner-courses',
  'other-learning',
  'teacher-development',
  'teacher-courses',
  'online-courses',
]);

export const MARKETPLACE_AUDIENCES: readonly MarketplaceAudienceConfig[] = [
  {
    id: 'teaching',
    slug: 'teaching-resources',
    path: '/library/teaching-resources',
    label: 'Teaching Resources',
    shortLabel: 'Teaching',
    ctaLabel: 'Explore Teaching Resources',
    seoTitle: 'Teaching Resources Kenya | Schemes, Lesson Plans & Notes | Mwalimu Hub',
    seoDescription:
      'Explore verified teaching resources for Kenyan educators on Mwalimu Hub Library: CBC schemes of work, lesson plans, teaching notes, records of work, aids, and teacher e-courses.',
    h1: 'Teaching Resources for Kenyan Educators',
    intro:
      'A dedicated marketplace hub for classroom teachers, Heads of Departments, Directors of Studies, and teacher trainees. Access free and seller-priced instructional materials aligned with classroom delivery.',
    highlights: [
      'CBC schemes of work, daily lesson plans, and records of work',
      'Subject teaching notes, instructional aids, and curriculum materials',
      'Teacher professional development resources and self-paced e-courses',
    ],
    faqs: [
      {
        question: 'Who can publish teaching resources on Mwalimu Hub Library?',
        answer:
          'Approved educators and content creators can publish free or paid instructional resources through the Seller Wallet workflow, subject to platform verification.',
      },
      {
        question: 'How are verified listings different from sponsored listings?',
        answer:
          'Verified listings carry a platform verification badge after review. Sponsored listings and advertisements are transparently labeled and do not imply endorsement or higher quality.',
      },
    ],
  },
  {
    id: 'learning',
    slug: 'learning-resources',
    path: '/library/learning-resources',
    label: 'Learning Resources',
    shortLabel: 'Learning',
    ctaLabel: 'Explore Learning Resources',
    seoTitle: 'Learning Resources Kenya | Textbooks, Set Books & Past Papers | Mwalimu Hub',
    seoDescription:
      'Discover verified learning resources for Kenyan learners and parents on Mwalimu Hub Library: textbooks, set books, past papers, termly exams, revision papers, and study notes.',
    h1: 'Learning Resources for Kenyan Learners & Parents',
    intro:
      'Study confidently with structured textbooks, literature set books, past examination papers, marking schemes, termly assessments, and learner e-courses organized by grade and learning area.',
    highlights: [
      'Digital textbooks, set books, e-books, and concise study notes',
      'Past examination papers, termly examinations, and marking schemes',
      'Focused revision papers and learner e-courses with clear KES pricing',
    ],
    faqs: [
      {
        question: 'Do learners or parents need a school login to access the marketplace?',
        answer:
          'No. Anyone can browse freely and sign in with an email address inside Mwalimu Hub Library to keep free and purchased learning materials.',
      },
      {
        question: 'How do payments work for paid textbooks or revision papers?',
        answer:
          'Paid resources support M-Pesa STK Push or Paybill/SMS confirmation code verification with protected view-only access in the in-app reader.',
      },
    ],
  },
] as const;

export const MARKETPLACE_CATEGORIES: readonly MarketplaceCategoryConfig[] = [
  // ---- A. TEACHING RESOURCES ----
  {
    id: 'schemes_of_work',
    audience: 'teaching',
    slug: 'schemes-of-work',
    path: '/library/schemes-of-work',
    label: 'Schemes of Work',
    shortLabel: 'Schemes',
    alwaysIndexable: true,
    seoTitle: 'Schemes of Work for CBC Kenya | Mwalimu Hub',
    seoDescription:
      'Explore CBC schemes of work for Kenyan teachers. Discover structured teaching plans, learning outcomes, suggested activities and educational resources with Mwalimu Hub.',
    h1: 'Schemes of Work for CBC Kenya',
    intro:
      'Structured termly teaching plans that translate Kenyan Competency-Based Curriculum (CBC) strands and sub-strands into weekly lessons, learning outcomes, key inquiry questions, learning experiences, and assessment checkpoints.',
    whoBenefits: [
      'Classroom teachers preparing Term 1, Term 2, and Term 3 coverage plans',
      'Directors of Studies (DOS) standardizing subject planning across streams',
      'Head Teachers reviewing curriculum pacing and school readiness',
    ],
    cbcGradesSummary:
      'Supports Kenyan CBC structures across Pre-Primary (PP1–PP2), Lower Primary (Grade 1–3), Upper Primary (Grade 4–6), and Junior School (Grade 7–9) as approved resources are published.',
    learningAreasSummary:
      'Mathematics, English, Kiswahili, Integrated Science, Pre-Technical Studies, Social Studies, Agriculture, CRE/IRE, and Creative Arts & Sports.',
    purchaseHowTo:
      'Browse published scheme descriptions freely without signing in. Use a separate Library email account to keep free or purchased items and unlock paid resources via M-Pesa STK Push or confirmation code verification.',
    sections: [
      {
        heading: 'What is a Scheme of Work in CBC Kenya?',
        paragraphs: [
          'A scheme of work is a teacher’s termly roadmap that breaks the official curriculum design into manageable weekly and lesson-by-lesson sessions across Term 1, Term 2, and Term 3.',
          'Each row maps the week and lesson number to the CBC strand, sub-strand, specific learning outcomes, key inquiry questions, suggested learning experiences, required learning resources, assessment methods, and space for teacher reflection.',
        ],
      },
      {
        heading: 'Why Schemes of Work Matter for CBC Implementation',
        paragraphs: [
          'Competency-Based Curriculum lessons emphasize hands-on activities, core competencies, values, and formative assessment rather than rote coverage. Planning termly pacing in advance helps teachers keep learners engaged while covering all required strands before termly assessments.',
        ],
        bullets: [
          'Aligns weekly teaching time with actual school term dates and exam calendars.',
          'Clarifies prerequisite learning resources before each strand begins.',
          'Helps Heads of Departments and Directors of Studies coordinate consistency across parallel streams.',
          'Creates a dependable foundation for daily lesson plans and weekly records of work covered.',
        ],
      },
      {
        heading: 'Learning Areas & Grade Coverage',
        paragraphs: [
          'On Mwalimu Hub, scheme categories organize resources across Pre-Primary (PP1–PP2), Lower Primary (Grade 1–3), Upper Primary (Grade 4–6), and Junior School (Grade 7–9). Coverage of downloadable or viewable schemes depends on resources published and approved by educators.',
          'Core learning areas commonly planned include Mathematics, English, Kiswahili, Environmental Activities, Science & Technology, Integrated Science, Social Studies, Agriculture, Pre-Technical Studies, Religious Education (CRE/IRE), and Creative Arts & Sports.',
        ],
      },
      {
        heading: 'How Teachers Access Available Schemes',
        paragraphs: [
          'Visitors can browse this public Schemes of Work page and inspect any published resource summary without creating a school account. Use the grade, learning area, term, academic year, and pricing filters below to check what is currently published.',
          'When a teacher unlocks a paid scheme, it stays linked to their Mwalimu Hub Library email account for view-only access inside the in-app reader. Listings carrying a KICD Approved label display a documented reference; independent educator uploads are labeled separately.',
        ],
      },
      {
        heading: 'How Mwalimu Hub Simplifies Scheme Preparation',
        paragraphs: [
          'Beyond the Public Library, registered schools on Mwalimu Hub use the Teacher’s Workspace to structure schemes of work by grade, learning area, and term, track lesson progress, link daily lesson plans directly to scheme rows, and keep curriculum records organized alongside assessments and report cards.',
          'Educators who want quick drafting support or CBC activity ideas can also open Wafula AI directly from the public site.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Do I need a school login to browse Schemes of Work on Mwalimu Hub?',
        answer:
          'No. You can explore this page and view published resource summaries without signing in. Keeping free or paid items from the Public Library uses a separate email sign-in.',
      },
      {
        question: 'What information is included in a CBC scheme of work?',
        answer:
          'A typical CBC scheme includes the week and lesson number, strand and sub-strand, specific learning outcomes, key inquiry questions, learning experiences, learning resources, assessment methods, and reflection notes.',
      },
      {
        question: 'Can I prepare schemes of work inside Mwalimu Hub even if no public upload matches my subject?',
        answer:
          'Yes. Teachers in registered schools can build and manage schemes directly inside the Mwalimu Hub Teacher’s Workspace, and anyone can ask Wafula AI for planning guidance.',
      },
      {
        question: 'Are all Schemes of Work listed in the Public Library KICD-approved?',
        answer:
          'No. Only resources backed by a documented approval reference display a KICD Approved label. Community and platform-verified uploads are labeled separately.',
      },
      {
        question: 'How do payments work for paid schemes of work?',
        answer:
          'Paid resources support M-Pesa STK Push or manual Lipa na M-Pesa confirmation code verification using the instructions shown at checkout, with view-only access in the in-app reader.',
      },
    ],
    relatedCategorySlugs: ['lesson-plans', 'records-of-work', 'teaching-notes', 'cbc-curriculum'],
    keywordsHint: ['CBC schemes of work Kenya', 'Grade 7 schemes of work', 'Grade 8 schemes of work', 'Term 1 schemes'],
  },
  {
    id: 'lesson_plans',
    audience: 'teaching',
    slug: 'lesson-plans',
    path: '/library/lesson-plans',
    label: 'Lesson Plans',
    shortLabel: 'Lesson Plans',
    alwaysIndexable: true,
    seoTitle: 'CBC Lesson Plans for Kenyan Teachers | Mwalimu Hub',
    seoDescription:
      'Explore CBC lesson planning resources for Kenyan teachers, including learning outcomes, learning experiences, assessment strategies and structured lesson preparation.',
    h1: 'CBC Lesson Plans for Kenyan Teachers',
    intro:
      'Structured daily lesson planning resources built around Kenyan CBC learning outcomes, learner-centered experiences, key inquiry questions, practical teaching aids, formative assessment strategies, and post-lesson reflection.',
    whoBenefits: [
      'Teachers saving weekly lesson preparation time while staying CBC-aligned',
      'Student teachers and newly posted educators seeking practical classroom structures',
      'Heads of Departments harmonizing daily lesson delivery',
    ],
    cbcGradesSummary:
      'Organized across Pre-Primary, Primary (Grades 1–6), and Junior School (Grades 7–9) as approved educator resources are published.',
    learningAreasSummary:
      'Core and optional CBC learning areas including Languages, Mathematics, Sciences, Social Studies, Pre-Technical Studies, Agriculture, Religious Education, and Creative Arts.',
    purchaseHowTo:
      'Open any published lesson plan summary freely without signing in. Sign in with your Library email to keep free items or unlock paid plans via M-Pesa STK Push or SMS confirmation code.',
    sections: [
      {
        heading: 'What is a CBC Lesson Plan?',
        paragraphs: [
          'A CBC lesson plan is a practical, single-session guide derived from a school’s scheme of work. It translates broad weekly outcomes into a clear sequence of classroom activities tailored to the grade, lesson duration, and learners’ abilities.',
          'Rather than focusing only on teacher talk, a Competency-Based Curriculum lesson plan centers on what learners will actively do, explore, discuss, create, and demonstrate during the lesson.',
        ],
      },
      {
        heading: 'Essential Components of a Kenyan CBC Lesson Plan',
        paragraphs: [
          'Well-structured Kenyan CBC lesson plans follow a clear flow so teachers can step into the classroom prepared and reflect accurately afterwards.',
        ],
        bullets: [
          'Administrative details: school, grade, learning area, date, time, roll, and term.',
          'Strand, sub-strand, and specific learning outcomes stated as observable learner actions.',
          'Core competencies, values, and pertinent and contemporary issues (PCIs) embedded naturally.',
          'Key inquiry questions that spark curiosity and guide classroom discussion.',
          'Learning resources and aids required for demonstrations, group work, or practice.',
          'Lesson progression: introduction, lesson development steps, conclusion, and extended activity.',
          'Post-lesson reflection noting what worked well and which learners need extra support.',
        ],
      },
      {
        heading: 'Learning Outcomes & Assessment Strategies',
        paragraphs: [
          'In CBC planning, every specific learning outcome pairs with a realistic way to check understanding during the lesson. Effective formative checks avoid relying solely on end-of-term tests.',
          'Teachers commonly combine oral questioning, observation checklists, group presentations, practical tasks, short written exercises, and peer feedback to identify learners who need reinforcement or extension.',
        ],
      },
      {
        heading: 'Learning Experiences & Classroom Resources',
        paragraphs: [
          'Strong learning experiences keep learners active through think-pair-share prompts, hands-on experiments, role play, guided reading, community-linked examples, and collaborative problem solving.',
          'Pairing each step with low-cost, locally available materials alongside textbooks, visual charts, and approved digital resources keeps preparation realistic for everyday Kenyan classrooms.',
        ],
      },
      {
        heading: 'How Mwalimu Hub Helps Teachers Prepare Lessons',
        paragraphs: [
          'Registered schools on Mwalimu Hub can plan lessons inside the Teacher’s Workspace directly linked to their schemes of work, tracking taught lessons and keeping planning records tidy alongside timetables and learner assessments.',
          'On the public side, this page surfaces approved lesson planning resources as educators publish them, and teachers can use Wafula AI anytime to brainstorm learning experiences, inquiry questions, and formative checks.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Do I need to sign in to read this CBC Lesson Plans guide or browse listings?',
        answer:
          'No. This page and published resource summaries are publicly accessible without signing in. Only saving or purchasing items inside the Library requires a separate email login.',
      },
      {
        question: 'How does a lesson plan differ from a scheme of work?',
        answer:
          'A scheme of work maps out curriculum coverage across an entire term (weeks and lessons), while a lesson plan details the exact steps, activities, resources, and assessment for one specific lesson.',
      },
      {
        question: 'Can I filter published lesson plans by grade and learning area?',
        answer:
          'Yes. When lesson plans are published, use the grade, learning area, term, academic year, and pricing filters below to narrow results quickly.',
      },
      {
        question: 'What if no published lesson plan matches my topic yet?',
        answer:
          'Only approved resources appear in the Public Library. Teachers in registered schools can author lesson plans directly inside the Teacher’s Workspace, or use Wafula AI to draft ideas for classroom review.',
      },
      {
        question: 'Should teachers review lesson plan drafts against official curriculum designs?',
        answer:
          'Yes. Teachers and Heads of Departments should always verify lesson outcomes, time allocations, and learning activities against current KICD curriculum designs and their learners’ needs.',
      },
    ],
    relatedCategorySlugs: ['schemes-of-work', 'teaching-notes', 'teaching-aids', 'records-of-work'],
    keywordsHint: ['CBC lesson plans Kenya', 'Grade 8 lesson plans', 'subject lesson plans'],
  },
  {
    id: 'teaching_notes',
    audience: 'teaching',
    slug: 'teaching-notes',
    path: '/library/teaching-notes',
    label: 'Teaching Notes',
    shortLabel: 'Teaching Notes',
    seoTitle: 'CBC Teaching Notes Kenya | Subject Notes & Guides | Mwalimu Hub Library',
    seoDescription:
      'Explore clear, structured CBC teaching notes for Kenyan educators on Mwalimu Hub Library. Organized by learning area, grade, and term with protected access.',
    h1: 'CBC Teaching Notes & Classroom Guides',
    intro:
      'Concise subject notes, worked examples, and classroom summaries prepared to support teaching delivery across Kenyan CBC levels.',
    whoBenefits: [
      'Teachers preparing clear chalkboard summaries and classroom explanations',
      'Educators revising key strands before introducing practical activities',
      'Parents supporting structured home study',
    ],
    cbcGradesSummary: 'Published grades spanning Primary and Junior School levels.',
    learningAreasSummary: 'Subject notes added by approved educators across CBC learning areas.',
    purchaseHowTo:
      'Read public descriptions and previews freely. Unlock paid notes directly inside Mwalimu Hub Library using M-Pesa STK Push or Paybill/SMS verification.',
    faqs: [
      {
        question: 'How are teaching notes different from schemes of work?',
        answer:
          'Schemes of work map termly coverage across weeks, while teaching notes provide lesson explanations, definitions, and worked examples.',
      },
    ],
    relatedCategorySlugs: ['lesson-plans', 'schemes-of-work', 'study-notes'],
    keywordsHint: ['teacher notes Kenya', 'CBC teaching notes', 'subject teaching guides'],
  },
  {
    id: 'records_of_work',
    audience: 'teaching',
    slug: 'records-of-work',
    path: '/library/records-of-work',
    label: 'Records of Work',
    shortLabel: 'Records',
    seoTitle: 'Records of Work Covered Kenya | CBC Templates | Mwalimu Hub Library',
    seoDescription:
      'Find structured records of work covered templates and examples for Kenyan CBC teachers on Mwalimu Hub Library. Clear pricing with protected in-app access.',
    h1: 'Records of Work Covered for Kenyan Schools',
    intro:
      'Practical weekly records of work templates helping teachers and school administrators track completed strands, remarks, and curriculum pacing transparently.',
    whoBenefits: [
      'Teachers maintaining accurate weekly coverage documentation',
      'Directors of Studies reviewing termly teaching progress',
      'School leaders preparing for curriculum supervision checks',
    ],
    cbcGradesSummary: 'Published templates covering Primary and Junior School grades.',
    learningAreasSummary: 'Reusable and subject-specific records of work as published by verified sellers.',
    purchaseHowTo:
      'Open any free record template immediately or unlock paid versions via M-Pesa inside Mwalimu Hub Library.',
    faqs: [
      {
        question: 'What is included in a record of work resource?',
        answer:
          'Each listing summarizes its weeks covered, subject alignment, and layout inside its description before purchase.',
      },
    ],
    relatedCategorySlugs: ['schemes-of-work', 'lesson-plans', 'cbc-curriculum'],
    keywordsHint: ['records of work Kenya', 'CBC record of work covered', 'weekly work log'],
  },
  {
    id: 'teaching_aids',
    audience: 'teaching',
    slug: 'teaching-aids',
    path: '/library/teaching-aids',
    label: 'Teaching & Learning Aids',
    shortLabel: 'Aids',
    seoTitle: 'Teaching and Learning Aids Kenya | Classroom Visuals | Mwalimu Hub Library',
    seoDescription:
      'Browse classroom charts, visual guides, flashcards, and practical teaching and learning aids for Kenyan educators on Mwalimu Hub Library.',
    h1: 'Teaching & Learning Aids for Active Classrooms',
    intro:
      'Visual charts, demonstration guides, flashcards, and interactive instructional aids designed to boost learner engagement in Kenyan classrooms.',
    whoBenefits: [
      'Pre-Primary and Primary teachers building visual classroom environments',
      'Science and Mathematics teachers illustrating abstract concepts clearly',
      'School departments equipping shared resource rooms',
    ],
    cbcGradesSummary: 'Published items span Pre-Primary, Primary, and Junior School.',
    learningAreasSummary: 'Cross-curricular visual aids, posters, and lesson activity guides.',
    purchaseHowTo:
      'Inspect descriptions and previews freely, then access free aids instantly or purchase seller-priced aids via M-Pesa.',
    faqs: [
      {
        question: 'Are teaching aids free or paid?',
        answer:
          'Both exist depending on the seller. Use the Free Only filter to view free classroom aids.',
      },
    ],
    relatedCategorySlugs: ['lesson-plans', 'cbc-curriculum', 'teaching-notes'],
    keywordsHint: ['teaching aids Kenya', 'classroom visual aids CBC', 'learning aids'],
  },
  {
    id: 'cbc_curriculum',
    audience: 'teaching',
    slug: 'cbc-curriculum',
    path: '/library/cbc-curriculum',
    label: 'CBC Curriculum Resources',
    shortLabel: 'CBC Guides',
    seoTitle: 'CBC Curriculum Resources Kenya | Guides & Frameworks | Mwalimu Hub Library',
    seoDescription:
      'Access CBC curriculum implementation guides, assessment rubrics, and strand checklists for Kenyan schools on Mwalimu Hub Library.',
    h1: 'CBC Curriculum Guides & Assessment Resources',
    intro:
      'Practical curriculum frameworks, strand checklists, competency rubrics, and classroom implementation guides for Kenyan educators.',
    whoBenefits: [
      'School leaders rolling out CBC strands and assessment standards',
      'Teachers referencing learning outcomes and assessment indicators',
      'Teacher trainees studying Kenyan curriculum delivery',
    ],
    cbcGradesSummary: 'Covers published Pre-Primary, Primary, and Junior School curriculum guides.',
    learningAreasSummary: 'General CBC pedagogy, assessment rubrics, and subject-specific guides.',
    purchaseHowTo:
      'Browse published curriculum resources without login. Only listings with documented proof carry KICD approval labels.',
    faqs: [
      {
        question: 'Are all CBC resources on Mwalimu Hub KICD-approved?',
        answer:
          'No. Only listings backed by a documented approval reference display a KICD Approved badge. Independent educator resources are clearly marked as community or platform-verified.',
      },
    ],
    relatedCategorySlugs: ['schemes-of-work', 'records-of-work', 'teacher-development'],
    keywordsHint: ['CBC curriculum resources Kenya', 'CBC assessment rubrics', 'strand guides'],
  },
  {
    id: 'teacher_development',
    audience: 'teaching',
    slug: 'teacher-development',
    path: '/library/teacher-development',
    label: 'Teacher Development',
    shortLabel: 'TPD',
    alwaysIndexable: true,
    seoTitle: 'Teacher Professional Development Resources Kenya | Mwalimu Hub Library',
    seoDescription:
      'Explore teacher professional development guides, classroom leadership toolkits, and reflective practice resources for Kenyan educators on Mwalimu Hub Library.',
    h1: 'Teacher Professional Development Resources',
    intro:
      'Toolkits, leadership guides, digital pedagogy playbooks, and mentoring materials helping Kenyan educators grow professionally.',
    whoBenefits: [
      'Practicing teachers advancing classroom management and assessment skills',
      'School administrators running internal staff workshops',
      'Mentors supporting newly posted educators',
    ],
    cbcGradesSummary: 'Designed for educators across Pre-Primary, Primary, Junior, and Senior levels.',
    learningAreasSummary: 'Instructional leadership, CBC assessment literacy, inclusive education, and edtech.',
    purchaseHowTo:
      'Review outcomes and seller pricing before unlocking resources via M-Pesa inside Mwalimu Hub Library.',
    sections: [
      {
        heading: 'Supporting Continuous Educator Growth in Kenya',
        paragraphs: [
          'Classroom expectations continue evolving as Kenyan schools deepen Competency-Based Curriculum (CBC) implementation and digital assessment workflows. Professional development resources help teachers stay confident with inclusive instruction, formative rubrics, and collaborative planning.',
        ],
        bullets: [
          'Practical school-based workshop guides for Heads of Departments and Directors of Studies.',
          'Classroom management and learner-engagement strategies adaptable to large classes.',
          'Reflective practice templates that connect daily lesson delivery with professional growth.',
        ],
      },
      {
        heading: 'How to Pair TPD Guides with School Workflows',
        paragraphs: [
          'Schools using Mwalimu Hub combine educator guides with structured classroom tools in the Teacher’s Workspace, including schemes of work, lesson plans, and termly assessment tracking. Teachers can also open Wafula AI for quick pedagogy brainstorming.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Do teacher development resources include online courses?',
        answer:
          'Self-paced courses are grouped under Teacher E-Courses, while toolkits, handbooks, and leadership playbooks appear on this page.',
      },
      {
        question: 'Can school leaders browse these guides without signing in?',
        answer:
          'Yes. Anyone can read this overview and view published resource summaries before signing in with a separate Library email account to save or unlock materials.',
      },
    ],
    relatedCategorySlugs: ['teacher-courses', 'online-courses', 'cbc-curriculum', 'schemes-of-work'],
    keywordsHint: ['teacher professional development Kenya', 'TPD guides', 'educator toolkits'],
  },
  {
    id: 'teacher_courses',
    audience: 'teaching',
    slug: 'teacher-courses',
    path: '/library/teacher-courses',
    label: 'Teacher E-Courses',
    shortLabel: 'Teacher Courses',
    alwaysIndexable: true,
    seoTitle: 'Teacher E-Courses & Online Training Kenya | Mwalimu Hub Library',
    seoDescription:
      'Join self-paced teacher e-courses covering CBC pedagogy, digital literacy, and educational technology on Mwalimu Hub Library.',
    h1: 'E-Courses for Kenyan Teachers',
    intro:
      'Practical online courses tailored for teachers building classroom technology fluency, assessment proficiency, and CBC instructional design skills.',
    whoBenefits: [
      'Teachers strengthening digital literacy and online assessment workflows',
      'School leaders adopting modern educational technology tools',
      'Educators seeking flexible self-paced professional learning',
    ],
    cbcGradesSummary: 'Educator-level professional courses across all school tiers.',
    learningAreasSummary: 'Digital literacy, CBC pedagogy, classroom technology, and leadership.',
    purchaseHowTo:
      'Sign in with your Mwalimu Hub Library email, inspect the course syllabus and fee in KES, and click Join a Course to enrol via M-Pesa.',
    sections: [
      {
        heading: 'Flexible Self-Paced Training Built for Busy Teachers',
        paragraphs: [
          'Between classroom lessons, marking, and co-curricular duties, teachers need focused training that fits around school timetables. Teacher E-Courses on Mwalimu Hub Library organize practical modules you can revisit on mobile phones, tablets, or desktop computers.',
        ],
        bullets: [
          'Clear syllabus, target educator level, and KES fee displayed before enrolment.',
          'Protected course access linked directly to your Library email account.',
          'Practical focus areas spanning CBC assessment literacy, lesson design, and digital tools.',
        ],
      },
    ],
    faqs: [
      {
        question: 'How do I join a teacher e-course?',
        answer:
          'Select any published course, review its learning outcomes and KES price, sign in with your email, and complete enrolment via M-Pesa STK Push or SMS code.',
      },
      {
        question: 'Are teacher e-courses different from general online courses?',
        answer:
          'Yes. Teacher E-Courses focus specifically on pedagogy, classroom leadership, and instructional tools for educators, while Online Courses brings together both teacher and learner programmes.',
      },
    ],
    relatedCategorySlugs: ['teacher-development', 'online-courses', 'cbc-curriculum', 'lesson-plans'],
    keywordsHint: ['online teacher training Kenya', 'teacher e-courses', 'CBC online courses'],
  },
  {
    id: 'online_courses',
    audience: 'teaching',
    slug: 'online-courses',
    path: '/library/online-courses',
    label: 'Online Courses',
    shortLabel: 'Courses',
    alwaysIndexable: true,
    seoTitle: 'Online Courses & Digital Learning Kenya | Mwalimu Hub Library',
    seoDescription:
      'Explore online teacher training, digital literacy, and learner e-courses built for Kenya on Mwalimu Hub Library by Hart Technologies.',
    h1: 'E-Courses & Online Learning on Mwalimu Hub',
    intro:
      'Self-paced online courses covering CBC pedagogy, digital literacy, educational technology, and foundational study skills for Kenyan educators and learners.',
    whoBenefits: [
      'Teachers strengthening digital literacy and CBC classroom skills',
      'School leaders adopting modern educational technology workflows',
      'Learners building foundational study and digital skills',
    ],
    cbcGradesSummary: 'Educator professional development and applicable learner levels stated per course.',
    learningAreasSummary: 'Digital literacy, CBC assessment practices, classroom technology, and study skills.',
    purchaseHowTo:
      'Review the course syllabus, learning outcomes, and enrolment fee in KES on each course page. Sign in with your Library email to enrol via M-Pesa.',
    sections: [
      {
        heading: 'One Hub for Educator & Learner Online Courses',
        paragraphs: [
          'This hub organizes published self-paced courses across Mwalimu Hub Library, linking directly to specialized educator tracks under Teacher E-Courses and student-focused programmes under Learner E-Courses.',
          'Each course displays its syllabus overview, expected outcomes, intended audience, and transparent KES pricing before you enrol.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Are course materials protected?',
        answer:
          'Yes. Enrolled course modules stay linked to your Public Library email account and are protected against unauthorized redistribution.',
      },
      {
        question: 'Do I need a school account to explore online courses?',
        answer:
          'No. You can browse published course descriptions openly. Enrolling uses a separate Mwalimu Hub Library email login.',
      },
    ],
    relatedCategorySlugs: ['teacher-courses', 'learner-courses', 'teacher-development', 'study-notes'],
    keywordsHint: ['online courses Kenya', 'digital literacy courses', 'educational technology courses'],
  },
  {
    id: 'teacher_resources',
    audience: 'teaching',
    slug: 'other-instructional',
    path: '/library/other-instructional',
    label: 'Other Instructional Materials',
    shortLabel: 'Instructional',
    seoTitle: 'Other Instructional Materials Kenya | Mwalimu Hub Library',
    seoDescription:
      'Browse specialized instructional handbooks, club guides, and classroom management materials from the Mwalimu Hub educator community.',
    h1: 'Other Instructional Materials for Educators',
    intro:
      'Additional classroom handbooks, co-curricular guides, club resources, and specialized materials shared by verified educators.',
    whoBenefits: [
      'Teachers leading clubs, mentorship programs, and remedial sessions',
      'School coordinators organizing co-curricular activities',
      'Educators seeking niche instructional resources',
    ],
    cbcGradesSummary: 'Applicable grades listed on each resource page.',
    learningAreasSummary: 'Co-curricular, guidance, leadership, and specialized teaching topics.',
    purchaseHowTo:
      'Browse descriptions freely and access free or seller-priced materials inside the protected in-app viewer.',
    faqs: [
      {
        question: 'Can educators share custom instructional materials?',
        answer:
          'Yes. Approved sellers can publish original instructional resources subject to platform rules.',
      },
    ],
    relatedCategorySlugs: ['teaching-aids', 'teaching-notes', 'teacher-development'],
    keywordsHint: ['instructional materials Kenya', 'classroom handbooks', 'teacher resources'],
  },

  // ---- B. LEARNING RESOURCES ----
  {
    id: 'digital_textbooks',
    audience: 'learning',
    slug: 'textbooks',
    path: '/library/textbooks',
    label: 'Textbooks',
    shortLabel: 'Textbooks',
    seoTitle: 'Digital Textbooks Kenya | CBC Coursebooks | Mwalimu Hub Library',
    seoDescription:
      'Discover digital textbooks and CBC coursebooks for Kenyan learners on Mwalimu Hub Library. View verified details, pricing in KES, and protected reader access.',
    h1: 'Digital Textbooks for Kenyan Learners',
    intro:
      'Structured coursebooks and digital textbook resources designed to support classroom learning and independent home study across Kenyan grade levels.',
    whoBenefits: [
      'Learners studying core subjects with clear chapters and exercises',
      'Parents purchasing convenient digital study references',
      'Schools supplementing library stock with verified digital titles',
    ],
    cbcGradesSummary: 'Covers published Pre-Primary, Primary, and Junior School grades.',
    learningAreasSummary: 'Core and optional CBC learning areas as published by authorized rights holders.',
    purchaseHowTo:
      'Confirm the publisher, grade level, and KES price before unlocking protected view-only access via M-Pesa STK Push or SMS confirmation code.',
    faqs: [
      {
        question: 'Are textbooks protected against unauthorized sharing?',
        answer:
          'Yes. Paid textbooks open inside Mwalimu Hub Library’s protected view-only reader to safeguard authors and publishers.',
      },
    ],
    relatedCategorySlugs: ['set-books', 'ebooks', 'study-notes'],
    keywordsHint: ['digital textbooks Kenya', 'CBC textbooks', 'online coursebooks Kenya'],
  },
  {
    id: 'set_books',
    audience: 'learning',
    slug: 'set-books',
    path: '/library/set-books',
    label: 'Set Books',
    shortLabel: 'Set Books',
    seoTitle: 'Set Books & Literature Guides Kenya | Mwalimu Hub Library',
    seoDescription:
      'Find Kenyan school set books, chapter summaries, character analyses, and literature revision guides on Mwalimu Hub Library.',
    h1: 'Set Books & Literature Study Guides',
    intro:
      'Verified literature set books, Fasihi guides, chapter-by-chapter analyses, themes, and essay preparation materials for Kenyan learners.',
    whoBenefits: [
      'Learners analyzing English and Kiswahili literature texts',
      'Language teachers guiding class discussions and essay writing',
      'Parents supporting literature revision at home',
    ],
    cbcGradesSummary: 'Junior School, Upper Primary, and secondary literature levels as published.',
    learningAreasSummary: 'English Literature, Kiswahili Fasihi, and reading comprehension.',
    purchaseHowTo:
      'Preview available excerpts freely and unlock full paid guides inside the protected reader using M-Pesa.',
    faqs: [
      {
        question: 'Do set book guides list which text they cover?',
        answer:
          'Yes. Every product page specifies the book title, author/publisher, and contents summary clearly.',
      },
    ],
    relatedCategorySlugs: ['textbooks', 'study-notes', 'past-papers'],
    keywordsHint: ['set books Kenya', 'set book guides', 'Fasihi study guides'],
  },
  {
    id: 'past_papers',
    audience: 'learning',
    slug: 'past-papers',
    path: '/library/past-papers',
    label: 'Past Examination Papers',
    shortLabel: 'Past Papers',
    seoTitle: 'Kenyan Past Examination Papers & CBC Revision | Mwalimu Hub Library',
    seoDescription:
      'Find Kenyan CBC past examination papers, practice tests, and marking guides organized by grade and subject on Mwalimu Hub Library.',
    h1: 'Kenyan Past Examination Papers & Practice Tests',
    intro:
      'Practice papers, topic revision questions, and accompanying guides built to help Kenyan learners build confidence ahead of termly assessments, KPSEA, and KJSEA.',
    whoBenefits: [
      'Learners preparing for termly assessments, KPSEA, and KJSEA',
      'Teachers sourcing topical revision questions and practice sets',
      'Parents guiding structured weekend and holiday revision',
    ],
    cbcGradesSummary: 'Published Primary and Junior School grades with past paper inventory.',
    learningAreasSummary:
      'Mathematics, English, Kiswahili, Integrated Science, Social Studies, Agriculture, Pre-Technical Studies, CRE/IRE, and more as published.',
    purchaseHowTo:
      'Filter by grade, subject, term, or pricing (Free & Paid). Access free papers immediately or unlock paid packs via M-Pesa STK Push or SMS code.',
    faqs: [
      {
        question: 'Do past papers include marking schemes?',
        answer:
          'Each listing clearly states whether a marking scheme or answer key is included in its contents description.',
      },
    ],
    relatedCategorySlugs: ['examinations', 'marking-schemes', 'revision-resources'],
    keywordsHint: ['Kenyan school past papers', 'CBC revision papers', 'KPSEA past papers', 'KJSEA practice'],
  },
  {
    id: 'examinations',
    audience: 'learning',
    slug: 'examinations',
    path: '/library/examinations',
    label: 'Termly Examinations',
    shortLabel: 'Exams',
    seoTitle: 'CBC Termly Examinations Kenya | Term 1, 2 & 3 | Mwalimu Hub Library',
    seoDescription:
      'Browse approved CBC termly examinations and assessment papers for Kenyan schools on Mwalimu Hub Library. Organized by grade, subject, term, and year.',
    h1: 'CBC Termly Examinations & Assessment Papers',
    intro:
      'Structured Term 1, Term 2, and Term 3 assessment papers prepared for Kenyan school testing, benchmarking, and formative evaluation.',
    whoBenefits: [
      'Directors of Studies coordinating opener, mid-term, and end-term exams',
      'Subject teachers running continuous assessment checks',
      'Learners and guardians reviewing examination formats',
    ],
    cbcGradesSummary: 'Published grade levels across Primary and Junior School assessments.',
    learningAreasSummary: 'All examinable CBC learning areas as contributed and approved.',
    purchaseHowTo:
      'Inspect the exam description, grade, term, academic year, and price in KES. Unlock full protected access through M-Pesa STK Push or Paybill/SMS verification.',
    faqs: [
      {
        question: 'Can schools pair examinations with Mwalimu Hub report cards?',
        answer:
          'Yes. Registered schools use Mwalimu Hub to record marks, compute CBC levels (EE1–BE2), and print merit lists and report cards.',
      },
    ],
    relatedCategorySlugs: ['past-papers', 'marking-schemes', 'revision-resources'],
    keywordsHint: ['CBC examinations Kenya', 'Grade 7 exams', 'Grade 8 exams', 'Term 3 assessment papers'],
  },
  {
    id: 'learner_revision',
    audience: 'learning',
    slug: 'revision-resources',
    path: '/library/revision-resources',
    label: 'Revision Papers',
    shortLabel: 'Revision',
    alwaysIndexable: true,
    seoTitle: 'CBC Revision Papers & Practice Packs Kenya | Mwalimu Hub Library',
    seoDescription:
      'Explore targeted CBC revision papers, holiday assignments, and topical practice packs for Kenyan learners on Mwalimu Hub Library.',
    h1: 'Revision Papers & Topical Practice Packs',
    intro:
      'Focused holiday assignments, topical drills, and structured revision booklets helping learners strengthen weak areas steadily.',
    whoBenefits: [
      'Learners completing holiday and weekend study routines',
      'Parents tracking structured home revision',
      'Teachers assigning remedial or enrichment practice',
    ],
    cbcGradesSummary: 'Published grades across Primary and Junior School.',
    learningAreasSummary: 'Core CBC learning areas with verified revision packs.',
    purchaseHowTo:
      'Browse free or seller-priced revision packs and unlock protected reading access via M-Pesa.',
    sections: [
      {
        heading: 'How Structured Revision Supports CBC Mastery',
        paragraphs: [
          'Effective CBC revision breaks big subjects into manageable topics so learners practice one competency at a time before attempting full termly or national practice exams.',
          'Pairing topical revision packs with marking schemes and concise study notes helps learners spot misconceptions early and build steady confidence.',
        ],
        bullets: [
          'Filter published packs by grade level, learning area, term, and Free or Paid pricing.',
          'Review each listing description to see what topics and answer guides are included.',
          'Use Wafula AI alongside revision papers for step-by-step explanations of tricky questions.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Are free revision papers available?',
        answer:
          'Yes, whenever educators publish free packs. Use the Free Only filter to view currently published free revision resources.',
      },
      {
        question: 'Do revision packs include answers?',
        answer:
          'Each resource summary states whether worked answers or marking schemes are bundled or available separately under Marking Schemes.',
      },
    ],
    relatedCategorySlugs: ['past-papers', 'marking-schemes', 'study-notes', 'ebooks'],
    keywordsHint: ['CBC revision papers Kenya', 'holiday assignments', 'topical revision'],
  },
  {
    id: 'marking_schemes',
    audience: 'learning',
    slug: 'marking-schemes',
    path: '/library/marking-schemes',
    label: 'Marking Schemes',
    shortLabel: 'Marking Schemes',
    alwaysIndexable: true,
    seoTitle: 'CBC Marking Schemes & Answer Guides Kenya | Mwalimu Hub Library',
    seoDescription:
      'Access verified marking schemes, worked solutions, and scoring rubrics for Kenyan examinations and past papers on Mwalimu Hub Library.',
    h1: 'Marking Schemes & Worked Answer Guides',
    intro:
      'Clear scoring keys, step-by-step worked solutions, and assessment rubrics supporting fair marking and learner self-correction.',
    whoBenefits: [
      'Teachers marking termly assessments accurately and efficiently',
      'Learners reviewing mistakes with worked step-by-step solutions',
      'Parents guiding supervised home marking',
    ],
    cbcGradesSummary: 'Matches published examination and revision paper levels.',
    learningAreasSummary: 'Core and optional examinable CBC learning areas.',
    purchaseHowTo:
      'Verify which paper or term a marking scheme matches in its description before completing purchase via M-Pesa.',
    sections: [
      {
        heading: 'Using Marking Schemes for Fair Assessment & Feedback',
        paragraphs: [
          'Consistent marking schemes show not just final answers, but also how method marks, reasoning steps, and rubric indicators are awarded. This saves teachers marking time while giving learners clear feedback on how to improve.',
        ],
        bullets: [
          'Match the exact grade, subject, term, and exam title listed on the product page.',
          'Review marking notes before administering timed classroom or home practice.',
          'Combine with Past Examination Papers and Termly Examinations for full practice sets.',
        ],
      },
    ],
    faqs: [
      {
        question: 'How do I confirm a marking scheme matches my exam?',
        answer:
          'Each listing states the grade, learning area, term, academic year, and linked exam details clearly before checkout.',
      },
      {
        question: 'Are marking schemes viewable on mobile phones?',
        answer:
          'Yes. Approved marking schemes open inside the protected in-app viewer on phones, tablets, and computers.',
      },
    ],
    relatedCategorySlugs: ['past-papers', 'examinations', 'revision-resources', 'study-notes'],
    keywordsHint: ['marking schemes Kenya', 'CBC answer guides', 'worked exam solutions'],
  },
  {
    id: 'study_notes',
    audience: 'learning',
    slug: 'study-notes',
    path: '/library/study-notes',
    label: 'Study Notes',
    shortLabel: 'Study Notes',
    alwaysIndexable: true,
    seoTitle: 'Student Study Notes & Summaries Kenya | Mwalimu Hub Library',
    seoDescription:
      'Discover concise student study notes, concept summaries, and revision booklets for Kenyan learners on Mwalimu Hub Library.',
    h1: 'Study Notes & Concise Concept Summaries',
    intro:
      'Learner-friendly topic summaries, formulas, diagrams, and quick-reference notes built for confident exam preparation.',
    whoBenefits: [
      'Learners revising key definitions and formulas quickly',
      'Parents helping children review daily lessons',
      'Study groups sharing verified reference material',
    ],
    cbcGradesSummary: 'Covers published Primary and Junior School levels.',
    learningAreasSummary: 'All core CBC learning areas as contributed by educators.',
    purchaseHowTo:
      'Open free study notes right away or unlock paid summaries via M-Pesa STK Push or SMS verification.',
    sections: [
      {
        heading: 'Built for Quick Review & Deeper Understanding',
        paragraphs: [
          'Good study notes distill complex strands into clean definitions, worked examples, labeled diagrams, and summary points that learners can review before quizzes or end-of-term assessments.',
          'Unlike teacher classroom notes, student study notes are written directly for independent revision and guided home study.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Are study notes separate from teaching notes?',
        answer:
          'Yes. Study notes are written directly for learner revision, while teaching notes focus on classroom lesson delivery.',
      },
      {
        question: 'Do I need a school login to browse study notes?',
        answer:
          'No. Visitors can browse published summaries openly and sign in with a separate Library email only when saving or unlocking items.',
      },
    ],
    relatedCategorySlugs: ['teaching-notes', 'revision-resources', 'ebooks', 'textbooks'],
    keywordsHint: ['study notes Kenya', 'CBC learner notes', 'revision summaries'],
  },
  {
    id: 'ebooks',
    audience: 'learning',
    slug: 'ebooks',
    path: '/library/ebooks',
    label: 'E-Books',
    shortLabel: 'E-Books',
    alwaysIndexable: true,
    seoTitle: 'Educational E-Books Kenya | Mwalimu Hub Library',
    seoDescription:
      'Browse educational e-books, storybooks, and digital reading titles for Kenyan learners on Mwalimu Hub Library.',
    h1: 'Educational E-Books & Digital Readers',
    intro:
      'Digital reading titles, supplementary readers, and educational e-books available inside Mwalimu Hub Library’s protected reader.',
    whoBenefits: [
      'Learners expanding reading fluency and general knowledge',
      'Families building affordable home digital libraries',
      'Teachers recommending supplementary reading titles',
    ],
    cbcGradesSummary: 'Age and grade guidance displayed clearly on each e-book listing.',
    learningAreasSummary: 'Reading, literacy, STEM enrichment, and general knowledge.',
    purchaseHowTo:
      'Check the author, copyright holder, and price in KES before reading inside the protected in-app viewer.',
    sections: [
      {
        heading: 'Safe Digital Reading for Kenyan Schools & Homes',
        paragraphs: [
          'Mwalimu Hub Library respects authors and publishers by opening paid e-books inside a protected view-only reader while clearly displaying copyright and author credits on every listing.',
          'Explore graded storybooks, literacy readers, and enrichment titles as approved publishers and educators add new releases.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Can e-books be read on mobile phones?',
        answer:
          'Yes. The protected in-app viewer works cleanly on mobile phones, tablets, and desktop browsers.',
      },
      {
        question: 'How are digital e-books organized?',
        answer:
          'Listings include grade or age guidance, learning area, publisher or author details, and clear KES pricing.',
      },
    ],
    relatedCategorySlugs: ['textbooks', 'set-books', 'study-notes', 'other-learning'],
    keywordsHint: ['educational ebooks Kenya', 'digital storybooks', 'school readers'],
  },
  {
    id: 'learner_courses',
    audience: 'learning',
    slug: 'learner-courses',
    path: '/library/learner-courses',
    label: 'Learner E-Courses',
    shortLabel: 'Learner Courses',
    alwaysIndexable: true,
    seoTitle: 'Online E-Courses for Learners Kenya | Mwalimu Hub Library',
    seoDescription:
      'Join structured online e-courses covering study skills, digital literacy, and CBC subject mastery for Kenyan learners on Mwalimu Hub Library.',
    h1: 'Online E-Courses for Kenyan Learners',
    intro:
      'Interactive, self-paced online courses helping learners master challenging concepts, study strategies, and foundational digital skills.',
    whoBenefits: [
      'Learners seeking guided revision beyond printed notes',
      'Parents supporting safe, curriculum-focused digital learning',
      'School clubs introducing coding and digital literacy',
    ],
    cbcGradesSummary: 'Target grade levels stated clearly on every course listing.',
    learningAreasSummary: 'Core CBC subjects, digital literacy, and exam preparation skills.',
    purchaseHowTo:
      'Review the syllabus and KES fee, sign in with your Library email, and click Join a Course to enrol via M-Pesa.',
    sections: [
      {
        heading: 'Guided Self-Paced Learning Beyond Static PDFs',
        paragraphs: [
          'Learner E-Courses organize concepts into clear sequential lessons so students can move at their own pace, revisit difficult sections, and build confident study habits with transparent parent oversight.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Do learner courses work on mobile devices?',
        answer:
          'Yes. Courses open directly inside the Mwalimu Hub Library viewer across phones and computers.',
      },
      {
        question: 'Are learner course accounts separate from school exam records?',
        answer:
          'Yes. Public Library enrolment uses a separate Library email login and never exposes private school records or exam results.',
      },
    ],
    relatedCategorySlugs: ['online-courses', 'study-notes', 'revision-resources', 'ebooks'],
    keywordsHint: ['learner e-courses Kenya', 'online revision courses', 'CBC digital learning'],
  },
  {
    id: 'general_education',
    audience: 'learning',
    slug: 'other-learning',
    path: '/library/other-learning',
    label: 'Other Learning Materials',
    shortLabel: 'Other Learning',
    alwaysIndexable: true,
    seoTitle: 'Other Learning Materials Kenya | Mwalimu Hub Library',
    seoDescription:
      'Explore supplementary worksheets, career guidance booklets, and general learning materials on Mwalimu Hub Library.',
    h1: 'Other Learning Materials & Reference Guides',
    intro:
      'Supplementary worksheets, career guidance booklets, life-skills resources, and general educational materials from the Mwalimu Hub community.',
    whoBenefits: [
      'Learners exploring enrichment topics beyond core exams',
      'Parents supporting holistic education at home',
      'Educators recommending cross-cutting reading materials',
    ],
    cbcGradesSummary: 'Grade suitability indicated per listing.',
    learningAreasSummary: 'Life skills, career guidance, enrichment reading, and general education.',
    purchaseHowTo:
      'Preview descriptions without signing in and unlock materials inside the protected in-app reader.',
    sections: [
      {
        heading: 'Enrichment, Life Skills & Career Guidance Resources',
        paragraphs: [
          'Holistic education reaches beyond core examinable subjects. This section gathers supplementary worksheets, mentorship handbooks, career pathway booklets, and general reference guides as approved contributors publish them.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Are listings reviewed before appearing publicly?',
        answer:
          'Yes. Only approved, published resources appear in the Public Library catalog, and pending or rejected submissions remain hidden.',
      },
      {
        question: 'What types of materials belong in Other Learning Materials?',
        answer:
          'Life-skills guides, career exploration booklets, enrichment worksheets, club handbooks, and cross-cutting educational references.',
      },
    ],
    relatedCategorySlugs: ['ebooks', 'study-notes', 'revision-resources', 'learner-courses'],
    keywordsHint: ['learning materials Kenya', 'supplementary worksheets', 'career guidance booklets'],
  },
] as const;

export const MARKETPLACE_AUDIENCE_BY_SLUG = new Map<string, MarketplaceAudienceConfig>(
  MARKETPLACE_AUDIENCES.map((a) => [a.slug, a])
);

export const MARKETPLACE_CATEGORY_BY_SLUG = new Map<string, MarketplaceCategoryConfig>(
  MARKETPLACE_CATEGORIES.map((c) => [c.slug, c])
);

export const MARKETPLACE_CATEGORY_BY_ID = new Map<string, MarketplaceCategoryConfig>(
  MARKETPLACE_CATEGORIES.map((c) => [c.id, c])
);

export function getMarketplaceAudienceBySlug(
  slug: string | undefined
): MarketplaceAudienceConfig | null {
  if (!slug) return null;
  return MARKETPLACE_AUDIENCE_BY_SLUG.get(slug.toLowerCase()) ?? null;
}

export function getMarketplaceCategoryBySlug(
  slug: string | undefined
): MarketplaceCategoryConfig | null {
  if (!slug) return null;
  return MARKETPLACE_CATEGORY_BY_SLUG.get(slug.toLowerCase()) ?? null;
}

export function getMarketplaceCategoryById(
  id: string | undefined
): MarketplaceCategoryConfig | null {
  if (!id) return null;
  return MARKETPLACE_CATEGORY_BY_ID.get(id) ?? null;
}

export function getCategoriesForAudience(
  audience: MarketplaceAudienceId
): readonly MarketplaceCategoryConfig[] {
  return MARKETPLACE_CATEGORIES.filter((c) => c.audience === audience);
}

export interface SeoProductInput {
  id: string;
  slug: string;
  title: string;
  shortDescription?: string;
  fullDescription?: string;
  category: string;
  audience?: string;
  gradeLevel?: string;
  learningArea?: string;
  term?: string;
  academicYear?: string;
  format?: string;
  contentsSummary?: string;
  learningOutcomes?: string;
  productType?: 'digital_download' | 'online_course' | 'digital_read';
  authorOrPublisher?: string;
  sellerName?: string;
  copyrightHolder?: string;
  thumbnailUrl?: string;
  accessModel?: string;
  priceKes: number;
  isPublished?: boolean;
  verificationStatus?: string;
  kicdApproved?: boolean;
  kicdApprovalRef?: string;
  isSponsored?: boolean;
  adType?: string;
  publishedAt?: string | null;
  updatedAt?: string;
}

function isSeoEligibleResource(r: {
  isPublished?: boolean;
  verificationStatus?: string;
}): boolean {
  return (
    r.isPublished !== false &&
    r.verificationStatus !== 'pending' &&
    r.verificationStatus !== 'rejected'
  );
}

export function isMarketplaceCourse(
  item: Pick<SeoProductInput, 'category' | 'productType'>
): boolean {
  return (
    item.category === 'online_courses' ||
    item.category === 'teacher_courses' ||
    item.category === 'learner_courses' ||
    item.productType === 'online_course'
  );
}

export function slugifyMarketplaceSegment(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);
}

export const RESERVED_MARKETPLACE_SLUGS = new Set<string>([
  'resource',
  'course',
  'resources',
  'courses',
  ...MARKETPLACE_AUDIENCES.map((a) => a.slug),
  ...MARKETPLACE_CATEGORIES.map((c) => c.slug),
]);

export function buildProductPath(
  item: Pick<SeoProductInput, 'id' | 'slug' | 'category' | 'productType'>
): string {
  const segment = encodeURIComponent(item.slug || item.id);
  return isMarketplaceCourse(item)
    ? `/library/course/${segment}`
    : `/library/resource/${segment}`;
}

export function buildProductCanonicalUrl(
  item: Pick<SeoProductInput, 'id' | 'slug' | 'category' | 'productType'>
): string {
  return `${CANONICAL_ORIGIN}${buildProductPath(item)}`;
}

export function buildProductSeoTitle(item: SeoProductInput): string {
  const parts = [item.title.trim()];
  if (item.term && !item.title.toLowerCase().includes(item.term.toLowerCase())) {
    parts.push(item.term);
  }
  const base = parts.join(' – ');
  const suffix = ' | Mwalimu Hub Library';
  if ((base + suffix).length <= 68) return base + suffix;
  return `${base.slice(0, 65 - 12)}… | Mwalimu Hub`;
}

export function buildProductSeoDescription(item: SeoProductInput): string {
  const raw = (item.shortDescription || item.fullDescription || '').replace(/\s+/g, ' ').trim();
  if (raw.length >= 60) return raw.slice(0, 160);
  const priceLabel = item.priceKes > 0 ? `KSh ${item.priceKes.toLocaleString('en-KE')}` : 'Free';
  const meta = [item.gradeLevel, item.learningArea, item.term, item.academicYear]
    .filter(Boolean)
    .join(' ');
  const composed = `${item.title}${meta ? ` (${meta})` : ''}. ${priceLabel} digital resource on ${MARKETPLACE_NAME} by ${BRAND_OWNER}.`;
  return composed.slice(0, 160);
}

export function buildProductJsonLd(item: SeoProductInput): Record<string, unknown> {
  const url = buildProductCanonicalUrl(item);
  const isCourse = isMarketplaceCourse(item);
  const description = buildProductSeoDescription(item);
  const image =
    item.thumbnailUrl && /^https?:\/\//i.test(item.thumbnailUrl)
      ? item.thumbnailUrl
      : DEFAULT_OG_IMAGE;
  const price = Math.max(0, Number(item.priceKes) || 0);
  const sellerName = item.sellerName || item.authorOrPublisher || BRAND_OWNER;

  const offer: Record<string, unknown> = {
    '@type': 'Offer',
    url,
    priceCurrency: 'KES',
    price: price.toFixed(2),
    availability: 'https://schema.org/InStock',
    seller: {
      '@type': 'Organization',
      name: sellerName,
    },
  };

  if (isCourse) {
    return {
      '@context': 'https://schema.org',
      '@type': 'Course',
      name: item.title,
      description,
      url,
      image,
      courseCode: item.id,
      inLanguage: 'en-KE',
      provider: {
        '@type': 'Organization',
        name: BRAND_OWNER,
        url: `${CANONICAL_ORIGIN}/`,
      },
      offers: offer,
    };
  }

  const productSchema: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: item.title,
    description,
    image,
    sku: item.id,
    url,
    brand: {
      '@type': 'Brand',
      name: MARKETPLACE_NAME,
    },
    category: getMarketplaceCategoryById(item.category)?.label || item.category,
    offers: offer,
  };

  // Only include documented KICD approval reference — never imply approval without proof.
  if (item.kicdApproved && item.kicdApprovalRef && item.kicdApprovalRef.trim()) {
    productSchema.additionalProperty = [
      {
        '@type': 'PropertyValue',
        name: 'KICD Approval Reference',
        value: item.kicdApprovalRef.trim(),
      },
    ];
  }

  return productSchema;
}

export function buildMarketplaceAudienceBreadcrumbJsonLd(
  audience: MarketplaceAudienceConfig
): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      {
        '@type': 'ListItem',
        position: 1,
        name: BRAND_SITE_NAME,
        item: `${CANONICAL_ORIGIN}/`,
      },
      {
        '@type': 'ListItem',
        position: 2,
        name: MARKETPLACE_NAME,
        item: `${CANONICAL_ORIGIN}/library`,
      },
      {
        '@type': 'ListItem',
        position: 3,
        name: audience.label,
        item: `${CANONICAL_ORIGIN}${audience.path}`,
      },
    ],
  };
}

export function buildMarketplaceBreadcrumbJsonLd(
  category: MarketplaceCategoryConfig | null,
  product?: SeoProductInput | null
): Record<string, unknown> {
  const items: Array<Record<string, unknown>> = [
    {
      '@type': 'ListItem',
      position: 1,
      name: BRAND_SITE_NAME,
      item: `${CANONICAL_ORIGIN}/`,
    },
    {
      '@type': 'ListItem',
      position: 2,
      name: MARKETPLACE_NAME,
      item: `${CANONICAL_ORIGIN}/library`,
    },
  ];
  if (category) {
    const audience = MARKETPLACE_AUDIENCES.find((a) => a.id === category.audience);
    if (audience) {
      items.push({
        '@type': 'ListItem',
        position: items.length + 1,
        name: audience.label,
        item: `${CANONICAL_ORIGIN}${audience.path}`,
      });
    }
    items.push({
      '@type': 'ListItem',
      position: items.length + 1,
      name: category.label,
      item: `${CANONICAL_ORIGIN}${category.path}`,
    });
  }
  if (product) {
    items.push({
      '@type': 'ListItem',
      position: items.length + 1,
      name: product.title,
      item: buildProductCanonicalUrl(product),
    });
  }
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items,
  };
}

export function buildCollectionPageJsonLd(
  category: MarketplaceCategoryConfig
): Record<string, unknown> {
  const canonicalUrl = `${CANONICAL_ORIGIN}${category.path}`;
  return {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    '@id': `${canonicalUrl}#collectionpage`,
    name: category.h1,
    description: category.seoDescription,
    url: canonicalUrl,
    inLanguage: 'en-KE',
    isPartOf: {
      '@type': 'WebSite',
      '@id': `${CANONICAL_ORIGIN}/#website`,
      name: BRAND_SITE_NAME,
      url: CANONICAL_ORIGIN,
    },
    publisher: {
      '@type': 'Organization',
      '@id': `${CANONICAL_ORIGIN}/#organization`,
      name: 'Hart Technologies Kenya',
      alternateName: BRAND_SITE_NAME,
      url: CANONICAL_ORIGIN,
    },
    about: {
      '@type': 'Thing',
      name: `${category.label} for Kenyan CBC Education`,
    },
  };
}

export function buildCategoryFaqJsonLd(
  entity: Pick<MarketplaceCategoryConfig, 'faqs'>
): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: entity.faqs.map((faq) => ({
      '@type': 'Question',
      name: faq.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: faq.answer,
      },
    })),
  };
}

export function buildMarketplaceCategoryStatus(
  resources: ReadonlyArray<{
    category: string;
    isPublished?: boolean;
    verificationStatus?: string;
    updatedAt?: string;
  }>
): Array<{
  config: MarketplaceCategoryConfig;
  count: number;
  isIndexable: boolean;
  lastmod: string | null;
}> {
  return MARKETPLACE_CATEGORIES.map((config) => {
    const matching = resources.filter(
      (r) => isSeoEligibleResource(r) && r.category === config.id
    );
    const lastmod =
      matching
        .map((r) => (r.updatedAt ? String(r.updatedAt).slice(0, 10) : ''))
        .filter(Boolean)
        .sort()
        .pop() || null;
    return {
      config,
      count: matching.length,
      isIndexable: matching.length > 0,
      lastmod,
    };
  });
}

export function buildMarketplaceAudienceStatus(
  resources: ReadonlyArray<{
    category: string;
    audience?: string;
    isPublished?: boolean;
    verificationStatus?: string;
    updatedAt?: string;
  }>
): Array<{
  config: MarketplaceAudienceConfig;
  count: number;
  isIndexable: boolean;
  lastmod: string | null;
}> {
  return MARKETPLACE_AUDIENCES.map((config) => {
    const catIds = new Set(getCategoriesForAudience(config.id).map((c) => c.id));
    const matching = resources.filter((r) => {
      if (!isSeoEligibleResource(r)) return false;
      if (r.audience === 'both' || r.audience === config.id) return true;
      return catIds.has(r.category as MarketplaceCategoryId);
    });
    const lastmod =
      matching
        .map((r) => (r.updatedAt ? String(r.updatedAt).slice(0, 10) : ''))
        .filter(Boolean)
        .sort()
        .pop() || null;
    return {
      config,
      count: matching.length,
      isIndexable: matching.length > 0,
      lastmod,
    };
  });
}

export function isDuplicateFilterQuery(searchParams: URLSearchParams | string): boolean {
  const params =
    typeof searchParams === 'string' ? new URLSearchParams(searchParams) : searchParams;
  const noisyKeys = [
    'sort',
    'q',
    'pricing',
    'verified',
    'utm_source',
    'utm_medium',
    'utm_campaign',
    'ref',
    'page',
  ];
  return noisyKeys.some((k) => {
    const val = params.get(k);
    return Boolean(val && val.trim());
  });
}
