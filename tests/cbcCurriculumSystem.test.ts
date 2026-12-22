import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import express from 'express';
import {
  buildOfficialCbcCatalog,
  compareSchoolAgainstDefaults,
  computeCurriculumCoverage,
  neutralizeCsvCell,
  resolveEffectiveCurriculum,
  toCurriculumDesignDoc,
} from '../src/lib/cbcCurriculumDefaults.ts';
import { generateKicdSchemeRows } from '../src/lib/kicdCurriculum.ts';
import {
  createInitialCurriculumStore,
  ensureSchoolDefaults,
  loadCurriculumStore,
  registerCurriculumRoutes,
  saveCurriculumStore,
  type CurriculumSessionUser,
} from '../server/curriculumApi.ts';

function makeTempStorePath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mh-curr-test-'));
  return path.join(dir, 'curriculum_system_store.json');
}

function makeTestApp(users: Record<string, CurriculumSessionUser>, storeFilePath: string) {
  const app = express();
  app.use(express.json());
  registerCurriculumRoutes(
    app,
    async (req) => {
      const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
      const user = users[token];
      if (!user) return { ok: false, status: 401, message: 'Sign in required.' };
      return { ok: true, status: 200, user };
    },
    { storeFilePath }
  );
  return app;
}

async function callApi(
  app: express.Express,
  method: 'GET' | 'POST' | 'PUT',
  urlPath: string,
  token?: string,
  body?: unknown
): Promise<{ status: number; json: Record<string, any>; text: string }> {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, '127.0.0.1', async () => {
      try {
        const addr = server.address();
        if (!addr || typeof addr === 'string') throw new Error('Bad address');
        const res = await fetch(`http://127.0.0.1:${addr.port}${urlPath}`, {
          method,
          headers: {
            ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: body !== undefined ? JSON.stringify(body) : undefined,
        });
        const text = await res.text();
        let json: Record<string, any> = {};
        try {
          json = JSON.parse(text);
        } catch {
          // CSV or plain text response
        }
        resolve({ status: res.status, json, text });
      } catch (err) {
        reject(err);
      } finally {
        server.close();
      }
    });
  });
}

const USERS: Record<string, CurriculumSessionUser> = {
  head_a: { userId: 'u_head_a', role: 'admin', schoolId: 'school_a', name: 'Head A' },
  dos_a: { userId: 'u_dos_a', role: 'teacher', trole: 'dos', schoolId: 'school_a', name: 'DOS A' },
  teacher_a: { userId: 'u_teacher_a', role: 'teacher', trole: 'subject', schoolId: 'school_a', name: 'Teacher A' },
  student_a: { userId: 'u_student_a', role: 'student', schoolId: 'school_a', name: 'Student A' },
  head_b: { userId: 'u_head_b', role: 'admin', schoolId: 'school_b', name: 'Head B' },
  platform: { userId: 'u_platform', role: 'admin', schoolId: null, isPlatformAdmin: true, name: 'Platform Admin' },
};

