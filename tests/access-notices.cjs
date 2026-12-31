// Emails before the access ends, and the Renew link (migration 052, panda-signup). The portal only says who is due and gives each
// notice out once; the website sends. The tests send real signed requests through the Edge Function's handler. Called from
// verify.cjs; each check reports through pass().
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {helpers:{as,one,record}}=require('./client-intake.cjs');
const {helpers:{signed,send,fromBrowser,accountRow,signup}}=require('./website-signup.cjs');
const {helpers:{day}}=require('./access-renewals.cjs');
const {helpers:{rules,rpc,S1,S3,P1,E1}}=require('./package-credit.cjs');
const M51='202612310051_package_credit.sql',M52='202612310052_access_notices.sql',COACH='00000000-0000-4000-9000-000000000001';

// A portal with the emails on, at a time of day when emails go out. `later` also moves the notices.
async function desk(env,...on){
 const t=await rules(env,'expiry_emails',...on),{db}=t;
 await db.exec("create or replace function panda_private.notice_hour(p_client uuid) returns boolean language sql stable as 'select true'");
 const ask=body=>send(t.handle,signed(body)),due=async()=>{const r=await ask({action:'access_due'});assert.equal(r.status,200,JSON.stringify(r.body));return r.body.notices;};
 const claim=(id,key=crypto.randomUUID())=>ask({action:'claim_notice',notice:id,claim:key}).then(r=>r.body);
 // What the website does in one run: ask, take every notice. Returns what would be sent.
 const run=async()=>{const out=[];for(const n of await due()){const c=await claim(n.id);if(c.code==='notice')out.push(c);}return out;};
 const kinds=async()=>(await run()).map(x=>x.kind);
 const later=async(uid,n)=>{await t.later(uid,n);await db.query('update panda_private.access_notices set for_date=for_date-$2::int where client_id=$1',[uid,n]);};
 return {...t,ask,due,claim,run,kinds,later};
}

async function sql(env,pass){await Promise.all([database(env,pass),stages(env,pass),nobody(env,pass),renew(env,pass)]);}

async function database(env,pass){
 const t=await rules(env),{db}=t,text=env.migrations.find(([f])=>f===M52)[1],text51=env.migrations.find(([f])=>f===M51)[1];
 assert((await one(db,"select relrowsecurity r from pg_class where oid='panda_private.access_notices'::regclass")).r);
 for(const role of ['anon','authenticated','service_role'])for(const p of ['select','insert','update','delete'])assert(!(await one(db,'select has_table_privilege($1,$2,$3) p',[role,'panda_private.access_notices',p])).p,role+' '+p);
 const fns=(await db.query("select p.oid::regprocedure::text f,n.nspname ns from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('panda_access_due','panda_notice_claim','panda_order_begin') or n.nspname='panda_private' and p.proname in ('notice_email','notice_hour','order_waits','expiry_notice','expiry_on','notices_now','notices_on','expiry_answer','notice_answer','renew_product')")).rows;assert.equal(fns.filter(x=>x.ns==='public').length>=4,true);
 for(const {f,ns} of fns)for(const role of ['anon','authenticated','service_role'])assert.equal((await one(db,'select has_function_privilege($1,$2,$3) p',[role,f,'execute'])).p,ns==='public'&&role==='service_role',role+' '+f);
 assert.equal((await one(db,'select expiry_emails e from panda_private.access_switches')).e,false);
 const ask=body=>send(t.handle,signed(body));
 const a=await t.client('A-1','a@example.com',S1);await t.later(a,20);
 let r=await ask({action:'access_due'});assert.deepEqual([r.status,r.body.code,r.body.expiry,r.body.notices],[200,'due',false,[]]);
 await t.switches(false,false);await assert.rejects(one(db,"select panda_private.access_switch('expiry_emails',true)"),/Switch renewals on first/);await t.switches(true,false);
 assert.equal((await one(db,"select panda_private.access_switch('expiry_emails',true) s")).s.expiry_emails,true);
 const state=async()=>JSON.stringify([(await db.query('select * from panda_private.access_notices')).rows,(await db.query('select * from panda_private.access_history order by id')).rows,(await db.query('select * from panda_records order by kind,id')).rows]);
 const was=await state();await db.exec(text51);await db.exec(text);assert.equal(await state(),was,'a second run changes nothing');assert.equal((await one(db,'select expiry_emails e from panda_private.access_switches')).e,true);
 for(const [body,field] of [[{action:'access_due',x:1},'x'],[{action:'claim_notice',notice:'1',claim:crypto.randomUUID()},'notice'],[{action:'claim_notice',notice:crypto.randomUUID()},'claim']])assert.equal((await ask(body)).body.field,field);
 assert.equal((await ask({action:'claim_notice',notice:crypto.randomUUID(),claim:crypto.randomUUID()})).body.code,'notice_gone');
 for(const action of ['access_due','claim_notice'])assert.equal((await send(t.handle,fromBrowser({action}))).body.code,'bad_signature');
 // The hours: nine in the morning to nine in the evening where the client is.
 for(const [h,ok] of [[8,false],[9,true],[20,true],[21,false],[3,false]]){
  const zone=(await one(db,"select name from pg_timezone_names where name like 'Etc/GMT%' and extract(hour from now() at time zone name)=$1 limit 1",[h]))?.name;if(!zone)continue;
  await db.query('update panda_accounts set timezone=$2 where user_id=$1',[a,zone]);assert.equal((await one(db,'select panda_private.notice_hour($1) h',[a])).h,ok,String(h));
 }
 pass('Migration 052: the switch is off and needs renewals; no API role can read the notices and only the website\'s function can ask; a second run changes nothing; emails go out between 9:00 and 21:00 of the client');
 await db.close();
}

