// The 14-day rule: a buyer who never chooses a password (migration 053, panda-signup, 25-access.js). The database part sends real
// signed requests through the Edge Function's handler. Called from verify.cjs; each check reports through pass().
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {helpers:{as,one,record}}=require('./client-intake.cjs');
const {helpers:{signed,send,fromBrowser,signup,tokenOf}}=require('./website-signup.cjs');
const {browser:{portal,until,tick,clientPage}}=require('./access-expiry.cjs');
const {backend}=require('./intake-restore.cjs');
const {helpers:{day}}=require('./access-renewals.cjs');
const {helpers:{rpc,S1,S3,E1}}=require('./package-credit.cjs');
const {helpers:{desk}}=require('./access-notices.cjs');
const M52='202612310052_access_notices.sql',M53='202612310053_start_rule.sql',COACH='00000000-0000-4000-9000-000000000001';

// A portal with the rule on. `order` buys with the rule; `age` is the clock for a buyer who has not begun.
async function wait(env,...on){
 const t=await desk(env,'start_rule',...on),{db}=t;
 const order=async(ref,email,extra={})=>{const r=await t.buy(ref,email,{...S1,start_rule:true,paid_at:new Date().toISOString(),...extra});assert.equal(r.body.code,'created',JSON.stringify(r.body));return {id:(await signup(db,ref)).user_id,url:r.body.setup_url,body:r.body};};
 const age=async(uid,n)=>{
  await db.query("update panda_signups set paid_at=paid_at-$2::int*interval '1 day',access_start_due_at=access_start_due_at-$2::int*interval '1 day' where user_id=$1",[uid,n]);
  await db.query("update panda_setup_tokens set created_at=created_at-$2::int*interval '1 day',expires_at=expires_at-$2::int*interval '1 day' where user_id=$1",[uid,n]);
  await db.query("update panda_private.access_notices set created_at=created_at-$2::int*interval '1 day',claimed_at=claimed_at-$2::int*interval '1 day',for_date=for_date-$2::int where client_id=$1",[uid,n]);
  if((await signup(db,(await one(db,'select order_ref r from panda_signups where user_id=$1',[uid])).r)).access_started_at)await t.later(uid,n).catch(()=>{});};
 const check=url=>send(t.handle,fromBrowser({action:'check_setup',token:tokenOf(url)}));
 return {...t,order,age,check};
}

async function sql(env,pass){await Promise.all([database(env,pass),story(env,pass),nobody(env,pass),edges(env,pass)]);}

async function database(env,pass){
 const t=await desk(env),{db}=t,text=env.migrations.find(([f])=>f===M53)[1];
 const fns=(await db.query("select p.oid::regprocedure::text f,n.nspname ns from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('panda_order_begin','panda_signup_starts_on') or n.nspname='panda_private' and p.proname in ('start_on','start_refunded','start_waits','first_reminder','start_at','starts_on','start_due','access_tick','setup_notice','setup_answer','notice_answer','notices_now','notices_on','access_switch')")).rows;assert(fns.length>=17);
 for(const {f,ns} of fns)for(const role of ['anon','authenticated','service_role'])assert.equal((await one(db,'select has_function_privilege($1,$2,$3) p',[role,f,'execute'])).p,ns==='public'&&role==='service_role',role+' '+f);
 const on=()=>one(db,"select panda_private.access_switch('start_rule',true) s");
 assert.equal((await one(db,'select start_rule s from panda_private.access_switches')).s,false);
 await t.switches(false,true);await assert.rejects(on(),/Switch renewals on first/);await t.switches(true,false);await assert.rejects(on(),/Switch refunds on first/);await t.switches(true,true);
 // Off: an order that asks for the rule does not get it, also not after it is switched on.
 const early=await t.buy('D-1','early@example.com',{...S1,start_rule:true});assert.equal(early.body.code,'created');assert(!('starts_on' in early.body));assert.equal((await signup(db,'D-1')).start_rule,false);
 assert.equal((await on()).s.start_rule,true);
 // On: only an order that the website marks.
 const plain=await t.buy('D-2','plain@example.com',S1);assert(!('starts_on' in plain.body));assert.equal((await t.buy('D-1','early@example.com',{...S1,start_rule:true})).body.starts_on,undefined);
 for(const ref of ['D-1','D-2'])assert.equal((await signup(db,ref)).start_rule,false,ref);
 await db.query("update panda_signups set paid_at=paid_at-interval '40 days',access_start_due_at=access_start_due_at-interval '40 days'");assert.deepEqual(await t.kinds(),[]);assert.equal(await t.tickNow(),0);
 for(const bad of ['yes',1,null])assert.equal((await t.buy('D-3','x@example.com',{...S1,start_rule:bad})).body.field,'start_rule');
 const state=async()=>JSON.stringify([(await db.query('select * from panda_signups order by order_ref')).rows,(await db.query('select * from panda_private.access_history order by id')).rows,(await db.query('select * from panda_records order by kind,id')).rows,(await db.query('select * from panda_private.access_switches')).rows]);
 const def=()=>one(db,"select md5(pg_get_functiondef('public.panda_access_history(uuid)'::regprocedure)) m"),was=await state(),m=await def();
 await db.exec(env.migrations.find(([f])=>f===M52)[1]);await db.exec(text);await db.exec(text);assert.equal(await state(),was);assert.deepEqual(await def(),m);
 pass('Migration 053: the switch is off and needs renewals and refunds; no API role can use the new functions; orders from before the switch, or that the website does not mark, never begin by themselves; a second run changes nothing');
 await db.close();
}

