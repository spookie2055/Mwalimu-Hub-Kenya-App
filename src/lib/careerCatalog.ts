export interface CareerDetailProfile {
  id: string;
  title: string;
  pathway: string;
  tagline: string;
  overview: string;
  dayToDay: string[];
  seniorTracks: string[];
  keySubjects: string[];
  kenyanInstitutions: string[];
  starterSteps: string[];
}

const CAREER_PROFILES: CareerDetailProfile[] = [
  {
    id: 'software-data-engineering',
    title: 'Software & Data Engineering',
    pathway: 'STEM Pathway',
    tagline: 'Design apps, digital systems, and smart data tools that solve everyday problems.',
    overview:
      'Software and data engineers build mobile apps, school and banking platforms, and data systems that help organizations make decisions faster and more accurately.',
    dayToDay: [
      'Write and test clean code for web, mobile, or cloud systems',
      'Analyze data patterns and build dashboards or automated workflows',
      'Collaborate with designers, teachers, engineers, and product teams',
    ],
    seniorTracks: ['Pure Sciences', 'Applied Sciences', 'Technical Studies (Computer Studies)'],
    keySubjects: ['MAT', 'COMP', 'PHY', 'ENG'],
    kenyanInstitutions: [
      'University of Nairobi (BSc Computer Science / Informatics)',
      'JKUAT & Dedan Kimathi University (Software Engineering / Data Science)',
      'Strathmore University & Multimedia University of Kenya',
      'Kenya Coast National Polytechnic & TVET ICT Diploma Centres',
    ],
    starterSteps: [
      'Practice Mathematics problem-solving daily — algebra and logic are the core.',
      'Try building a small project in Scratch, Python, or HTML with a school club.',
      'Keep Computer Studies / Pre-Technical Studies and Physics scores above 70%.',
    ],
  },
  {
    id: 'medicine-nursing',
    title: 'Medicine & Nursing',
    pathway: 'STEM Pathway',
    tagline: 'Care for patients, diagnose illnesses, and strengthen community healthcare.',
    overview:
      'Doctors, clinical officers, nurses, and pharmacists protect human health through diagnosis, patient care, surgery, research, and public health outreach.',
    dayToDay: [
      'Examine patients, interpret lab results, and plan treatment carefully',
      'Coordinate with nurses, lab technicians, and pharmacists in hospitals or clinics',
      'Educate families on nutrition, immunization, and disease prevention',
    ],
    seniorTracks: ['Pure Sciences (Biology, Chemistry, Physics)', 'Home Science / Health'],
    keySubjects: ['BIO', 'CHE', 'MAT', 'ENG'],
    kenyanInstitutions: [
      'University of Nairobi, Moi University & Kenyatta University (MBChB / Nursing)',
      'JKUAT & Maseno University (Medical Laboratory & Public Health)',
      'Kenya Medical Training College — KMTC (Nursing, Clinical Medicine, Pharmacy)',
    ],
    starterSteps: [
      'Build strong foundations in Integrated Science, Agriculture, and Mathematics now.',
      'Practice neat lab observation notes and clear English communication.',
      'Join First Aid, St John Ambulance, or school health clubs.',
    ],
  },
  {
    id: 'civil-electrical-engineering',
    title: 'Civil & Electrical Engineering',
    pathway: 'STEM Pathway',
    tagline: 'Build roads, bridges, clean water systems, solar grids, and smart machines.',
    overview:
      'Engineers apply mathematics and physics to design safe infrastructure, power networks, industrial equipment, and sustainable energy across Kenya.',
    dayToDay: [
      'Sketch structural or electrical blueprints and calculate load safety',
      'Inspect construction sites, power lines, or factory machinery',
      'Test materials, troubleshoot faults, and manage project budgets',
    ],
    seniorTracks: ['Pure Sciences', 'Technical Studies (Building, Electricity, Metalwork)'],
    keySubjects: ['MAT', 'PHY', 'CHE', 'PRE', 'TECH'],
    kenyanInstitutions: [
      'University of Nairobi & Technical University of Kenya (Civil / Electrical Eng.)',
      'JKUAT & Moi University (Mechanical, Mechatronics & Geospatial Eng.)',
      'National Polytechnics (Kisumu, Eldoret, Nyeri) for Artisan & Diploma Engineering',
    ],
    starterSteps: [
      'Master Mathematics geometry, measurements, and ratios early.',
      'Take Pre-Technical Studies practical tasks seriously — sketching matters.',
      'Observe how bridges, solar panels, and wiring work around your community.',
    ],
  },
  {
    id: 'agribusiness-food-science',
    title: 'Agri-Business & Food Science',
    pathway: 'STEM Pathway',
    tagline: 'Modernize farming, food processing, veterinary care, and climate-smart harvests.',
    overview:
      'Modern agricultural scientists and agri-preneurs combine biology, soil science, and business skills to raise yields, preserve food safely, and build profitable farms.',
    dayToDay: [
      'Test soil health, irrigation plans, and drought-resilient crop varieties',
      'Design safe food processing, dairy quality, or animal nutrition programs',
      'Manage farm supply chains, pricing, and cooperative exports',
    ],
    seniorTracks: ['Applied Sciences (Agriculture, Biology)', 'Business Studies'],
    keySubjects: ['AGR', 'BIO', 'CHE', 'MAT', 'BUS'],
    kenyanInstitutions: [
      'Egerton University & University of Eldoret (Agri-Business & Food Science)',
      'JKUAT & University of Nairobi (Agricultural Engineering & Veterinary Medicine)',
      'Bukura Agricultural College & Dairy Training Institute (Naivasha)',
    ],
    starterSteps: [
      'Excel in Agriculture and Integrated Science projects at school.',
      'Track costs and yields on a small kitchen garden or poultry trial at home.',
      'Read about value-addition like yoghurt, flour milling, and solar drying.',
    ],
  },
  {
    id: 'actuarial-science-finance',
    title: 'Actuarial Science & Finance',
    pathway: 'STEM Pathway',
    tagline: 'Use mathematics and statistics to guide investments, insurance, and banking.',
    overview:
      'Actuaries, financial analysts, and economists measure financial risk, design fair insurance and pension plans, and help businesses grow sustainably.',
    dayToDay: [
      'Model risk probabilities and financial trends using spreadsheets and code',
      'Prepare clear investment, budget, or audit briefings for decision makers',
      'Track economic data, inflation, and market performance',
    ],
    seniorTracks: ['Pure Sciences (Mathematics)', 'Business & Economics'],
    keySubjects: ['MAT', 'BUS', 'COMP', 'ENG'],
    kenyanInstitutions: [
      'University of Nairobi & Strathmore University (Actuarial Science / Finance)',
      'Kenyatta University, JKUAT & Maseno University',
      'KASNEB (CPA & Certified Investment & Financial Analysts)',
    ],
    starterSteps: [
      'Aim for top marks in Mathematics percentages, ratios, and probability.',
      'Learn clean spreadsheet budgeting and compare everyday prices smartly.',
      'Sharpen written and spoken English to explain numbers clearly.',
    ],
  },
  {
    id: 'law-public-policy',
    title: 'Law & Public Policy',
    pathway: 'Social Sciences Pathway',
    tagline: 'Advocate for justice, draft fair policies, and protect citizens’ rights.',
    overview:
      'Lawyers, magistrates, and policy analysts interpret the constitution, resolve disputes peacefully, advise organizations, and shape laws that serve society.',
    dayToDay: [
      'Research statutes, legal precedents, and constitutional principles',
      'Draft clear legal briefs, contracts, and persuasive arguments',
      'Represent clients in court, mediation rooms, or county assemblies',
    ],
    seniorTracks: ['Humanities & Business Studies (History, CRE/IRE/HRE, Literature)'],
    keySubjects: ['ENG', 'KIS', 'SST', 'HIST', 'CRE'],
    kenyanInstitutions: [
      'University of Nairobi, Kenyatta University & Moi University (LL.B.)',
      'Strathmore Law School & Riara University',
      'Kenya School of Law (Advocates Training Programme)',
    ],
    starterSteps: [
      'Read newspapers and storybooks widely to build strong English & Kiswahili vocabulary.',
      'Join school debate, drama, or student leadership council.',
      'Practice summarizing both sides of an issue calmly and logically.',
    ],
  },
  {
    id: 'journalism-media',
    title: 'Journalism & Media',
    pathway: 'Social Sciences Pathway',
    tagline: 'Investigate real stories and communicate truth across radio, TV, print, and digital.',
    overview:
      'Journalists, editors, and communications specialists research events, interview communities, verify facts, and produce trusted news and documentaries.',
    dayToDay: [
      'Interview sources, verify facts, and write clear articles or scripts',
      'Record audio podcasts, video segments, or live community reports',
      'Edit stories to meet deadlines while upholding ethics and accuracy',
    ],
    seniorTracks: ['Languages & Literature (English, Kiswahili, Foreign Languages)'],
    keySubjects: ['ENG', 'KIS', 'LIT', 'SST', 'CAS'],
    kenyanInstitutions: [
      'University of Nairobi (School of Journalism)',
      'Daystar University, Moi University & Multimedia University of Kenya',
      'Kenya Institute of Mass Communication (KIMC)',
    ],
    starterSteps: [
      'Write short weekly articles or reflections on school events.',
      'Practice reading aloud smoothly in both English and Kiswahili.',
      'Learn basic smartphone photography and clear audio recording.',
    ],
  },
  {
    id: 'teaching-education-leadership',
    title: 'Teaching & Education Leadership',
    pathway: 'Social Sciences Pathway',
    tagline: 'Mentor learners, design engaging lessons, and lead thriving schools.',
    overview:
      'Teachers, curriculum developers, and education administrators unlock potential across every subject, guiding learners through CBC competencies and life choices.',
    dayToDay: [
      'Plan interactive lessons, practical tasks, and fair assessments',
      'Spot learners who need extra support early and coach them forward',
      'Partner with parents and school teams to build supportive classrooms',
    ],
    seniorTracks: ['Languages, Humanities, Sciences, or Applied Teaching Specializations'],
    keySubjects: ['ENG', 'KIS', 'MAT', 'SST'],
    kenyanInstitutions: [
      'Kenyatta University, Moi University, Egerton & Maseno (B.Ed.)',
      'Kenya School of TVET & Teacher Training Colleges (DPTE / DECTE)',
    ],
    starterSteps: [
      'Help classmates understand tricky topics during revision groups.',
      'Practice organizing neat study summaries and visual diagrams.',
      'Develop patience, active listening, and reliable preparation habits.',
    ],
  },
  {
    id: 'hospitality-diplomacy',
    title: 'Hospitality & Diplomacy',
    pathway: 'Social Sciences Pathway',
    tagline: 'Connect cultures through tourism management, culinary leadership, and international relations.',
    overview:
      'Hospitality managers, tour directors, and diplomats welcome global visitors, manage hotels and airlines, or represent Kenya in international affairs.',
    dayToDay: [
      'Coordinate guest experiences, events, and multilingual communication',
      'Oversee hotel operations, safety standards, and team schedules',
      'Build partnerships across tourism boards, embassies, or NGOs',
    ],
    seniorTracks: ['Languages', 'Humanities & Business Studies', 'Home Science'],
    keySubjects: ['ENG', 'KIS', 'SST', 'GEO', 'BUS'],
    kenyanInstitutions: [
      'Kenya Utalii College (Hospitality, Tours & Culinary Management)',
      'Moi University, Kenyatta University & USIU-Africa (International Relations / Tourism)',
    ],
    starterSteps: [
      'Strengthen conversational English, Kiswahili, and geography of Kenya.',
      'Practice polite, confident public speaking and teamwork.',
      'Stay curious about global cultures, conservation, and service quality.',
    ],
  },
  {
    id: 'economics-business-management',
    title: 'Economics & Business Management',
    pathway: 'Social Sciences Pathway',
    tagline: 'Launch enterprises, manage teams, and grow sustainable companies.',
    overview:
      'Business leaders, marketers, supply-chain planners, and entrepreneurs turn ideas into real services, create jobs, and manage resources wisely.',
    dayToDay: [
      'Analyze customer needs, pricing, and revenue forecasts',
      'Lead operations, procurement, and customer service teams',
      'Negotiate partnerships and plan long-term growth strategies',
    ],
    seniorTracks: ['Humanities & Business Studies', 'Mathematics'],
    keySubjects: ['BUS', 'MAT', 'ENG', 'SST'],
    kenyanInstitutions: [
      'University of Nairobi, Kenyatta University & Strathmore Business School',
      'KCA University & Kenya Institute of Management',
      'TVET Business & Entrepreneurship Diploma Colleges',
    ],
    starterSteps: [
      'Practice keeping simple records of income, expenses, and savings.',
      'Build confidence in Mathematics percentages and clear persuasive writing.',
      'Observe what local shops or services do well for their customers.',
    ],
  },
  {
    id: 'architecture-product-design',
    title: 'Architecture & Product Design',
    pathway: 'Arts & Sports Pathway',
    tagline: 'Imagine and draw functional buildings, schools, furniture, and everyday tools.',
    overview:
      'Architects and industrial designers blend artistic vision, geometry, and environmental sense to design spaces and objects people love to use.',
    dayToDay: [
      'Sketch concepts by hand and build 3D models or CAD drawings',
      'Choose durable, eco-friendly local materials and plan lighting/ventilation',
      'Present designs clearly to clients and construction engineers',
    ],
    seniorTracks: ['Visual Arts', 'Pre-Technical & Drawing', 'Mathematics & Physics'],
    keySubjects: ['CAS', 'ART', 'MAT', 'PRE', 'PHY'],
    kenyanInstitutions: [
      'University of Nairobi & JKUAT (B.Arch & Landscape Architecture)',
      'Technical University of Kenya (Design & Built Environment)',
    ],
    starterSteps: [
      'Keep a small sketchbook to draw buildings, objects, and perspective scenes.',
      'Combine Creative Arts with strong Mathematics geometry & Pre-Technical drawing.',
    ],
  },
  {
    id: 'digital-media-film',
    title: 'Digital Media & Film',
    pathway: 'Arts & Sports Pathway',
    tagline: 'Tell memorable visual stories through animation, film directing, and graphic design.',
    overview:
      'Filmmakers, animators, sound designers, and graphic illustrators shape Kenya’s fast-growing creative economy across cinema, advertising, and education.',
    dayToDay: [
      'Storyboard scenes, frame camera shots, and direct actors or voice talent',
      'Edit video, motion graphics, lighting, and soundtracks',
      'Design posters, brand identities, and engaging educational media',
    ],
    seniorTracks: ['Performing Arts', 'Visual Arts', 'Computer & Media Studies'],
    keySubjects: ['CAS', 'ART', 'MUS', 'ENG', 'KIS'],
    kenyanInstitutions: [
      'Kenya Institute of Mass Communication (KIMC)',
      'Kenyatta University (Film & Theatre Arts) & Multimedia University',
      'Africa Digital Media Institute (ADMI)',
    ],
    starterSteps: [
      'Practice drawing storyboards or short 1-minute script ideas.',
      'Observe how lighting, framing, and music change the mood of a story.',
    ],
  },
  {
    id: 'sports-science-coaching',
    title: 'Sports Science & Coaching',
    pathway: 'Arts & Sports Pathway',
    tagline: 'Train athletes, protect fitness, and manage competitive sports programs.',
    overview:
      'Sports scientists, physiotherapists, PE educators, and coaches combine anatomy, nutrition, and tactical training to help athletes perform safely at their best.',
    dayToDay: [
      'Design conditioning drills, recovery routines, and injury-prevention plans',
      'Analyze athlete biomechanics, stamina, and match tactics',
      'Organize school, club, or national tournaments and wellness workshops',
    ],
    seniorTracks: ['Sports Science & Physical Education', 'Biology & Applied Sciences'],
    keySubjects: ['CAS', 'PHE', 'BIO', 'INT'],
    kenyanInstitutions: [
      'Kenyatta University (Recreation & Sports Science)',
      'Masinde Muliro University & University of Eldoret',
      'KMTC (Physiotherapy & Occupational Therapy)',
    ],
    starterSteps: [
      'Stay active in athletics, football, netball, or swimming at school.',
      'Connect PE lessons with Biology topics on muscles, breathing, and nutrition.',
    ],
  },
  {
    id: 'fashion-culinary-arts',
    title: 'Fashion & Culinary Arts',
    pathway: 'Arts & Sports Pathway',
    tagline: 'Craft original textiles, clothing lines, nutrition plans, and memorable cuisine.',
    overview:
      'Fashion designers, textile technologists, and executive chefs turn cultural heritage, colour theory, and food science into thriving creative brands.',
    dayToDay: [
      'Sketch garment patterns, select fabrics, and oversee tailoring quality',
      'Develop balanced menus, test recipes, and manage kitchen hygiene',
      'Market collections or food products to boutiques, hotels, and events',
    ],
    seniorTracks: ['Visual Arts', 'Home Science & Culinary Arts', 'Business Studies'],
    keySubjects: ['CAS', 'HOME', 'ART', 'BUS'],
    kenyanInstitutions: [
      'Kenya Utalii College & Technical University of Kenya (Fashion & Textiles)',
      'Kenyatta University (Fashion Design & Marketing)',
      'Evelyn College of Design & National Polytechnics',
    ],
    starterSteps: [
      'Build neat practical craft, sewing, or home nutrition skills at school.',
      'Keep a portfolio notebook of colour combinations, fabric swatches, or recipes.',
    ],
  },
  {
    id: 'entrepreneurship-business',
    title: 'Entrepreneurship & Business',
    pathway: 'Multi-Pathway Exploration',
    tagline: 'Spot practical needs in your community and build sustainable solutions.',
    overview:
      'Entrepreneurs combine numeracy, communication, and persistence to turn everyday skills—from tech and farming to design and retail—into lasting businesses.',
    dayToDay: [
      'Listen to customers, test new ideas, and refine products',
      'Track daily cashflow, inventory, and savings consistently',
      'Market reliably and deliver on promises to earn repeat trust',
    ],
    seniorTracks: ['Humanities & Business Studies', 'Applied Sciences', 'Technical Studies'],
    keySubjects: ['MAT', 'ENG', 'BUS', 'PRE'],
    kenyanInstitutions: [
      'University of Nairobi, Strathmore & Kenyatta University',
      'TVET Youth Polytechnics & Business Incubation Hubs',
    ],
    starterSteps: [
      'Keep Mathematics, English, and Kiswahili solid — every business relies on all three.',
      'Practice planning small school club projects with clear roles and budgets.',
    ],
  },
  {
    id: 'health-community-service',
    title: 'Health & Community Service',
    pathway: 'Multi-Pathway Exploration',
    tagline: 'Improve wellbeing across schools, clinics, and local communities.',
    overview:
      'Community health officers, nutritionists, and social workers bridge healthcare and social support so families thrive.',
    dayToDay: [
      'Run community nutrition, hygiene, and preventive health sessions',
      'Connect families to clinics, counselling, and school support',
      'Keep clear field records to measure community progress',
    ],
    seniorTracks: ['Applied Sciences', 'Humanities & Social Work'],
    keySubjects: ['INT', 'AGR', 'SST', 'ENG', 'KIS'],
    kenyanInstitutions: [
      'KMTC (Community Health & Nutrition)',
      'Kenyatta University, Maseno & Moi University (Public Health / Social Work)',
    ],
    starterSteps: [
      'Take Integrated Science and Social Studies projects seriously.',
      'Volunteer in school peer-counselling, environment, or hygiene clubs.',
    ],
  },
];

