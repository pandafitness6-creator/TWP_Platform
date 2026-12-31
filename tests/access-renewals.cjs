// Renewals, refunds and the history of a client's access (migration 050, panda-signup, 25-access.js). The database part sends
// real signed requests through the Edge Function's handler. Called from verify.cjs; each check reports through pass().
const assert=require('node:assert/strict');
const {helpers:{as,one,record,save,install,coachAccount}}=require('./client-intake.cjs');
const {helpers:{queue,signupHandler,signed,order,send,tokenOf,fromBrowser,signup,accountRow,zoneDay,reactivateLevels}}=require('./website-signup.cjs');
const {browser:{portal,until,tick,clientPage}}=require('./access-expiry.cjs');
const {backend}=require('./intake-restore.cjs');
const M50='202612310050_access_renewals.sql',COACH='00000000-0000-4000-9000-000000000001';
const rpc=(db,f,...a)=>as(db,COACH,async()=>(await one(db,`select ${f}(${a.map((_,i)=>'$'+(i+1)).join(',')}) r`,a)).r);
const refused=(promise,code)=>assert.rejects(promise,e=>{assert.equal(e.code,code,e.message);return true;});
const PASSWORD='a-long-new-password-1';
const day=n=>zoneDay('Asia/Colombo',n);

// One portal with the handler in front of it. `buy` sends an order, `refund` a refund, `start` sets the first password.
async function shop(env){
 const db=await install(env.PGlite,env.bootstrap,env.migrations);await reactivateLevels(db);await coachAccount(db);const run=queue();
 const {handle,sb,logs}=await signupHandler(env.root,db,run);
 const switches=(renewals,refunds)=>run(async()=>{await one(db,"select panda_private.access_switch('renewals',$1)",[renewals]);await one(db,"select panda_private.access_switch('refunds',$1)",[refunds]);});
 const buy=(ref,email,extra={})=>send(handle,signed(order(1,{order_ref:ref,email,name:'Sam Buyer',slug:'level-3-4-weeks',amount:1500,renewals:true,...extra})));
 const refund=(ref,refunded=1500,extra={})=>send(handle,signed({action:'refund_order',order_ref:ref,kind:'refund',refunded,total:1500,currency:'AED',...extra}));
 const start=async url=>{const r=await send(handle,fromBrowser({action:'complete_setup',token:tokenOf(url),password:PASSWORD}));assert.equal(r.status,200,JSON.stringify(r.body));return r;};
 const client=async(ref,email,extra)=>{const r=await buy(ref,email,extra);assert.equal(r.body.code,'created',JSON.stringify(r.body));await start(r.body.setup_url);return (await signup(db,ref)).user_id;};
 const expires=async uid=>(await one(db,"select to_char(access_expires_on,'YYYY-MM-DD') d from panda_accounts where user_id=$1",[uid])).d;
 // The date as if days had passed: without a line in the history, like the clock would do it.
 const set=async(uid,data)=>{const r=await record(db,'clients',uid);await save(db,COACH,[{kind:'clients',id:uid,revision:r.revision,data:{...r.data,...data}}]);};
 const history=uid=>rpc(db,'panda_access_history',uid),waiting=()=>rpc(db,'panda_access_waiting');
 return {db,run,handle,sb,logs,switches,buy,refund,start,client,expires,set,history,waiting};
}
// Everything a second delivery could change.
const all=async db=>JSON.stringify((await db.query("select 'a' k,to_jsonb(a)::text t from panda_accounts a union all select 'r',(to_jsonb(r))::text from panda_records r union all select 'h',to_jsonb(h)::text from panda_private.access_history h union all select 'o',to_jsonb(o)::text from panda_private.access_orders o union all select 'f',to_jsonb(f)::text from panda_private.order_refunds f union all select 's',to_jsonb(s)::text from panda_signups s order by 1,2")).rows);

