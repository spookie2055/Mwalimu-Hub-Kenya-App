import { useEffect, useMemo, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  ArrowLeft,
  Award,
  Download,
  FileText,
  IdCard,
  KeyRound,
  Pencil,
  Printer,
  User,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useDocs } from '../../hooks/useDocs';
import { canViewLearnerIdCards } from '../../lib/staffRoles';
import {
  LearnerIdCard,
  LearnerIdCardsPrintSheet,
  type LearnerIdCardItem,
} from './LearnerIdCardPrint';
import {
  SchoolPrintFooter,
  SchoolPrintLetterhead,
  SchoolPrintWatermark,
  useSchoolBrandSettings,
} from './SchoolPrintShell';
import { CBC_CATEGORY_CLASSES, type CbcCategory } from '../../lib/cbc';
import {
  buildMeritList,
  extractGradeLearners,
  getExamMarksMap,
  getExamTimestamp,
  getSafeBadgeUrl,
  resolveGradeSubjects,
  type LearnerRef,
  type MeritRow,
} from '../../lib/resultsHelpers';
import {
  formatGradeLabel,
  getDocIdFromPath,
  getLearnerIdFromPath,
  gradesMatch,
  isLearnerArchived,
} from '../../lib/teachHelpers';
import type { DocRecord, UserProfile } from '../../types/app';
import { triggerPdfDownload } from '../../lib/download';
import { EmptyState, GlassCard, Pill, Sheet, SubjectRow, levelToPillTone } from '../ui';

interface ExamReportSummary {
  examId: string;
  title: string;
  closed: boolean;
  timestamp: number;
  subjects: string[];
  meritRow: MeritRow;
  classSize: number;
  hasAnyMark: boolean;
}

const CATEGORY_DESCRIPTOR: Record<CbcCategory, string> = {
  EE: 'Exceeding Expectations',
  ME: 'Meeting Expectations',
  AE: 'Approaching Expectations',
  BE: 'Below Expectations',
};

