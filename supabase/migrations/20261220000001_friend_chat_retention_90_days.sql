-- Keep the existing daily schedule and extend both retention windows to 90 days.
create or replace function public.expire_friend_chat_history() returns void
language plpgsql set search_path = '' as $$
declare
  cutoff timestamptz := now() - interval '2160 hours';
  expired uuid[];
begin
  -- Lock the shared rows before touching their payment records.
  expired := array(
    select t.id from public.friend_transactions t
    where t.status = 'settled' and t.remaining_amount = 0
      and coalesce(t.settled_at, t.updated_at) <= cutoff
      and not exists (
        select from public.payment_records p where p.transaction_id = t.id
          and ((p.confirmed is not true and p.rejected is not true)
            or p.confirmed_at > cutoff)
      )
    order by t.id for update skip locked
  );
  if cardinality(expired) > 0 then
    delete from public.friend_dues_undo where parts ?| expired::text[];
    delete from public.payment_records where transaction_id = any(expired);
    delete from public.friend_transactions where id = any(expired);
  end if;

  -- Preserve the empty archive marker used to identify a closed friendship.
  -- Keep unsettled snapshots and unknown states, in their original order.
  update public.friend_chat_archives a set history = (
    select coalesce(jsonb_agg(e order by n), '[]'::jsonb)
    from jsonb_array_elements(a.history) with ordinality as entries(e,n)
    where (
      e->>'status' = 'settled' and (e->>'remaining_amount')::numeric = 0
      and coalesce(e->>'settled_at', e->>'updated_at')::timestamptz <= cutoff
      and not exists (
        select from jsonb_array_elements(e->'payments') p
        where ((p->>'confirmed')::boolean is not true and (p->>'rejected')::boolean is not true)
          or (p->>'confirmed_at')::timestamptz > cutoff
      )
    ) is not true
  ) where history <> '[]'::jsonb;
end;
$$;
revoke all on function public.expire_friend_chat_history() from public, anon, authenticated;
