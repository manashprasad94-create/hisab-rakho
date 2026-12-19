-- Record the actual settlement time from now on. Older rows use their
-- last update and last confirmed payment, whichever is later.
alter table public.friend_transactions add column settled_at timestamptz;

create function public.track_friend_settlement() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status = 'settled' and new.remaining_amount = 0 then
    if tg_op = 'UPDATE' and old.status = 'settled' and old.remaining_amount = 0 then
      new.settled_at := coalesce(old.settled_at, old.updated_at, now());
    else
      new.settled_at := now();
    end if;
  else
    new.settled_at := null;
  end if;
  return new;
end;
$$;
create trigger track_friend_settlement before insert or update on public.friend_transactions
for each row execute function public.track_friend_settlement();

create function public.expire_friend_chat_history() returns void
language plpgsql set search_path = '' as $$
declare
  cutoff timestamptz := now() - interval '720 hours';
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

-- Supabase cron runs in UTC. 21:30 UTC is 03:00 IST the next day.
create extension if not exists pg_cron;
select cron.schedule('expire-friend-chat-history', '30 21 * * *',
  'select public.expire_friend_chat_history()');