// A buyer who never chooses a password, day by day.
async function story(env,pass){
 const t=await wait(env),{db}=t,{id,url,body}=await t.order('W-1','sam@example.com');
 const starts=body.starts_on;assert.equal(starts,day(14));assert.equal((await t.buy('W-1','sam@example.com',{...S1,start_rule:true})).body.starts_on,starts,'the same order again');
 assert.equal((await t.history(id)).starts_on,starts);assert.deepEqual(await t.kinds(),[]);
 await t.age(id,2);assert.deepEqual(await t.kinds(),[]);await t.age(id,1);
 const [n]=await t.due();assert.deepEqual([n.kind,Object.keys(n).sort()],['setup_3',['id','kind']]);const key=crypto.randomUUID(),a=await t.claim(n.id,key);
 assert.deepEqual([a.code,a.kind,a.email,a.name,a.order_ref,a.username,a.package,a.starts_on,a.expires_on],['notice','setup_3','sam@example.com','Sam Buyer','W-1',(await signup(db,'W-1')).username,'Starter',day(11),null]);
 assert(Math.abs(Date.parse(a.setup_expires_at)-Date.now()-7*864e5)<6e4,'the link lives seven days');
 // The first link has stopped, the new one works. The answer was lost: the same link again. Another run: nothing.
 assert.notEqual((await t.check(url)).body.code,'valid');const live=(await t.check(a.setup_url)).body;assert.equal(live.ok,true,JSON.stringify(live));
 assert.deepEqual({...await t.claim(n.id,key),request_id:0},{...a,request_id:0});assert.equal((await t.claim(n.id)).code,'notice_gone');assert.deepEqual(await t.kinds(),[]);
 assert(!t.logs.some(x=>/example\.com|Sam|setup=|#/.test(x)),'no link or address in a log');
 pass('The 14-day rule: the answer to the order has the day it begins; on day 3 one reminder with a new link of 7 days, the older link stops, and a lost answer gives the same link again');

 await t.age(id,3);assert.deepEqual(await t.kinds(),[]);await t.age(id,1);const [b]=await t.run();assert.equal(b.kind,'setup_7');assert.notEqual((await t.check(a.setup_url)).body.ok,true);
 await t.age(id,4);assert.deepEqual(await t.kinds(),[]);await t.age(id,1);assert.deepEqual(await t.kinds(),['setup_12']);await t.age(id,1);assert.deepEqual([await t.kinds(),await t.tickNow(),await t.expires(id)],[[],0,null],'day 13');
 await t.age(id,1);assert.equal(await t.tickNow(),1);assert.equal(await t.tickNow(),0);
 assert.deepEqual([await t.expires(id),(await record(db,'clients',id)).data.start_date],[day(29),day(0)]);
 let h=await t.history(id);assert.deepEqual([h.lines.length,h.lines[0].kind,h.lines[0].days,h.lines[0].change,h.starts_on],[1,'order',30,{how:'rule'},null]);
 const [s]=await t.run();assert.deepEqual([s.kind,s.expires_on,s.order_ref],['started',day(29),'W-1']);assert.deepEqual(await t.kinds(),[]);
 // The password later: the days that are left, not new ones.
 await t.start(s.setup_url);assert.equal(await t.expires(id),day(29));h=await t.history(id);assert.equal(h.lines.length,1);assert.deepEqual(await t.kinds(),[]);
 pass('Reminders on days 3, 7 and 12, and on day 14 the access begins once with all its days, one line for the coach and one last email; a password that is chosen later does not start the days again');
 await db.close();
}

async function nobody(env,pass){
 const t=await wait(env,'expiry_emails'),{db}=t,x={};
 for(const n of ['ok','done','paused','archived','full','asks','dated'])x[n]=await t.order('N-'+n,n+'@example.com');
 await t.start(x.done.url);const done=await t.expires(x.done.id);
 for(const n of Object.keys(x))if(n!=='done')await t.age(x[n].id,3);
 assert.deepEqual((await t.run()).map(m=>m.email.split('@')[0]).sort(),['archived','asks','dated','full','ok','paused']);
 await db.query('update panda_accounts set active=false where user_id=$1',[x.paused.id]);await t.set(x.archived.id,{status:'archived'});await t.set(x.dated.id,{access_expires_on:day(60)});
 assert.equal((await t.refund('N-full',500,{total:500})).status,200);assert.equal((await t.refund('N-asks',100,{total:500})).status,202);
 for(const n of Object.keys(x))if(n!=='done')await t.age(x[n].id,12);
 assert.equal(await t.tickNow(),1);const got=await t.run();assert.deepEqual(got.map(m=>[m.kind,m.email]),[['started','ok@example.com']]);
 assert.equal(await t.expires(x.done.id),done);assert.equal(await t.expires(x.dated.id),day(60));for(const n of ['paused','archived','asks'])assert.equal(await t.expires(x[n].id),null,n);assert((await t.expires(x.full.id))<=day(0),'refunded: ended, never begun');
 // Active again: a new reminder comes first only if none went out; here one did, so it begins.
 await db.query('update panda_accounts set active=true where user_id=$1',[x.paused.id]);assert.equal(await t.tickNow(),1);
 pass('Nothing begins by itself for somebody who chose a password, is paused or archived, was refunded, whose refund waits for the coach, or who has a last day from the coach');

 // It began by itself and nobody came: the emails before the end are for this client too. A refund ends it as any order.
 await t.later(x.ok.id,16);const e=(await t.run()).find(m=>m.email==='ok@example.com');assert.deepEqual([e.kind,e.setup_completed,e.days_left],['end_14',false,13]);
 assert.equal((await t.refund('N-ok',500,{total:500})).status,200);assert((await t.expires(x.ok.id))<=day(0));
 // Off between the question and the email, and off on the day: nothing.
 const late=await t.order('N-late','late@example.com');await t.age(late.id,12);const [n]=await t.due();assert.equal(n.kind,'setup_12');
 await one(db,"select panda_private.access_switch('start_rule',false)");assert.equal((await t.claim(n.id)).code,'notice_gone');await t.age(late.id,5);assert.equal(await t.tickNow(),0);assert.equal(await t.expires(late.id),null);
 pass('Access that began by itself gets the emails before its end, and a full refund ends it; switched off, no reminder goes out and nothing begins');
 await db.close();
}

async function edges(env,pass){
 const t=await wait(env),{db}=t;
 // The website was away for the whole time: nobody was told, so nothing begins. One reminder, then two days.
 const a=await t.order('E-1','away@example.com');await t.age(a.id,16);assert.equal(await t.tickNow(),0);const [r]=await t.run();assert.deepEqual([r.kind,r.starts_on],['setup_12',day(2)]);
 await t.age(a.id,1);assert.equal(await t.tickNow(),0);await t.age(a.id,1);assert.equal(await t.tickNow(),1);assert.equal(await t.expires(a.id),day(29));assert.deepEqual(await t.kinds(),['started']);
 pass('When no reminder went out in 14 days, access does not begin unannounced: one reminder goes out first, and it begins two days later');

 // The account was made late: 14 days from then. A new link that was just asked for is not replaced by a reminder.
 const late=await t.order('E-2','late@example.com',{paid_at:new Date(Date.now()-9*864e5).toISOString()});assert.equal(late.body.starts_on,day(14));assert.deepEqual(await t.kinds(),[]);
 await t.age(late.id,3);const again=await t.ask({action:'resend_setup',order_ref:'E-2'});assert.deepEqual([again.body.code,again.body.starts_on],['resent',day(11)]);assert.deepEqual(await t.kinds(),[]);assert.equal((await t.check(again.body.setup_url)).body.ok,true);
 await db.query("update panda_setup_tokens set created_at=created_at-interval '13 hours' where user_id=$1",[late.id]);assert.deepEqual(await t.kinds(),['setup_3']);
 const old=await t.buy('E-3','old@example.com',S1);assert(!('starts_on' in (await t.ask({action:'resend_setup',order_ref:'E-3'})).body),old.body.code);
 // The password was chosen a moment before the email.
 const b=await t.order('E-4','quick@example.com');await t.age(b.id,3);const n=(await t.due()).find(x=>x.kind==='setup_3');const link=(await t.ask({action:'resend_setup',order_ref:'E-4'})).body.setup_url;await t.start(link);assert.equal((await t.claim(n.id)).code,'notice_gone');
 // The reminder's link sets the password: access begins then, once, and never again by itself.
 const c=await t.order('E-5','reads@example.com');await t.age(c.id,7);const [m]=await t.run();await t.start(m.setup_url);assert.equal(await t.expires(c.id),day(29));const h=await t.history(c.id);assert.deepEqual([h.lines.length,h.lines[0].change],[1,null]);await t.age(c.id,9);assert.equal(await t.tickNow(),0);
 pass('An account that was made late counts from its own day; a link of the last hours is not replaced; a password that is chosen, with any link, starts the days at once and ends the reminders');
 await db.close();
}

// The coach's page.
async function ui(env,html,pass){
 const r=await wait(env),{db}=r;const w1=await r.order('TWP-2026-WAIT01','wait@example.com',{name:'Mia Stone'}),b=await r.order('TWP-2026-GONE01','gone@example.com',{name:'Leo Hart'});await r.age(b.id,12);await r.run();await r.age(b.id,2);assert.equal(await r.tickNow(),1);
 const q=require('./website-signup.cjs').helpers.queue(),route=backend(db,[],COACH),t=portal(html);await tick(150);const w=t.w,$=s=>w.document.querySelector(s);
 try{
 w.fetch=async(url,o={})=>{const u=new URL(url);const [status,data]=await q(()=>route(u.pathname+u.search,o.body&&typeof o.body==='string'?JSON.parse(o.body):undefined));return {ok:status<300,status,text:async()=>data===undefined?'':JSON.stringify(data)};};
 await until(()=>$('[data-auth-form="login"]'),'login form');const f=$('[data-auth-form="login"]');f.querySelector('[name="username"]').value='coach';f.querySelector('[name="password"]').value='correct-password';f.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
 await until(()=>w.PandaServices.online&&$('#mobile-nav a'),'signed in');const text=s=>($(s)?.textContent||'').replace(/\s+/g,' '),h=()=>text('[data-client-section="history"]');
 await clientPage(w,w1.id);await until(()=>$('[data-access-starts]'),'the day');assert(text('[data-access-starts]').includes(w.PandaUI.date(day(14))),text('[data-access-starts]'));assert.match(h(),/Starts by itself.*If this client has not chosen a password by then/);
 await clientPage(w,b.id);await until(()=>/Started by itself 14 days after the payment/.test(h()),'in the history');assert(!$('[data-access-starts]'));assert.match(h(),/\+30/);
 w.PandaExperience.set('language','ar');await tick(60);await clientPage(w,w1.id);await until(()=>/يبدأ تلقائياً/.test(h()),'Arabic');w.PandaExperience.set('language','en');await tick(40);
 pass('A client\'s page shows the coach the day on which access begins by itself, and later that it did, in English and Arabic');
 }finally{t.close?.();w.close?.();await db.close();}
}
module.exports={sql,ui,helpers:{wait}};
