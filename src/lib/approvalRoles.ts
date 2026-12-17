export const ADMIN_APPROVAL_ROLE_OPTIONS = [
  'Platform Admin',
  'Head Teacher',
  'Director of Studies (DOS)',
  'Deputy Head Teacher',
  'Director / Manager',
] as const;

export type AdminApprovalRoleOption = (typeof ADMIN_APPROVAL_ROLE_OPTIONS)[number];

export function formatStampAuthor(
  name: string | undefined | null,
  selectedRole: string | undefined | null
): string {
  const cleanName = (name ?? '').trim() || 'Platform Admin';
  const cleanRole = (selectedRole ?? '').trim() || 'Platform Admin';
  if (cleanName.toLowerCase().includes(cleanRole.toLowerCase())) {
    return cleanName;
  }
  return `${cleanName} (${cleanRole})`;
}
