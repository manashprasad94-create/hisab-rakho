// Run with Node and @electric-sql/pglite installed, or set PGLITE_MODULE to its file URL.
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import test from 'node:test'
const { PGlite } = await import(process.env.PGLITE_MODULE || '@electric-sql/pglite')
const sql = file => readFileSync(new URL('../supabase/migrations/' + file + '.sql', import.meta.url),'utf8')
test('friend balances, offsets and payments', async () => {
 const db=new PGlite()
 try {
 await db.exec(`
 create role anon; create role authenticated;
 create schema auth;
 create function auth.uid() returns uuid language sql as $$ select current_setting('test.uid')::uuid $$;
 create function public.assert_not_suspended(uuid) returns void language sql as $$ select null::void $$;
 create table profiles(id uuid primary key);
 create table friend_transactions(cleared_by uuid,id uuid primary key default gen_random_uuid(),created_by uuid,payer_id uuid,payee_id uuid,
 amount numeric, remaining_amount numeric, status text, created_at timestamptz default now(),updated_at timestamptz);
 create table payment_records(id uuid primary key default gen_random_uuid(),transaction_id uuid,paid_by uuid,amount numeric,
 confirmed boolean default false,rejected boolean default false,confirmed_at timestamptz,rejected_at timestamptz);`)
 const prior=sql('20261006000007_friend_transaction_permissions')
 await db.exec(prior.slice(prior.indexOf('create or replace function public.claim_friend_payment'),prior.indexOf('revoke all')))
 const atomic=sql('20261006000003_atomic_money_operations')
 await db.exec(atomic.slice(atomic.indexOf('create or replace function public.confirm_friend_payment'),atomic.indexOf('revoke all on function public.confirm_friend_payment')))
 await db.exec(sql('20261219000000_friend_balance_payments'))
 await db.exec(sql('20261219000001_undo_adjust_dues'))
 const a='00000000-0000-0000-0000-000000000001',b='00000000-0000-0000-0000-000000000002'
 await db.query('insert into profiles(id) values ($1),($2)',[a,b])
 const login=id=>db.exec("set test.uid='"+id+"'")
 const one=async(q,...args)=>(await db.query(q,args)).rows[0]
 const add=async(x,y,n,s='pending')=>(await one('insert into friend_transactions(created_by,payer_id,payee_id,amount,remaining_amount,status) values($1,$1,$2,$3,$3,$4) returning id',x,y,n,s)).id
 const accept=id=>one('select public.accept_friend_transaction($1)',id)
 const balance=(id,n,net,only=false)=>one('select record_friend_balance_payment($1,$2,$3,$4)',id,n,net,only)
 const read=id=>one('select remaining_amount::float8 as due,offset_amount::float8 as credit,status from friend_transactions where id=$1',id)
 const clear=()=>db.exec('truncate payment_records,friend_transactions')
 await login(a)
 const petrol=await add(a,b,300),food=await add(b,a,100,'pending_acceptance')
 await accept(food)
 assert.deepEqual(await read(food),{due:0,credit:100,status:'settled'})
 assert.deepEqual(await read(petrol),{due:200,credit:100,status:'partially_paid'})
 await assert.rejects(accept(food))
 await balance(b,100,200)
 assert.equal((await read(petrol)).due,100)
 await assert.rejects(balance(b,100,200))
 await assert.rejects(balance(b,101,100))
 await assert.rejects(balance(b,0.001,100))
 await balance(b,100,100)
 const later=await add(b,a,100,'pending_acceptance')
 await accept(later)
 assert.equal((await read(later)).due,100)
 await clear()
 const fullFirst=await add(a,b,80.25),fullSecond=await add(a,b,150)
 await login(b)
 await balance(a,230.25,-230.25)
 await assert.rejects(balance(a,230.25,-230.25))
 assert.equal((await read(fullFirst)).due,80.25)
 assert.equal((await read(fullSecond)).due,150)
 await login(a)
 await db.exec('select confirm_friend_payment(id) from payment_records where not confirmed')
 assert.equal((await read(fullFirst)).due,0)
 assert.equal((await read(fullSecond)).due,0)
 await clear()
 const old=await add(a,b,80),latest=await add(a,b,150)
 await balance(b,170.25,230)
 assert.equal((await read(latest)).due,0)
 assert.equal((await read(old)).due,59.75)
 await login(b)
 await balance(a,50,-59.75)
 assert.equal((await read(old)).due,59.75)
 await assert.rejects(balance(a,1,-59.75))
 await login(a)
 const reverse=await add(b,a,20,'pending_acceptance')
 await accept(reverse)
 assert.equal((await read(old)).due,50)
 assert.equal((await read(reverse)).due,10.25)
 await one('select confirm_friend_payment(id) from payment_records where not confirmed')
 assert.equal((await read(old)).due,0)
 await clear()
 const x=await add(a,b,50),y=await add(b,a,50)
 await balance(b,0,0,true)
 assert.equal((await read(x)).due,0)
 assert.equal((await read(y)).due,0)
 await clear()
 const manage=async(id,action,net=null,receipt=null)=>
   (await one('select manage_friend_dues($1,$2,$3,$4) as result',id,action,net,receipt)).result
 const petrol2=await add(a,b,300),food2=await add(b,a,100)
 const receipt=await manage(b,'adjust',200)
 assert.equal(receipt.amount,100)
 assert.deepEqual(await manage(b,'latest'),receipt)
 await login(b)
 assert.equal(await manage(a,'latest'),null)
 await assert.rejects(manage(a,'undo',null,receipt.id))
 await login(a)
 await balance(b,100,200)
 await manage(b,'undo',null,receipt.id)
 assert.deepEqual(await read(petrol2),{due:200,credit:0,status:'partially_paid'})
 assert.deepEqual(await read(food2),{due:100,credit:0,status:'pending'})
 assert.equal(await manage(b,'latest'),null)
 await assert.rejects(manage(b,'undo',null,receipt.id))
 await clear()
 const first=await add(a,b,20),second=await add(a,b,30),third=await add(b,a,50)
 const zero=await manage(b,'adjust',0)
 assert.equal((await read(first)).due,0)
 await manage(b,'undo',null,zero.id)
 assert.equal((await read(first)).due,20)
 assert.equal((await read(second)).due,30)
 assert.equal((await read(third)).due,50)
 const again=await manage(b,'adjust',0)
 await assert.rejects(manage(b,'undo',null,zero.id))
 await one('update friend_transactions set cleared_by=$1 where id=$2',a,third)
 assert.equal(await manage(b,'latest'),null)
 await assert.rejects(manage(b,'undo',null,again.id))
 assert.equal((await read(first)).due,0)
 // Legacy rows predate the settlement trigger.
 await clear()
 await db.exec(`
   create table friend_chat_archives(history jsonb);
   insert into friend_transactions(status,remaining_amount,updated_at)
   select s,d,now()-interval '91 days' from (values
     ('settled',0), ('settled',0), ('pending',10), ('pending_acceptance',5),
     ('partially_paid',4), ('settled',0), ('settled',2)) v(s,d);
   insert into payment_records(transaction_id,confirmed,confirmed_at)
     select id, n=1, case when n=1 then now() end from
       (select id,row_number() over () n from friend_transactions where status='settled' and remaining_amount=0) t
       where n<=2;
   insert into friend_transactions(status,remaining_amount,updated_at)
     values ('settled',0,now()-interval '89 days');
   insert into friend_chat_archives select jsonb_agg(to_jsonb(t) || jsonb_build_object('payments',
     coalesce((select jsonb_agg(to_jsonb(p)) from payment_records p where p.transaction_id=t.id),'[]')))
     from friend_transactions t;
 `)
 await db.exec(sql('20261220000000_friend_chat_retention').split('create extension if not exists pg_cron')[0])
 await db.exec(sql('20261220000001_friend_chat_retention_90_days'))
 await db.exec(`
   insert into friend_transactions(status,remaining_amount,updated_at) values ('settled',0,now()-interval '60 days');
   select expire_friend_chat_history();
   select expire_friend_chat_history();
 `)
 assert.equal((await one('select count(*)::int n from friend_transactions')).n,8)
 assert.equal((await one('select count(*)::int n from payment_records')).n,2)
 assert.equal((await one('select jsonb_array_length(history) n from friend_chat_archives')).n,7)
 assert.equal((await one('select count(*)::int n from friend_transactions where settled_at is not null')).n,1)
 } finally {await db.close()}
})
