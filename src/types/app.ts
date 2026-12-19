export type UserRole = 'admin' | 'teacher' | 'student';
export type TeacherRole = 'class' | 'subject';

export interface UserProfile {
  id: string;
  username: string;
  name: string;
  role: UserRole;
  assign: Record<string, string[]> | null;
  must_change: boolean;
  school_id: string | null;
  photo: string | null;
  trole: TeacherRole | null;
  cgrade: string | null;
  learner_id: string | null;
  tsc?: string | null;
}

export interface SchoolRecord {
  id: string;
  name: string;
  logo?: string | null;
  county?: string | null;
  address?: string | null;
}

export interface DocRecord<T extends Record<string, unknown> = Record<string, unknown>> {
  school: string;
  path: string;
  coll: string;
  body: T;
  updated_at?: string | null;
}

export type SaveStatus = 'saved' | 'retrying' | 'offline';

export interface ToastItem {
  id: string;
  type: 'error' | 'success' | 'warning' | 'info';
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}
