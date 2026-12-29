import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Award,
  Bell,
  BookOpen,
  Calendar,
  CalendarDays,
  CheckCircle2,
  Circle,
  ClipboardCheck,
  ClipboardEdit,
  Clock,
  GraduationCap,
  Mail,
  Sparkles,
  TrendingUp,
  UserCheck,
  Users,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router';
import { LiveOverviewFunWidget } from '../../components/LiveOverviewFunWidget';
import { QueryErrorBanner } from '../../components/QueryErrorBanner';
import { StaffEmailBanner } from '../../components/StaffEmailPrompt';
import { ProjectRequestNoticeCard } from '../../components/teach/ProjectRequestNoticeCard';
import { M3PullToRefresh } from '../../components/m3/M3PullToRefresh';
import { getEducationLevel } from '../../lib/resultsHelpers';
import { MASCOT_ASSETS } from '../../lib/mascotAssets';
import {
  Chip,
  EmptyState,
  GlassCard,
  GoalRing,
  ListRow,
  ListStack,
  Pill,
  SectionHeader,
  Skeleton,
  StatGrid,
  StatTile,
  TopHero,
  levelToPillTone,
} from '../../components/ui';
import { useAppShell } from '../../context/AppShellContext';
import { useAuth } from '../../context/AuthContext';
import { useDocs } from '../../hooks/useDocs';
import { getSchoolBrand } from '../../lib/brand';
import { CBC_CATEGORY_CLASSES, getSubjectsForGrade, markToCbc, type CbcCategory } from '../../lib/cbc';
import { formatServerError, isSessionExpiredError } from '../../lib/errors';
import { getTodayWeekdayLabel, isNoticeRead } from '../../lib/learnHelpers';
import { getSubjectCoverTheme } from '../../lib/libraryHelpers';
import { computeProfileCompletion } from '../../lib/profileCompletion';
import { isItemRead, useReadReceiptsVersion } from '../../lib/readStateStore';
import { getStaffRolesMap, resolveStaffCategoryAndLabel } from '../../lib/staffRoles';
import {
  buildMeritList,
  extractGradeLearners,
  getExamMarksMap,
  getExamTimestamp,
  resolveGradeSubjects,
} from '../../lib/resultsHelpers';
import { getSubjectDisplayName } from '../../lib/schemes';
import { notifySessionExpired } from '../../lib/sessionEvents';
import { fetchAllRows, supabase } from '../../lib/supabase';
import {
  canControlAcademic,
  formatGradeLabel,
  getAssignEntries,
  getDocIdFromPath,
  gradesMatch,
  isHeadTeacher,
  isLearnerArchived,
  normalizeGradeKey,
  sortGrades,
} from '../../lib/teachHelpers';
import {
  DAY_FULL,
  findTeacherHitsInSlot,
  getTodayDayKey,
  isClubCell,
  normalizeClubConfig,
  normalizePeriods,
  normalizeSlots,
  sortPeriodsByStartTime,
  type DayKey,
} from '../../lib/timetableHelpers';
import type { DocRecord, UserProfile } from '../../types/app';

interface GradeOverviewItem {
  grade: string;
  subjects: string[];
  learnerCount: number;
  isClassTeacher: boolean;
}

interface ExamStatsSnapshot {
  examId: string;
  title: string;
  meanPoints: number | null;
  meanMark: number | null;
  meanLevel: string | null;
  totalEntries: number;
  counts: Record<CbcCategory, number>;
}

interface TopLearnerItem {
  id: string;
  name: string;
  adm: string;
  grade: string;
  totalPoints: number;
  totalMarks: number;
  meanLevel: string | null;
}

interface ClassRankItem {
  grade: string;
  assessed: number;
  totalLearners: number;
  meanMark: number | null;
  meanPoints: number | null;
  meanLevel: string | null;
}

interface QuickActionTile {
  label: string;
  subtitle: string;
  to: string;
  icon: typeof ClipboardEdit;
  gradientClass: string;
}

function computeExamStats(
  exam: DocRecord<Record<string, unknown>>,
  markDocs: ReadonlyArray<DocRecord<Record<string, unknown>>>
): ExamStatsSnapshot {
  const examId = String(exam.body?.id ?? getDocIdFromPath(exam.path));
  const title = String(exam.body?.title ?? exam.body?.name ?? examId);
  const prefix = `marks/${examId}__`;
  const counts: Record<CbcCategory, number> = { EE: 0, ME: 0, AE: 0, BE: 0 };

  let pointsSum = 0;
  let marksSum = 0;
  let totalEntries = 0;

  for (const doc of markDocs) {
    if (!doc.path.startsWith(prefix)) continue;
    const v = doc.body?.v;
    if (!v || typeof v !== 'object') continue;
    for (const raw of Object.values(v as Record<string, unknown>)) {
      const cbc = markToCbc(raw);
      if (!cbc) continue;
      pointsSum += cbc.points;
      marksSum += cbc.mark;
      totalEntries += 1;
      counts[cbc.category] += 1;
    }
  }

  const meanPoints = totalEntries > 0 ? pointsSum / totalEntries : null;
  const meanMark = totalEntries > 0 ? marksSum / totalEntries : null;
  const meanLevel =
    meanMark !== null ? markToCbc(Math.round(meanMark))?.level ?? null : null;

  return {
    examId,
    title,
    meanPoints,
    meanMark,
    meanLevel,
    totalEntries,
    counts,
  };
}