async function sql(env,pass){
 const text=env.migrations.find(([f])=>f===M50)?.[1];assert(text,'Migration 050 is missing');
 await Promise.all([database(env,pass,text),renewals(env,pass),refunds(env,pass),coach(env,pass)]);
}
async function database(env,pass,text){
 const t=await shop(env),{db}=t;
 for(const table of ['access_switches','access_history','access_orders','order_refunds']){
  assert((await one(db,'select relrowsecurity r from pg_class where oid=$1::regclass',['panda_private.'+table])).r,table);
  for(const role of ['anon','authenticated','service_role'])for(const p of ['select','insert','update','delete'])assert(!(await one(db,'select has_table_privilege($1,$2,$3) p',[role,'panda_private.'+table,p])).p,`${role} ${p} ${table}`);
 }
 const can=async(role,f)=>(await one(db,'select has_function_privilege($1,$2,$3) p',[role,f,'execute'])).p;
 const fns=(await db.query("select p.oid::regprocedure::text f,n.nspname ns from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and (p.proname like 'panda_access_%' or p.proname like 'panda_order_%') or n.nspname='panda_private' and p.proname in ('access_switch','access_add','access_write','order_apply','access_take','order_unused','signup_cancel','order_matches')")).rows;
 assert(fns.length>=17);
 for(const {f,ns} of fns){const website=/panda_order_|panda_access_due/.test(f);assert.deepEqual([await can('anon',f),await can('authenticated',f),await can('service_role',f)],[false,ns==='public'&&!website,website],f);}
 const uid=await t.client('A-1','sam@example.com');
 for(const [f,...a] of [['panda_access_history',uid],['panda_access_waiting'],['panda_access_days',uid,5,0],['panda_access_date',uid,'2030-01-01',0],['panda_access_undo',uid,1],['panda_access_move','A-1',uid,COACH],['panda_access_order','A-1','close',null],['panda_access_refund',1,0]])
  await refused(as(db,uid,()=>one(db,`select ${f}(${a.map((_,i)=>'$'+(i+1)).join(',')})`,a)),'42501');
 assert.deepEqual((await one(db,'select renewals,refunds from panda_private.access_switches')),{renewals:false,refunds:false});
 const before=await all(db);await db.exec(text);assert.equal(await all(db),before,'a second run changes nothing');
 // A database where clients exist already gets a first line for each period that has begun.
 await db.exec('delete from panda_private.access_history');await db.exec(text);
 const h=await t.history(uid);assert.deepEqual([h.lines.length,h.lines[0].kind,h.lines[0].order_ref,h.lines[0].days,h.lines[0].after,h.undo],[1,'order','A-1',28,null,null]);
 pass('Migration 050: both switches are off, no API role can read the new tables, only the website\'s function and the coach can call their own functions, clients are refused, and a second run changes nothing');

 // Switches off: the answers of today, for an old and a new website, and nothing is written.
 const n=async()=>(await one(db,'select (select count(*) from panda_private.access_orders)::int+(select count(*) from panda_private.order_refunds)::int n')).n;
 for(const extra of [{},{renewals:undefined}]){const r=await t.buy('A-2','sam@example.com',extra);assert.deepEqual([r.status,r.body.code],[409,'email_exists']);}
 const off=await t.refund('A-1');assert.deepEqual([off.status,off.body.code,off.body.retryable],[409,'refunds_off',false]);assert.equal(await n(),0);assert.equal(await t.expires(uid),day(27));
 // On in the portal, but the website does not say it understands: still the old answer.
 await t.switches(true,true);assert.equal((await t.buy('A-2','sam@example.com',{renewals:undefined})).body.code,'email_exists');assert.equal((await t.buy('A-2','sam@example.com',{renewals:false})).body.code,'email_exists');assert.equal(await n(),0);
 for(const bad of [{renewals:'yes'}])assert.equal((await t.buy('A-2','sam@example.com',bad)).body.field,'renewals');
 for(const [k,v] of [['refunded',0],['refunded','5'],['total',-1],['kind','x'],['currency','aed'],['order_ref','a b'],['extra',1]])assert.equal((await t.refund('A-1',1500,{[k]:v})).body.field,k);
 // Only the website's signature opens it.
 assert.equal((await send(t.handle,fromBrowser({action:'refund_order',order_ref:'A-1',kind:'refund',refunded:1,total:1,currency:'AED'}))).body.code,'bad_signature');
 pass('With the switches off, or from a website that does not know renewals, a returning buyer gets the answer of today and a refund changes nothing');

 // Deleted clients buy again as new clients: no switch needed. Their old order number stays used.
 await t.switches(false,false);await as(db,COACH,()=>one(db,"select panda_delete_client($1,'Sam Buyer')",[uid]));
 const again=await t.buy('A-3','sam@example.com');assert.equal(again.body.code,'created');assert.notEqual((await signup(db,'A-3')).user_id,uid);
 assert.equal((await t.buy('A-1','sam@example.com')).body.code,'already_created');assert.equal((await one(db,"select count(*)::int n from panda_accounts where role='client'")).n,1);
 pass('A client who was deleted buys again as a new client; their old order cannot make another account');
 await db.close();
}

