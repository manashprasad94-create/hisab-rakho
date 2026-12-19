-- One private undo receipt per initiator and friend. Only the RPC accesses it.
create table public.friend_dues_undo (
  actor uuid not null references public.profiles(id) on delete cascade,
  friend uuid not null references public.profiles(id) on delete cascade,
  receipt uuid not null default gen_random_uuid(),
  amount numeric not null check (amount > 0),
  parts jsonb not null,
  primary key (actor,friend)
);
alter table public.friend_dues_undo enable row level security;
revoke all on public.friend_dues_undo from public, anon, authenticated;

create function public.manage_friend_dues(
  p_friend_id uuid, p_action text, p_balance numeric default null, p_receipt uuid default null
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := auth.uid();
  saved public.friend_dues_undo%rowtype;
  previous jsonb;
  applied numeric;
  deltas jsonb;
  changed integer;
begin
  if me is null or p_friend_id is null or me=p_friend_id then
    raise exception 'Choose a friend' using errcode='42501';
  end if;
  if p_action='latest' then
    select * into saved from public.friend_dues_undo where actor=me and friend=p_friend_id;
    if not found or exists (
      select 1 from jsonb_each_text(saved.parts) d
      left join public.friend_transactions t on t.id=d.key::uuid
      where t.id is null or t.cleared_by is not null or t.status not in ('settled','partially_paid')
        or t.offset_amount<d.value::numeric
    ) then return null; end if;
    return jsonb_build_object('id',saved.receipt,'amount',saved.amount);
  end if;

  perform public.assert_not_suspended(me);
  perform pg_advisory_xact_lock(hashtextextended(
    least(me,p_friend_id)::text || ':' || greatest(me,p_friend_id)::text, 0));
  if p_action='adjust' then
    -- The payment RPC takes the same pair lock and validates the signed balance.
    select jsonb_object_agg(id,offset_amount) into previous from public.friend_transactions
      where ((payer_id=me and payee_id=p_friend_id) or (payer_id=p_friend_id and payee_id=me))
        and status in ('pending','partially_paid');
    applied := public.record_friend_balance_payment(p_friend_id,0,p_balance,true);
    select jsonb_object_agg(t.id,t.offset_amount-d.value::numeric) into deltas
      from jsonb_each_text(previous) d join public.friend_transactions t on t.id=d.key::uuid
      where t.offset_amount>d.value::numeric;
    if (select sum(value::numeric) from jsonb_each_text(deltas)) is distinct from applied*2 then
      raise exception 'Expenses changed. Refresh and try again.';
    end if;
    insert into public.friend_dues_undo(actor,friend,amount,parts) values(me,p_friend_id,applied,deltas)
      on conflict(actor,friend) do update set receipt=gen_random_uuid(),amount=excluded.amount,parts=excluded.parts
      returning * into saved;
  elsif p_action='undo' then
    select * into saved from public.friend_dues_undo
      where actor=me and friend=p_friend_id and receipt=p_receipt for update;
    if not found then raise exception 'This adjustment is no longer available.'; end if;
    -- Restore only this offset. Never rewrite or remove a payment record.
    update public.friend_transactions t
      set remaining_amount=t.remaining_amount+d.value::numeric,
          offset_amount=t.offset_amount-d.value::numeric,
          status=case when t.remaining_amount+d.value::numeric=t.amount then 'pending' else 'partially_paid' end,
          updated_at=now()
      from jsonb_each_text(saved.parts) d
      where t.id=d.key::uuid and t.cleared_by is null and t.status in ('settled','partially_paid')
        and ((t.payer_id=me and t.payee_id=p_friend_id) or (t.payer_id=p_friend_id and t.payee_id=me))
        and t.offset_amount>=d.value::numeric and t.remaining_amount+d.value::numeric<=t.amount;
    get diagnostics changed = row_count;
    if changed<>(select count(*) from jsonb_object_keys(saved.parts)) then
      raise exception 'These expenses changed or were cleared. No dues were reopened.';
    end if;
    delete from public.friend_dues_undo where actor=me and friend=p_friend_id;
  else
    raise exception 'Unknown dues action';
  end if;
  return jsonb_build_object('id',saved.receipt,'amount',saved.amount);
end;
$$;
revoke all on function public.manage_friend_dues(uuid,text,numeric,uuid) from public,anon;
grant execute on function public.manage_friend_dues(uuid,text,numeric,uuid) to authenticated;
notify pgrst, 'reload schema';
