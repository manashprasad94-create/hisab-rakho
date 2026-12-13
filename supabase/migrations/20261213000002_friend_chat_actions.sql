-- A closed pair stays recorded even after the recipient removes the archive.
-- Only the recipient can read the snapshot. Live balances never include it.
create table public.friend_chat_archives (
  owner_id uuid not null references public.profiles(id) on delete cascade,
  friend_id uuid not null references public.profiles(id) on delete cascade,
  history jsonb not null default '[]',
  primary key (owner_id, friend_id),
  check (owner_id <> friend_id)
);
alter table public.friend_chat_archives enable row level security;
revoke all on public.friend_chat_archives from public, anon, authenticated;
grant select on public.friend_chat_archives to authenticated;
create policy own_chat_archive on public.friend_chat_archives for select to authenticated
  using (owner_id = (select auth.uid()) and history <> '[]'::jsonb);

-- A settled transaction can be cleared independently by either participant.
-- Once both have cleared it, there is no longer a copy to keep.
alter table public.friend_transactions add column cleared_by uuid;
alter table public.friend_transactions enable row level security;
alter table public.payment_records enable row level security;
create policy hide_cleared_transactions on public.friend_transactions
  as restrictive for select to authenticated
  using (cleared_by is distinct from (select auth.uid()));
create policy hide_cleared_payments on public.payment_records
  as restrictive for select to authenticated
  using (exists (select 1 from public.friend_transactions t where t.id = payment_records.transaction_id));

-- A stale cancel/reject request cannot remove a friendship after acceptance.
create or replace function public.remove_friendship(p_friendship_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.friendships
  where id = p_friendship_id and status = 'pending' and auth.uid() in (user_a,user_b);
  if not found then raise exception 'Request is no longer pending' using errcode = '42501'; end if;
end;
$$;
revoke all on function public.remove_friendship(uuid) from public, anon;
grant execute on function public.remove_friendship(uuid) to authenticated;

create function public.friend_chat_mode(p_friend_id uuid)
returns text language sql stable security definer set search_path = ''
as $$
  select case
    when exists (select 1 from public.friendships where status = 'accepted' and
      ((user_a = auth.uid() and user_b = p_friend_id) or (user_a = p_friend_id and user_b = auth.uid())))
      then 'active'
    when exists (select 1 from public.friend_chat_archives where owner_id = auth.uid()
      and friend_id = p_friend_id and history <> '[]'::jsonb) then 'archive'
    when exists (select 1 from public.friend_chat_archives where
      (owner_id = auth.uid() and friend_id = p_friend_id) or (owner_id = p_friend_id and friend_id = auth.uid()))
      then 'removed'
    else 'request'
  end;
$$;

-- Existing single-expense requests to new contacts remain possible. Former
-- friends must accept a new friendship first, including for direct RPC calls.
create function public.guard_closed_friend_chat()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    least(new.payer_id,new.payee_id)::text || ':' || greatest(new.payer_id,new.payee_id)::text, 0));
  if exists (select 1 from public.friend_chat_archives where
      (owner_id = new.payer_id and friend_id = new.payee_id) or
      (owner_id = new.payee_id and friend_id = new.payer_id))
    and not exists (select 1 from public.friendships where status = 'accepted' and
      ((user_a = new.payer_id and user_b = new.payee_id) or
       (user_a = new.payee_id and user_b = new.payer_id))) then
    raise exception 'Add this person as a friend again before recording transactions' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger guard_closed_friend_chat before insert on public.friend_transactions
  for each row execute function public.guard_closed_friend_chat();

create function public.delete_friend_chat_history(p_friend_id uuid, p_action text)
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_friendship_id uuid;
  v_ids uuid[];
  v_delete uuid[];
  v_history jsonb;
begin
  if v_user is null or p_friend_id is null or p_friend_id = v_user then
    raise exception 'Choose a friend' using errcode = '42501';
  end if;
  perform public.assert_not_suspended(v_user);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    least(v_user,p_friend_id)::text || ':' || greatest(v_user,p_friend_id)::text, 0));

  if p_action = 'remove_archive' then
    update public.friend_chat_archives set history = '[]'
      where owner_id = v_user and friend_id = p_friend_id and history <> '[]'::jsonb;
    if not found then raise exception 'Archive unavailable'; end if;
    return 1;
  end if;
  if p_action is null or p_action not in ('clear_settled','unfriend') then
    raise exception 'Unknown chat action';
  end if;

  select id into v_friendship_id from public.friendships
    where status = 'accepted' and ((user_a = v_user and user_b = p_friend_id)
      or (user_a = p_friend_id and user_b = v_user)) for update;
  if not found then raise exception 'This friendship is no longer active' using errcode = '42501'; end if;

  v_ids := array(
    select id from public.friend_transactions
    where ((payer_id = v_user and payee_id = p_friend_id)
        or (payer_id = p_friend_id and payee_id = v_user))
      and (p_action = 'unfriend' or
        (status = 'settled' and remaining_amount = 0 and cleared_by is distinct from v_user))
    order by id for update
  );
  if p_action = 'clear_settled' then
    v_delete := array(select id from public.friend_transactions
      where id = any(v_ids) and cleared_by = p_friend_id);
    update public.friend_transactions set cleared_by = v_user
      where id = any(v_ids) and cleared_by is null;
  else
    -- Save the other person's visible entries before removing the shared rows.
    select coalesce(jsonb_agg((to_jsonb(t) - 'cleared_by') || jsonb_build_object(
      'payments', coalesce((select jsonb_agg(to_jsonb(p) order by p.marked_paid_at desc)
        from public.payment_records p where p.transaction_id = t.id), '[]'::jsonb))
      order by t.created_at desc, t.id), '[]'::jsonb)
    into v_history from public.friend_transactions t
    where t.id = any(v_ids) and t.cleared_by is distinct from p_friend_id;

    insert into public.friend_chat_archives(owner_id,friend_id,history)
      values (p_friend_id,v_user,v_history)
      on conflict (owner_id,friend_id) do update
        set history = excluded.history || public.friend_chat_archives.history;
    update public.friend_chat_archives set history = '[]'
      where owner_id = v_user and friend_id = p_friend_id;
    v_delete := v_ids;
    delete from public.friendships where id = v_friendship_id;
  end if;
  delete from public.payment_records where transaction_id = any(v_delete);
  delete from public.friend_transactions where id = any(v_delete);
  return cardinality(v_ids);
end;
$$;

revoke all on function public.guard_closed_friend_chat() from public, anon, authenticated;
revoke all on function public.friend_chat_mode(uuid) from public, anon;
revoke all on function public.delete_friend_chat_history(uuid, text) from public, anon;
grant execute on function public.friend_chat_mode(uuid) to authenticated;
grant execute on function public.delete_friend_chat_history(uuid, text) to authenticated;
notify pgrst, 'reload schema';
