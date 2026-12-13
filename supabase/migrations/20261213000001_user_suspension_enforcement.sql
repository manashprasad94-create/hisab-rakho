-- Enforce user suspension at the database layer:
-- Suspended users can sign in and read their balances, but all transaction and ledger writes are blocked
-- with an ACCOUNT_SUSPENDED: <reason> error.

alter table public.profiles
  add column if not exists is_suspended boolean not null default false,
  add column if not exists suspended_reason text null,
  add column if not exists suspended_at timestamptz null;

create or replace function public.protect_profile_suspension_fields()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null
     and coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role'
     and (
       new.is_suspended is distinct from old.is_suspended
       or new.suspended_reason is distinct from old.suspended_reason
       or new.suspended_at is distinct from old.suspended_at
     ) then
    raise exception 'Only an administrator can change account suspension status' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_protect_profile_suspension_fields on public.profiles;
create trigger trg_protect_profile_suspension_fields
  before update on public.profiles
  for each row
  execute function public.protect_profile_suspension_fields();

create or replace function public.assert_not_suspended(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_suspended boolean;
  v_reason text;
begin
  if p_user_id is null then
    return;
  end if;

  select is_suspended, suspended_reason
  into v_suspended, v_reason
  from public.profiles
  where id = p_user_id;

  if coalesce(v_suspended, false) then
    raise exception 'ACCOUNT_SUSPENDED: %',
      coalesce(nullif(btrim(v_reason), ''), 'Suspended by administrator')
      using errcode = '42501';
  end if;
end;
$$;

revoke all on function public.assert_not_suspended(uuid) from public;

create or replace function public.block_suspended_user_writes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null
     and coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role' then
    perform public.assert_not_suspended(auth.uid());
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

do $$
declare
  v_table text;
  v_tables text[] := array[
    'friend_transactions',
    'payment_records',
    'group_expenses',
    'group_funds',
    'group_fund_members',
    'group_fund_transactions',
    'group_fund_balances',
    'personal_expenses',
    'external_transactions',
    'friendships'
  ];
begin
  foreach v_table in array v_tables loop
    if to_regclass('public.' || v_table) is not null then
      execute format('drop trigger if exists trg_block_suspended_writes on public.%I', v_table);
      execute format(
        'create trigger trg_block_suspended_writes before insert or update or delete on public.%I for each row execute function public.block_suspended_user_writes()',
        v_table
      );
    end if;
  end loop;
end;
$$;

-- Enable realtime updates on profiles so active sessions receive suspension status immediately
do $$
begin
  alter publication supabase_realtime add table public.profiles;
exception
  when duplicate_object or undefined_object then null;
end;
$$;

notify pgrst, 'reload schema';