async function renewals(env,pass){
 const t=await shop(env),{db}=t;await t.switches(true,true);
 // Active: after the last day. Twice, four times at once, and with other details.
 const sam=await t.client('R-1','sam@example.com');assert.equal(await t.expires(sam),day(27));
 const first=await t.buy('R-2','Sam@Example.com ');assert.deepEqual([first.status,first.body.code,first.body.days,first.body.access_expires_on,first.body.paused,first.body.setup_completed],[200,'renewed',28,day(55),false,true]);
 const state=await all(db),many=await Promise.all(Array.from({length:4},()=>t.buy('R-2','sam@example.com')));
 for(const r of many)assert.deepEqual({...r.body,request_id:0},{...first.body,request_id:0});assert.equal(await all(db),state,'nothing changed');
 assert.equal((await t.buy('R-2','sam@example.com',{slug:'level-3-12-weeks'})).body.code,'order_conflict');assert.equal((await t.buy('R-1','sam@example.com')).body.setup_completed,true);assert.equal(await all(db),state);
 const together=await Promise.all(Array.from({length:4},()=>t.buy('R-3','sam@example.com')));assert(together.every(r=>r.body.code==='renewed'));assert.equal(await t.expires(sam),day(83));
 const h=await t.history(sam);assert.deepEqual(h.lines.map(l=>[l.kind,l.order_ref,l.days,l.before,l.after,l.by]),[['order','R-3',28,day(55),day(83),null],['order','R-2',28,day(27),day(55),null],['order','R-1',28,null,day(27),null]]);
 await assert.rejects(()=>db.query("insert into panda_private.access_history(client_id,kind,order_ref,days) values($1,'order','R-3',28)",[sam]),/access_history_order/);
 // Another length of the same package.
 assert.equal((await t.buy('R-4','sam@example.com',{slug:'level-3-12-weeks'})).body.access_expires_on,day(167));
 pass('Renewal: the days follow the current last day; the same order sent again, or four times at once, gives the same answer and adds nothing; every change is in the history');

 // Expired: from today. Paused: the days are added, the client stays paused. Archived, another package, no end date: the coach.
 const old=await t.client('E-1','old@example.com');await t.set(old,{access_expires_on:day(-10)});assert.equal((await t.buy('E-2','old@example.com')).body.access_expires_on,day(27));
 const still=await t.client('P-1','paused@example.com');await t.set(still,{status:'paused'});const p=await t.buy('P-2','paused@example.com');
 assert.deepEqual([p.body.code,p.body.paused,p.body.access_expires_on],['renewed',true,day(55)]);assert.deepEqual([(await record(db,'clients',still)).data.status,(await one(db,'select active from panda_accounts where user_id=$1',[still])).active],['paused',false]);
 const cases={};
 for(const [key,change,slug] of [['archived',{status:'archived'},'level-3-4-weeks'],['other_package',{},'level-1-4-weeks'],['no_end_date',{access_expires_on:''},'level-3-4-weeks']]){
  const uid=cases[key]=await t.client('W-'+key,key+'@example.com');if(Object.keys(change).length)await t.set(uid,change);const was=await t.expires(uid);
  const r=await t.buy('X-'+key,key+'@example.com',{slug});assert.deepEqual([r.status,r.body.ok,r.body.code,Object.keys(r.body).sort().join()],[202,true,'order_waiting','code,message,ok,order_ref,request_id,retryable']);assert.equal(await t.expires(uid),was,key);
  assert.equal((await t.buy('X-'+key,key+'@example.com',{slug})).body.code,'order_waiting');
 }
 // The contact email of a profile is not proof: neither for one client nor for two.
 await t.set(cases.archived,{status:'onboarding',email:'shared@example.com'});assert.equal((await t.buy('X-contact','shared@example.com')).body.code,'order_waiting');
 let w=await t.waiting();assert.deepEqual(w.orders.map(o=>[o.ref,o.reason,o.clients.length]),[['X-archived','archived',1],['X-other_package','other_package',1],['X-no_end_date','no_end_date',1],['X-contact','contact_email',1]]);assert.equal(w.orders[3].clients[0],cases.archived);
 assert.equal((await one(db,'select count(*)::int n from panda_signups')).n,6,'no second account');
 // Two clients own the address: one by an old order, one by the recovery email.
 await as(db,COACH,()=>one(db,'select panda_set_recovery_email($1,$2)',[still,'']));await as(db,COACH,()=>one(db,'select panda_set_recovery_email($1,$2)',[old,'paused@example.com']));
 assert.equal((await t.buy('X-several','paused@example.com')).body.code,'order_waiting');assert.equal((await t.waiting()).orders.at(-1).reason,'several');
 pass('Expired access starts again today; a paused client gets the days and stays paused; an archived client, another package, no end date, a shared or contact-only email wait for the coach and change nothing');

 // Added by hand: with a recovery email it is that client; the renewal follows the date the coach chose.
 const hand='00000000-0000-4000-9000-0000000000aa';await db.query('insert into auth.users(id) values($1)',[hand]);
 const model=(await record(db,'clients',sam)).data;
 await one(db,'select panda_register_client($1,$2,$3)',[hand,'hand',{...model,id:hand,name:'Hand Added',email:'hand.contact@example.com',access_expires_on:day(4),supplements:[]}]);
 assert.equal((await t.buy('H-0','hand.contact@example.com')).body.code,'order_waiting');
 await as(db,COACH,()=>one(db,'select panda_set_recovery_email($1,$2)',[hand,'hand@example.com']));const hr=await t.buy('H-1','hand@example.com');
 assert.deepEqual([hr.body.code,hr.body.access_expires_on,hr.body.setup_completed],['renewed',day(32),true]);assert.deepEqual((await t.history(hand)).lines.map(l=>l.kind),['order','date']);
 // A second purchase before the first password: it follows the first one when the client begins.
 const a=await t.buy('Q-1','quick@example.com'),b=await t.buy('Q-2','quick@example.com'),q=(await signup(db,'Q-1')).user_id;
 assert.deepEqual([b.body.code,b.body.access_expires_on,b.body.setup_completed],['renewed',null,false]);assert.equal(await t.expires(q),null);assert.equal((await t.history(q)).unstarted,true);
 await t.start(a.body.setup_url);assert.equal(await t.expires(q),day(55));assert.deepEqual((await t.history(q)).lines.map(l=>[l.order_ref,l.days]),[['Q-2',28],['Q-1',28]]);assert.equal((await t.buy('Q-2','quick@example.com')).body.access_expires_on,day(55));
 // While the first order is being made into an account, the second waits a moment.
 await db.query("insert into panda_signups(order_ref,email_norm,name,slug,request_hash,username,user_id,paid_at,access_start_due_at) values('C-1','busy@example.com','B','level-3-4-weeks',repeat('a',64),'busy-1',gen_random_uuid(),now(),now())");
 assert.equal((await t.buy('C-2','busy@example.com')).body.code,'in_progress');
 for(const line of t.logs)assert(!/@example|Sam|setup=/.test(line),line);
 pass('A client added by hand is found by the recovery email only; a second order before the first password begins after the first one');
 await db.close();
}