function readField(body: Record<string, unknown>, ...keys: string[]): string {
  for (const key of keys) {
    const val = body[key];
    if (val !== null && val !== undefined && String(val).trim()) {
      return String(val).trim();
    }
  }
  return '';
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'L';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

interface LearnerProfileViewProps {
  learnerDoc: DocRecord<Record<string, unknown>>;
  allLearnerDocs: ReadonlyArray<DocRecord<Record<string, unknown>>>;
  examDocs: ReadonlyArray<DocRecord<Record<string, unknown>>>;
  markDocs: ReadonlyArray<DocRecord<Record<string, unknown>>>;
  schoolDocs: ReadonlyArray<DocRecord<Record<string, unknown>>>;
  studentProfile: UserProfile | null;
  canEdit: boolean;
  onBack: () => void;
  onEdit: () => void;
}

export function LearnerProfileView({
  learnerDoc,
  allLearnerDocs,
  examDocs,
  markDocs,
  schoolDocs,
  studentProfile,
  canEdit,
  onBack,
  onEdit,
}: LearnerProfileViewProps) {
  const { profile } = useAuth();
  const { docs: sigDocs } = useDocs('signatories');
  const [activeTab, setActiveTab] = useState<'details' | 'results'>('details');
  const [printExamId, setPrintExamId] = useState<string>('');
  const [idCardOpen, setIdCardOpen] = useState(false);
  const [printMode, setPrintMode] = useState<'report' | 'id-card'>('report');

  const body = learnerDoc.body ?? {};
  const learnerId = getLearnerIdFromPath(learnerDoc.path, body);
  const name = readField(body, 'name') || 'Unnamed learner';
  const adm = readField(body, 'adm') || '—';
  const grade = formatGradeLabel(readField(body, 'grade'));
  const archived = isLearnerArchived(body);
  const photoUrl = getSafeBadgeUrl(readField(body, 'photo', 'avatar'));

  const assessmentNo = readField(body, 'assessmentNo', 'assessment_no', 'assess');
  const upi = readField(body, 'upi', 'nemis');
  const dob = readField(body, 'dob');
  const gender = readField(body, 'gender');
  const birthCert = readField(body, 'birthCert', 'birth_cert');
  const nationality = readField(body, 'nationality');
  const county = readField(body, 'county', 'home_county');
  const subCounty = readField(body, 'subCounty', 'sub_county');
  const village = readField(body, 'village');
  const guardian = readField(body, 'guardian', 'parentName', 'parent_name');
  const relationship = readField(body, 'relationship');
  const phone = readField(body, 'phone', 'parentPhone', 'parent_phone');
  const parentId = readField(body, 'parentId', 'parent_id');
  const specialNeeds = readField(body, 'specialNeeds', 'special_needs');
  const prevSchool = readField(body, 'prevSchool', 'prev_school');

  const brand = useSchoolBrandSettings(schoolDocs);
  const settingsDoc = useMemo(
    () => schoolDocs.find((d) => d.path === 'school/settings') ?? schoolDocs[0] ?? null,
    [schoolDocs]
  );
  const canViewIdCards = useMemo(
    () => canViewLearnerIdCards(profile, settingsDoc?.body),
    [profile, settingsDoc]
  );
  const headTeacherSigUrl = useMemo(() => {
    const match = sigDocs.find((d) =>
      String(d.body?.roleLabel ?? '')
        .toLowerCase()
        .includes('head teacher')
    );
    return typeof match?.body?.dataUrl === 'string' ? match.body.dataUrl : null;
  }, [sigDocs]);

  const idCardItem = useMemo<LearnerIdCardItem>(
    () => ({
      id: learnerId,
      name,
      adm,
      grade,
      assessmentNo,
      upi,
      guardian,
      phone,
      photoUrl,
    }),
    [learnerId, name, adm, grade, assessmentNo, upi, guardian, phone, photoUrl]
  );

  const minTotalPointsPct = brand.examOpts.minTotalPointsPct;

  // Compute all exam reports for this learner
  const examReports = useMemo<ExamReportSummary[]>(() => {
    const baseGradeLearners = extractGradeLearners(allLearnerDocs, grade);
    const thisRef: LearnerRef = {
      id: learnerId,
      name,
      adm,
      grade,
    };
    const gradeLearners = baseGradeLearners.some((l) => l.id === learnerId)
      ? baseGradeLearners
      : [...baseGradeLearners, thisRef];

    const sortedExams = [...examDocs].sort((a, b) => {
      const tb = getExamTimestamp(b);
      const ta = getExamTimestamp(a);
      if (tb !== ta) return tb - ta;
      return b.path.localeCompare(a.path);
    });

    const summaries: ExamReportSummary[] = [];

    for (const exam of sortedExams) {
      const examId = String(exam.body?.id ?? getDocIdFromPath(exam.path));
      const title = String(exam.body?.title ?? examId);
      const closed = exam.body?.closed === true;
      const examGrades = Array.isArray(exam.body?.grades)
        ? (exam.body?.grades as unknown[]).map(String).filter(Boolean)
        : [];
      const examMarksMap = getExamMarksMap(markDocs, examId);
      const hasMarkDoc = examMarksMap.has(learnerId);
      const matchesGrade =
        examGrades.length === 0 || examGrades.some((eg) => gradesMatch(eg, grade));

      if (!matchesGrade && !hasMarkDoc) continue;

      const subjects = resolveGradeSubjects(grade, gradeLearners, examMarksMap);
      const merit = buildMeritList(gradeLearners, subjects, examMarksMap);
      const myRow = merit.find((r) => r.learner.id === learnerId);
      if (!myRow) continue;

      const classSize = merit.filter((r) => r.validCount > 0).length || gradeLearners.length;

      summaries.push({
        examId,
        title,
        closed,
        timestamp: getExamTimestamp(exam),
        subjects,
        meritRow: myRow,
        classSize,
        hasAnyMark: myRow.validCount > 0,
      });
    }

    return summaries;
  }, [allLearnerDocs, examDocs, markDocs, grade, learnerId, name, adm]);

  // Pick default report exam for printing: latest published with marks -> latest with marks -> latest
  useEffect(() => {
    if (examReports.length === 0) {
      setPrintExamId('');
      return;
    }
    if (printExamId && examReports.some((r) => r.examId === printExamId)) {
      return;
    }
    const preferred =
      examReports.find((r) => r.closed && r.hasAnyMark) ??
      examReports.find((r) => r.hasAnyMark) ??
      examReports.find((r) => r.closed) ??
      examReports[0];
    setPrintExamId(preferred.examId);
  }, [examReports, printExamId]);

  const printableReport = useMemo(
    () => examReports.find((r) => r.examId === printExamId) ?? examReports[0] ?? null,
    [examReports, printExamId]
  );

  const handlePrintReport = () => {
    flushSync(() => setPrintMode('report'));
    triggerPdfDownload(() => window.print());
  };

  const handlePrintIdCard = () => {
    if (!canViewIdCards) return;
    flushSync(() => setPrintMode('id-card'));
    triggerPdfDownload(() => window.print());
  };

  return (
    <div className="space-y-5">
      {/* Top Action Bar (Screen Only) */}
      <div className="no-print flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
        <button
          type="button"
          onClick={onBack}
          className="btn-tonal self-start !min-h-[44px] !text-xs sm:!text-sm"
        >
          <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Back to {grade || 'Learners'}</span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          {canViewIdCards && (
            <button
              type="button"
              onClick={() => setIdCardOpen(true)}
              className="btn-tonal !min-h-[44px] !text-xs sm:!text-sm whitespace-nowrap"
            >
              <IdCard className="h-4 w-4 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
              <span>Learner ID card</span>
            </button>
          )}

          {canEdit && (
            <button
              type="button"
              onClick={onEdit}
              className="btn-tonal !min-h-[44px] !text-xs sm:!text-sm whitespace-nowrap"
            >
              <Pencil className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Edit details</span>
            </button>
          )}

          <button
            type="button"
            onClick={handlePrintReport}
            className="btn-primary !min-h-[44px] !px-4 !text-xs sm:!text-sm whitespace-nowrap"
          >
            <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Download report</span>
          </button>
        </div>
      </div>

      {/* Learner Header Card (Screen Only) */}
      <GlassCard as="section" padding="md" className="no-print">
        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          <div className="h-16 w-16 rounded-[18px] bg-[var(--mh-bg)] dark:bg-[#1b2747] border border-[var(--mh-line)] overflow-hidden flex items-center justify-center shrink-0">
            {photoUrl ? (
              <img
                src={photoUrl}
                alt={name}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            ) : (
              <span className="num text-lg text-[#0029b7] dark:text-[#8da2ff]">
                {getInitials(name)}
              </span>
            )}
          </div>

          <div className="flex-1 min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <h2 className="text-lg sm:text-xl font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] break-words leading-snug">
                {name}
              </h2>
              {grade && <Pill tone="me">{grade}</Pill>}
              {archived && <Pill tone="ae">Archived</Pill>}
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--mh-muted)]">
              <span>
                Admission no:{' '}
                <strong className="font-mono text-[var(--mh-text)]">{adm}</strong>
              </span>
              {upi && (
                <span>
                  UPI/NEMIS:{' '}
                  <strong className="font-mono text-[var(--mh-text)]">{upi}</strong>
                </span>
              )}
              {assessmentNo && (
                <span>
                  Assessment no:{' '}
                  <strong className="font-mono text-[var(--mh-text)]">
                    {assessmentNo}
                  </strong>
                </span>
              )}
              {studentProfile?.username && (
                <span className="inline-flex items-center gap-1 text-[var(--mh-ee)] font-bold">
                  <KeyRound className="h-3 w-3" aria-hidden="true" />
                  <span>Login: @{studentProfile.username}</span>
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Profile / Results Tabs */}
        <div className="mt-4 pt-3.5 border-t border-[var(--mh-line)] flex items-center gap-2 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => setActiveTab('details')}
            className={`min-h-[46px] px-4 rounded-[14px] text-xs sm:text-sm font-extrabold inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors ${
              activeTab === 'details'
                ? 'bg-gradient-to-b from-[#3b5bff] to-[#0029b7] text-white shadow-[var(--mh-shadow-sm)]'
                : 'bg-[var(--mh-bg)] dark:bg-[#1b2747] text-[var(--mh-muted)]'
            }`}
          >
            <User className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Profile details</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('results')}
            className={`min-h-[46px] px-4 rounded-[14px] text-xs sm:text-sm font-extrabold inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors ${
              activeTab === 'results'
                ? 'bg-gradient-to-b from-[#3b5bff] to-[#0029b7] text-white shadow-[var(--mh-shadow-sm)]'
                : 'bg-[var(--mh-bg)] dark:bg-[#1b2747] text-[var(--mh-muted)]'
            }`}
          >
            <Award className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Results ({examReports.length})</span>
          </button>
        </div>
      </GlassCard>

      {/* TAB 1: PROFILE DETAILS (Screen Only) */}
      {activeTab === 'details' && (
        <div className="no-print grid grid-cols-1 md:grid-cols-2 gap-4">
          <DetailCard
            title="Academic & Identification"
            items={[
              { label: 'Full name', value: name },
              { label: 'Admission number', value: adm, mono: true },
              { label: 'Grade', value: grade || '—' },
              { label: 'Assessment number', value: assessmentNo || '—', mono: Boolean(assessmentNo) },
              { label: 'UPI / NEMIS', value: upi || '—', mono: Boolean(upi) },
              { label: 'Previous school', value: prevSchool || '—' },
              { label: 'Special needs', value: specialNeeds || '—' },
            ]}
          />

          <DetailCard
            title="Birth & Residence"
            items={[
              { label: 'Date of birth', value: dob || '—' },
              { label: 'Gender', value: gender || '—' },
              { label: 'Birth certificate no.', value: birthCert || '—', mono: Boolean(birthCert) },
              { label: 'Nationality', value: nationality || '—' },
              { label: 'Home county', value: county || '—' },
              { label: 'Sub-county', value: subCounty || '—' },
              { label: 'Village / Estate', value: village || '—' },
            ]}
          />

          <div className="md:col-span-2">
            <DetailCard
              title="Parent or Guardian"
              columns={2}
              items={[
                { label: 'Parent / Guardian name', value: guardian || '—' },
                { label: 'Relationship', value: relationship || '—' },
                { label: 'Parent phone', value: phone || '—', mono: Boolean(phone) },
                { label: 'Parent ID no.', value: parentId || '—', mono: Boolean(parentId) },
              ]}
            />
          </div>
        </div>
      )}

      {/* TAB 2: RESULTS (Screen Only) */}
      {activeTab === 'results' && (
        <div className="no-print space-y-4">
          {examReports.length === 0 ? (
            <EmptyState
              icon={FileText}
              title="No exam records yet"
              description={`Assessments and marks for ${grade || 'this learner'} will appear here once created.`}
            />
          ) : (
            <>
              {/* Report exam selector for Download report */}
              <GlassCard padding="md" className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-[var(--mh-muted)] w-full sm:flex-1 min-w-0">
                  <span className="mh-label shrink-0">Report exam:</span>
                  <select
                    value={printExamId}
                    onChange={(e) => setPrintExamId(e.target.value)}
                    aria-label="Select exam for printable report"
                    className="flex-1 min-w-0 !min-h-[44px] !text-xs sm:!text-sm font-semibold"
                  >
                    {examReports.map((rep) => (
                      <option key={rep.examId} value={rep.examId}>
                        {rep.title} {rep.closed ? '' : '(Draft)'}
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="button"
                  onClick={handlePrintReport}
                  className="btn-primary self-end sm:self-auto !min-h-[44px] !px-4 !text-xs sm:!text-sm whitespace-nowrap shrink-0"
                >
                  <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Download report</span>
                </button>
              </GlassCard>

              {/* All Exams List */}
              {examReports.map((rep) => {
                const { meritRow } = rep;

                return (
                  <GlassCard key={rep.examId} as="article" padding="none" className="overflow-hidden">
                    <div className="px-4 py-4 border-b border-[var(--mh-line)] flex flex-wrap items-center justify-between gap-3">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <h3 className="text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                            {rep.title}
                          </h3>
                          <Pill tone={rep.closed ? 'ee' : 'ae'}>
                            {rep.closed ? 'Published' : 'Draft'}
                          </Pill>
                        </div>
                        <p className="text-xs text-[var(--mh-muted)]">
                          {rep.hasAnyMark
                            ? `${meritRow.validCount} subjects assessed`
                            : 'No marks entered yet'}
                        </p>
                      </div>

                      <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-3.5 text-left sm:text-right w-full sm:w-auto">
                        <div>
                          <p className="mh-label !text-[10.5px]">Position</p>
                          <p className="num text-sm text-[var(--mh-text)]">
                            {rep.hasAnyMark && meritRow.position !== null
                              ? `${meritRow.position} / ${rep.classSize}`
                              : '—'}
                          </p>
                        </div>

                        {brand.examOpts.showPoints && (
                          <div>
                            <p className="mh-label !text-[10.5px]">Total points</p>
                            <p className="num text-sm text-[var(--mh-text)]">
                              {rep.hasAnyMark ? (
                                <>
                                  {meritRow.totalPoints}
                                  {minTotalPointsPct > 0 && rep.subjects.length > 0 && (
                                    <span className="ml-1 text-[11px] font-normal text-[var(--mh-muted)]">
                                      ({Math.round((meritRow.totalPoints / (Math.max(rep.subjects.length, meritRow.validCount) * 8)) * 100)}%)
                                    </span>
                                  )}
                                </>
                              ) : (
                                '—'
                              )}
                            </p>
                          </div>
                        )}

                        <div>
                          <p className="mh-label !text-[10.5px]">Total marks</p>
                          <p className="num text-sm text-[var(--mh-text)]">
                            {rep.hasAnyMark ? meritRow.totalMarks : '—'}
                          </p>
                        </div>

                        <div>
                          <p className="mh-label !text-[10.5px]">Mean</p>
                          <div className="flex items-center gap-1.5">
                            <span className="num text-sm text-[var(--mh-text)]">
                              {meritRow.meanMark !== null
                                ? `${meritRow.meanMark.toFixed(1)}%`
                                : '—'}
                            </span>
                            {meritRow.meanLevel && (
                              <Pill tone={levelToPillTone(meritRow.meanLevel)}>
                                {meritRow.meanLevel}
                              </Pill>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>

                    {rep.subjects.length > 0 && (
                      <div className="p-3 sm:p-4 space-y-2.5">
                        {rep.subjects.map((subj) => {
                          const cell = meritRow.scores[subj];
                          const markDisplay = cell?.absent
                            ? 'Absent'
                            : cell?.mark !== null && cell?.mark !== undefined
                            ? `${cell.mark}%`
                            : '—';
                          return (
                            <SubjectRow
                              key={subj}
                              name={subj}
                              mark={markDisplay}
                              pct={cell?.mark ?? 0}
                              level={cell?.level ?? null}
                              detail={
                                cell?.points !== null && cell?.points !== undefined
                                  ? `${cell.points} ${cell.points === 1 ? 'pt' : 'pts'}`
                                  : undefined
                              }
                            />
                          );
                        })}
                      </div>
                    )}
                  </GlassCard>
                );
              })}
            </>
          )}
        </div>
      )}

      {/* LEARNER ID CARD MODAL (Only for Head Teacher & authorized viewers) */}
      {canViewIdCards && (
        <Sheet
          open={idCardOpen}
          onClose={() => setIdCardOpen(false)}
          title="Learner Identity Card"
          subtitle={`${name} · Adm ${adm}`}
          footer={
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setIdCardOpen(false)}
                className="btn-tonal !min-h-[46px] !px-4 text-xs sm:text-sm"
              >
                Close
              </button>
              <button
                type="button"
                onClick={handlePrintIdCard}
                className="btn-primary !min-h-[46px] !px-4 text-xs sm:text-sm"
              >
                <Printer className="h-4 w-4" aria-hidden="true" />
                <span>Print / Save ID PDF</span>
              </button>
            </div>
          }
        >
          <div className="flex flex-col items-center gap-3 py-2">
            <LearnerIdCard
              learner={idCardItem}
              brand={brand}
              headTeacherSignatureUrl={headTeacherSigUrl}
            />
            <p className="text-xs font-semibold text-[var(--mh-muted)] text-center max-w-sm">
              Standard CR80 wallet format. Tap Print / Save ID PDF to print or export an official PDF card.
            </p>
          </div>
        </Sheet>
      )}

      {/* PRINT VIEW */}
      {printMode === 'id-card' && canViewIdCards ? (
        <LearnerIdCardsPrintSheet
          learners={[idCardItem]}
          brand={brand}
          headTeacherSignatureUrl={headTeacherSigUrl}
        />
      ) : (
        <>
          <SchoolPrintWatermark />
          <section className="hidden print-only print-page-body text-slate-900 space-y-5">
            <SchoolPrintLetterhead
              brand={brand}
              reportTitle="Learner Report Card"
              subtitle={printableReport ? printableReport.title : 'Student Profile'}
            />

            {/* Learner Bio Summary */}
            <div className="grid grid-cols-3 gap-3 rounded-xl border border-slate-300 p-3.5 text-xs">
              <div>
                <span className="text-slate-500 block">Learner Name</span>
                <strong className="text-sm text-slate-900">{name}</strong>
              </div>
              <div>
                <span className="text-slate-500 block">Admission No.</span>
                <strong className="font-mono text-slate-900">{adm}</strong>
              </div>
              <div>
                <span className="text-slate-500 block">Grade / Class</span>
                <strong className="text-slate-900">{grade || '—'}</strong>
              </div>
              <div>
                <span className="text-slate-500 block">UPI / NEMIS</span>
                <strong className="font-mono text-slate-900">{upi || '—'}</strong>
              </div>
              <div>
                <span className="text-slate-500 block">Assessment No.</span>
                <strong className="font-mono text-slate-900">{assessmentNo || '—'}</strong>
              </div>
              <div>
                <span className="text-slate-500 block">Parent / Guardian</span>
                <strong className="text-slate-900">
                  {guardian ? `${guardian}${phone ? ` (${phone})` : ''}` : phone || '—'}
                </strong>
              </div>
            </div>

            {/* Performance Summary & Subject Marks */}
            {printableReport ? (
              <>
                <div className="grid grid-cols-4 gap-3 rounded-xl border border-slate-300 p-3 text-center">
                  <div>
                    <p className="text-[11px] text-slate-500 uppercase">Position</p>
                    <p className="text-base font-bold font-mono tabular-nums">
                      {brand.examOpts.showPosition &&
                      printableReport.hasAnyMark &&
                      printableReport.meritRow.position !== null
                        ? `${printableReport.meritRow.position} / ${printableReport.classSize}`
                        : '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-slate-500 uppercase">Total Points</p>
                    <p className="text-base font-bold font-mono tabular-nums">
                      {brand.examOpts.showPoints && printableReport.hasAnyMark
                        ? (() => {
                            const maxPts =
                              Math.max(
                                printableReport.subjects.length,
                                printableReport.meritRow.validCount
                              ) * 8;
                            const pct =
                              maxPts > 0
                                ? Math.round(
                                    (printableReport.meritRow.totalPoints / maxPts) * 100
                                  )
                                : 0;
                            return minTotalPointsPct > 0
                              ? `${printableReport.meritRow.totalPoints}/${maxPts} (${pct}%)`
                              : printableReport.meritRow.totalPoints;
                          })()
                        : '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-slate-500 uppercase">Total Marks</p>
                    <p className="text-base font-bold font-mono tabular-nums">
                      {!brand.examOpts.levelsOnly && printableReport.hasAnyMark
                        ? printableReport.meritRow.totalMarks
                        : '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-slate-500 uppercase">Mean & Level</p>
                    <p className="text-base font-bold font-mono tabular-nums">
                      {printableReport.meritRow.meanMark !== null
                        ? brand.examOpts.levelsOnly
                          ? printableReport.meritRow.meanLevel ?? '—'
                          : `${printableReport.meritRow.meanMark.toFixed(1)}% (${
                              printableReport.meritRow.meanLevel ?? '—'
                            })`
                        : '—'}
                    </p>
                  </div>
                </div>
                {minTotalPointsPct > 0 && printableReport.hasAnyMark && (() => {
                  const maxPts =
                    Math.max(
                      printableReport.subjects.length,
                      printableReport.meritRow.validCount
                    ) * 8;
                  const pct =
                    maxPts > 0
                      ? Math.round((printableReport.meritRow.totalPoints / maxPts) * 100)
                      : 0;
                  const met = pct >= minTotalPointsPct;
                  return (
                    <p className="text-[11px] text-slate-700 border border-slate-300 rounded-lg px-3 py-1.5">
                      Promotion benchmark ({minTotalPointsPct}% total points):{' '}
                      <strong>
                        {pct}% — {met ? 'Met target' : 'Below target'}
                      </strong>
                    </p>
                  );
                })()}

                <table className="w-full text-xs border border-slate-300">
                  <thead>
                    <tr className="bg-slate-100 border-b border-slate-300">
                      <th className="py-2 px-3 text-left font-bold">Subject</th>
                      <th className="py-2 px-3 text-right font-bold">Mark (%)</th>
                      <th className="py-2 px-3 text-center font-bold">CBC Level</th>
                      <th className="py-2 px-3 text-right font-bold">Points</th>
                      <th className="py-2 px-3 text-left font-bold">Performance Descriptor</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {printableReport.subjects.map((subj) => {
                      const cell = printableReport.meritRow.scores[subj];
                      const descriptor = cell?.category
                        ? CATEGORY_DESCRIPTOR[cell.category]
                        : cell?.absent
                        ? 'Absent'
                        : '—';
                      return (
                        <tr key={subj}>
                          <td className="py-2 px-3 font-semibold">{subj}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums">
                            {cell?.absent
                              ? 'A'
                              : cell?.mark !== null && cell?.mark !== undefined
                              ? cell.mark
                              : '—'}
                          </td>
                          <td className="py-2 px-3 text-center font-bold">
                            {cell?.level ?? (cell?.absent ? 'A' : '—')}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold">
                            {cell?.points ?? '—'}
                          </td>
                          <td className="py-2 px-3 text-slate-700">{descriptor}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </>
            ) : (
              <p className="text-xs text-slate-600 border border-slate-300 rounded-xl p-4">
                No exam marks recorded for this learner yet.
              </p>
            )}

            {/* CBC Scale Key */}
            <div className="rounded-xl border border-slate-200 p-3 text-[10px] text-slate-600 flex flex-wrap gap-x-4 gap-y-1">
              <span>
                <strong>EE1:</strong> 90–100 (8 pts)
              </span>
              <span>
                <strong>EE2:</strong> 75–89 (7 pts)
              </span>
              <span>
                <strong>ME1:</strong> 58–74 (6 pts)
              </span>
              <span>
                <strong>ME2:</strong> 41–57 (5 pts)
              </span>
              <span>
                <strong>AE1:</strong> 31–40 (4 pts)
              </span>
              <span>
                <strong>AE2:</strong> 21–30 (3 pts)
              </span>
              <span>
                <strong>BE1:</strong> 11–20 (2 pts)
              </span>
              <span>
                <strong>BE2:</strong> 0–10 (1 pt)
              </span>
            </div>

            {/* Signatures */}
            <div className="pt-8 grid grid-cols-3 gap-6 text-xs">
              <div className="border-t border-slate-400 pt-1.5">
                <p className="font-semibold">Class Teacher</p>
                <p className="text-slate-500">Signature & Date</p>
              </div>
              <div className="border-t border-slate-400 pt-1.5">
                <p className="font-semibold">Head Teacher</p>
                <p className="text-slate-500">Signature & School Stamp</p>
              </div>
              <div className="border-t border-slate-400 pt-1.5">
                <p className="font-semibold">Parent / Guardian</p>
                <p className="text-slate-500">Signature & Date</p>
              </div>
            </div>
          </section>
          <SchoolPrintFooter
            brand={brand}
            note={`${name} · ${printableReport ? printableReport.title : 'Report Card'}`}
          />
        </>
      )}
    </div>
  );
}

function DetailCard({
  title,
  items,
  columns = 1,
}: {
  title: string;
  items: Array<{ label: string; value: string; mono?: boolean }>;
  columns?: 1 | 2;
}) {
  return (
    <GlassCard as="section" padding="md" className="space-y-3.5">
      <h3 className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
        {title}
      </h3>
      <dl
        className={
          columns === 2
            ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5'
            : 'grid grid-cols-1 sm:grid-cols-2 gap-3.5'
        }
      >
        {items.map((item) => (
          <div key={item.label} className="space-y-0.5 min-w-0">
            <dt className="mh-label !text-[11px]">{item.label}</dt>
            <dd
              className={`text-sm font-semibold text-[var(--mh-text)] break-words ${
                item.mono ? 'font-mono tabular-nums' : ''
              }`}
            >
              {item.value}
            </dd>
          </div>
        ))}
      </dl>
    </GlassCard>
  );
}
