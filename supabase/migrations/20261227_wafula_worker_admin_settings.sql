-- Persistent settings for the Wafula Admin Control Centre on Cloudflare Workers.
-- Scope is an empty string for platform-wide settings or a school id for school settings.
create table if not exists public.wafula_admin_settings (
  setting_key text not null check (setting_key in ('features', 'safeguarding_policy')),
  scope_id text not null default '',
  setting_value jsonb not null default '{}'::jsonb,
  updated_by uuid,
  updated_at timestamptz not null default now(),
  primary key (setting_key, scope_id)
);

alter table public.wafula_admin_settings enable row level security;

drop policy if exists wafula_admin_settings_select on public.wafula_admin_settings;
create policy wafula_admin_settings_select on public.wafula_admin_settings
  for select using (
    (setting_key = 'features' and public.wafula_is_school_admin(nullif(scope_id, '')))
    or
    (setting_key = 'safeguarding_policy' and public.wafula_is_safeguarding_officer(nullif(scope_id, '')))
  );

drop policy if exists wafula_admin_settings_write on public.wafula_admin_settings;
create policy wafula_admin_settings_write on public.wafula_admin_settings
  for all using (
    (setting_key = 'features' and public.wafula_is_school_admin(nullif(scope_id, '')))
    or
    (setting_key = 'safeguarding_policy' and public.wafula_is_safeguarding_officer(nullif(scope_id, '')))
  )
  with check (
    (setting_key = 'features' and public.wafula_is_school_admin(nullif(scope_id, '')))
    or
    (setting_key = 'safeguarding_policy' and public.wafula_is_safeguarding_officer(nullif(scope_id, '')))
  );

grant select, insert, update, delete on public.wafula_admin_settings to authenticated;