async function refunds(env,pass){
 const t=await shop(env),{db}=t;await t.switches(true,true);
 // Refund before order: the order never counts, also when it comes again, and no account is made.
 const early=await t.refund('F-0');assert.deepEqual([early.status,early.body.code],[200,'refund_noted']);
 for(let i=0;i<2;i++){const r=await t.buy('F-0','early@example.com');assert.deepEqual([r.status,r.body.code,r.body.retryable],[409,'order_refunded',false]);}
 assert.equal((await one(db,'select count(*)::int n from panda_signups')).n,0);
 // One order, refunded in full: the access ends today. The same refund again changes nothing.
 const one_=await t.client('F-1','one@example.com');let r=await t.refund('F-1');assert.deepEqual([r.body.code,r.body.days_removed,r.body.access_expires_on],['refund_applied',27,day(0)]);
 const state=await all(db);for(const x of await Promise.all([t.refund('F-1'),t.refund('F-1'),t.refund('F-1',500)]))assert.deepEqual([x.body.code,x.body.days_removed],['refund_applied',27]);assert.equal(await all(db),state);
 // They buy again: from today.
 assert.equal((await t.buy('F-1b','one@example.com')).body.access_expires_on,day(28));
 // A renewal refunded before the client: refund first.
 await t.refund('F-2');assert.equal((await t.buy('F-2','one@example.com')).body.code,'order_refunded');assert.equal(await t.expires(one_),day(28));
 pass('A full refund ends the access its order paid for, today at the latest; sent again it changes nothing; a refund that comes before its order stops that order');

 // Two orders. Refunding the second takes its days; refunding the first takes what is left of it and keeps the second.
 for(const [ref,back,left] of [['a','2',27],['b','1',28]]){const email=`two${ref}@example.com`,uid=await t.client('T1'+ref,email);await t.buy('T2'+ref,email);assert.equal(await t.expires(uid),day(55));
  r=await t.refund('T'+back+ref);assert.equal(r.body.code,'refund_applied');assert.equal(await t.expires(uid),day(left),ref);
  r=await t.refund('T'+(3-back)+ref);assert.equal(await t.expires(uid),day(0),ref+' both');}
 // Days the coach added stay. The date the coach chose counts too.
 const gift=await t.client('G-1','gift@example.com');await rpc(db,'panda_access_days',gift,10,(await t.history(gift)).last);await t.refund('G-1');assert.equal(await t.expires(gift),day(10));
 // Used up already: nothing to take, nothing given.
 const gone=await t.client('U-1','gone@example.com');await t.set(gone,{access_expires_on:day(-3)});r=await t.refund('U-1');assert.deepEqual([r.body.code,r.body.days_removed,await t.expires(gone)],['refund_applied',0,day(-3)]);
 // Paused: the days go, the client stays paused.
 const still=await t.client('V-1','still@example.com');await t.set(still,{status:'paused'});r=await t.refund('V-1');assert.equal(r.body.code,'refund_applied');assert.equal((await record(db,'clients',still)).data.status,'paused');
 // No end date: cannot be counted, so the coach.
 const free=await t.client('N-1','free@example.com');await t.set(free,{access_expires_on:''});assert.equal((await t.refund('N-1')).body.code,'refund_waiting');assert.equal(await t.expires(free),null);
 pass('With two orders a refund takes only its own unused days; days the coach added stay; used days, paused clients and clients without an end date are handled');

 // Before the first password: it never begins, the link stops, and buying again works.
 const a=await t.buy('B-1','before@example.com');assert.equal((await t.refund('B-1')).body.code,'refund_applied');const b=(await signup(db,'B-1')).user_id;
 assert.notEqual((await send(t.handle,fromBrowser({action:'check_setup',token:tokenOf(a.body.setup_url)}))).body.code,'ok');assert.equal(await t.expires(b),day(0));
 r=await t.buy('B-2','before@example.com');assert.deepEqual([r.body.code,r.body.setup_completed],['renewed',false]);
 // A second order that waits for the first password: refunded, it is gone; the first refunded, the coach decides.
 const c=await t.buy('D-1','double@example.com');await t.buy('D-2','double@example.com');await t.buy('D-3','double@example.com');assert.equal((await t.refund('D-2')).body.code,'refund_applied');assert.equal((await t.refund('D-1')).body.code,'refund_waiting');
 await t.start(c.body.setup_url);assert.equal(await t.expires((await signup(db,'D-1')).user_id),day(55));
 pass('A full refund before the first password: the access never begins and the setup link stops working; another order of the same client is not lost');

 // Partial: the coach decides, with the same share of the days as of the money.
 const part=await t.client('M-1','part@example.com');r=await t.refund('M-1',500);assert.deepEqual([r.status,r.body.code],[202,'refund_waiting']);assert.equal(await t.expires(part),day(27));
 r=await t.refund('M-1',750);let list=(await t.waiting()).refunds.filter(x=>x.ref==='M-1');assert.equal(list.length,1,'the newest total speaks for both');assert.deepEqual([list[0].refunded,list[0].total,list[0].days,list[0].unused,list[0].suggested,list[0].client_id],[750,1500,28,27,14,part]);
 assert.equal((await rpc(db,'panda_access_refund',list[0].id,14)).access_expires_on,day(13));await refused(rpc(db,'panda_access_refund',list[0].id,14),'PT409');assert.equal(await t.expires(part),day(13));
 r=await t.refund('M-1',1000);list=(await t.waiting()).refunds.filter(x=>x.ref==='M-1');assert.equal(list[0].suggested,5);await rpc(db,'panda_access_refund',list[0].id,0);assert.equal(await t.expires(part),day(13));
 r=await t.refund('M-1',1500);assert.deepEqual([r.body.code,await t.expires(part)],['refund_applied',day(0)]);
 // A lost dispute always asks.
 const dis=await t.client('L-1','dispute@example.com');assert.equal((await t.refund('L-1',1500,{kind:'dispute'})).body.code,'refund_waiting');assert.equal(await t.expires(dis),day(27));list=(await t.waiting()).refunds.find(x=>x.ref==='L-1');assert.deepEqual([list.kind,list.suggested],['dispute',27]);
 pass('A partial refund and a lost dispute change nothing until the coach decides; the suggestion follows the money; a second click is refused');
 await db.close();
}

