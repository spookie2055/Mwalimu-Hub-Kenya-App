import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Express, Request, Response } from 'express';
import { buildAggregatedAiAnalytics } from './wafulaMetrics.ts';
import {
  generateWithOrchestration,
  type WafulaProviderMeta,
} from './wafulaProviders.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '..', '.data');
const RESOURCES_FILE = path.join(DATA_DIR, 'wafula_resources_store.json');
const PREFS_FILE = path.join(DATA_DIR, 'wafula_prefs_store.json');

export type TeacherResourceType = 'scheme_of_work' | 'lesson_plan';

export interface SchemeRow {
  id: string;
  week: number;
  lessonNumber: number;
  strand: string;
  subStrand: string;
  specificLearningOutcomes: string;
  learningExperiences: string;
  keyInquiryQuestions: string;
  coreCompetencies: string;
  values: string;
  pcis: string;
  learningResources: string;
  assessmentMethods: string;
  remarks: string;
}

export interface SchemeOfWorkPayload {
  gradeLevel: string;
  learningArea: string;
  term: string;
  weeks: number;
  lessonsPerWeek: number;
  lessonDurationMinutes: number;
  schoolName: string;
  teacherName: string;
  disclaimer: string;
  rows: SchemeRow[];
}

export interface LessonPlanPayload {
  identification: {
    teacherName: string;
    schoolName: string;
    gradeLevel: string;
    learningArea: string;
    strand: string;
    subStrand: string;
    durationMinutes: number;
    date: string;
    teachingApproach: string;
  };
  learningOutcomes: string;
  keyInquiryQuestion: string;
  requiredResources: string;
  previousKnowledge: string;
  introduction: string;
  developmentActivities: string;
  learnerParticipation: string;
  teacherActivities: string;
  differentiation: string;
  assessment: string;
  conclusion: string;
  reflectionFollowUp: string;
  disclaimer: string;
}

export interface SavedTeacherResource {
  id: string;
  schoolId: string | null;
  ownerUserId: string;
  ownerName: string;
  resourceType: TeacherResourceType;
  title: string;
  gradeLevel: string;
  learningArea: string;
  term: string;
  status: 'draft' | 'completed';
  payload: SchemeOfWorkPayload | LessonPlanPayload;
  createdAt: string;
  updatedAt: string;
}

function cleanStr(v: unknown, maxLen: number): string {
  if (typeof v !== 'string') return '';
  return v.replace(/\u0000/g, '').trim().slice(0, maxLen);
}

function loadJsonFile<T>(filePath: string, fallback: T): T {
  try {
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
    }
  } catch {
    // ignore corrupt JSON
  }
  return fallback;
}

function saveJsonFile<T>(filePath: string, data: T): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${filePath}.${Date.now()}.${crypto.randomBytes(2).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, filePath);
}

function extractJsonObject(raw: string): Record<string, unknown> | null {
  const cleaned = raw
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    const parsed = JSON.parse(cleaned);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        const parsed = JSON.parse(cleaned.slice(start, end + 1));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return parsed as Record<string, unknown>;
        }
      } catch {
        return null;
      }
    }
  }
  return null;
}

export interface EcosystemAuthVerifier {
  (req: Request): Promise<{
    ok: boolean;
    status: number;
    message?: string;
    user?: {
      userId: string;
      role: 'student' | 'teacher' | 'admin';
      schoolId: string | null;
      isPlatformAdmin: boolean;
      name: string;
    };
  }>;
}