function normalizeToken(val: string): string {
  return val.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

export function lookupCareerProfile(
  careerTitle: string,
  pathwayHint?: string
): CareerDetailProfile {
  const norm = normalizeToken(careerTitle);

  const exact = CAREER_PROFILES.find(
    (item) => normalizeToken(item.title) === norm || norm.includes(normalizeToken(item.title))
  );
  if (exact) return exact;

  // Smart keyword matching for Senior School Career list variations
  const keywordMap: Array<{ keywords: string[]; id: string }> = [
    { keywords: ['software', 'data', 'coding', 'computer', 'ai', 'cyber'], id: 'software-data-engineering' },
    { keywords: ['medicine', 'nursing', 'health', 'clinical', 'pharmacy', 'doctor'], id: 'medicine-nursing' },
    { keywords: ['civil', 'electrical', 'mechanical', 'engineering', 'renewable', 'energy'], id: 'civil-electrical-engineering' },
    { keywords: ['agri', 'food', 'farm', 'veterinary', 'horticulture'], id: 'agribusiness-food-science' },
    { keywords: ['actuarial', 'finance', 'accounting', 'bank'], id: 'actuarial-science-finance' },
    { keywords: ['law', 'policy', 'advocate', 'legal', 'diplomacy'], id: 'law-public-policy' },
    { keywords: ['journalism', 'media', 'news', 'communications'], id: 'journalism-media' },
    { keywords: ['teaching', 'education', 'counsel'], id: 'teaching-education-leadership' },
    { keywords: ['hospitality', 'tourism', 'hotel'], id: 'hospitality-diplomacy' },
    { keywords: ['economics', 'business', 'management', 'human resource', 'marketing'], id: 'economics-business-management' },
    { keywords: ['architecture', 'product design', 'graphic', 'animation'], id: 'architecture-product-design' },
    { keywords: ['film', 'music', 'performing', 'digital media', 'theatre'], id: 'digital-media-film' },
    { keywords: ['sport', 'coach', 'physiotherapy', 'athletic'], id: 'sports-science-coaching' },
    { keywords: ['fashion', 'culinary', 'interior', 'chef', 'textile'], id: 'fashion-culinary-arts' },
    { keywords: ['entrepreneur'], id: 'entrepreneurship-business' },
    { keywords: ['community'], id: 'health-community-service' },
  ];

  for (const rule of keywordMap) {
    if (rule.keywords.some((kw) => norm.includes(kw))) {
      const hit = CAREER_PROFILES.find((p) => p.id === rule.id);
      if (hit) {
        return {
          ...hit,
          title: careerTitle.trim() || hit.title,
        };
      }
    }
  }

  return {
    id: norm.replace(/\s+/g, '-') || 'career-explorer',
    title: careerTitle.trim() || 'Career Pathway',
    pathway: pathwayHint?.trim() || 'CBC Senior School Pathway',
    tagline: 'Explore how your school subjects connect to real careers in Kenya and beyond.',
    overview: `${careerTitle} builds on steady mastery of your core CBC learning areas, practical school projects, and consistent study habits.`,
    dayToDay: [
      'Apply core subject knowledge to solve practical, real-world problems',
      'Work closely with teammates and communicate findings clearly',
      'Keep learning new tools and techniques as the field evolves',
    ],
    seniorTracks: [pathwayHint?.trim() || 'Core CBC Senior School Track'],
    keySubjects: ['ENG', 'KIS', 'MAT'],
    kenyanInstitutions: [
      'Kenyan Public & Private Universities (KUCCPS Degree & Diploma tracks)',
      'Kenya National Polytechnics & Accredited TVET Centres',
    ],
    starterSteps: [
      'Aim for Meeting or Exceeding Expectations (58%+) in your core subjects.',
      'Ask a subject teacher which Senior School elective best matches this career.',
    ],
  };
}
