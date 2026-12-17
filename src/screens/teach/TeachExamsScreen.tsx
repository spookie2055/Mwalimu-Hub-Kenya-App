import { useMemo } from 'react';
import { Lock } from 'lucide-react';
import { Link } from 'react-router';
import { ExamsManagerSection } from '../../components/teach/ExamsManagerSection';
import { EmptyState } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useDocs } from '../../hooks/useDocs';
import {
  canControlAcademic,
  hasAssignedDos,
  isDosOfficer,
  isHeadTeacher,
} from '../../lib/teachHelpers';

export function TeachExamsScreen() {
  const { profile } = useAuth();
  const { docs: schoolDocs } = useDocs('school');

  const settingsDoc = useMemo(
    () => schoolDocs.find((d) => d.path === 'school/settings') ?? schoolDocs[0] ?? null,
    [schoolDocs]
  );

  const academicControl = canControlAcademic(profile, settingsDoc?.body);
  const dosElsewhere =
    isHeadTeacher(profile) &&
    hasAssignedDos(settingsDoc?.body) &&
    !isDosOfficer(profile, settingsDoc?.body);

  if (!academicControl) {
    return (
      <EmptyState
        icon={Lock}
        title="DOS academic control"
        description={
          dosElsewhere
            ? 'An appointed Director of Studies (DOS) manages exam creation, publishing, and learner results access for this school.'
            : 'Only the Director of Studies (DOS) — or Head Teacher when no DOS is appointed — can create, publish, reopen, or delete exams.'
        }
        action={
          dosElsewhere ? (
            <Link
              to="/teach/teachers"
              className="btn-tonal !min-h-[44px] !px-4 !text-xs inline-flex items-center"
            >
              Manage DOS in Teachers
            </Link>
          ) : undefined
        }
      />
    );
  }

  return <ExamsManagerSection />;
}