export function TeachOverviewScreen() {
  const navigate = useNavigate();
  const { user, profile, activeSchool, activeSchoolId } = useAuth();
  const { openOverflowMenu } = useAppShell();
  const readReceiptsVersion = useReadReceiptsVersion();
  const {
    docs: learnerDocs,
    loading: loadingLearners,
    error: learnersError,
    refetch: refetchLearners,
  } = useDocs('learners');
  const {
    docs: examDocs,
    loading: loadingExams,
    error: examsError,
    refetch: refetchExams,
  } = useDocs('exams');
  const {
    docs: markDocs,
    loading: loadingMarks,
    error: marksError,
    refetch: refetchMarks,
  } = useDocs('marks');
  const {
    docs: schoolDocs,
    loading: loadingSchool,
    error: schoolError,
    refetch: refetchSchool,
  } = useDocs('school');
  const {
    docs: noticeDocs,
    loading: loadingNotices,
    refetch: refetchNotices,
  } = useDocs('notices');
  const {
    docs: timetableDocs,
    loading: loadingTimetable,
    refetch: refetchTimetable,
  } = useDocs('timetable');
  const { docs: completionDocs, loading: loadingCompletion } = useDocs('profile_completion');
  const { docs: staffContactsDocs, loading: loadingStaffContacts } = useDocs('staff_contacts');

  const schoolBrand = useMemo(
    () => getSchoolBrand(schoolDocs, activeSchool),
    [schoolDocs, activeSchool]
  );

  const settingsDoc = useMemo(
    () => schoolDocs.find((d) => d.path === 'school/settings') ?? schoolDocs[0] ?? null,
    [schoolDocs]
  );

  const completionStatus = useMemo(() => {
    const docPath = profile ? `profile_completion/user_${profile.id}` : '';
    const completionDoc = completionDocs.find((d) => d.path === docPath) ?? null;
    return computeProfileCompletion({
      profile,
      completionDoc,
      settingsDoc,
      staffContactsDocs,
      userMeta: (user?.user_metadata as Record<string, unknown> | undefined) ?? null,
    });
  }, [profile, user?.user_metadata, completionDocs, settingsDoc, staffContactsDocs]);

  const staffRolesMap = useMemo(
    () => getStaffRolesMap(staffContactsDocs),
    [staffContactsDocs]
  );

  const headTeacher = isHeadTeacher(profile);
  const academicControl = canControlAcademic(profile, settingsDoc?.body);

  const [selectedClass, setSelectedClass] = useState<string>('all');
  const [teachersCount, setTeachersCount] = useState<number>(0);
  const [teachersError, setTeachersError] = useState<string | null>(null);

  const loadTeachersCount = useCallback(async () => {
    if (!headTeacher || !activeSchoolId) {
      setTeachersCount(0);
      setTeachersError(null);
      return;
    }
    try {
      const rows = await fetchAllRows<UserProfile>((from, to) =>
        supabase
          .from('profiles')
          .select('*')
          .eq('school_id', activeSchoolId)
          .eq('role', 'teacher')
          .range(from, to)
      );
      setTeachersCount(rows.length);
      setTeachersError(null);
    } catch (err) {
      if (isSessionExpiredError(err)) {
        notifySessionExpired();
        return;
      }
      setTeachersError(formatServerError(err));
    }
  }, [headTeacher, activeSchoolId]);

  useEffect(() => {
    void loadTeachersCount();
  }, [loadTeachersCount]);

  const handleRefreshAll = useCallback(async () => {
    await Promise.all([
      refetchLearners(),
      refetchExams(),
      refetchMarks(),
      refetchSchool(),
      refetchNotices(),
      refetchTimetable(),
      loadTeachersCount(),
    ]);
  }, [
    refetchLearners,
    refetchExams,
    refetchMarks,
    refetchSchool,
    refetchNotices,
    refetchTimetable,
    loadTeachersCount,
  ]);

  const activeLearners = useMemo(
    () => learnerDocs.filter((doc) => !isLearnerArchived(doc.body)),
    [learnerDocs]
  );

  const openExamDocs = useMemo(
    () => examDocs.filter((doc) => doc.body?.closed !== true),
    [examDocs]
  );

  const openExamsCount = openExamDocs.length;

  // [UX] Subscribe to immediate local read-receipt store so badges update as soon as notices open
  const unreadNoticesCount = useMemo(() => {
    const uid = profile?.id;
    return noticeDocs.filter(
      (doc) => !isNoticeRead(doc, profile) && !isItemRead(uid, doc.path, doc.body)
    ).length;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noticeDocs, profile, readReceiptsVersion]);

  const timetableData = useMemo(() => {
    const mainDoc =
      timetableDocs.find((d) => d.path === 'timetable/main') ?? timetableDocs[0];
    const body =
      mainDoc?.body && typeof mainDoc.body === 'object'
        ? (mainDoc.body as Record<string, unknown>)
        : {};
    const periods = sortPeriodsByStartTime(normalizePeriods(body.periods));
    const clubConfig = normalizeClubConfig(body.clubs, periods);
    const slotsMap = normalizeSlots(body.slots, periods);
    return { periods, clubConfig, slotsMap };
  }, [timetableDocs]);

  const publishedChronological = useMemo(() => {
    return examDocs
      .filter((doc) => doc.body?.closed === true)
      .sort((a, b) => {
        const ta = getExamTimestamp(a);
        const tb = getExamTimestamp(b);
        if (ta !== tb) return ta - tb;
        return a.path.localeCompare(b.path);
      });
  }, [examDocs]);

  const examTrends = useMemo(
    () => publishedChronological.map((exam) => computeExamStats(exam, markDocs)),
    [publishedChronological, markDocs]
  );

  const latestExamDoc =
    publishedChronological.length > 0
      ? publishedChronological[publishedChronological.length - 1]
      : null;
  const latestStats =
    examTrends.length > 0 ? examTrends[examTrends.length - 1] : null;

  // Teacher assigned grades & subjects
  const teacherGradeItems = useMemo<GradeOverviewItem[]>(() => {
    if (!profile || headTeacher) return [];

    const assignEntries = getAssignEntries(profile);
    const learnerCountByNorm = new Map<string, number>();
    for (const doc of activeLearners) {
      const g = doc.body?.grade ? String(doc.body.grade).trim() : '';
      if (!g) continue;
      const norm = normalizeGradeKey(g);
      learnerCountByNorm.set(norm, (learnerCountByNorm.get(norm) ?? 0) + 1);
    }

    const map = new Map<string, GradeOverviewItem>();
    for (const entry of assignEntries) {
      const norm = normalizeGradeKey(entry.grade);
      map.set(norm, {
        grade: entry.grade,
        subjects: entry.subjects,
        learnerCount: learnerCountByNorm.get(norm) ?? 0,
        isClassTeacher:
          profile.trole === 'class' && gradesMatch(profile.cgrade, entry.grade),
      });
    }

    if (profile.trole === 'class' && profile.cgrade) {
      const cgradeStr = String(profile.cgrade);
      const norm = normalizeGradeKey(cgradeStr);
      if (!map.has(norm)) {
        map.set(norm, {
          grade: cgradeStr,
          subjects: getSubjectsForGrade(cgradeStr, markDocs),
          learnerCount: learnerCountByNorm.get(norm) ?? 0,
          isClassTeacher: true,
        });
      }
    }

    const sorted = sortGrades(Array.from(map.values()).map((i) => i.grade));
    return sorted
      .map((g) => Array.from(map.values()).find((i) => i.grade === g)!)
      .filter(Boolean);
  }, [profile, headTeacher, activeLearners, markDocs]);

  // Class chip options
  const classOptions = useMemo(() => {
    if (!headTeacher) {
      return teacherGradeItems.map((i) => i.grade);
    }
    const gradeMap = new Map<string, string>();
    const add = (g: string) => {
      const norm = normalizeGradeKey(g);
      if (norm && !gradeMap.has(norm)) gradeMap.set(norm, g.trim());
    };
    for (const doc of activeLearners) {
      if (doc.body?.grade) add(String(doc.body.grade));
    }
    for (const slotGrade of Object.keys(timetableData.slotsMap)) {
      add(slotGrade);
    }
    for (const exam of examDocs) {
      if (Array.isArray(exam.body?.grades)) {
        (exam.body.grades as unknown[]).forEach((g) => {
          if (typeof g === 'string' || typeof g === 'number') add(String(g));
        });
      }
    }
    return sortGrades(Array.from(gradeMap.values()));
  }, [headTeacher, teacherGradeItems, activeLearners, timetableData.slotsMap, examDocs]);

  const activeClassFilter =
    selectedClass !== 'all' && classOptions.some((g) => gradesMatch(g, selectedClass))
      ? selectedClass
      : 'all';

  // Learners KPI count filtered by class chip
  const displayedLearnersCount = useMemo(() => {
    if (activeClassFilter !== 'all') {
      return activeLearners.filter((doc) =>
        gradesMatch(String(doc.body?.grade ?? ''), activeClassFilter)
      ).length;
    }
    if (!headTeacher && teacherGradeItems.length > 0) {
      const myNorms = new Set(teacherGradeItems.map((i) => normalizeGradeKey(i.grade)));
      return activeLearners.filter((doc) =>
        myNorms.has(normalizeGradeKey(String(doc.body?.grade ?? '')))
      ).length;
    }
    return activeLearners.length;
  }, [activeClassFilter, activeLearners, headTeacher, teacherGradeItems]);

  // Pending marks count across open exams
  const pendingMarksCount = useMemo(() => {
    if (openExamDocs.length === 0 || activeLearners.length === 0) return 0;

    let pending = 0;
    const myGradeSubjectMap = new Map<string, string[]>();
    for (const item of teacherGradeItems) {
      myGradeSubjectMap.set(normalizeGradeKey(item.grade), item.subjects);
    }

    const schoolGradeMap = new Map<string, string>();
    for (const doc of activeLearners) {
      const raw = doc.body?.grade ? String(doc.body.grade).trim() : '';
      const norm = normalizeGradeKey(raw);
      if (norm && !schoolGradeMap.has(norm)) schoolGradeMap.set(norm, raw);
    }

    for (const exam of openExamDocs) {
      const examId = String(exam.body?.id ?? getDocIdFromPath(exam.path));
      const marksMap = getExamMarksMap(markDocs, examId);

      const examGradesRaw = Array.isArray(exam.body?.grades)
        ? (exam.body.grades as unknown[]).map(String).filter(Boolean)
        : Array.from(schoolGradeMap.values());

      const targetGrades = examGradesRaw.filter((g) => {
        if (activeClassFilter !== 'all') return gradesMatch(g, activeClassFilter);
        if (!headTeacher && teacherGradeItems.length > 0) {
          return myGradeSubjectMap.has(normalizeGradeKey(g));
        }
        return true;
      });

      for (const grade of targetGrades) {
        const gLearners = extractGradeLearners(learnerDocs, grade);
        if (gLearners.length === 0) continue;

        const normGrade = normalizeGradeKey(grade);
        const teacherSubjs = !headTeacher ? myGradeSubjectMap.get(normGrade) ?? [] : [];
        const subjects =
          teacherSubjs.length > 0
            ? teacherSubjs
            : resolveGradeSubjects(grade, gLearners, marksMap);

        for (const learner of gLearners) {
          const markDoc = marksMap.get(learner.id);
          const v =
            markDoc?.body?.v && typeof markDoc.body.v === 'object'
              ? (markDoc.body.v as Record<string, unknown>)
              : undefined;
          for (const subj of subjects) {
            if (markToCbc(v?.[subj]) === null) {
              pending += 1;
            }
          }
        }
      }
    }

    return pending;
  }, [
    openExamDocs,
    activeLearners,
    learnerDocs,
    markDocs,
    activeClassFilter,
    headTeacher,
    teacherGradeItems,
  ]);

  // Compute live Top Learners & Class Ranking from latest published exam (head teacher)
  const { topLearners, classRanking } = useMemo(() => {
    if (!headTeacher || !latestExamDoc || !latestStats) {
      return { topLearners: [] as TopLearnerItem[], classRanking: [] as ClassRankItem[] };
    }

    const marksMap = getExamMarksMap(markDocs, latestStats.examId);
    const gradeMap = new Map<string, string>();
    const addGrade = (g: string) => {
      const norm = normalizeGradeKey(g);
      if (norm && !gradeMap.has(norm)) gradeMap.set(norm, g.trim());
    };
    const examGrades = Array.isArray(latestExamDoc.body?.grades)
      ? (latestExamDoc.body.grades as unknown[]).map(String).filter(Boolean)
      : [];
    examGrades.forEach(addGrade);
    for (const doc of activeLearners) {
      if (doc.body?.grade) addGrade(String(doc.body.grade));
    }
    const allGrades = sortGrades(Array.from(gradeMap.values()));

    const allTop: TopLearnerItem[] = [];
    const classes: ClassRankItem[] = [];

    for (const grade of allGrades) {
      const gLearners = extractGradeLearners(learnerDocs, grade);
      if (gLearners.length === 0) continue;
      const subjects = resolveGradeSubjects(grade, gLearners, marksMap);
      const merit = buildMeritList(gLearners, subjects, marksMap);

      let gMarksSum = 0;
      let gPointsSum = 0;
      let gEntries = 0;
      let gAssessed = 0;

      for (const row of merit) {
        if (row.validCount > 0) {
          gAssessed += 1;
          allTop.push({
            id: row.learner.id,
            name: row.learner.name,
            adm: row.learner.adm,
            grade,
            totalPoints: row.totalPoints,
            totalMarks: row.totalMarks,
            meanLevel: row.meanLevel,
          });
        }
        for (const subj of subjects) {
          const cell = row.scores[subj];
          if (cell?.mark !== null && cell.points !== null) {
            gMarksSum += cell.mark;
            gPointsSum += cell.points;
            gEntries += 1;
          }
        }
      }

      const meanMark = gEntries > 0 ? gMarksSum / gEntries : null;
      const meanPoints = gEntries > 0 ? gPointsSum / gEntries : null;
      const meanLevel =
        meanMark !== null ? markToCbc(Math.round(meanMark))?.level ?? null : null;

      classes.push({
        grade,
        assessed: gAssessed,
        totalLearners: gLearners.length,
        meanMark,
        meanPoints,
        meanLevel,
      });
    }

    allTop.sort((a, b) => {
      if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
      if (b.totalMarks !== a.totalMarks) return b.totalMarks - a.totalMarks;
      return a.name.localeCompare(b.name);
    });

    classes.sort((a, b) => {
      if (b.meanPoints === null && a.meanPoints === null) return 0;
      if (b.meanPoints === null) return -1;
      if (a.meanPoints === null) return 1;
      if (b.meanPoints !== a.meanPoints) return b.meanPoints - a.meanPoints;
      return (b.meanMark ?? 0) - (a.meanMark ?? 0);
    });

    return {
      topLearners: allTop.slice(0, 8),
      classRanking: classes,
    };
  }, [headTeacher, latestExamDoc, latestStats, markDocs, activeLearners, learnerDocs]);

  // Get started steps from live Supabase records
  const getStartedSteps = useMemo(() => {
    const settingsDoc =
      schoolDocs.find((d) => d.path === 'school/settings') ?? schoolDocs[0];
    const body = settingsDoc?.body ?? {};
    const schoolObj =
      body.school && typeof body.school === 'object'
        ? (body.school as Record<string, unknown>)
        : {};
    const hasSchoolDetails = Boolean(String(schoolObj.name ?? body.name ?? '').trim());
    const currentYear = String(new Date().getFullYear());
    const cal = body.cal as Record<string, unknown> | undefined;
    const hasCalendar = Boolean(
      cal && typeof cal === 'object' && cal[currentYear] && Object.keys(cal[currentYear] as object).length > 0
    );

    return [
      {
        id: 'school',
        label: 'Configure school details & badge',
        done: hasSchoolDetails,
        to: '/teach/settings',
      },
      {
        id: 'teachers',
        label: 'Add teachers and subject assignments',
        done: teachersCount > 0,
        to: '/teach/teachers',
      },
      {
        id: 'learners',
        label: 'Enrol active learners by grade',
        done: activeLearners.length > 0,
        to: '/teach/learners',
      },
      {
        id: 'calendar',
        label: `Set ${currentYear} term calendar dates`,
        done: hasCalendar,
        to: '/teach/calendar',
      },
      {
        id: 'exams',
        label: 'Create and publish an exam',
        done: publishedChronological.length > 0,
        to: '/teach/exams',
      },
    ];
  }, [schoolDocs, teachersCount, activeLearners.length, publishedChronological.length]);

  // Today's timetable preview rows
  const todaySchedule = useMemo(() => {
    const dow = new Date().getDay();
    const isWeekend = dow === 0 || dow === 6;
    const dayKey: DayKey = getTodayDayKey();
    const { periods, clubConfig, slotsMap } = timetableData;

    const findGradeKey = (grade: string) =>
      Object.keys(slotsMap).find((k) => gradesMatch(k, grade));

    const myPeriodHits = profile
      ? periods.filter((p) => {
          if (p.kind === 'break' || p.isBreak || isClubCell(p, dayKey, clubConfig)) return false;
          return findTeacherHitsInSlot(slotsMap, dayKey, p.id, profile).length > 0;
        })
      : [];

    const mode: 'grade' | 'mine' =
      activeClassFilter !== 'all'
        ? 'grade'
        : myPeriodHits.length > 0 || !headTeacher
        ? 'mine'
        : 'grade';

    const targetGrade =
      activeClassFilter !== 'all'
        ? activeClassFilter
        : classOptions[0] ?? '';

    const gradeKey = targetGrade ? findGradeKey(targetGrade) : undefined;
    const gradeDayMap = gradeKey ? slotsMap[gradeKey]?.[dayKey] ?? {} : {};

    const items = periods.map((period) => {
      const isBreak = period.kind === 'break' || Boolean(period.isBreak);
      const isClub = isClubCell(period, dayKey, clubConfig);

      if (isBreak) {
        return {
          id: period.id,
          kind: 'break' as const,
          time: period.start,
          range: period.end ? `${period.start}–${period.end}` : period.start,
          title: period.label || 'Break',
          subtitle: '',
          subj: '',
        };
      }

      if (isClub) {
        return {
          id: period.id,
          kind: 'club' as const,
          time: period.start,
          range: period.end ? `${period.start}–${period.end}` : period.start,
          title: clubConfig.label || period.label || 'Clubs & societies',
          subtitle: '',
          subj: '',
        };
      }

      if (mode === 'mine' && profile) {
        const hits = findTeacherHitsInSlot(slotsMap, dayKey, period.id, profile);
        const firstHit = hits[0];
        if (!firstHit) {
          return {
            id: period.id,
            kind: 'free' as const,
            time: period.start,
            range: period.end ? `${period.start}–${period.end}` : period.start,
            title: 'Free period',
            subtitle: '',
            subj: '',
          };
        }
        const gradeList = hits.map((h) => h.grade).join(', ');
        return {
          id: period.id,
          kind: 'lesson' as const,
          time: period.start,
          range: period.end ? `${period.start}–${period.end}` : period.start,
          title: getSubjectDisplayName(firstHit.slot.subj),
          subtitle: firstHit.slot.room
            ? `${gradeList} · ${firstHit.slot.room}`
            : gradeList,
          subj: firstHit.slot.subj,
        };
      }

      const cell = gradeDayMap[period.id];
      if (!cell) {
        return {
          id: period.id,
          kind: 'free' as const,
          time: period.start,
          range: period.end ? `${period.start}–${period.end}` : period.start,
          title: 'Free',
          subtitle: targetGrade ? formatGradeLabel(targetGrade) : '',
          subj: '',
        };
      }

      return {
        id: period.id,
        kind: 'lesson' as const,
        time: period.start,
        range: period.end ? `${period.start}–${period.end}` : period.start,
        title: getSubjectDisplayName(cell.subj),
        subtitle: cell.teacher
          ? `${cell.teacher}${cell.room ? ` · ${cell.room}` : ''}`
          : targetGrade
          ? formatGradeLabel(targetGrade)
          : '',
        subj: cell.subj,
      };
    });

    // Only keep meaningful rows (lessons + breaks/clubs, hiding trailing free if all empty)
    const hasAnyLesson = items.some((i) => i.kind === 'lesson');
    const displayItems = hasAnyLesson ? items : items.filter((i) => i.kind !== 'free');

    return {
      isWeekend,
      dayLabel: DAY_FULL[dayKey],
      mode,
      targetGrade,
      hasAnyLesson,
      items: displayItems,
    };
  }, [timetableData, profile, activeClassFilter, headTeacher, classOptions]);

  if (!profile) return null;

  const firstName =
    (profile.name || profile.username || 'Teacher').trim().split(/\s+/)[0] || 'Teacher';

  const staffRoleResolved = resolveStaffCategoryAndLabel(profile, staffRolesMap);
  const roleSubtitle = headTeacher
    ? profile.school_id
      ? 'Head Teacher'
      : 'Administrator'
    : staffRoleResolved.label;

  const anyError =
    learnersError ?? examsError ?? marksError ?? schoolError ?? teachersError;

  const marksTarget =
    activeClassFilter !== 'all'
      ? `/teach/exams?grade=${encodeURIComponent(activeClassFilter)}`
      : '/teach/exams';

  const quickActions: QuickActionTile[] = [
    {
      label: "Teacher's Workspace",
      subtitle:
        profile.trole === 'class' && profile.cgrade
          ? `${formatGradeLabel(profile.cgrade)} hub & action queue`
          : 'Classes, plans & reports',
      to: '/teach/workspace',
      icon: Sparkles,
      gradientClass: 'bg-gradient-to-br from-[#0038c7] to-[#0d1b5e]',
    },
    {
      label: 'Enter marks',
      subtitle: 'Record CBC scores',
      to: marksTarget,
      icon: ClipboardEdit,
      gradientClass: 'bg-gradient-to-br from-[#3b5bff] to-[#0029b7]',
    },
    {
      label: 'Class register',
      subtitle:
        profile.trole === 'class' && profile.cgrade
          ? `${formatGradeLabel(profile.cgrade)} roll call`
          : 'Daily roll call',
      to: '/teach/register',
      icon: UserCheck,
      gradientClass: 'bg-gradient-to-br from-[#10b981] to-[#0b6e47]',
    },
    {
      label: 'Assignments',
      subtitle: 'Homework & tasks',
      to: '/teach/assignments',
      icon: ClipboardCheck,
      gradientClass: 'bg-gradient-to-br from-[#0ea5e9] to-[#0284c7]',
    },
    {
      label: 'Communications & notices',
      subtitle: 'SMS, notices & chat',
      to: '/teach/communications',
      icon: Bell,
      gradientClass: 'bg-gradient-to-br from-[#f59e0b] to-[#d97706]',
    },
    {
      label: 'Timetable',
      subtitle: 'Weekly schedule',
      to: '/teach/timetable',
      icon: CalendarDays,
      gradientClass: 'bg-gradient-to-br from-[#6366f1] to-[#4338ca]',
    },
  ];

  const completedStepsCount = getStartedSteps.filter((s) => s.done).length;
  const loadingKpis = loadingLearners || loadingExams || loadingMarks;
  const showSchoolSetupGoal = headTeacher && getStartedSteps.length > 0;
  const showProfileGoalCard =
    showSchoolSetupGoal ||
    (!loadingCompletion && !loadingSchool && !loadingStaffContacts && completionStatus.pct < 100);
  const goalPercent = showSchoolSetupGoal
    ? Math.round((completedStepsCount / getStartedSteps.length) * 100)
    : completionStatus.pct;
  const goalValueText = showSchoolSetupGoal
    ? `${completedStepsCount}/${getStartedSteps.length}`
    : `${completionStatus.pct}%`;
  const goalTitle = showSchoolSetupGoal ? 'School Setup' : 'Profile Goal';
  const goalCaption = showSchoolSetupGoal ? 'Steps done' : 'Complete';

  const pastelTileStyles = [
    { card: 'bg-[#f2eeff] border-[#e4dbff]', icon: 'bg-[#ddd2ff] text-[#6d28d9]' },
    { card: 'bg-[#e9fbf1] border-[#cef3df]', icon: 'bg-[#c5f0d8] text-[#047857]' },
    { card: 'bg-[#e9f5ff] border-[#d2e9ff]', icon: 'bg-[#cae6ff] text-[#0369a1]' },
    { card: 'bg-[#fff4e5] border-[#ffe3be]', icon: 'bg-[#ffdfb5] text-[#b45309]' },
    { card: 'bg-[#ffeef2] border-[#ffd8e1]', icon: 'bg-[#ffd1dc] text-[#be123c]' },
  ];

  return (
    <M3PullToRefresh onRefresh={handleRefreshAll}>
      <div className="pb-4">
        {/* [UX] No Offline / Saved indicator in TopHero */}
        <TopHero
          firstName={firstName}
          subtitle={`${getTodayWeekdayLabel()} · ${roleSubtitle}`}
          schoolName={schoolBrand.name}
          schoolInitials={schoolBrand.initials}
          schoolBadgeUrl={schoolBrand.badge}
          unreadCount={unreadNoticesCount}
          onBellClick={() => navigate('/teach/messages')}
          onMenuClick={openOverflowMenu}
          ctaLabel="Enter marks"
          onCtaClick={() => navigate(marksTarget)}
          moment={
            loadingSchool && loadingExams
              ? 'loading'
              : unreadNoticesCount > 0
              ? 'notification'
              : 'idle'
          }
        />

        <div className="mt-2.5 px-2.5 sm:px-3.5 lg:px-4 max-w-[1440px] mx-auto space-y-3">
          {/* Friendly Continue Teaching + GoalRing companion showcase (hides Profile Goal card at 100%) */}
          <div
            className={`grid grid-cols-1 gap-2.5 ${
              showProfileGoalCard ? 'lg:grid-cols-[1fr_250px]' : ''
            }`}
          >
            <div className="rounded-[18px] bg-gradient-to-r from-[#e3f1ff] via-[#ecf6ff] to-[#f4f9ff] border border-white shadow-[0_10px_28px_-14px_rgba(30,64,145,0.16)] p-3 sm:p-3.5 flex flex-col sm:flex-row items-start sm:items-center gap-3 mh-card-lift">
              <div className="h-[68px] w-full sm:w-[112px] rounded-[14px] overflow-hidden shrink-0 bg-[#dceeff] border-2 border-white shadow-[0_8px_20px_-10px_rgba(30,64,145,0.22)]">
                <img
                  src={MASCOT_ASSETS.studyBuddy}
                  alt="Sunny school courtyard"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover select-none"
                />
              </div>
              <div className="min-w-0 flex-1 space-y-1.5 w-full">
                <div>
                  <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-[var(--mh-primary)]">
                    {openExamsCount > 0 ? 'Active term focus' : 'Ready for today'}
                  </p>
                  <p className="font-[var(--font-head)] text-[15px] font-extrabold text-[var(--mh-navy)] truncate">
                    {pendingMarksCount > 0
                      ? `${pendingMarksCount} learner marks waiting`
                      : todaySchedule.hasAnyLesson
                      ? "Today's timetable is ready"
                      : schoolBrand.name}
                  </p>
                  <p className="text-[11.5px] font-semibold text-[var(--mh-muted)] truncate">
                    {displayedLearnersCount} active learners · {openExamsCount} open{' '}
                    {openExamsCount === 1 ? 'exam' : 'exams'}
                  </p>
                </div>
                {showProfileGoalCard && (
                  <div className="flex items-center gap-2.5">
                    <div className="h-1.5 flex-1 rounded-full bg-white/90 overflow-hidden shadow-inner">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[var(--mh-primary-2)] to-[var(--mh-primary)] transition-all duration-700"
                        style={{ width: `${Math.max(8, goalPercent)}%` }}
                      />
                    </div>
                    <span className="num text-[11.5px] font-extrabold text-[var(--mh-navy)] shrink-0">
                      {goalPercent}%
                    </span>
                  </div>
                )}
              </div>
              <Link
                to={marksTarget}
                className="btn-primary !min-h-[36px] !rounded-full !px-4 !text-[12px] shrink-0 w-full sm:w-auto mh-bounce-tap"
              >
                <span>Open</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>

            {showProfileGoalCard && (
              <GlassCard
                padding="sm"
                className="!rounded-[18px] flex items-center gap-3 border border-white/90 mh-card-lift"
              >
                <GoalRing
                  percent={goalPercent}
                  size={74}
                  strokeWidth={7}
                  valueText={goalValueText}
                  caption={goalCaption}
                  icon={<Sparkles className="h-3 w-3 text-[var(--mh-gold)]" aria-hidden="true" />}
                />
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="font-[var(--font-head)] text-[14px] font-extrabold text-[var(--mh-navy)]">
                    {goalTitle}
                  </p>
                  <p className="text-[11.5px] font-semibold text-[var(--mh-muted)] leading-snug">
                    {goalPercent >= 100
                      ? 'Everything is nicely set up!'
                      : showSchoolSetupGoal
                      ? `${getStartedSteps.length - completedStepsCount} checklist step${
                          getStartedSteps.length - completedStepsCount === 1 ? '' : 's'
                        } left`
                      : `${completionStatus.pct}% of your profile ready`}
                  </p>
                </div>
              </GlassCard>
            )}
          </div>
          {/* Profile completion reminder banner (rendered only after completion docs settle to prevent load flash) */}
          {!loadingCompletion &&
            !loadingSchool &&
            !loadingStaffContacts &&
            completionStatus.pct < 100 && (
            <GlassCard
              padding="md"
              className="rise border border-[var(--mh-primary)]/20 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="h-10 w-10 rounded-[14px] bg-[var(--mh-me-bg)] text-[var(--mh-primary)] inline-flex items-center justify-center shrink-0">
                    <Sparkles className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="font-[var(--font-head)] text-sm sm:text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                      Profile {completionStatus.pct}% complete
                    </p>
                    <p className="text-xs font-semibold text-[var(--mh-muted)] truncate">
                      {completionStatus.remainingSections.length > 0
                        ? `Still needed: ${completionStatus.remainingSections.join(' · ')}`
                        : 'Finish setting up your profile details'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    window.dispatchEvent(new CustomEvent('mh:open-profile-completion'))
                  }
                  className="btn-primary !min-h-[44px] !px-4 text-xs shrink-0"
                >
                  Finish up
                </button>
              </div>
              <div className="h-2 w-full rounded-full bg-[var(--mh-bg-2)] overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#0029b7] to-[#0b6e47] transition-all duration-300"
                  style={{ width: `${completionStatus.pct}%` }}
                />
              </div>
            </GlassCard>
          )}

          <StaffEmailBanner />
          <ProjectRequestNoticeCard />

          {/* Home grade filter removed: Head teacher sees whole school grouped by education level cards */}
          {headTeacher && activeLearners.length > 0 && (() => {
            const levelBuckets = [
              { key: 'lower_primary', label: 'Lower Primary', range: 'Grades 1-3', count: 0, grades: new Set<string>() },
              { key: 'upper_primary', label: 'Upper Primary', range: 'Grades 4-6', count: 0, grades: new Set<string>() },
              { key: 'junior_school', label: 'Junior School', range: 'Grades 7-9', count: 0, grades: new Set<string>() },
              { key: 'senior_school', label: 'Senior School', range: 'Grades 10-12', count: 0, grades: new Set<string>() },
            ];
            activeLearners.forEach((doc) => {
              const g = String(doc.body?.grade ?? '');
              const lvl = getEducationLevel(g);
              const bucket = levelBuckets.find((b) => b.key === lvl?.key);
              if (bucket) {
                bucket.count += 1;
                if (g) bucket.grades.add(formatGradeLabel(g));
              }
            });
            const nonEmpty = levelBuckets.filter((b) => b.count > 0);
            if (nonEmpty.length === 0) return null;
            return (
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 rise">
                {nonEmpty.map((bucket) => (
                  <GlassCard key={bucket.key} padding="sm" className="space-y-1">
                    <p className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--mh-muted)]">
                      {bucket.range}
                    </p>
                    <p className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                      {bucket.label}
                    </p>
                    <p className="text-lg font-extrabold text-[var(--mh-primary)] num leading-tight">
                      {bucket.count} <span className="text-xs font-semibold text-[var(--mh-muted)]">learners</span>
                    </p>
                    <p className="text-[11px] font-semibold text-[var(--mh-muted)] truncate">
                      {Array.from(bucket.grades).sort().join(', ')}
                    </p>
                  </GlassCard>
                ))}
              </div>
            );
          })()}

          {/* 2. 2x2 StatTiles */}
          <StatGrid className="rise">
            <StatTile
              icon={Users}
              label="Learners"
              value={loadingLearners ? '—' : displayedLearnersCount}
              sublabel={
                activeClassFilter === 'all'
                  ? headTeacher
                    ? 'Active across grades'
                    : 'In your classes'
                  : formatGradeLabel(activeClassFilter)
              }
              to={
                activeClassFilter !== 'all'
                  ? `/teach/learners?grade=${encodeURIComponent(activeClassFilter)}`
                  : '/teach/learners'
              }
            />

            <StatTile
              icon={ClipboardEdit}
              label="Marks pending"
              value={loadingKpis ? '—' : pendingMarksCount}
              sublabel={
                openExamsCount > 0
                  ? `Across ${openExamsCount} open ${openExamsCount === 1 ? 'exam' : 'exams'}`
                  : 'No open exams'
              }
              gradientClass="bg-gradient-to-b from-[#d9a21b] to-[#b58107]"
              to={marksTarget}
            />

            <StatTile
              icon={Calendar}
              label="Open exams"
              value={loadingExams ? '—' : openExamsCount}
              sublabel={`${publishedChronological.length} published`}
              gradientClass="bg-gradient-to-b from-[#0b6e47] to-[#085235]"
              to="/teach/exams"
            />

            <StatTile
              icon={Mail}
              label="Unread"
              value={loadingNotices ? '—' : unreadNoticesCount}
              sublabel={unreadNoticesCount === 1 ? 'Unread notice' : 'Unread notices'}
              gradientClass="bg-gradient-to-b from-[#6366f1] to-[#4338ca]"
              to="/teach/communications"
            />
          </StatGrid>

          {anyError && (
            <QueryErrorBanner
              error={anyError}
              title="Could not load some dashboard metrics"
              onRetry={() => void handleRefreshAll()}
            />
          )}

          {/* 3. Friendly pastel quick-action tiles */}
          <section className="space-y-2">
            <SectionHeader title="Quick actions" className="!mt-0" />
            <div className="grid grid-cols-2 min-[640px]:grid-cols-3 lg:grid-cols-6 gap-2 sm:gap-2.5">
              {quickActions.map((tile, idx) => {
                const Icon = tile.icon;
                const pastel = pastelTileStyles[idx % pastelTileStyles.length];
                return (
                  <Link
                    key={tile.label}
                    to={tile.to}
                    className={`rounded-[16px] border ${pastel.card} p-2.5 min-h-[76px] min-w-0 flex flex-col justify-between gap-1.5 shadow-[0_8px_20px_-14px_rgba(30,64,145,0.16)] mh-card-lift`}
                  >
                    <div className="flex items-start justify-between gap-1.5">
                      <span
                        className={`h-8 w-8 rounded-[10px] ${pastel.icon} inline-flex items-center justify-center shrink-0 shadow-[0_4px_10px_-6px_rgba(30,64,145,0.2)]`}
                      >
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <ArrowRight
                        className="h-3.5 w-3.5 text-[var(--mh-navy)]/40 mt-1 shrink-0"
                        aria-hidden="true"
                      />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[12.5px] font-extrabold text-[var(--mh-navy)] font-[var(--font-head)] leading-tight line-clamp-2">
                        {tile.label}
                      </p>
                      <p className="text-[10.5px] font-semibold text-[#475569] line-clamp-1 mt-0.5 leading-snug">
                        {tile.subtitle}
                      </p>
                    </div>
                  </Link>
                );
              })}
            </div>
          </section>

          {/* [11] Lively Interactive Overview Widget */}
          <LiveOverviewFunWidget />

          {/* 4. Today's timetable card */}
          <section className="space-y-2.5 rise" style={{ animationDelay: '70ms' }}>
            <SectionHeader
              title="Today's timetable"
              subtitle={
                todaySchedule.isWeekend
                  ? `Weekend · Showing ${todaySchedule.dayLabel}${
                      todaySchedule.mode === 'grade' && todaySchedule.targetGrade
                        ? ` (${formatGradeLabel(todaySchedule.targetGrade)})`
                        : ''
                    }`
                  : `${todaySchedule.dayLabel} · ${
                      todaySchedule.mode === 'mine'
                        ? 'My schedule'
                        : todaySchedule.targetGrade
                        ? formatGradeLabel(todaySchedule.targetGrade)
                        : 'School timetable'
                    }`
              }
              actionLabel="Full timetable"
              actionTo="/teach/timetable"
              className="!mt-0"
            />

            {loadingTimetable ? (
              <Skeleton variant="listRow" count={3} />
            ) : !todaySchedule.hasAnyLesson ? (
              <EmptyState
                icon={Clock}
                title="No lessons scheduled"
                description={
                  todaySchedule.mode === 'mine'
                    ? 'You have no timetabled lessons today.'
                    : 'Set up periods and lessons in the Timetable screen.'
                }
                action={
                  <Link to="/teach/timetable" className="btn-primary">
                    Open timetable
                  </Link>
                }
              />
            ) : (
              <ListStack>
                {todaySchedule.items.map((item) => {
                  if (item.kind === 'break' || item.kind === 'club') {
                    return (
                      <div
                        key={item.id}
                        className={`rounded-[16px] px-4 py-2.5 flex items-center justify-between gap-3 ${
                          item.kind === 'club'
                            ? 'bg-[#d9a21b]/14 text-[var(--mh-ae)]'
                            : 'bg-[var(--mh-navy)]/[0.06] dark:bg-white/[0.07] text-[var(--mh-muted)]'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="text-xs font-extrabold num font-[var(--font-head)] shrink-0">
                            {item.time}
                          </span>
                          <span className="text-xs font-extrabold truncate">
                            {item.title}
                          </span>
                        </div>
                        <span className="text-[11px] font-bold shrink-0 opacity-80">
                          {item.range}
                        </span>
                      </div>
                    );
                  }

                  const theme = getSubjectCoverTheme(item.subj);
                  return (
                    <ListRow
                      key={item.id}
                      to="/teach/timetable"
                      leading={
                        <div className="flex items-center gap-2.5">
                          <span
                            className={`h-9 w-1 rounded-full shrink-0 ${
                              item.kind === 'free'
                                ? 'bg-[var(--mh-line)]'
                                : theme.stripClass
                            }`}
                            aria-hidden="true"
                          />
                          <div className="min-w-[46px]">
                            <p className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] num font-[var(--font-head)] leading-tight">
                              {item.time}
                            </p>
                          </div>
                        </div>
                      }
                      title={
                        <span
                          className={
                            item.kind === 'free'
                              ? 'text-[var(--mh-muted)] font-bold'
                              : ''
                          }
                        >
                          {item.title}
                        </span>
                      }
                      subtitle={item.subtitle || item.range}
                      showChevron
                    />
                  );
                })}
              </ListStack>
            )}
          </section>

          {/* 5. Role-specific sections preserved */}
          {!headTeacher ? (
            <section className="space-y-3 rise" style={{ animationDelay: '100ms' }}>
              <SectionHeader
                title="My classes & subjects"
                actionLabel="Open exams"
                actionTo="/teach/exams"
              />

              {loadingLearners ? (
                <Skeleton variant="card" count={2} />
              ) : teacherGradeItems.length === 0 ? (
                <EmptyState
                  icon={BookOpen}
                  title="No classes assigned"
                  description="Your head teacher has not assigned any grades or subjects to your profile yet."
                />
              ) : (
                <div className="grid grid-cols-1 min-[560px]:grid-cols-2 gap-3">
                  {teacherGradeItems.map((item) => (
                    <GlassCard
                      key={item.grade}
                      as="article"
                      padding="md"
                      className="flex flex-col justify-between gap-4 min-w-0"
                    >
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <h4 className="text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] font-[var(--font-head)]">
                            {formatGradeLabel(item.grade)}
                          </h4>
                          {item.isClassTeacher && <Pill tone="me">Class teacher</Pill>}
                        </div>
                        <p className="text-xs font-bold text-[var(--mh-muted)] tabular-nums">
                          {item.learnerCount} {item.learnerCount === 1 ? 'learner' : 'learners'}
                        </p>
                        <p className="text-xs sm:text-sm font-semibold text-[var(--mh-text)] pt-1 break-words">
                          {item.subjects.length > 0 ? item.subjects.join(' · ') : 'No subjects assigned'}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 pt-2.5 border-t border-[var(--mh-line)]">
                        <Link
                          to={`/teach/learners?grade=${encodeURIComponent(item.grade)}`}
                          className="btn-tonal flex-1 !min-h-[46px] !px-3 text-xs"
                        >
                          <Users className="h-4 w-4" aria-hidden="true" />
                          <span>Learners</span>
                        </Link>
                        <Link
                          to={`/teach/exams?grade=${encodeURIComponent(item.grade)}`}
                          className="btn-primary flex-1 !min-h-[46px] !px-3 text-xs"
                        >
                          <ClipboardEdit className="h-4 w-4" aria-hidden="true" />
                          <span>Enter marks</span>
                        </Link>
                      </div>
                    </GlassCard>
                  ))}
                </div>
              )}
            </section>
          ) : (
            <>
              {latestStats && (
                <Link to="/teach/results" className="block min-w-0 rise">
                  <GlassCard
                    padding="md"
                    className="flex items-center justify-between gap-3 active:scale-[0.99] transition-transform"
                  >
                    <div className="min-w-0">
                      <p className="mh-label">Latest published exam</p>
                      <p className="text-sm sm:text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate font-[var(--font-head)] mt-0.5">
                        {latestStats.title}
                      </p>
                    </div>
                    <Pill tone={levelToPillTone(latestStats.meanLevel)}>
                      {latestStats.meanPoints !== null
                        ? `${latestStats.meanPoints.toFixed(2)} pts${
                            latestStats.meanLevel ? ` · ${latestStats.meanLevel}` : ''
                          }`
                        : 'View'}
                    </Pill>
                  </GlassCard>
                </Link>
              )}

              {/* Get Started Steps & Performance Levels */}
              <section className="grid grid-cols-1 lg:grid-cols-2 gap-4 rise" style={{ animationDelay: '100ms' }}>
                <div className="min-w-0 space-y-3">
                  <SectionHeader
                    title="Get started"
                    subtitle="School workspace setup checklist"
                    className="!mt-0"
                    rightNode={
                      <Pill tone="me" className="num">
                        {completedStepsCount} / {getStartedSteps.length}
                      </Pill>
                    }
                  />

                  <ListStack>
                    {getStartedSteps.map((step) => (
                      <ListRow
                        key={step.id}
                        to={step.to}
                        leading={
                          step.done ? (
                            <span className="h-10 w-10 rounded-[14px] bg-[var(--mh-ee-bg)] text-[var(--mh-ee)] inline-flex items-center justify-center">
                              <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                            </span>
                          ) : (
                            <span className="h-10 w-10 rounded-[14px] bg-[var(--mh-bg)] text-[var(--mh-muted)] inline-flex items-center justify-center">
                              <Circle className="h-5 w-5" aria-hidden="true" />
                            </span>
                          )
                        }
                        title={
                          <span
                            className={
                              step.done
                                ? 'line-through text-[var(--mh-muted)] font-semibold'
                                : ''
                            }
                          >
                            {step.label}
                          </span>
                        }
                        showChevron
                      />
                    ))}
                  </ListStack>
                </div>

                {/* Performance Levels */}
                <GlassCard as="section" padding="md" className="flex flex-col justify-between gap-4 min-w-0">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] font-[var(--font-head)]">
                        Performance levels
                      </h2>
                      <p className="text-xs font-semibold text-[var(--mh-muted)] truncate">
                        {latestStats
                          ? `${latestStats.title} · ${latestStats.totalEntries} subject marks`
                          : 'Waiting for a published exam'}
                      </p>
                    </div>
                    <Link
                      to="/teach/summary"
                      className="btn-tonal !min-h-[40px] !px-3 text-xs whitespace-nowrap shrink-0"
                    >
                      View summary
                    </Link>
                  </div>

                  {!latestStats || latestStats.totalEntries === 0 ? (
                    <div className="py-8 text-center space-y-3">
                      <p className="text-sm font-semibold text-[var(--mh-muted)]">
                        No published exam marks available yet.
                      </p>
                      <Link
                        to="/teach/exams"
                        className="btn-primary !min-h-[46px] text-xs"
                      >
                        <span>Open exams</span>
                      </Link>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <div className="h-2.5 w-full rounded-full overflow-hidden bg-[var(--mh-navy)]/10 dark:bg-white/10 flex">
                        {(
                          [
                            { cat: 'EE', cls: 'lvl-bar-ee' },
                            { cat: 'ME', cls: 'lvl-bar-me' },
                            { cat: 'AE', cls: 'lvl-bar-ae' },
                            { cat: 'BE', cls: 'lvl-bar-be' },
                          ] as const
                        ).map(({ cat, cls }) => {
                          const pct =
                            (latestStats.counts[cat] / latestStats.totalEntries) * 100;
                          if (pct <= 0) return null;
                          return (
                            <div
                              key={cat}
                              style={{ width: `${pct}%` }}
                              className={cls}
                              title={`${cat}: ${latestStats.counts[cat]} (${pct.toFixed(1)}%)`}
                            />
                          );
                        })}
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                        {(['EE', 'ME', 'AE', 'BE'] as const).map((cat) => {
                          const cls = CBC_CATEGORY_CLASSES[cat];
                          const count = latestStats.counts[cat];
                          const pct = Math.round((count / latestStats.totalEntries) * 100);
                          return (
                            <div
                              key={cat}
                              className={`rounded-[16px] px-3 py-2.5 min-w-0 ${cls.bg}`}
                            >
                              <div className="flex items-center justify-between gap-1">
                                <span className={`text-xs font-extrabold ${cls.text}`}>{cat}</span>
                                <span className={`text-[11px] font-bold num ${cls.text}`}>
                                  {pct}%
                                </span>
                              </div>
                              <p className={`num text-xl mt-0.5 ${cls.text}`}>{count}</p>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </GlassCard>
              </section>

              {/* Trend Across Published Exams */}
              <GlassCard as="section" padding="md" className="space-y-4 rise" style={{ animationDelay: '130ms' }}>
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="h-8 w-8 rounded-[14px] bg-[#0029b7]/10 dark:bg-[#8da2ff]/18 text-[var(--mh-primary)] flex items-center justify-center shrink-0">
                      <TrendingUp className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <h2 className="text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] font-[var(--font-head)] truncate">
                      Exam performance trend
                    </h2>
                  </div>
                  <span className="text-xs font-bold text-[var(--mh-muted)] tabular-nums shrink-0">
                    {examTrends.length} published {examTrends.length === 1 ? 'exam' : 'exams'}
                  </span>
                </div>

                {examTrends.length === 0 ? (
                  <p className="text-sm font-semibold text-[var(--mh-muted)] py-4">
                    Trend bars will appear once at least one exam is published.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {examTrends.map((ex, idx) => {
                      const prev = idx > 0 ? examTrends[idx - 1] : null;
                      const deltaPts =
                        ex.meanPoints !== null && prev?.meanPoints !== null && prev?.meanPoints !== undefined
                          ? ex.meanPoints - prev.meanPoints
                          : null;
                      const widthPct =
                        ex.meanPoints !== null ? Math.min(100, Math.max(4, (ex.meanPoints / 8) * 100)) : 0;

                      return (
                        <div key={ex.examId} className="space-y-1.5">
                          <div className="flex items-center justify-between gap-3 text-xs">
                            <span className="font-bold text-[var(--mh-text)] truncate">
                              {ex.title}
                            </span>
                            <span className="num text-xs text-[var(--mh-muted)] shrink-0">
                              {ex.meanPoints !== null ? `${ex.meanPoints.toFixed(2)} pts` : '—'}
                              {ex.meanMark !== null ? ` · ${ex.meanMark.toFixed(1)}%` : ''}
                              {deltaPts !== null
                                ? ` (${deltaPts >= 0 ? '+' : ''}${deltaPts.toFixed(2)})`
                                : ''}
                            </span>
                          </div>
                          <div className="h-[6px] w-full rounded-full bg-[var(--mh-navy)]/10 dark:bg-white/10 overflow-hidden">
                            <div
                              style={{ width: `${widthPct}%` }}
                              className="h-full rounded-full bg-gradient-to-r from-[#3b5bff] to-[#0029b7]"
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </GlassCard>

              {/* Top Learners & Class Ranking */}
              <section className="grid grid-cols-1 lg:grid-cols-2 gap-4 rise" style={{ animationDelay: '160ms' }}>
                <div className="min-w-0 space-y-3">
                  <SectionHeader
                    title="Top learners"
                    subtitle={latestStats ? latestStats.title : 'Latest published exam'}
                    actionLabel="Merit list"
                    actionTo="/teach/results"
                    className="!mt-0"
                  />

                  {topLearners.length === 0 ? (
                    <EmptyState
                      icon={Award}
                      description="No ranked learner marks yet."
                    />
                  ) : (
                    <ListStack>
                      {topLearners.map((item, idx) => (
                        <ListRow
                          key={item.id}
                          avatarText={String(idx + 1)}
                          leadingTone={idx === 0 ? 'gold' : 'me'}
                          title={item.name}
                          subtitle={`${formatGradeLabel(item.grade)} · Adm ${item.adm}`}
                          pill={
                            item.meanLevel
                              ? { label: item.meanLevel, tone: levelToPillTone(item.meanLevel) }
                              : undefined
                          }
                          trailing={
                            <span className="num text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                              {item.totalPoints} pts
                            </span>
                          }
                        />
                      ))}
                    </ListStack>
                  )}
                </div>

                <div className="min-w-0 space-y-3">
                  <SectionHeader
                    title="Class ranking"
                    subtitle="Grades ordered by mean CBC points"
                    actionLabel="Full summary"
                    actionTo="/teach/summary"
                    className="!mt-0"
                  />

                  {classRanking.length === 0 ? (
                    <EmptyState
                      icon={GraduationCap}
                      description="No grade rankings available yet."
                    />
                  ) : (
                    <ListStack>
                      {classRanking.map((cls, idx) => (
                        <ListRow
                          key={cls.grade}
                          avatarText={cls.meanPoints !== null ? String(idx + 1) : '—'}
                          leadingTone={idx === 0 ? 'gold' : 'primary'}
                          title={formatGradeLabel(cls.grade)}
                          subtitle={`${cls.assessed} of ${cls.totalLearners} assessed`}
                          pill={
                            cls.meanLevel
                              ? { label: cls.meanLevel, tone: levelToPillTone(cls.meanLevel) }
                              : undefined
                          }
                          trailing={
                            <div className="text-right">
                              <p className="num text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                                {cls.meanPoints !== null ? `${cls.meanPoints.toFixed(2)} pts` : '—'}
                              </p>
                              <p className="text-[11px] font-bold text-[var(--mh-muted)] tabular-nums">
                                {cls.meanMark !== null ? `${cls.meanMark.toFixed(1)}%` : '—'}
                              </p>
                            </div>
                          }
                        />
                      ))}
                    </ListStack>
                  )}
                </div>
              </section>
            </>
          )}
        </div>
      </div>
    </M3PullToRefresh>
  );
}