async function stages(env,pass){
 const t=await desk(env),{db}=t,a=await t.client('A-1','a@example.com',S1);
 assert.deepEqual(await t.kinds(),[],'29 days left');await t.later(a,14);assert.deepEqual(await t.kinds(),[],'15 days left');await t.later(a,1);
 // The list has a number and a kind, nothing about the client.
 const [n]=await t.due();assert.deepEqual(Object.keys(n).sort(),['id','kind']);assert.equal(n.kind,'end_14');assert.deepEqual(await t.due(),[n],'asked twice: one row');
 const key=crypto.randomUUID(),first=await t.claim(n.id,key);
 assert.deepEqual({...first,request_id:0,message:0},{ok:true,code:'notice',retryable:false,message:0,request_id:0,notice:n.id,kind:'end_14',email:'a@example.com',name:'Sam Buyer',expires_on:day(14),days_left:14,setup_completed:true,package:'Starter',slug:'starter-1-month',exact:true,currency:'AED'});
 // The answer was lost on the way: the same key gets it again. Another key does not, and it is not due any more.
 assert.deepEqual({...await t.claim(n.id,key),request_id:0},{...first,request_id:0});assert.equal((await t.claim(n.id)).code,'notice_gone');assert.deepEqual(await t.due(),[]);
 for(const [days,kinds] of [[1,[]],[5,[]],[1,['end_7']],[1,[]],[3,[]],[1,['end_2']],[1,[]],[1,[]],[1,[]]]){await t.later(a,days);assert.deepEqual([await t.kinds(),await t.kinds()],[kinds,[]],String(days));}
 assert.equal(await t.expires(a),day(-1));assert(!t.logs.some(x=>/example\.com|Sam/.test(x)));
 pass('Emails before the end: one at 14, 7 and 2 days, each given out once also when the website asks twice or the answer is lost; none on the other days, on the last day or after it');

 // The website was away: only today's notice. A last day that moves a little does not start them again, a renewal does.
 const b=await t.client('B-1','b@example.com',S1);await t.later(b,24);assert.deepEqual(await t.kinds(),['end_7'],'5 days left, 14 was missed');
 const h=await t.history(b);await rpc(db,'panda_access_days',b,6,h.last);assert.deepEqual(await t.kinds(),[],'11 days left after the coach added 6');await t.later(b,9);assert.deepEqual(await t.kinds(),['end_2']);
 await t.buy('B-2','b@example.com',S1);assert.equal(await t.expires(b),day(32));await t.later(b,18);assert.deepEqual(await t.kinds(),['end_14'],'a new period');
 // The renewal is refunded: the old end is back, and it was told already.
 await t.refund('B-2',500,{total:500});assert.deepEqual(await t.kinds(),[]);
 pass('After days without the website only the current email goes out; a few days more or a refund do not repeat one; a renewal starts the three again for the new last day');
 await db.close();
}

async function nobody(env,pass){
 const t=await desk(env),{db}=t,ids={};
 for(const name of ['ok','paused','archived','open','order','renewed','deleted']){ids[name]=await t.client('N-'+name,name+'@example.com',S1);await t.later(ids[name],25);}
 await db.query('update panda_accounts set active=false where user_id=$1',[ids.paused]);await t.set(ids.archived,{status:'archived'});await t.set(ids.open,{access_expires_on:''});
 // Has not chosen a password: nothing has begun. Added by hand without a recovery email: no address.
 assert.equal((await t.buy('N-new','new@example.com',S1)).body.code,'created');
 await db.query('delete from panda_recovery_emails where user_id=$1',[(ids.hand=await t.client('N-hand','hand@example.com',S1))]);await t.later(ids.hand,25);
 // An order of this client waits for the coach (another package, credit is off).
 assert.equal((await t.buy('N-order-2','order@example.com',E1)).body.code,'order_waiting');
 const list=await t.due();assert.deepEqual((await db.query('select client_id from panda_private.access_notices')).rows.map(x=>x.client_id).sort(),[ids.ok,ids.renewed,ids.deleted].sort());assert.equal(list.length,3);
 // Between the question and the email: one renews, one is deleted. Neither gets it.
 const id=async uid=>(await one(db,'select id from panda_private.access_notices where client_id=$1',[uid])).id,gone=[await id(ids.renewed),await id(ids.deleted)];
 await t.buy('N-renewed-2','renewed@example.com',S1);await as(db,COACH,()=>one(db,"select panda_delete_client($1,'Sam Buyer')",[ids.deleted]));
 for(const x of gone)assert.equal((await t.claim(x)).code,'notice_gone');
 // Off: nothing is due and nothing can be taken.
 const okId=await id(ids.ok);await one(db,"select panda_private.access_switch('expiry_emails',false)");assert.deepEqual(await t.due(),[]);assert.equal((await t.claim(okId)).code,'notice_gone');
 await one(db,"select panda_private.access_switch('expiry_emails',true)");await t.switches(false,true);assert.deepEqual(await t.due(),[]);await t.switches(true,true);
 assert.deepEqual((await t.run()).map(x=>x.email),['ok@example.com']);
 // The address is the recovery email, not the contact email that the client can change.
 const c=await t.client('N-mail','mail@example.com',S1);await t.set(c,{email:'other@example.com'});await rpc(db,'panda_set_recovery_email',c,'safe@example.com').catch(()=>db.query("update panda_recovery_emails set email_norm='safe@example.com' where user_id=$1",[c]));await t.later(c,25);
 assert.deepEqual((await t.run()).map(x=>x.email),['safe@example.com']);
 pass('Nobody gets one who is paused, archived, without an end date, without a first password, without an address, whose order waits for the coach, or who renewed or was deleted a moment before; off means none; the address is the recovery email');
 await db.close();
}