async function coach(env,pass){
 const t=await shop(env),{db}=t;await t.switches(true,true);
 // Add days, choose a date, undo: always a new line, and only on what the coach has seen.
 const sam=await t.client('K-1','sam@example.com');let h=await t.history(sam);assert.equal(h.undo,null,'the start of the access is not undone');
 const seen=h.last;h=await rpc(db,'panda_access_days',sam,7,seen);assert.equal(h.expires_on,day(34));await refused(rpc(db,'panda_access_days',sam,7,seen),'PT409');assert.equal(await t.expires(sam),day(34),'a second click adds nothing');
 h=await rpc(db,'panda_access_date',sam,day(20),h.last);assert.equal((await record(db,'clients',sam)).data.end_date,day(20));h=await rpc(db,'panda_access_undo',sam,h.undo);assert.equal(h.expires_on,day(34));h=await rpc(db,'panda_access_undo',sam,h.undo);assert.equal(h.expires_on,day(27));assert.equal(h.undo,null);
 await refused(rpc(db,'panda_access_undo',sam,h.last),'PT409');assert.deepEqual(h.lines.map(l=>[l.kind,l.days,l.undone]),[['undo',-7,false],['undo',14,false],['date',-14,true],['days',7,true],['order',28,false]]);assert.equal(h.lines[0].by,'coach');
 // The date in the client form is in the history too, and a save without a change of date is not.
 await t.set(sam,{access_expires_on:day(40)});await t.set(sam,{goal:'Stronger'});h=await t.history(sam);assert.deepEqual([h.lines[0].kind,h.lines[0].days,h.lines[0].by,h.lines.length],['date',13,'coach',6]);
 for(const n of [0,-1,4000])await refused(rpc(db,'panda_access_days',sam,n,h.last),'22023');await assert.rejects(()=>rpc(db,'panda_access_date',sam,'2200-01-01',h.last),/valid access expiry date/);
 pass('The coach adds days, chooses a date and undoes the newest change; nothing is erased, a second click or an old page changes nothing, and a date saved in the client form is in the history as well');

 // A renewal undone goes back to the coach's list, and can go to another client.
 const eva=await t.client('K-2','eva@example.com');await t.buy('K-3','sam@example.com');h=await t.history(sam);assert.equal(h.expires_on,day(68));h=await rpc(db,'panda_access_undo',sam,h.undo);assert.equal(h.expires_on,day(40));
 let w=(await t.waiting()).orders;assert.deepEqual([w.length,w[0].ref,w[0].reason],[1,'K-3','undone']);await refused(rpc(db,'panda_access_order','K-3','new',null),'22023');
 const done=await rpc(db,'panda_access_order','K-3','add',eva);assert.deepEqual([done.state,done.access_expires_on],['applied',day(55)]);await refused(rpc(db,'panda_access_order','K-3','add',eva),'PT409');assert.equal(await t.expires(eva),day(55));
 // The website asks again: the first result, for the client it belongs to now. Its refund follows it.
 assert.equal((await t.buy('K-3','sam@example.com')).body.access_expires_on,day(55));await t.refund('K-3');assert.deepEqual([await t.expires(eva),await t.expires(sam)],[day(27),day(40)]);
 // An undone refund gives the days back and stays decided.
 h=await rpc(db,'panda_access_undo',eva,(await t.history(eva)).undo);assert.equal(h.expires_on,day(55));assert.equal((await t.refund('K-3')).body.code,'refund_closed');assert.equal(await t.expires(eva),day(55));
 pass('An order that was undone waits for the coach again, goes to the right client once, and its refund follows it there');

 // Bought with another email: the coach moves the order from the second account to the first.
 const twin=await t.client('K-4','sam.other@example.com');h=await rpc(db,'panda_access_move','K-4',twin,sam);assert.equal(h.expires_on,day(0));assert.equal(await t.expires(sam),day(68));await refused(rpc(db,'panda_access_move','K-4',twin,sam),'PT409');assert.equal(await t.expires(sam),day(68));
 assert.deepEqual((await t.history(sam)).orders.map(o=>o.ref).sort(),['K-1','K-4']);assert.deepEqual((await t.history(twin)).orders,[]);
 await t.refund('K-4');assert.equal(await t.expires(sam),day(40));
 // When the second account is deleted, the next order with that email finds the first by itself.
 await as(db,COACH,()=>one(db,"select panda_delete_client($1,'Sam Buyer')",[twin]));assert.equal((await t.buy('K-5','sam.other@example.com')).body.access_expires_on,day(68));
 // Before the first password.
 const link=await t.buy('K-6','new.mail@example.com'),fresh=(await signup(db,'K-6')).user_id;await rpc(db,'panda_access_move','K-6',fresh,eva);assert.equal(await t.expires(eva),day(83));assert.notEqual((await send(t.handle,fromBrowser({action:'check_setup',token:tokenOf(link.body.setup_url)}))).body.code,'ok');
 pass('An order bought with another email is moved to the client it belongs to, with all its days and once; later orders with that email find that client');

 // "A new client" and "nothing to add": the website hears it when it asks again.
 await t.set(sam,{email:'family@example.com'});assert.equal((await t.buy('S-1','family@example.com')).body.code,'order_waiting');await rpc(db,'panda_access_order','S-1','new',null);assert.equal((await t.waiting()).orders[0].state,'released');
 const made=await t.buy('S-1','family@example.com');assert.equal(made.body.code,'created');assert.equal((await t.waiting()).orders.length,0);assert.equal((await t.buy('S-1','family@example.com')).body.code,'already_created');await t.start(made.body.setup_url);
 assert.equal((await t.buy('S-2','family@example.com')).body.code,'renewed','the order\'s email counts from now on');
 await t.set(eva,{email:'other@example.com'});await t.buy('S-3','other@example.com');await rpc(db,'panda_access_order','S-3','close',null);const closed=await t.buy('S-3','other@example.com');assert.deepEqual([closed.status,closed.body.code],[200,'order_closed']);
 // Refunded while it waits: gone from the list, and it can no longer be added.
 await t.buy('S-4','other@example.com');await t.refund('S-4',500);assert.equal((await t.waiting()).orders[0].refunded,500);await t.refund('S-4');assert.equal((await t.waiting()).orders.length,0);await refused(rpc(db,'panda_access_order','S-4','add',eva),'PT409');assert.equal((await t.buy('S-4','other@example.com')).body.code,'order_refunded');
 // Deleting a client takes the name and the email of their orders with it, not the order numbers.
 await as(db,COACH,()=>one(db,"select panda_delete_client($1,'Sam Buyer')",[eva]));const left=(await db.query("select email_norm,name,client_id from panda_private.access_orders where order_ref in ('K-3','K-6')")).rows;assert.equal(left.length,2);assert(left.every(x=>!x.email_norm&&!x.name&&!x.client_id));assert.equal((await t.buy('K-3','sam@example.com')).body.code,'renewed');
 assert.equal((await one(db,"select count(*)::int n from panda_events where label ilike '%order%' or label ilike '%refund%'")).n,0,'nothing in the log that clients can read');
 pass('"A new client" makes the account when the website asks again, "nothing to add" closes the order, a refunded order leaves the list, and a deleted client\'s orders keep only their number');
 await db.close();
}

