-- Admin console audit trail and brute-force login protection.
-- Access is restricted strictly to service_role (Edge Functions); anon and authenticated clients have no access.

create table if not exists public.admin_audit_logs (
  id uuid primary key default gen_random_uuid(),
  action text not null,
  target_user_id uuid null,
  target_table text null,
  target_id uuid null,
  reason text null,
  before_state jsonb null,
  after_state jsonb null,
  ip_address text null,
  created_at timestamptz not null default now()
);

create index if not exists admin_audit_logs_created_idx
  on public.admin_audit_logs (created_at desc);

create index if not exists admin_audit_logs_target_user_idx
  on public.admin_audit_logs (target_user_id, created_at desc);

alter table public.admin_audit_logs enable row level security;
revoke all on public.admin_audit_logs from public, anon, authenticated;

create table if not exists public.admin_login_attempts (
  scope text primary key,
  failed_count integer not null default 0,
  locked_until timestamptz null,
  updated_at timestamptz not null default now()
);

alter table public.admin_login_attempts enable row level security;
revoke all on public.admin_login_attempts from public, anon, authenticated;

notify pgrst, 'reload schema';