export function registerWafulaEcosystemRoutes(
  app: Express,
  verifySession: EcosystemAuthVerifier,
  getProviderConfigs: () => Array<Omit<WafulaProviderMeta, 'credentialsConfigured'>>
): void {
  // ---------------------------------------------------------------------------
  // User Preferences: persistent Wafula minimize preference across sessions
  // ---------------------------------------------------------------------------
  app.get('/api/wafula/preferences', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    const store = loadJsonFile<Record<string, { mascotMinimized: boolean; updatedAt: string }>>(PREFS_FILE, {});
    const prefs = store[auth.user.userId] ?? { mascotMinimized: false, updatedAt: '' };
    res.json({ ok: true, preferences: prefs });
  });

  app.put('/api/wafula/preferences', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    const body = (req.body ?? {}) as { mascotMinimized?: unknown };
    const store = loadJsonFile<Record<string, { mascotMinimized: boolean; updatedAt: string }>>(PREFS_FILE, {});
    const updated = {
      mascotMinimized: Boolean(body.mascotMinimized),
      updatedAt: new Date().toISOString(),
    };
    store[auth.user.userId] = updated;
    saveJsonFile(PREFS_FILE, store);
    res.json({ ok: true, preferences: updated });
  });

  // ---------------------------------------------------------------------------
  // Aggregated AI Usage & Cost Monitoring (Admin only — ZERO learner chat text)
  // ---------------------------------------------------------------------------
  app.get('/api/wafula/admin/analytics', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (auth.user.role !== 'admin') {
      return void res.status(403).json({ error: 'Administrator access required.' });
    }
    const days = Number(req.query.days) || 30;
    res.json({ ok: true, analytics: buildAggregatedAiAnalytics(days) });
  });

  // ---------------------------------------------------------------------------
  // Teacher Productivity: Structured CBC Schemes of Work Generator
  // ---------------------------------------------------------------------------
  app.post('/api/wafula/generate/scheme', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (auth.user.role === 'student') {
      return void res.status(403).json({ error: 'Teacher or administrator account required.' });
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const gradeLevel = cleanStr(body.gradeLevel, 60);
    const learningArea = cleanStr(body.learningArea, 100);
    const term = cleanStr(body.term, 40) || 'Term 1';
    const weeks = Math.max(1, Math.min(14, Number(body.weeks) || 4));
    const lessonsPerWeek = Math.max(1, Math.min(8, Number(body.lessonsPerWeek) || 2));
    const lessonDurationMinutes = Math.max(20, Math.min(120, Number(body.lessonDurationMinutes) || 40));
    const strand = cleanStr(body.strand, 180);
    const subStrand = cleanStr(body.subStrand, 180);
    const specificLearningOutcomes = cleanStr(body.specificLearningOutcomes, 500);
    const learningResources = cleanStr(body.learningResources, 400);
    const assessmentApproaches = cleanStr(body.assessmentApproaches, 300);
    const schoolName = cleanStr(body.schoolName, 140) || 'Mwalimu Hub School';

    if (!gradeLevel || !learningArea) {
      return void res.status(400).json({ error: 'Grade and learning area are required.' });
    }

    const targetRows = Math.min(20, weeks * lessonsPerWeek);
    const systemPrompt = [
      'You are an experienced Kenyan CBC/CBE curriculum planning assistant.',
      'Return ONLY valid JSON with no markdown prose outside the JSON object.',
      'Tailor every single row strictly to the requested Grade, Learning Area, Strand, and Sub-strand.',
      'Never claim official KICD approval without reliable basis.',
    ].join(' ');

    const userPrompt = `Create a structured Kenyan CBC Scheme of Work with exactly ${targetRows} rows (covering ${weeks} weeks, ${lessonsPerWeek} lessons/week, ${lessonDurationMinutes} minutes per lesson).
Grade: ${gradeLevel}
Learning Area: ${learningArea}
Term: ${term}
Strand: ${strand || 'Select appropriate CBC strand for this grade & learning area'}
Sub-strand: ${subStrand || 'Progress logically across sub-strands'}
Outcomes hint: ${specificLearningOutcomes || 'Age-appropriate KICD-aligned outcomes'}
Resources available: ${learningResources || 'Standard Kenyan classroom resources'}
Assessment approaches: ${assessmentApproaches || 'Observation, oral questions, written exercises, checklist'}

Return JSON strictly matching:
{
  "rows": [
    {
      "week": 1,
      "lessonNumber": 1,
      "strand": "",
      "subStrand": "",
      "specificLearningOutcomes": "",
      "learningExperiences": "",
      "keyInquiryQuestions": "",
      "coreCompetencies": "",
      "values": "",
      "pcis": "",
      "learningResources": "",
      "assessmentMethods": "",
      "remarks": ""
    }
  ]
}`;

    const aiRes = await generateWithOrchestration(
      {
        systemInstruction: systemPrompt,
        messages: [{ role: 'user', content: userPrompt }],
        taskType: 'schemes_lessons',
        featureName: 'scheme_of_work_generator',
        userCategory: auth.user.role,
        maxOutputTokens: 3200,
        timeoutMs: 45_000,
      },
      getProviderConfigs()
    );

    if (!aiRes.ok) {
      return void res.status(503).json({
        ok: false,
        error: aiRes.error || 'Could not generate Scheme of Work right now.',
        errorCode: aiRes.errorCode,
      });
    }

    const parsed = extractJsonObject(aiRes.text);
    const rawRows = Array.isArray(parsed?.rows) ? parsed.rows : [];
    if (rawRows.length === 0) {
      return void res.status(502).json({
        ok: false,
        error: 'The AI response could not be structured into table rows. Please try again.',
      });
    }

    const rows: SchemeRow[] = rawRows.slice(0, 40).map((item, idx) => {
      const r = (item ?? {}) as Record<string, unknown>;
      return {
        id: `row_${Date.now()}_${idx}`,
        week: Math.max(1, Number(r.week) || Math.floor(idx / lessonsPerWeek) + 1),
        lessonNumber: Math.max(1, Number(r.lessonNumber) || (idx % lessonsPerWeek) + 1),
        strand: cleanStr(r.strand, 180) || strand,
        subStrand: cleanStr(r.subStrand, 180) || subStrand,
        specificLearningOutcomes: cleanStr(r.specificLearningOutcomes, 600),
        learningExperiences: cleanStr(r.learningExperiences, 700),
        keyInquiryQuestions: cleanStr(r.keyInquiryQuestions, 400),
        coreCompetencies: cleanStr(r.coreCompetencies, 300),
        values: cleanStr(r.values, 240),
        pcis: cleanStr(r.pcis, 240),
        learningResources: cleanStr(r.learningResources, 350) || learningResources,
        assessmentMethods: cleanStr(r.assessmentMethods, 300) || assessmentApproaches,
        remarks: cleanStr(r.remarks, 200),
      };
    });

    const payload: SchemeOfWorkPayload = {
      gradeLevel,
      learningArea,
      term,
      weeks,
      lessonsPerWeek,
      lessonDurationMinutes,
      schoolName,
      teacherName: auth.user.name,
      disclaimer: 'Draft generated by Wafula AI — review and verify against the official KICD curriculum design before classroom use.',
      rows,
    };

    res.json({
      ok: true,
      scheme: payload,
      providerKey: aiRes.providerKey,
      model: aiRes.model,
      usedFallback: aiRes.usedFallback,
    });
  });

  // Regenerate a single Scheme of Work row
  app.post('/api/wafula/generate/scheme-row', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (auth.user.role === 'student') {
      return void res.status(403).json({ error: 'Teacher or administrator account required.' });
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const gradeLevel = cleanStr(body.gradeLevel, 60);
    const learningArea = cleanStr(body.learningArea, 100);
    const row = (body.row ?? {}) as Record<string, unknown>;
    const instruction = cleanStr(body.instruction, 300) || 'Improve clarity, practical Kenyan learning experiences, and CBC assessment details.';

    const aiRes = await generateWithOrchestration(
      {
        systemInstruction: 'Return ONLY a single valid JSON object representing one Kenyan CBC Scheme of Work row.',
        messages: [
          {
            role: 'user',
            content: `Regenerate this CBC Scheme of Work row for ${gradeLevel} ${learningArea}.
Guidance: ${instruction}
Current row: ${JSON.stringify(row)}
Return JSON with keys: week, lessonNumber, strand, subStrand, specificLearningOutcomes, learningExperiences, keyInquiryQuestions, coreCompetencies, values, pcis, learningResources, assessmentMethods, remarks.`,
          },
        ],
        taskType: 'schemes_lessons',
        featureName: 'scheme_row_regenerate',
        userCategory: auth.user.role,
        maxOutputTokens: 900,
      },
      getProviderConfigs()
    );

    if (!aiRes.ok) return void res.status(503).json({ ok: false, error: aiRes.error });
    const parsed = extractJsonObject(aiRes.text);
    if (!parsed) return void res.status(502).json({ ok: false, error: 'Could not parse regenerated row.' });

    res.json({
      ok: true,
      row: {
        id: cleanStr(row.id, 60) || `row_${Date.now()}`,
        week: Math.max(1, Number(parsed.week ?? row.week) || 1),
        lessonNumber: Math.max(1, Number(parsed.lessonNumber ?? row.lessonNumber) || 1),
        strand: cleanStr(parsed.strand, 180) || cleanStr(row.strand, 180),
        subStrand: cleanStr(parsed.subStrand, 180) || cleanStr(row.subStrand, 180),
        specificLearningOutcomes: cleanStr(parsed.specificLearningOutcomes, 600),
        learningExperiences: cleanStr(parsed.learningExperiences, 700),
        keyInquiryQuestions: cleanStr(parsed.keyInquiryQuestions, 400),
        coreCompetencies: cleanStr(parsed.coreCompetencies, 300),
        values: cleanStr(parsed.values, 240),
        pcis: cleanStr(parsed.pcis, 240),
        learningResources: cleanStr(parsed.learningResources, 350),
        assessmentMethods: cleanStr(parsed.assessmentMethods, 300),
        remarks: cleanStr(parsed.remarks, 200),
      } satisfies SchemeRow,
    });
  });

  // ---------------------------------------------------------------------------
  // Teacher Productivity: Structured 12-Section Lesson Plan Generator
  // ---------------------------------------------------------------------------
  app.post('/api/wafula/generate/lesson-plan', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (auth.user.role === 'student') {
      return void res.status(403).json({ error: 'Teacher or administrator account required.' });
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const gradeLevel = cleanStr(body.gradeLevel, 60);
    const learningArea = cleanStr(body.learningArea, 100);
    const strand = cleanStr(body.strand, 180);
    const subStrand = cleanStr(body.subStrand, 180);
    if (!gradeLevel || !learningArea) {
      return void res.status(400).json({ error: 'Grade and learning area are required.' });
    }

    const teacherName = cleanStr(body.teacherName, 120) || auth.user.name;
    const schoolName = cleanStr(body.schoolName, 140) || 'Mwalimu Hub School';
    const durationMinutes = Math.max(20, Math.min(120, Number(body.durationMinutes) || 40));
    const date = cleanStr(body.date, 32) || new Date().toISOString().slice(0, 10);
    const teachingApproach = cleanStr(body.teachingApproach, 100) || 'Inquiry-based learner-centred';
    const specificLearningOutcomes = cleanStr(body.specificLearningOutcomes, 600);
    const previousKnowledge = cleanStr(body.previousKnowledge, 400);
    const availableResources = cleanStr(body.availableResources, 400);

    const aiRes = await generateWithOrchestration(
      {
        systemInstruction: 'You are an expert Kenyan CBC/CBE teacher mentor. Return ONLY a valid JSON object with clear, practical classroom steps tailored to the selected grade and learning area. Never claim official KICD endorsement.',
        messages: [
          {
            role: 'user',
            content: `Generate a structured 12-section Kenyan CBC Lesson Plan:
Teacher: ${teacherName}
School: ${schoolName}
Grade: ${gradeLevel}
Learning Area: ${learningArea}
Strand: ${strand || 'Choose appropriate CBC strand'}
Sub-strand: ${subStrand || 'Choose appropriate CBC sub-strand'}
Duration: ${durationMinutes} minutes
Date: ${date}
Teaching Approach: ${teachingApproach}
Desired Outcomes: ${specificLearningOutcomes || 'Age-appropriate CBC outcomes'}
Previous Knowledge: ${previousKnowledge || 'Review prior lesson knowledge'}
Available Resources: ${availableResources || 'Standard Kenyan classroom materials'}

Return JSON strictly with string fields:
{
  "strand": "",
  "subStrand": "",
  "learningOutcomes": "",
  "keyInquiryQuestion": "",
  "requiredResources": "",
  "previousKnowledge": "",
  "introduction": "",
  "developmentActivities": "",
  "learnerParticipation": "",
  "teacherActivities": "",
  "differentiation": "",
  "assessment": "",
  "conclusion": "",
  "reflectionFollowUp": ""
}`,
          },
        ],
        taskType: 'schemes_lessons',
        featureName: 'lesson_plan_generator',
        userCategory: auth.user.role,
        maxOutputTokens: 2400,
        timeoutMs: 40_000,
      },
      getProviderConfigs()
    );

    if (!aiRes.ok) {
      return void res.status(503).json({
        ok: false,
        error: aiRes.error || 'Could not generate Lesson Plan right now.',
        errorCode: aiRes.errorCode,
      });
    }

    const p = extractJsonObject(aiRes.text);
    if (!p) {
      return void res.status(502).json({
        ok: false,
        error: 'The AI response could not be structured into lesson plan sections. Please try again.',
      });
    }

    const plan: LessonPlanPayload = {
      identification: {
        teacherName,
        schoolName,
        gradeLevel,
        learningArea,
        strand: cleanStr(p.strand, 180) || strand,
        subStrand: cleanStr(p.subStrand, 180) || subStrand,
        durationMinutes,
        date,
        teachingApproach,
      },
      learningOutcomes: cleanStr(p.learningOutcomes, 1200) || specificLearningOutcomes,
      keyInquiryQuestion: cleanStr(p.keyInquiryQuestion, 500),
      requiredResources: cleanStr(p.requiredResources, 800) || availableResources,
      previousKnowledge: cleanStr(p.previousKnowledge, 800) || previousKnowledge,
      introduction: cleanStr(p.introduction, 1200),
      developmentActivities: cleanStr(p.developmentActivities, 2000),
      learnerParticipation: cleanStr(p.learnerParticipation, 1200),
      teacherActivities: cleanStr(p.teacherActivities, 1200),
      differentiation: cleanStr(p.differentiation, 1200),
      assessment: cleanStr(p.assessment, 1200),
      conclusion: cleanStr(p.conclusion, 1000),
      reflectionFollowUp: cleanStr(p.reflectionFollowUp, 1000),
      disclaimer: 'Draft generated by Wafula AI — review and adapt for your learners and official KICD curriculum design before teaching.',
    };

    res.json({
      ok: true,
      lessonPlan: plan,
      providerKey: aiRes.providerKey,
      model: aiRes.model,
      usedFallback: aiRes.usedFallback,
    });
  });

  // ---------------------------------------------------------------------------
  // Saved Teacher Resources CRUD (Schemes & Lesson Plans — owner/school scoped)
  // ---------------------------------------------------------------------------
  app.get('/api/wafula/resources', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (auth.user.role === 'student') {
      return void res.status(403).json({ error: 'Teacher or administrator access required.' });
    }
    const resourceType = cleanStr(req.query.resourceType, 30);
    const grade = cleanStr(req.query.grade, 60).toLowerCase();
    const area = cleanStr(req.query.learningArea, 100).toLowerCase();

    const all = loadJsonFile<SavedTeacherResource[]>(RESOURCES_FILE, []);
    let visible = all.filter((item) => {
      if (auth.user!.isPlatformAdmin) return true;
      if (item.ownerUserId === auth.user!.userId) return true;
      if (auth.user!.schoolId && item.schoolId === auth.user!.schoolId) return true;
      return false;
    });
    if (resourceType === 'scheme_of_work' || resourceType === 'lesson_plan') {
      visible = visible.filter((item) => item.resourceType === resourceType);
    }
    if (grade) visible = visible.filter((item) => item.gradeLevel.toLowerCase().includes(grade));
    if (area) visible = visible.filter((item) => item.learningArea.toLowerCase().includes(area));

    visible.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
    res.json({ ok: true, resources: visible });
  });

  app.post('/api/wafula/resources', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (auth.user.role === 'student') {
      return void res.status(403).json({ error: 'Teacher or administrator access required.' });
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const resourceType = body.resourceType === 'lesson_plan' ? 'lesson_plan' : 'scheme_of_work';
    const title = cleanStr(body.title, 180);
    if (!title || !body.payload || typeof body.payload !== 'object') {
      return void res.status(400).json({ error: 'Title and payload are required.' });
    }
    const now = new Date().toISOString();
    const record: SavedTeacherResource = {
      id: `tres_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      schoolId: auth.user.schoolId,
      ownerUserId: auth.user.userId,
      ownerName: auth.user.name,
      resourceType,
      title,
      gradeLevel: cleanStr(body.gradeLevel, 60),
      learningArea: cleanStr(body.learningArea, 100),
      term: cleanStr(body.term, 40),
      status: body.status === 'completed' ? 'completed' : 'draft',
      payload: body.payload as SchemeOfWorkPayload | LessonPlanPayload,
      createdAt: now,
      updatedAt: now,
    };
    const all = loadJsonFile<SavedTeacherResource[]>(RESOURCES_FILE, []);
    all.unshift(record);
    saveJsonFile(RESOURCES_FILE, all);
    res.status(201).json({ ok: true, resource: record });
  });

  app.put('/api/wafula/resources/:id', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    const id = cleanStr(req.params.id, 100);
    const all = loadJsonFile<SavedTeacherResource[]>(RESOURCES_FILE, []);
    const target = all.find((r) => r.id === id);
    if (!target) return void res.status(404).json({ error: 'Resource not found.' });
    if (target.ownerUserId !== auth.user.userId && !auth.user.isPlatformAdmin && !(auth.user.role === 'admin' && auth.user.schoolId && auth.user.schoolId === target.schoolId)) {
      return void res.status(403).json({ error: 'You do not have permission to edit this resource.' });
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (typeof body.title === 'string' && body.title.trim()) target.title = cleanStr(body.title, 180);
    if (typeof body.gradeLevel === 'string') target.gradeLevel = cleanStr(body.gradeLevel, 60);
    if (typeof body.learningArea === 'string') target.learningArea = cleanStr(body.learningArea, 100);
    if (typeof body.term === 'string') target.term = cleanStr(body.term, 40);
    if (body.status === 'draft' || body.status === 'completed') target.status = body.status;
    if (body.payload && typeof body.payload === 'object') {
      target.payload = body.payload as SchemeOfWorkPayload | LessonPlanPayload;
    }
    target.updatedAt = new Date().toISOString();
    saveJsonFile(RESOURCES_FILE, all);
    res.json({ ok: true, resource: target });
  });

  app.delete('/api/wafula/resources/:id', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    const id = cleanStr(req.params.id, 100);
    const all = loadJsonFile<SavedTeacherResource[]>(RESOURCES_FILE, []);
    const target = all.find((r) => r.id === id);
    if (!target) return void res.status(404).json({ error: 'Resource not found.' });
    if (target.ownerUserId !== auth.user.userId && !auth.user.isPlatformAdmin) {
      return void res.status(403).json({ error: 'Only the owner or platform administrator can delete this resource.' });
    }
    saveJsonFile(RESOURCES_FILE, all.filter((r) => r.id !== id));
    res.json({ ok: true });
  });
}
