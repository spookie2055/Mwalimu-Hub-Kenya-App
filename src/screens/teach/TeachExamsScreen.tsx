import { TeachMarksScreen } from './TeachMarksScreen';

/**
 * Unified Exams tab:
 * - Every teacher can view exams with Published / Pending release / Open for marks status,
 *   enter marks directly for open exams they teach, and manage RATs.
 * - DOS, Head Teacher (when no DOS is assigned), and Platform Admin also see the
 *   "Manage & publish" tab right inside Exams without affecting any existing records.
 */
export function TeachExamsScreen() {
  return <TeachMarksScreen />;
}