async function renew(env,pass){
 const t=await desk(env,'credit'),{db}=t,a=await t.client('A-1','a@example.com',S3);await t.later(a,80);
 const [n]=await t.run();assert.deepEqual([n.kind,n.slug,n.exact],['end_14','starter-3-months',true]);
 // Bought with another email through the link: the same client. Without the link it is a new one.
 const r=await t.buy('A-2','partner@example.com',{...S3,renew_ref:n.notice});assert.deepEqual([r.body.code,r.body.access_expires_on],['renewed',day(99)]);assert.equal(await t.expires(a),day(99));
 const same=await t.buy('A-2','partner@example.com',{...S3,renew_ref:n.notice});assert.deepEqual({...same.body,request_id:0},{...r.body,request_id:0});assert.equal(await t.expires(a),day(99));
 const other=await t.buy('X-1','new-person@example.com',S3);assert.equal(other.body.code,'created');
 assert.equal((await t.buy('X-2','x2@example.com',{...S3,renew_ref:crypto.randomUUID()})).body.code,'created','a number that is not here');
 for(const bad of ['1',5,null,''])assert.equal((await t.buy('X-3','x3@example.com',{...S3,renew_ref:bad})).body.field,'renew_ref');
 // Another package through the link follows the rules for another package.
 const up=await t.buy('A-3','partner@example.com',{...E1,renew_ref:n.notice});assert.deepEqual([up.body.code,up.body.change.how,await t.pack(a)],['renewed','now','Elite']);
 // The link of an archived client: the coach decides, and sees whose link it was.
 await t.set(a,{status:'archived'});assert.equal((await t.buy('A-4','partner@example.com',{...E1,renew_ref:n.notice})).body.code,'order_waiting');
 const w=(await t.waiting()).orders.find(x=>x.ref==='A-4');assert.deepEqual([w.reason,w.clients],['archived',[a]]);
 // Renewals are off again: by hand, and never a second account by accident.
 await t.set(a,{status:'onboarding'});await t.switches(false,true);const off=await t.buy('A-5','somebody@example.com',{...S3,renew_ref:n.notice});assert.deepEqual([off.status,off.body.code],[409,'email_exists']);
 assert.equal((await t.buy('A-2','partner@example.com',{...S3,renew_ref:n.notice})).body.code,'renewed','an order that was handled keeps its answer');await t.switches(true,true);
 pass('The Renew link: an order with it goes to the client who got the email, also with another email at checkout, and only once; an archived client\'s order waits for the coach with that client named; with renewals off it is done by hand and no second account is made');

 // What Renew opens. A package that waits is the one that ends last; a client added by hand has no known length.
 await db.query("update panda_signup_products set active=false where slug like 'level-%'");
 const b=await t.client('B-1','b@example.com',P1);await t.buy('B-2','b@example.com',S3);const product=async uid=>(await one(db,'select panda_private.renew_product($1) p',[uid])).p;
 assert.deepEqual(await product(b),{package:'Starter',slug:'starter-3-months',exact:true,currency:'AED'});
 const c=await t.client('C-1','c@example.com',S1);await t.set(c,{package_id:(await record(db,'clients',b)).data.package_id});assert.deepEqual(await product(c),{package:'Pro',slug:'pro-1-month',exact:false,currency:null});
 await t.buy('C-2','c@example.com',P1);assert.equal((await product(c)).exact,true);await t.refund('C-2',900,{total:900});assert.equal((await product(c)).exact,false,'a refunded order is not a choice');
 await db.query("update panda_signup_products set active=false where package_id='nutrition_only'");assert.deepEqual(await product(c),{package:'Pro',slug:null,exact:false,currency:null});
 pass('Renew opens the package that ends last with the length of its last order; without a known length only the package, and without a product nothing');
 await db.close();
}
module.exports={sql,helpers:{desk}};