describe('Kenya CBC Permanent Curriculum Defaults & Customisation System (12 Acceptance Tests)', () => {
  it('1. New school automatically inherits official Kenya CBC defaults with zero Senior School invention', async () => {
    const storePath = makeTempStorePath();
    const app = makeTestApp(USERS, storePath);

    const unauth = await callApi(app, 'GET', '/api/curriculum/overview');
    assert.equal(unauth.status, 401);

    const res = await callApi(app, 'GET', '/api/curriculum/overview', 'teacher_a');
    assert.equal(res.status, 200);
    assert.equal(res.json.effective.country, 'Kenya');
    assert.equal(res.json.effective.curriculum, 'Kenya CBC');
    assert.equal(res.json.effective.officialVersionTag, 'KE-CBC-2025.1');
    assert.equal(res.json.effective.activeSchoolVersionTag, 'KE-CBC-2025.1');
    assert.ok(res.json.effective.counts.learningAreasCount >= 25);
    assert.ok(res.json.effective.counts.strandsCount > 0);
    assert.ok(res.json.effective.counts.subStrandsCount > 0);

    // Senior School (Grades 10-12) must remain intentionally unconfigured
    const g10 = res.json.effective.grades.find((g: any) => g.code === 'G10');
    assert.equal(g10.configured, false);
    assert.equal(g10.verificationStatus, 'pending_verification');
    const g10Areas = res.json.effective.learningAreas.filter((a: any) => a.gradeCode === 'G10');
    assert.equal(g10Areas.length, 0);
  });

  it('2. Scheme of work generates immediately without any CSV import', () => {
    const catalog = buildOfficialCbcCatalog('KE-CBC-2025.1');
    const state = createInitialCurriculumStore();
    const { settings } = ensureSchoolDefaults(state, 'school_a');
    const effective = resolveEffectiveCurriculum(catalog, settings, []);
    const g7Mat = effective.learningAreas.find((a) => a.gradeCode === 'G7' && a.code === 'MAT');
    assert.ok(g7Mat);
    const design = toCurriculumDesignDoc(g7Mat);
    assert.ok(design.subStrands.length > 0);

    const scheme = generateKicdSchemeRows({
      design,
      grade: 'Grade 7',
      learningArea: 'Mathematics',
      lessonsPerWeek: g7Mat.lessonsPerWeek ?? 5,
      totalWeeks: 12,
      mergePracticalDoubles: false,
    });
    assert.equal(scheme.error, undefined);
    assert.ok(scheme.rows.length > 0);
    assert.ok(scheme.coveredSubStrands > 0);
  });

  it('3. Teacher & student are blocked (403) from mutating curriculum defaults or settings', async () => {
    const storePath = makeTempStorePath();
    const app = makeTestApp(USERS, storePath);

    const tCustom = await callApi(app, 'POST', '/api/curriculum/custom', 'teacher_a', {
      entityType: 'lesson_allocation',
      gradeCode: 'G7',
      learningAreaCode: 'MAT',
      operation: 'update',
      payload: { lessonsPerWeek: 9 },
    });
    assert.equal(tCustom.status, 403);

    const tSettings = await callApi(app, 'PUT', '/api/curriculum/school-settings', 'teacher_a', {
      enabledGradeCodes: ['G7'],
    });
    assert.equal(tSettings.status, 403);

    const tRestore = await callApi(app, 'POST', '/api/curriculum/restore-defaults', 'teacher_a');
    assert.equal(tRestore.status, 403);

    const sCustom = await callApi(app, 'POST', '/api/curriculum/custom', 'student_a', {
      entityType: 'strand',
      gradeCode: 'G7',
      learningAreaCode: 'MAT',
      operation: 'create',
      payload: { name: 'Hack' },
    });
    assert.equal(sCustom.status, 403);

    // Teachers CAN submit suggestions/error reports
    const tSuggest = await callApi(app, 'POST', '/api/curriculum/change-requests', 'teacher_a', {
      requestType: 'error_report',
      entityType: 'sub_strand',
      gradeCode: 'G7',
      learningAreaCode: 'MAT',
      title: 'Fix sub-strand wording',
      description: 'Update phrasing to match KICD Grade 7 PDF.',
    });
    assert.equal(tSuggest.status, 201);
  });

  it('4 & 5. DOS customises curriculum & submits major change; Headteacher approves/rejects', async () => {
    const storePath = makeTempStorePath();
    const app = makeTestApp(USERS, storePath);

    // DOS adjusts allocation directly
    const dosAlloc = await callApi(app, 'POST', '/api/curriculum/custom', 'dos_a', {
      entityType: 'lesson_allocation',
      gradeCode: 'G7',
      learningAreaCode: 'MAT',
      operation: 'update',
      targetKey: 'G7:MAT',
      payload: { lessonsPerWeek: 6 },
      reason: 'School approved timetable allocation',
    });
    assert.equal(dosAlloc.status, 201);

    // DOS submits major sub-strand addition for Headteacher approval
    const dosMajor = await callApi(app, 'POST', '/api/curriculum/custom', 'dos_a', {
      entityType: 'sub_strand',
      gradeCode: 'G7',
      learningAreaCode: 'MAT',
      operation: 'create',
      payload: {
        name: 'School Financial Math Club',
        suggestedLessons: 3,
        outcomes: ['Calculate simple budgets'],
      },
      reason: 'Local enrichment club',
      submitForApproval: true,
    });
    assert.equal(dosMajor.status, 201);
    assert.equal(dosMajor.json.override.badge, 'pending_approval');
    const reqId = dosMajor.json.changeRequest.id;

    // DOS CANNOT approve own major change
    const dosApprove = await callApi(app, 'POST', `/api/curriculum/change-requests/${reqId}/review`, 'dos_a', {
      decision: 'approved',
    });
    assert.equal(dosApprove.status, 403);

    // Headteacher approves
    const headApprove = await callApi(app, 'POST', `/api/curriculum/change-requests/${reqId}/review`, 'head_a', {
      decision: 'approved',
      reviewNote: 'Approved for Term 2',
    });
    assert.equal(headApprove.status, 200);
    assert.equal(headApprove.json.request.status, 'approved');

    // Verify effective curriculum reflects both override & approval
    const eff = await callApi(app, 'GET', '/api/curriculum/effective?grade=Grade%207&learningArea=MAT', 'teacher_a');
    assert.equal(eff.status, 200);
    const mat = eff.json.learningAreas[0];
    assert.equal(mat.lessonsPerWeek, 6);
    assert.equal(mat.defaultLessonsPerWeek, 5);
    assert.equal(mat.badge, 'school_customisation');
    const customSub = mat.strands.flatMap((s: any) => s.subStrands).find((ss: any) => ss.name === 'School Financial Math Club');
    assert.ok(customSub);
    assert.equal(customSub.badge, 'school_customisation');
  });

  it('6, 7 & 8. Persistence across reload, official defaults untouched, restore archives overrides', async () => {
    const storePath = makeTempStorePath();
    const app = makeTestApp(USERS, storePath);

    await callApi(app, 'POST', '/api/curriculum/custom', 'head_a', {
      entityType: 'lesson_allocation',
      gradeCode: 'G8',
      learningAreaCode: 'ENG',
      operation: 'update',
      targetKey: 'G8:ENG',
      payload: { lessonsPerWeek: 7 },
    });

    // Reload from disk to verify persistence
    const reloaded = loadCurriculumStore(storePath);
    const defEng = reloaded.officialCatalog.learningAreas.find((a) => a.gradeCode === 'G8' && a.code === 'ENG');
    assert.equal(defEng?.lessonsPerWeek, 5, 'Official national default must remain 5');

    const cmp = compareSchoolAgainstDefaults(
      reloaded.officialCatalog,
      reloaded.overrides.filter((o) => o.schoolId === 'school_a')
    );
    assert.equal(cmp.length, 1);
    assert.equal(cmp[0].defaultValue, '5 lessons/wk');
    assert.equal(cmp[0].schoolValue, '7 lessons/wk');

    // Headteacher restores defaults — archives override rather than destroying history
    const restore = await callApi(app, 'POST', '/api/curriculum/restore-defaults', 'head_a');
    assert.equal(restore.status, 200);
    assert.equal(restore.json.archivedOverrides, 1);

    const after = await callApi(app, 'GET', '/api/curriculum/effective?grade=G8&learningArea=ENG', 'teacher_a');
    assert.equal(after.json.learningAreas[0].lessonsPerWeek, 5);
  });

  it('9, 10 & 11. Tenant isolation, duplicate-free teaching record coverage & new KICD version alert', async () => {
    const storePath = makeTempStorePath();
    const app = makeTestApp(USERS, storePath);

    // School A customises Grade 7 Mathematics
    await callApi(app, 'POST', '/api/curriculum/custom', 'head_a', {
      entityType: 'lesson_allocation',
      gradeCode: 'G7',
      learningAreaCode: 'MAT',
      operation: 'update',
      targetKey: 'G7:MAT',
      payload: { lessonsPerWeek: 6 },
    });

    // Cross-tenant attempt by Head A against School B must be rejected
    const cross = await callApi(app, 'PUT', '/api/curriculum/school-settings', 'head_a', {
      schoolId: 'school_b',
      enabledGradeCodes: ['G7'],
    });
    assert.equal(cross.status, 403);

    // School B must still see unmodified default 5
    const bEff = await callApi(app, 'GET', '/api/curriculum/effective?grade=G7&learningArea=MAT', 'head_b');
    assert.equal(bEff.json.learningAreas[0].lessonsPerWeek, 5);

    // Coverage starts at 0% (even though schools can generate schemes)
    const cov0 = await callApi(app, 'GET', '/api/curriculum/coverage', 'dos_a');
    assert.equal(cov0.json.coverage.taughtSubStrands, 0);

    // Logging same teaching record twice deduplicates cleanly
    const subKey = bEff.json.learningAreas[0].strands[0].subStrands[0].key;
    const rec1 = await callApi(app, 'POST', '/api/curriculum/teaching-records', 'teacher_a', {
      gradeCode: 'G7',
      learningAreaCode: 'MAT',
      strandName: 'Numbers',
      subStrandKey: subKey,
      subStrandName: 'Whole Numbers & Integers',
      taughtDate: '2026-02-10',
    });
    const rec2 = await callApi(app, 'POST', '/api/curriculum/teaching-records', 'teacher_a', {
      gradeCode: 'G7',
      learningAreaCode: 'MAT',
      strandName: 'Numbers',
      subStrandKey: subKey,
      subStrandName: 'Whole Numbers & Integers',
      taughtDate: '2026-02-10',
    });
    assert.equal(rec1.json.deduplicated, false);
    assert.equal(rec2.json.deduplicated, true);

    const cov1 = await callApi(app, 'GET', '/api/curriculum/coverage', 'dos_a');
    assert.equal(cov1.json.coverage.taughtSubStrands, 1);

    // New KICD version published by platform admin alerts school without overwriting overrides
    const pub = await callApi(app, 'POST', '/api/curriculum/admin/publish-version', 'platform', {
      versionTag: 'KE-CBC-2026.1',
      title: 'Kenya CBC 2026 Update',
      releaseNotes: 'Minor updates',
    });
    assert.equal(pub.status, 201);

    const aOv = await callApi(app, 'GET', '/api/curriculum/overview', 'head_a');
    assert.equal(aOv.json.effective.updateAvailable, true);
    assert.equal(aOv.json.effective.activeSchoolVersionTag, 'KE-CBC-2025.1');
    assert.equal(aOv.json.effective.officialVersionTag, 'KE-CBC-2026.1');
    const aMat = aOv.json.effective.learningAreas.find((a: any) => a.gradeCode === 'G7' && a.code === 'MAT');
    assert.equal(aMat.lessonsPerWeek, 6, 'Existing school override must NOT be overwritten by new version');
  });

  it('12. Audit log captures mutations & CSV export neutralizes formula injection', async () => {
    const storePath = makeTempStorePath();
    const app = makeTestApp(USERS, storePath);

    await callApi(app, 'POST', '/api/curriculum/custom', 'head_a', {
      entityType: 'sub_strand',
      gradeCode: 'G7',
      learningAreaCode: 'MAT',
      operation: 'create',
      payload: { name: '=HYPERLINK("http://evil.example","bad")', suggestedLessons: 2 },
      reason: 'Audit & CSV formula test',
    });

    const audit = await callApi(app, 'GET', '/api/curriculum/audit-logs', 'head_a');
    assert.equal(audit.status, 200);
    assert.ok(audit.json.logs.some((l: any) => l.action === 'create_school_override'));

    // Teacher cannot view audit logs
    const tAudit = await callApi(app, 'GET', '/api/curriculum/audit-logs', 'teacher_a');
    assert.equal(tAudit.status, 403);

    // CSV export escapes formula-leading characters with leading single quote
    assert.equal(neutralizeCsvCell('=1+1'), `"'=1+1"`);
    assert.equal(neutralizeCsvCell('+cmd'), `"'+cmd"`);
    const csvRes = await callApi(app, 'GET', '/api/curriculum/export?format=csv', 'head_a');
    assert.equal(csvRes.status, 200);
    assert.ok(!csvRes.text.includes(',=HYPERLINK('), 'Formula prefix must be neutralized');

    // Ensure coverage calculator never counts unrecorded items
    const store = loadCurriculumStore(storePath);
    const cov = computeCurriculumCoverage(
      resolveEffectiveCurriculum(store.officialCatalog, store.schoolSettings.school_a, store.overrides),
      []
    );
    assert.equal(cov.taughtSubStrands, 0);
  });

  it('Idempotent ensureSchoolDefaults never duplicates school settings on repeated calls', () => {
    const storePath = makeTempStorePath();
    const state = createInitialCurriculumStore();
    const first = ensureSchoolDefaults(state, 'school_dup', USERS.head_a);
    const second = ensureSchoolDefaults(state, 'school_dup', USERS.head_a);
    assert.equal(first.created, true);
    assert.equal(second.created, false);
    assert.equal(Object.keys(state.schoolSettings).length, 1);
    saveCurriculumStore(state, storePath);
  });
});
