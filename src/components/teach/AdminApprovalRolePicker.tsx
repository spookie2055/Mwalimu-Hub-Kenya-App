import React from 'react';
import { ADMIN_APPROVAL_ROLE_OPTIONS } from '../../lib/approvalRoles';

interface AdminApprovalRolePickerProps {
  visible: boolean;
  value: string;
  onChange: (role: string) => void;
  label?: string;
}

export const AdminApprovalRolePicker: React.FC<AdminApprovalRolePickerProps> = ({
  visible,
  value,
  onChange,
  label = 'Approve & stamp as role',
}) => {
  if (!visible) return null;

  const isPreset = ADMIN_APPROVAL_ROLE_OPTIONS.includes(
    value as (typeof ADMIN_APPROVAL_ROLE_OPTIONS)[number]
  );

  return (
    <div className="rounded-xl bg-[var(--mh-surface-low)] p-3 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--mh-text-muted)]">
          {label}
        </span>
        <span className="text-[11px] font-semibold text-[#0029b7] dark:text-blue-300">
          Platform Admin option
        </span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {ADMIN_APPROVAL_ROLE_OPTIONS.map((roleOpt) => {
          const active = value === roleOpt;
          return (
            <button
              key={roleOpt}
              type="button"
              onClick={() => onChange(roleOpt)}
              className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold transition-colors ${
                active
                  ? 'bg-[#0029b7] text-white'
                  : 'bg-white dark:bg-slate-800 text-[var(--mh-ink)] hover:bg-blue-50 dark:hover:bg-slate-700'
              }`}
            >
              {roleOpt}
            </button>
          );
        })}
      </div>
      <input
        type="text"
        value={isPreset ? '' : value}
        onChange={(e) => onChange(e.target.value || 'Platform Admin')}
        placeholder="Or type a custom approval role (e.g. Academic Dean)"
        className="w-full min-h-[38px] rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-[var(--mh-ink)] outline-none focus:ring-2 focus:ring-blue-400"
      />
    </div>
  );
};
