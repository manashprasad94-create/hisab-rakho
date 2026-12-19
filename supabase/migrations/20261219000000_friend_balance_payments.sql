-- Apply reciprocal dues without manufacturing cash receipts. All amounts in rupees.
alter table public.friend_transactions
  add column offset_amount numeric not null default 0 check (offset_amount >= 0 and offset_amount <= amount);

-- Same pair lock as chat deletion. Lock open rows before reading claims, including
-- expenses outside the currently loaded page. Never consume a pending payment.
create function public.offset_friend_dues(p_a uuid, p_b uuid)
returns numeric language plpgsql security definer set search_path = ''
as $$
declare v_matched numeric;
begin
  perform pg_advisory_xact_lock(hashtextextended(
    least(p_a,p_b)::text || ':' || greatest(p_a,p_b)::text, 0));
  perform 1 from public.friend_transactions
    where ((payer_id=p_a and payee_id=p_b) or (payer_id=p_b and payee_id=p_a))
      and status in ('pending','partially_paid') order by id for update;

  with available as (
    select t.id,t.payer_id,t.created_at,greatest(0,t.remaining_amount -
      coalesce((select sum(r.amount) from public.payment_records r
        where r.transaction_id=t.id and not r.confirmed and not r.rejected),0)) as free
    from public.friend_transactions t
    where ((t.payer_id=p_a and t.payee_id=p_b) or (t.payer_id=p_b and t.payee_id=p_a))
      and t.status in ('pending','partially_paid')
  ), ranked as (
    select *,sum(free) over(partition by payer_id order by created_at desc,id desc) - free as prior,
      least(coalesce(sum(free) filter(where payer_id=p_a) over(),0),
            coalesce(sum(free) filter(where payer_id=p_b) over(),0)) as budget
    from available
  ), allocations as (
    select id,least(free,budget-prior) as applied from ranked where free>0 and prior<budget
  ), changed as (
    update public.friend_transactions t
      set remaining_amount=t.remaining_amount-a.applied,
          offset_amount=t.offset_amount+a.applied,
          status=case when t.remaining_amount=a.applied then 'settled' else 'partially_paid' end,
          updated_at=now()
      from allocations a where t.id=a.id
      returning a.applied
  ) select coalesce(sum(applied),0)/2 into v_matched from changed;
  return v_matched;
end;
$$;
revoke all on function public.offset_friend_dues(uuid,uuid) from public,anon,authenticated;

create or replace function public.accept_friend_transaction(p_transaction_id uuid)
returns public.friend_transactions language plpgsql security definer set search_path = ''
as $$
declare t public.friend_transactions%rowtype;
begin
  select * into t from public.friend_transactions
    where id=p_transaction_id and status='pending_acceptance'
      and created_by<>auth.uid() and auth.uid() in (payer_id,payee_id);
  if not found then raise exception 'You cannot accept this request' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(
    least(t.payer_id,t.payee_id)::text || ':' || greatest(t.payer_id,t.payee_id)::text, 0));
  update public.friend_transactions set status='pending',updated_at=now()
    where id=p_transaction_id and status='pending_acceptance'
      and created_by<>auth.uid() and auth.uid() in (payer_id,payee_id)
    returning * into t;
  if not found then raise exception 'Request already handled'; end if;
  perform public.offset_friend_dues(t.payer_id,t.payee_id);
  select * into t from public.friend_transactions where id=p_transaction_id;
  return t;
end;
$$;

-- Positive expected balance means the caller is owed money. Only the creditor
-- can acknowledge receipt. Debtor reports keep the existing confirmation flow.
create function public.record_friend_balance_payment(
  p_friend_id uuid, p_amount numeric, p_expected_balance numeric, p_offset_only boolean default false
) returns numeric language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := auth.uid();
  net numeric;
  matched numeric;
  outstanding numeric := p_amount;
  part numeric;
  t public.friend_transactions%rowtype;
begin
  if me is null or p_friend_id is null or me=p_friend_id then
    raise exception 'Choose a friend' using errcode='42501';
  end if;
  perform public.assert_not_suspended(me);
  matched := public.offset_friend_dues(me,p_friend_id);
  select coalesce(sum(case when payer_id=me then remaining_amount else -remaining_amount end),0)
    into net from public.friend_transactions
    where ((payer_id=me and payee_id=p_friend_id) or (payer_id=p_friend_id and payee_id=me))
      and status in ('pending','partially_paid');
  if net is distinct from p_expected_balance then raise exception 'Balance changed. Refresh and try again.'; end if;
  if p_offset_only then
    if matched=0 then raise exception 'No matching dues. Resolve pending payments first.'; end if;
    return matched;
  end if;
  if p_amount is null or p_amount<=0 or p_amount<>round(p_amount,2) or p_amount>abs(net) then
    raise exception 'Enter an amount within the outstanding balance.';
  end if;
  if exists (select 1 from public.payment_records r join public.friend_transactions f on f.id=r.transaction_id
      where ((f.payer_id=me and f.payee_id=p_friend_id) or (f.payer_id=p_friend_id and f.payee_id=me))
        and f.status in ('pending','partially_paid') and not r.confirmed and not r.rejected) then
    raise exception 'Confirm or reject the pending payment before recording another.';
  end if;
  for t in select * from public.friend_transactions
    where payer_id=case when net>0 then me else p_friend_id end
      and payee_id=case when net>0 then p_friend_id else me end
      and status in ('pending','partially_paid') and remaining_amount>0
    order by created_at desc,id desc
  loop
    part := least(t.remaining_amount,outstanding);
    if net>0 then
      insert into public.payment_records(transaction_id,paid_by,amount,confirmed,confirmed_at)
        values(t.id,t.payee_id,part,true,now());
      update public.friend_transactions set remaining_amount=t.remaining_amount-part,
        status=case when t.remaining_amount=part then 'settled' else 'partially_paid' end,
        updated_at=now() where id=t.id;
    else
      perform public.claim_friend_payment(t.id,part);
    end if;
    outstanding := outstanding-part;
    exit when outstanding=0;
  end loop;
  if outstanding<>0 then raise exception 'Balance changed. Refresh and try again.'; end if;
  return p_amount;
end;
$$;
revoke all on function public.record_friend_balance_payment(uuid,numeric,numeric,boolean) from public,anon;
grant execute on function public.record_friend_balance_payment(uuid,numeric,numeric,boolean) to authenticated;
notify pgrst, 'reload schema';