// What waits: an order by contact email, one for another package, a partial refund. Also used by the browser check.
async function waitingRoom(env){
 const t=await shop(env);await t.switches(true,true);
 const ids={sam:await t.client('TWP-2026-SAM001','sam@example.com',{name:'Sam Carter'}),mia:await t.client('TWP-2026-MIA001','mia@example.com',{name:'Mia Stone'}),leo:await t.client('TWP-2026-LEO001','leo@example.com',{name:'Leo Hart'})};
 await t.set(ids.sam,{email:'family@example.com'});await t.buy('TWP-2026-FAM001','family@example.com',{name:'Alex Carter'});
 await t.buy('TWP-2026-MIA002','mia@example.com',{name:'Mia Stone',slug:'level-1-12-weeks',amount:900});
 await t.buy('TWP-2026-LEO002','leo@example.com',{name:'Leo Hart'});await t.refund('TWP-2026-LEO002',500);
 return {...t,ids};
}
async function ui(env,html,pass){
 await Promise.all([page(env,html,pass),inBrowser(env,html,pass)]);
}
async function page(env,html,pass){
 const r=await waitingRoom(env),{db,ids}=r,saves=[],route=backend(db,saves,COACH),t=portal(html);await tick(150);const w=t.w,$=q=>w.document.querySelector(q),all_=q=>[...w.document.querySelectorAll(q)],asked=[];
 try{
 w.fetch=async(url,o={})=>{const u=new URL(url);asked.push(u.pathname);const [status,data]=await r.run(()=>route(u.pathname+u.search,o.body&&typeof o.body==='string'?JSON.parse(o.body):undefined));return {ok:status<300,status,text:async()=>data===undefined?'':JSON.stringify(data)};};
 await until(()=>$('[data-auth-form="login"]'),'login form');const f=$('[data-auth-form="login"]');f.querySelector('[name="username"]').value='coach';f.querySelector('[name="password"]').value='correct-password';f.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
 const V=w.PandaServices;await until(()=>V.online&&$('#mobile-nav a'),'signed in');w.confirm=()=>true;
 const text=q=>($(q)?.textContent||'').replace(/\s+/g,' '),submit=()=>$('#modal form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true})),change=(q,v)=>{const x=$(q);x.value=v;x.dispatchEvent(new w.Event('change',{bubbles:true}));};
 const go=async hash=>{w.location.hash=hash;await until(()=>w.PandaPortal.getRoute()===hash.slice(2).split('?')[0]&&$('#main h1'),hash);await tick(30);};
 await go('#/coach');await until(()=>all_('[data-access="order"]').length===2&&$('[data-access="refund"]'),'the card');
 assert.match(text('[data-access-waiting]'),/Orders and refunds waiting for you · 3/);assert.match(text('[data-access-waiting]'),/Order · Alex Carter.*28 days.*only the contact email/);assert.match(text('[data-access-waiting]'),/Refund · Leo Hart.*500 AED of 1,500 AED/);
 assert(asked.indexOf('/rest/v1/rpc/panda_access_waiting')>asked.indexOf('/rest/v1/panda_records'),'after the page is on screen');
 // The order by contact email: what would happen is shown before it is saved.
 $('[data-access="order"][data-ref="TWP-2026-FAM001"]').click();await until(()=>$('#modal [data-form="access-order"]'));assert.match(text('#modal'),/family@example.com/);assert.equal($('#modal [name="client"]').value,ids.sam);
 const was=await r.expires(ids.sam);assert.match(text('#modal [data-access-outcome]'),/Last day now.*Last day after this/);assert(text('#modal [data-access-outcome]').includes(w.PandaUI.date(day(55))));
 change('#modal [name="client"]','');submit();await tick(60);assert.match(text('#modal .form-error'),/Choose a client/);assert.equal(await r.expires(ids.sam),was);
 change('#modal [name="client"]',ids.sam);submit();await until(()=>!$('#modal').open,'saved');assert.equal(await r.expires(ids.sam),day(55));await until(()=>all_('[data-access="order"]').length===1,'the card is shorter');
 assert.equal(V.get().clients.find(c=>c.id===ids.sam).access_expires_on,day(55),'this browser has the new date');
 // Another package: said before saving. "Nothing to add" hides the client.
 $('[data-access="order"]').click();await until(()=>$('#modal [data-form="access-order"]'));await until(()=>/The package stays/.test(text('#modal [data-access-outcome]')));const close=$('#modal [value="close"]');close.checked=true;close.dispatchEvent(new w.Event('change',{bubbles:true}));assert($('#modal [data-access-add]').hidden);submit();await until(()=>!$('#modal').open);await until(()=>!$('[data-access="order"]'));assert.equal(await r.expires(ids.mia),day(27));
 // The refund: the suggestion, then the days.
 $('[data-access="refund"]').click();await until(()=>$('#modal [data-form="access-refund"]'));assert.equal($('#modal [name="days"]').value,'9');submit();await until(()=>!$('#modal').open);await until(()=>!$('[data-access-waiting]'),'the card is gone');assert.equal(await r.expires(ids.leo),day(46));
 pass('Overview: orders and refunds that wait for the coach are on one card with the reason; the new last day is shown before it is saved, the suggested days follow the money, and an empty card is not shown');

 // The page of one client.
 await clientPage(w,ids.sam);await until(()=>$('[data-client-section="history"] table'),'history');const h=()=>text('[data-client-section="history"]');assert.match(h(),/Order added.*TWP-2026-FAM001/);assert.match(h(),/\+28/);assert.match(h(),/Orders of this client/);
 $('[data-access="days"]').click();await until(()=>$('#modal [data-form="access-days"]'));$('#modal [name="days"]').value='5';submit();submit();await until(()=>!$('#modal').open);await until(()=>/Days added by you/.test(h()),'days added');assert.equal(await r.expires(ids.sam),day(60),'once');
 $('[data-access="date"]').click();await until(()=>$('#modal [data-form="access-date"]'));$('#modal [name="date"]').value=day(30);submit();await until(()=>!$('#modal').open);await until(()=>/Last day changed/.test(h()));assert.equal(await r.expires(ids.sam),day(30));
 $('[data-access="undo"]').click();await until(()=>/\(undone\)/.test(h()),'undone');assert.equal(await r.expires(ids.sam),day(60));
 $('[data-access="move"][data-ref="TWP-2026-FAM001"]').click();await until(()=>$('#modal [data-form="access-move"]'));change('#modal [name="client"]',ids.leo);submit();await until(()=>!$('#modal').open);await until(()=>/Order moved to another client/.test(h()));assert.equal(await r.expires(ids.leo),day(74));assert.equal(await r.expires(ids.sam),day(32));
 // The page is old: the server refuses, and says why.
 await rpc(db,'panda_access_days',ids.sam,1,(await r.history(ids.sam)).last);$('[data-access="days"]').click();await until(()=>$('#modal [data-form="access-days"]'));$('#modal [name="days"]').value='5';submit();await until(()=>/changed in the meantime/.test(text('#modal .form-error')),'refused');assert.equal(await r.expires(ids.sam),day(33));w.PandaUI.close();
 w.PandaExperience.set('language','ar');await tick(60);await clientPage(w,ids.leo);await until(()=>/سجل الوصول/.test(text('[data-client-section="history"]')),'Arabic');w.PandaExperience.set('language','en');await tick(40);
 pass('A client\'s page shows every change of the last day of access, and the coach adds days, changes the date, undoes and moves an order there; a double click counts once and an old page is refused');

 // While viewing as a client nothing of this can be done, and a client never asks for it.
 await V.commit(s=>{s.preferences.role='client';s.preferences.client_id=ids.leo;},'x');await assert.rejects(()=>w.PandaCloud.accessRPC('days',{}),/only viewing/);
 }finally{t.close?.();w.close?.();await db.close();}
}
async function inBrowser(env,html,pass){
 const {stage}=require('./layout.cjs'),{helpers:{small}}=require('./phone.cjs');let r;
 const s=await stage(env,html,{data:async()=>{r=await waitingRoom(env);return r.db;}});assert(s,'This check needs Google Chrome or Microsoft Edge.');
 const shots=process.env.PANDA_TEST_SHOTS,shot=(p,name)=>shots&&p.shot(require('node:path').join(shots,'access-'+name+'.png'));
 try{
  for(const [language,width,height,mobile] of [['en',390,844,true],['ar',360,780,true],['en',1280,900,false]]){
   const label=language+' '+width,p=await s.open(language,{user:COACH,start:'#/coach',ready:"!!document.querySelector('[data-access=\"refund\"]')",width,height,mobile});
   const fits=async(q,where)=>{if(mobile)assert.deepEqual(await p.eval(`(${small})('${q}')`),[],label+' '+where);assert.equal(await p.eval('document.documentElement.scrollWidth<=document.documentElement.clientWidth+1'),true,label+' '+where+' is not wider');};
   await fits('[data-access-waiting]','card');await shot(p,'card-'+label.replace(' ','-'));
   await p.eval("document.querySelector('[data-access=\"order\"]').click()");await p.until("!!document.querySelector('#modal [data-access-outcome] dl')",'order');await fits('#modal','order');await shot(p,'order-'+label.replace(' ','-'));await p.eval('PandaUI.close();new Promise(r=>setTimeout(r,250))');
   await p.eval("document.querySelector('[data-access=\"refund\"]').click()");await p.until("!!document.querySelector('#modal [data-form=\"access-refund\"]')",'refund');await fits('#modal','refund');await shot(p,'refund-'+label.replace(' ','-'));await p.eval('PandaUI.close();new Promise(r=>setTimeout(r,250))');
   await p.eval(`location.hash='#/client?id=${r.ids.leo}&part=access'`);await p.until("!!document.querySelector('[data-client-section=\"history\"] table')",'history');await fits('[data-client-section="history"]','history');await p.eval("document.querySelector('[data-client-section=\"history\"]').scrollIntoView();new Promise(r=>setTimeout(r,shotWait))".replace('shotWait',shots?'900':'0'));await shot(p,'history-'+label.replace(' ','-'));
   await p.close?.();
  }
  pass('In a real browser, on a phone and a laptop, in English and Arabic: the card, the decisions and the history fit the screen, with readable text and large buttons');
 }finally{await s.close();}
}
module.exports={sql,ui,helpers:{shop,day,waitingRoom}};
