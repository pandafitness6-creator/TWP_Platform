// The coach's overview and client pages (migration 045, 25-overview.js, 25-client.js): every client's colour from the last 7 finished
// days, who stopped logging, the one friendly hello to the client and the one a day to the coach, the plan history, who may read any of
// it, the page of one client part by part, and the client's own profile. Called from verify.cjs.
// client_light(client, at) is the database's one answer; it is asked for moments on the calendar, so no clock is faked.
const assert=require('node:assert/strict');
const path=require('node:path'),fs=require('node:fs'),crypto=require('node:crypto');
const {pathToFileURL}=require('node:url');
const {helpers:{as,one,install,record,save,profile,plans,filled}}=require('./client-intake.cjs');
const {browser:{portal,until,tick,clientPage}}=require('./access-expiry.cjs');
const {backend}=require('./intake-restore.cjs');
const {helpers:{setup,longAgo,S,P,E,COACH,shift}}=require('./today.cjs');
const M45='202612300045_coach_overview.sql';
const n=async(db,q,a)=>(await one(db,'select count(*)::int n from '+q,a)).n;
const set=(db,kind,id,data)=>db.query('update panda_records set data=data||$3::jsonb,revision=revision+1 where kind=$1 and id=$2',[kind,id,JSON.stringify(data)]);
const refused=(promise,code)=>assert.rejects(promise,e=>{assert.equal(e.code,code,e.message);return true;});
const rpc=(db,uid,name,...args)=>as(db,uid,async()=>(await one(db,`select ${name}(${args.map((_,i)=>'$'+(i+1)).join(',')}) r`,args)).r);
const T='2026-06-20',NOON=T+'T12:00:00Z';                     // a Saturday; the clients of these tests live in UTC
const light=async(db,uid,at=NOON)=>(await one(db,'select panda_private.client_light($1,$2::timestamptz) l',[uid,at])).l;
// scores: yesterday first. A number is a logged day, null a day without a log, 'skip' a day on which nothing counted.
async function days(db,uid,scores,today=T){
 await db.query('delete from panda_days where client_id=$1',[uid]);
 for(const [i,s] of scores.entries())if(s!==null)await db.query("insert into panda_days(client_id,day,workout,plan,score) values($1,$2,$3,'{\"steps\":8000}',$4)",[uid,shift(today,-i-1),s!=='skip',s==='skip'?null:s]);
}
const old=db=>db.exec("update panda_accounts set created_at='2026-01-01',timezone='UTC';update panda_private.overview_settings set counts_from='2026-01-01'");
const choose=(db,uid,o={})=>db.query('insert into panda_private.reminder_settings(client_id,steps,log,resume_on) values($1,$2,$3,$4) on conflict (client_id) do update set steps=excluded.steps,log=excluded.log,resume_on=excluded.resume_on',[uid,o.steps||null,o.log||null,o.resume_on||null]);
const left=async(db,uid,kind,at)=>(await one(db,'select panda_private.reminder_left($1,$2,$3::timestamptz) s',[uid,kind,at])).s;
const device=(db,uid,events='{}')=>one(db,"insert into panda_private.push_subscriptions(user_id,session_id,endpoint,p256dh,auth,language,events) values($1,gen_random_uuid(),$2,$3,$4,'en',$5) returning id",[uid,'https://fcm.googleapis.com/fcm/send/'+crypto.randomUUID(),'B'+'x'.repeat(86),'y'.repeat(22),events]).then(r=>r.id);
const take=async db=>(await one(db,'select panda_push_take(50) r')).r;

async function sql({PGlite,bootstrap,migrations,root},pass){
 const text=migrations.find(([f])=>f===M45)?.[1];assert(text,'Migration 045 is missing');
 {const bare=await install(PGlite,bootstrap,migrations.filter(([f])=>f<'202612290044'));await assert.rejects(()=>bare.exec(text),/review migration 045/);await bare.exec('rollback');assert.equal((await one(bare,"select to_regclass('panda_private.plan_assignments') t")).t,null);await bare.close();}
 const db=await install(PGlite,bootstrap,migrations.filter(([f])=>f<M45));await db.exec("set timezone='UTC'");await setup(db);await device(db,COACH,'{message}');
 const all=async()=>JSON.stringify((await db.query('select * from panda_records order by kind,id')).rows)+JSON.stringify((await db.query('select * from panda_accounts order by user_id')).rows),was=await all();
 const defs=async()=>(await one(db,"select string_agg(pg_get_functiondef(p.oid),'' order by p.oid) d from pg_proc p where p.pronamespace in ('panda_private'::regnamespace,'public'::regnamespace) and p.prokind='f'")).d;
 await db.exec(text);const d1=await defs();
 // The coach's devices get the new alert once; switched off, a re-run does not bring it back.
 const events=async()=>(await one(db,'select events e from panda_private.push_subscriptions where user_id=$1',[COACH])).e;assert.deepEqual(await events(),['message','quiet']);
 await db.query("update panda_private.push_subscriptions set events='{message}'");const history=await n(db,'panda_private.plan_assignments');assert(history>=9);
 await db.exec(text);assert.equal(await defs(),d1);assert.equal(await all(),was);assert.deepEqual(await events(),['message']);assert.equal(await n(db,'panda_private.plan_assignments'),history);
 for(const t of ['overview_settings','quiet_notices','plan_assignments']){
  assert((await one(db,'select relrowsecurity r from pg_class where oid=$1::regclass',['panda_private.'+t])).r,t);
  for(const role of ['anon','authenticated','service_role'])for(const p of ['select','insert','update','delete'])assert(!(await one(db,'select has_table_privilege($1,$2,$3) p',[role,'panda_private.'+t,p])).p,role+' '+p+' '+t);
 }
 for(const [role,f,on] of [['anon','panda_overview()',false],['anon','panda_client_scores(uuid)',false],['anon','panda_client_plans(uuid)',false],['authenticated','panda_overview()',true],['authenticated','panda_private.client_light(uuid,timestamptz)',false],['service_role','panda_private.client_light(uuid,timestamptz)',false],['authenticated','panda_private.push_quiet_check(timestamptz)',false]])
  assert.equal((await one(db,"select has_function_privilege($1,$2,'execute') p",[role,f])).p,on,role+' '+f);
 pass('Migration 045 stops when 044 is missing, installs over a running portal without changing a record and re-runs; its tables have RLS and no API role reaches them');

 // Colours.
 for(const x of [S,P,E])await set(db,'clients',x,{start_date:'2026-01-02',timezone:'UTC'});await old(db);          // a client's save copies their time zone to the account
 const is=async(scores,colour,why,more={})=>{await days(db,E,scores);const l=await light(db,E);assert.deepEqual([l.colour,l.why],[colour,why],JSON.stringify(scores)+' '+JSON.stringify(l));for(const [k,v] of Object.entries(more))assert.deepEqual(l[k],v,k+' '+JSON.stringify(scores));};
 await is([80,80,80,80,80,80,80],'green','on_track',{average:80,counted:7,logged:7,quiet:0,risk:false,week:[80,80,80,80,80,80,80],last_log:shift(T,-1)});
 await is([79,80,80,80,80,80,80],'yellow','slipping',{average:79});
 await is([50,50,50,50,50,50,50],'yellow','slipping',{average:50});await is([49,50,50,50,50,50,50],'red','behind',{average:49});
 await is([100,100,100,100,100,100,40,0,0,0],'green','on_track',{counted:7});                              // the 8th day back does not count
 await is([null,100,100,100,100,100,100],'green','on_track',{average:85,logged:6,quiet:1,week:[100,100,100,100,100,100,-1]});   // a day without a log is 0
 await is([null,null,100,100,100,100,100],'yellow','slipping',{average:71,quiet:2,risk:false});
 await is([null,null,null,100,100,100,100],'red','not_logging',{average:57,quiet:3,risk:true,last_log:shift(T,-4)});         // red by the 3 days, not by the average
 await is([30,null,null,null,30,30,30],'red','behind',{quiet:0,risk:false});                                               // logging again, but behind
 await is(['skip',90,'skip',90],'red','behind',{counted:5,average:36,week:[-1,-1,-1,90,null,90,null],quiet:0,logged:2});       // days that ask for nothing are left out
 await is(['skip',90,'skip',90,90,90,90],'green','on_track',{counted:5,average:90,week:[90,90,90,90,null,90,null]});
 // Logging today ends the quiet spell at once, though today itself is not scored.
 await days(db,E,[null,null,null,null]);assert.equal((await light(db,E)).why,'not_logging');await db.query("insert into panda_days(client_id,day,workout,plan,score) values($1,$2,true,'{}',10)",[E,T]);{const l=await light(db,E);assert.deepEqual([l.quiet,l.risk,l.why],[0,false,'behind']);}
 // Opening the card without logging anything is not a log; steps entered on the Activity page are.
 await db.query("update panda_days set workout=false,busy=true where client_id=$1 and day=$2",[E,T]);assert.equal((await light(db,E)).quiet>=3,true,'a Busy Day alone is not a log');await days(db,E,[]);
 await db.query("insert into panda_records(kind,id,owner_id,data) values('activity','act_x',$1,$2)",[E,JSON.stringify({id:'act_x',client_id:E,date:shift(T,-1),steps:5000,water:null})]);{const l=await light(db,E);assert.equal(l.quiet,0);assert(l.week[6]>0);}await db.exec("delete from panda_records where id='act_x';delete from panda_days");
 pass('Colours come from the last 7 finished days: green from 80%, yellow from 50%, red below or after 3 days without a log; a missed day counts 0, a day that asks for nothing is left out, and logging today ends the quiet spell');

 // New, not started, left out.
 const account=(o)=>db.query('update panda_accounts set '+Object.entries(o).map(([k,v])=>`${k}=${v===null?'null':`'${v}'`}`).join(',')+' where user_id=$1',[E]);
 await days(db,E,[10,10,10]);await account({created_at:shift(T,-6)+' 09:00'});{const l=await light(db,E);assert.deepEqual([l.colour,l.why,l.from],['new','first_week',shift(T,-6)]);}
 await account({created_at:shift(T,-7)+' 09:00'});assert.equal((await light(db,E)).colour,'red','the 8th day');
 await days(db,E,[]);await account({created_at:shift(T,-4)+' 09:00'});{const l=await light(db,E);assert.deepEqual([l.colour,l.quiet,l.risk],['new',4,true],'grey, but on the attention list');}
 await account({created_at:'2026-01-01'});await set(db,'clients',E,{start_date:shift(T,3)});assert.deepEqual([(await light(db,E)).why,(await light(db,E)).risk],['starts',false]);await set(db,'clients',E,{start_date:'2026-01-02',status:'onboarding'});assert.deepEqual([(await light(db,E)).why,(await light(db,E)).risk],['setup',false]);
 await set(db,'clients',E,{status:'active'});await account({must_change_password:true});assert.deepEqual([(await light(db,E)).why,(await light(db,E)).risk],['signin',false]);await account({must_change_password:false});
 for(const s of ['paused','archived']){await set(db,'clients',E,{status:s});assert.equal((await light(db,E)).out,s);assert.equal((await light(db,E)).risk,false);}await set(db,'clients',E,{status:'active'});
 await account({active:true,access_expires_on:shift(T,-1)});assert.equal((await light(db,E)).out,'expired');await account({access_expires_on:T});assert.equal((await light(db,E)).out,null,'the last day is a day of access');await account({access_expires_on:null});
 pass('The first 7 days are grey "New", as are clients who have not signed in, are being set up or start later; paused, archived and expired clients are left out');

 // The client's own calendar.
 await days(db,E,[90,90,90,90,90,90,90]);
 for(const [tz,at,today] of [['Pacific/Kiritimati','2026-06-19T11:00:00Z',T],['Pacific/Pago_Pago','2026-06-21T10:00:00Z',T],['Asia/Kathmandu','2026-06-19T18:20:00Z',T],['Asia/Kathmandu','2026-06-19T18:10:00Z',shift(T,-1)]]){await account({timezone:tz});assert.equal((await light(db,E,at)).today,today,tz+' '+at);}
 await account({timezone:'America/New_York'});for(const at of ['2026-03-08T06:59:00Z','2026-11-01T05:30:00Z'])assert.equal((await light(db,E,at)).today,at.slice(0,10));
 await account({timezone:'UTC'});
 pass('Days are the client\'s own: at one moment two time zones have different last 7 days, clock changes included');

 // Two quiet days: one friendly hello.
 const at=(d,time)=>d+'T'+time+':00Z',quiet2=[null,null,90,90,90];await days(db,E,quiet2);
 assert.equal(await left(db,E,'nudge',at(T,'10:05')),null,'reminders are off');await choose(db,E,{log:'20:00'});
 assert(await left(db,E,'nudge',at(T,'10:05'))>0);for(const time of ['09:59','10:30','22:10','03:00'])assert.equal(await left(db,E,'nudge',at(T,time)),null,time);
 await choose(db,E,{log:'20:00',resume_on:shift(T,2)});assert.equal(await left(db,E,'nudge',at(T,'10:05')),null,'paused');await choose(db,E,{log:'20:00'});
 for(const [scores,yes] of [[[null,90],false],[[null,null,null,90],false],[[null,null,90],true]]){await days(db,E,scores);assert.equal(await left(db,E,'nudge',at(T,'10:05'))!==null,yes,JSON.stringify(scores));}
 await db.query("insert into panda_days(client_id,day,workout,plan,score) values($1,$2,true,'{}',10)",[E,T]);assert.equal(await left(db,E,'nudge',at(T,'10:05')),null,'already logging today');await days(db,E,quiet2);
 // It counts in the 2 a day.
 const sent=(kind,day=T)=>db.query('insert into panda_private.reminder_sent(client_id,day,kind) values($1,$2,$3)',[E,day,kind]);
 await sent('steps');await sent('supplements');assert.equal(await left(db,E,'nudge',at(T,'10:05')),null,'2 were sent today');await db.exec('delete from panda_private.reminder_sent');
 await set(db,'clients',E,{checkin_day:'Friday'});await sent('nudge');await sent('steps');assert.equal(await left(db,E,'log',at(T,'20:05')),null,'the hello was one of the 2');await db.exec('delete from panda_private.reminder_sent');
 // Once per quiet spell: a day left out can keep the count at 2.
 await sent('nudge',shift(T,-1));assert.equal(await left(db,E,'nudge',at(T,'10:05')),null,'once per quiet spell');await db.exec('delete from panda_private.reminder_sent');await sent('nudge',shift(T,-4));assert(await left(db,E,'nudge',at(T,'10:05'))>0,'a new spell');await db.exec('delete from panda_private.reminder_sent');
 // Queued and sent for real, in a zone where it is 10:00 now.
 const zone=(await one(db,"select z from (select 'Etc/GMT'||case when g>=0 then '+' else '' end||g z from generate_series(-14,12) g) x where extract(hour from now() at time zone z)=10 limit 1"))?.z;
 if(zone&&Number((await one(db,'select extract(minute from now())::int m')).m)<27){
  const today=(await one(db,'select (now() at time zone $1)::date::text d',[zone])).d;await account({timezone:zone});await days(db,E,quiet2,today);await device(db,E);await db.exec('delete from panda_private.push_queue');
  assert.equal((await one(db,'select panda_private.reminder_queue() q')).q,1);const rows=await take(db);assert.deepEqual([rows.length,rows[0].event,rows[0].ref,rows[0].url,rows[0].role],[1,'reminder','nudge','#/today','client']);assert(rows[0].ttl<=3600);
  assert.equal(await n(db,"panda_private.reminder_sent where kind='nudge'"),1);await db.exec('delete from panda_private.push_queue;delete from panda_private.reminder_sent');await account({timezone:'UTC'});
 }
 pass('After 2 days without a log a client whose reminders are on gets one friendly hello at 10:00, once per quiet spell; it counts in the 2 a day and follows pause and quiet hours');

 // Three quiet days: the coach, once a day.
 await db.exec("delete from panda_private.push_queue;delete from panda_private.quiet_notices;update panda_private.overview_settings set checked_on=null;update panda_private.push_subscriptions set events='{message,quiet}' where user_id='"+COACH+"'");
 await db.query("update panda_records set data=jsonb_set(data,'{default_timezone}','\"UTC\"') where kind='settings' and id='brand'");
 const check=async when=>(await one(db,'select panda_private.push_quiet_check($1::timestamptz) c',[when])).c,queued=()=>n(db,"panda_private.push_queue where event='quiet'");
 const gone=[null,null,null,90];for(const x of [S,P,E])await days(db,x,x===P?[90,90,90,90]:gone);
 assert.equal(await check(at(T,'08:59')),0);assert.equal(await check(at(T,'20:00')),0);assert.equal(await check(at(T,'09:02')),2);assert.equal(await queued(),1,'one notification for both');
 await days(db,P,gone);assert.equal(await check(at(T,'12:00')),0,'not twice on one day');const day2=shift(T,1);
 for(const x of [S,P,E])await days(db,x,[null,...gone],day2);assert.equal(await check(at(day2,'09:02')),1,'only the client who is new on the list');
 const day3=shift(T,2);for(const x of [S,P,E])await days(db,x,[null,null,...gone],day3);assert.equal(await check(at(day3,'09:02')),0,'nobody new: nothing');
 // Back to logging, then quiet again: told again.
 const day9=shift(T,9);await days(db,E,[null,null,null,90,90],day9);for(const x of [S,P])await days(db,x,[90,90,90],day9);assert.equal(await check(at(day9,'09:02')),1);
 // What is sent, for real and today: no name, to the Overview; and nothing if they log in the meantime.
 const now=(await one(db,'select current_date::text d')).d;for(const x of [S,P])await days(db,x,[90,90,90],now);await days(db,E,gone,now);
 await db.exec('delete from panda_private.push_queue;delete from panda_private.quiet_notices');await db.query('insert into panda_private.quiet_notices values($1,current_date)',[E]);await db.query("select panda_private.push_add($1,'quiet')",[COACH]);
 const due=()=>db.exec("update panda_private.push_queue set due_at=now()-interval '1 second',claimed_at=null");await due();let rows=await take(db);assert.deepEqual([rows.length,rows[0].event,rows[0].url,rows[0].ref,rows[0].role],[1,'quiet','#/coach','','coach']);assert.doesNotMatch(JSON.stringify(rows),/Client [SPE]|client\.[spe]/);
 await days(db,E,[90,null,null],now);await due();assert.deepEqual(await take(db),[],'they logged before it was sent');
 const {TEXT}=await import(pathToFileURL(path.join(root,'supabase/functions/panda-push/handler.js')).href);
 for(const k of ['coach.quiet','client.reminder.nudge']){assert(/[؀-ۿ]/.test(TEXT[k].ar));assert.doesNotMatch(TEXT[k].en,/miss|fail|forgot|behind|score|health|food|meal|eat|day \d|without/i,k);}
 pass('After 3 days without a log the coach gets at most one notification a day for everyone together, without a name, and only when someone is new on the list; nothing is sent if they have logged by then');

 // Plans and their history.
 const program=(await record(db,'clients',E)).data.program_id,other=(await one(db,"select id,data->>'name' name from panda_records where kind='programs' and id<>$1 and coalesce(data->>'plan_type','')<>'cardio' and data->>'status'='published' limit 1",[program]));
 let h=await rpc(db,COACH,'panda_client_plans',E);assert.deepEqual([...new Set(h.map(x=>x.part))].sort(),['nutrition','package','training']);assert(h.every(x=>x.from===null&&x.until===null&&x.name),'what was there has no invented date');
 const edit=async data=>{const c=await record(db,'clients',E);await save(db,COACH,[{kind:'clients',id:E,data:{...c.data,...data},revision:c.revision}]);};await edit({program_id:other.id});await edit({goal:'New goal'});
 h=(await rpc(db,COACH,'panda_client_plans',E)).filter(x=>x.part==='training');assert.equal(h.length,2);assert.deepEqual([h[0].plan_id,h[0].name,h[0].until],[other.id,other.name,null]);assert(h[0].from&&h[1].until);assert.equal(h[1].plan_id,program);
 pass('Every change of package or plan is kept with its dates and the name it had; what was assigned before is shown without a date');

 // Only the coach.
 for(const uid of [S,P,E]){await refused(rpc(db,uid,'panda_overview'),'42501');await refused(rpc(db,uid,'panda_client_scores',uid),'42501');await refused(rpc(db,uid,'panda_client_plans',uid),'42501');await refused(rpc(db,uid,'panda_client_plans',S),'42501');}
 for(const t of ['overview_settings','quiet_notices','plan_assignments'])await refused(as(db,E,()=>db.query('select * from panda_private.'+t)),'42501');
 await refused(rpc(db,COACH,'panda_client_scores',COACH),'P0002');await refused(rpc(db,COACH,'panda_client_scores',crypto.randomUUID()),'P0002');
 await set(db,'clients',S,{status:'paused'});const o=await rpc(db,COACH,'panda_overview');assert.deepEqual(o.clients.map(x=>x.id).sort(),[P,E].sort());assert.deepEqual(o.left_out,{paused:1,archived:0,expired:0});
 await days(db,E,Array.from({length:40},(_,i)=>i<7?90:60),now);const x=await rpc(db,COACH,'panda_client_scores',E);assert.deepEqual([x.average,x.average30,x.counted30,x.logged30,x.days.length,x.days[29].day,x.days[29].score],[90,67,30,30,30,shift(now,-1),90]);
 assert.doesNotMatch(JSON.stringify(o)+JSON.stringify(x),/Client [SPE]|supplement|meal|weight/i,'numbers and dates only');
 pass('Only the coach can ask for the overview, a client\'s scores or their plan history; a client is refused, for themselves too');

 await db.query('insert into panda_private.quiet_notices values($1,current_date) on conflict do nothing',[E]);await as(db,COACH,()=>db.query('select panda_delete_client($1,$2)',[E,'Client E']));for(const t of ['quiet_notices','plan_assignments'])assert.equal(await n(db,'panda_private.'+t+' where client_id=$1',[E]),0);assert(await n(db,'panda_private.plan_assignments where client_id=$1',[P])>0);
 pass('"Delete client and all data" removes their plan history and notices, and nobody else\'s');

 // 200 clients, 90 days of activity, 30 days of scores.
 const kinds=[];for(const k of ['essential','nutrition_only','coaching'])kinds.push(await plans(db,k));
 for(let i=0;i<198;i++){const id='00000000-0000-4000-9000-'+String(5000+i).padStart(12,'0');await db.query('insert into auth.users(id) values($1)',[id]);await db.query('select panda_register_client($1,$2,$3)',[id,'many.'+i,JSON.stringify(profile(id,kinds[i%3],{name:'Many '+i,status:'active',start_date:'2026-01-02'}))]);}
 await db.exec("update panda_accounts set must_change_password=false,created_at='2026-01-01';insert into panda_records(kind,id,owner_id,data) select 'activity','a'||g||a.user_id,a.user_id,jsonb_build_object('id','a'||g||a.user_id,'client_id',a.user_id,'date',(current_date-g)::text,'steps',4000,'water',2) from panda_accounts a,generate_series(1,90) g where username like 'many.%' and username not like '%7';insert into panda_days(client_id,day,plan,score) select user_id,current_date-g,'{\"steps\":8000}',60 from panda_accounts,generate_series(1,30) g where username like 'many.%' and username not like '%7' on conflict do nothing;analyze");
 const t0=Date.now(),big=await rpc(db,COACH,'panda_overview'),took=Date.now()-t0;assert.equal(big.clients.length,199);assert.equal(big.clients.filter(c=>c.why==='not_logging').length,20);assert(JSON.stringify(big).length<80000);assert(took<5000,'the overview of 200 clients took '+took+' ms');
 pass('The overview of 200 clients is one request, under 80 KB and well under the time limit');
 await db.close();
}

// The pages, signed in against the real database.
const HOLDER={targets:'plans',checkins:'progress',scores:'progress',measurements:'progress',photos:'progress',intake:'health',profile:'health',contact:'more',messages:'more',invoices:'more'};
async function ui({PGlite,bootstrap,migrations,root},html,pass){
 const db=await install(PGlite,bootstrap,migrations);await db.exec("set timezone='UTC'");await setup(db);const windows=[];
 const now=(await one(db,'select current_date::text d')).d,extra={x:'00000000-0000-4000-9000-0000000000c1',y:'00000000-0000-4000-9000-0000000000c2',z:'00000000-0000-4000-9000-0000000000c3'};
 for(const [k,id] of Object.entries(extra)){await db.query('insert into auth.users(id) values($1)',[id]);await db.query('select panda_register_client($1,$2,$3)',[id,'client.'+k,JSON.stringify(profile(id,await plans(db,'coaching'),{name:'Client '+k.toUpperCase(),status:'active'}))]);await db.query('update panda_accounts set must_change_password=false where user_id=$1',[id]);}
 await db.query("update panda_records set data=jsonb_set(data,'{default_timezone}','\"UTC\"') where kind='settings' and id='brand'");
 for(const id of [S,P,E,...Object.values(extra)])await set(db,'clients',id,{start_date:'2026-01-02',timezone:'UTC'});await old(db);await longAgo(db);
 // E stopped logging, P is behind, S slips, X is on track, Y is new, Z is paused.
 await days(db,E,[null,null,null,null,90,90,90],now);await days(db,P,[20,30,20,30,20,30,20],now);await days(db,S,[60,60,60,60,60,60,60],now);await days(db,extra.x,[95,95,95,95,95,95,95],now);
 await db.query('update panda_accounts set created_at=now()-interval \'2 days\' where user_id=$1',[extra.y]);await set(db,'clients',extra.z,{status:'paused'});await set(db,'clients',E,{phone:'+971501234567'});
 await db.query('update panda_accounts set active=true');await one(db,'select panda_private.health_log_switch(true,true) r');
 const ACT='act_'+E;await db.query("insert into panda_records(kind,id,owner_id,data) values('activity',$1,$2,$3)",[ACT,E,JSON.stringify({id:ACT,client_id:E,date:shift(now,-6),steps:5000,cardio:null,water:2,sleep:7,habits:{},notes:''})]);await days(db,E,[null,null,null,null,90,90,90],now);
 const NOTE='ZQ-PRIVATE only for the coach';await db.query("insert into panda_records(kind,id,owner_id,data) values('client_private',$1::text,$1::text::uuid,$2) on conflict (kind,id) do update set data=excluded.data",[E,JSON.stringify({id:E,coach_notes:NOTE})]);
 await db.query("insert into panda_records(kind,id,owner_id,data) values('invoices','inv_e',$1,$2),('measurements','m_e',$1,$3)",[E,JSON.stringify({id:'inv_e',number:'TWP-77',client_id:E,date:'2026-12-01',currency:'AED',lines:[{name:'Coaching',quantity:1,price:500}],discount:0,tax:0,notes:''}),JSON.stringify({id:'m_e',client_id:E,date:'2026-12-01',values:{weight:81.5,waist:90}})]);
 async function open(uid,login,missing=null){
  const t=portal(html),route=backend(db,[],uid),asked=[];await tick(150);let fail=null;
  t.w.fetch=async(url,o={})=>{const u=new URL(url),body=o.body?JSON.parse(o.body):undefined;asked.push(u.pathname+u.search);
   let [status,data]=missing?.test(u.pathname)?[404,{code:'PGRST202',message:'no function'}]:fail?.test(u.pathname)?[500,{message:'down'}]:await route(u.pathname+u.search,body);
   if(/chat_inbox$/.test(u.pathname)&&login==='coach')data=[{id:'th',peer_id:E,peer_name:'Client E',unread:1}];if(/chat_history$/.test(u.pathname))data=[{id:'1',thread_id:'th',sender_id:E,body:'Hi coach',created_at:'2026-12-20T09:00:00Z'},{id:'2',thread_id:'th',sender_id:COACH,body:'Hello!',created_at:'2026-12-20T10:00:00Z'}];
   return {ok:status<300,status,text:async()=>data===undefined?'':JSON.stringify(data)};};
  await until(()=>t.w.document.querySelector('[data-auth-form="login"]'),'login form');
  const f=t.w.document.querySelector('[data-auth-form="login"]');f.querySelector('[name="username"]').value=login;f.querySelector('[name="password"]').value='correct-password';f.dispatchEvent(new t.w.Event('submit',{bubbles:true,cancelable:true}));
  await until(()=>t.w.PandaServices.online,'signed in');t.w.document.querySelectorAll('body script,body style').forEach(x=>x.remove());
  Object.assign(t,{asked,fail:x=>{fail=x;},$:q=>t.w.document.querySelector(q),all:q=>[...t.w.document.querySelectorAll(q)],text:q=>(t.$(q)?.textContent||'').replace(/\s+/g,' '),
   go:async(hash,test,label)=>{t.w.location.hash=hash;await until(test,label||hash);},calls:name=>asked.filter(x=>x.includes(name)).length,
   // A section of the client's page, in whichever of the six parts it is.
   part:async(key,test)=>{const d=t.$(`[data-client-part="${HOLDER[key]||key}"]`);assert(d,'no part for '+key);if(!d.open){d.open=true;}await until(()=>t.$(`[data-client-section="${key}"] [data-section-body]`)?.innerHTML&&(!test||test()),'section '+key);return t.text(`[data-client-section="${key}"] [data-section-body]`);},
   type:(el,v)=>{el.value=v;el.dispatchEvent(new t.w.Event('input',{bubbles:true}));},send:f=>f.dispatchEvent(new t.w.Event('submit',{bubbles:true,cancelable:true}))});windows.push(t);return t;
 }
 try{
  const c=await open(COACH,'coach');await until(()=>c.$('[data-client-row]'),'the list');
  const order=()=>c.all('#main [data-client-row]').map(x=>x.dataset.clientRow),card=id=>c.$(`#main [data-client-row="${id}"]`);
  assert.deepEqual(order(),[E,P,S],'worst first; who is on track, new or paused is not here');assert.match(c.text('.need-list h2'),/Needs you today · 3$/);
  // One short reason in words, and an icon with a name: not colour alone.
  for(const [id,colour,why] of [[E,'Red','No log for 4 days'],[P,'Red','Behind: 24% this week'],[S,'Yellow','Slipping: 60% this week']]){assert.equal(card(id).querySelector('.client-why').textContent,why);const l=card(id).querySelector('.light');assert.equal(l.getAttribute('aria-label'),colour);assert(l.querySelector('svg'));assert.equal(card(id).querySelectorAll('button,a.btn').length,1,'one button');}
  assert.notEqual(card(E).querySelector('.light path').getAttribute('d'),card(S).querySelector('.light path').getAttribute('d'));
  assert.equal(card(E).querySelector('a').getAttribute('href'),'#/client?id='+E+'&part=progress');assert.equal(c.$('.need-all').getAttribute('href'),'#/clients');assert.match(c.text('#main .tab-rows'),/On track1 client.*New1 client.*Check-in reviewsAll reviewed/);
  assert.equal(c.asked.filter(x=>/panda_records/.test(x)&&!/kind=neq\.activity/.test(x)).length,0,'the daily activity of all clients is not loaded');assert.equal(c.w.PandaServices.get().activity.length,0);assert.equal(c.calls('panda_overview'),1);
  // Buttons: links only.
  c.$('.notification-btn').click();await until(()=>c.$('#modal [data-attention-list]'),'attention');const item=c.all('.attention-item').find(x=>/Not logging · Client E/.test(x.textContent));assert(item,'on the attention list');const wa=item.querySelector('[data-whatsapp]');assert.equal(wa.getAttribute('href'),'https://wa.me/971501234567');assert.equal(wa.target,'_blank');assert.match(wa.rel,/noopener/);assert(item.querySelector('a[href="#/messages?peer='+E+'"]'));assert(!c.all('.attention-item').some(x=>/Not logging · Client [PSXYZ]/.test(x.textContent)));
  c.$('#modal [data-action="close"]').click();await tick(300);assert.equal(c.calls('panda_chat_send'),0);
  pass('Overview: only the clients who need the coach today, worst first, each with an icon that has a name, one short reason and one button; who is on track, new or paused is left out; the attention list has the quiet client with a message button and a normal WhatsApp link');

  // One client, part by part.
  await c.go('#/client?id='+E,()=>c.$('[data-client-page]'),'client page');assert.deepEqual(c.all('[data-client-part] summary strong').map(x=>x.textContent),['Plans','Check-ins and progress','Health and intake','Package and access','Private notes','More']);assert(c.all('[data-part-body]').every(x=>!x.innerHTML),'nothing drawn before it is opened');
  for(const x of ['client_scores','client_plans','recovery_email','panda_health_log'])assert.equal(c.calls(x),0,x);const inbox=c.calls('chat_history');
  assert.match(await c.part('scores',()=>c.$('.score-chart')),/Average, 7 days/);assert.equal(c.calls('client_scores'),1);assert.equal(c.all('.score-bars>span').length,30);assert.equal(c.calls('client_plans'),0);
  assert.match(await c.part('contact',()=>/Recovery email/.test(c.text('[data-client-section="contact"]'))),/\+971501234567/);await until(()=>c.calls('recovery_email')===1,'recovery email');
  assert.match(await c.part('access'),/Includes.*Weekly check-in/);await c.part('intake',()=>c.$('[data-client-section="intake"] [data-intake-coach]'));
  await c.part('health',()=>/No current problems/.test(c.text('[data-client-section="health"]')));assert.equal(c.calls('panda_health_log'),1);
  assert.match(await c.part('plans',()=>/Current/.test(c.text('[data-client-section="plans"]'))),/Training.*Edit plan.*Cardio.*History/);
  assert.match(await c.part('checkins'),/No check-ins yet/);assert.match(await c.part('measurements'),/81\.5 kg/);assert.match(await c.part('photos'),/No progress photos/);assert.match(await c.part('invoices'),/TWP-77.*500 AED/);
  assert.equal(c.calls('chat_history'),inbox+1,'only the part with the messages asks for them');assert.match(await c.part('messages',()=>/Hi coach/.test(c.text('[data-client-section="messages"]'))),/Hello!/);assert.equal(c.calls('chat_mark_read'),0,'reading here does not mark as read');
  // Private notes: shown to the coach, saved to the private record only.
  await c.part('notes');const f=c.$('[data-form="client-notes"]'),box=f.querySelector('textarea');assert.equal(box.value,NOTE);c.type(box,NOTE+' and more');c.w.confirm=()=>false;c.w.location.hash='#/clients';await tick(60);assert.equal(c.w.location.hash,'#/client?id='+E,'typed notes are not lost');c.w.confirm=()=>true;
  c.send(f);await until(()=>/Private notes saved/.test(c.text('#toast')),'saved');assert.equal((await record(db,'client_private',E)).data.coach_notes,NOTE+' and more');assert(!('coach_notes' in (await record(db,'clients',E)).data));
  // A problem added from this page stays on this page.
  await c.w.PandaPortal.render();assert.equal(c.all('[data-client-part][open]').length,6,'open parts stay open');
  // Another client starts closed; an unknown one says so.
  await c.go('#/client?id='+P,()=>c.$(`[data-client-page="${P}"]`),'another client');assert.equal(c.all('[data-client-part][open]').length,0);assert.doesNotMatch(c.text('#main'),/ZQ-PRIVATE/);
  c.fail(/client_scores/);await c.part('scores',()=>/could not be loaded/.test(c.text('[data-client-section="scores"]')));c.fail(null);c.$('[data-client-retry]').click();await until(()=>c.$('.score-chart'),'tried again');
  await c.go('#/client?id=nobody',()=>/Choose a client/.test(c.text('#main')));
  pass('Client page: six parts, each drawn and asked for only when opened (scores of 7 and 30 days, recovery email, intake, health, plans with history, messages without marking them read, invoices, private notes); typed notes are not lost, and a part that fails says so and can be tried again');

  // The list: everyone, one line each, worst first; search and filters. Nothing in it saves anything.
  await c.go('#/clients',()=>c.$('[data-client-list]'));assert.deepEqual(order(),[E,P,S,extra.x,extra.y,extra.z]);assert.equal(c.all('[data-client-list] :is(select,form,input:not([type=search]))').length,0);
  for(const [id,why] of [[E,'No log for 4 days'],[extra.x,'On track: 95% this week'],[extra.y,'First 7 days'],[extra.z,'Paused']]){const r=card(id);assert.equal(r.querySelector('.client-why').textContent,why);assert(r.querySelector('strong').textContent&&r.querySelector('small').textContent.endsWith('no end date'));assert.deepEqual([...r.querySelectorAll('.btn')].map(x=>x.textContent),['Open']);}
  const filter=key=>c.$(`[data-overview-filter="${key}"]`);assert.deepEqual(c.all('[data-overview-filter]').map(x=>x.textContent),['All (6)','Needs you (3)','On track (1)','New (1)','Paused (1)']);
  filter('needs').click();assert.deepEqual(order(),[E,P,S]);assert.equal(filter('needs').getAttribute('aria-pressed'),'true');filter('').click();
  c.type(c.$('[data-overview-search]'),'client x');assert.deepEqual(order(),[extra.x]);c.type(c.$('[data-overview-search]'),'nobody');assert.match(c.text('[data-overview-list]'),/No clients match/);c.type(c.$('[data-overview-search]'),'');assert.equal(order().length,6);
  await c.go('#/coach',()=>c.$('.need-list'));await c.go('#/clients?show=on_track',()=>c.$('[data-client-list]'));assert.deepEqual(order(),[extra.x]);await c.w.PandaPortal.render();assert.deepEqual(order(),[extra.x]);await c.go('#/coach',()=>c.$('.need-list'));await c.go('#/clients',()=>order().length===6);
  pass('Clients: one line for everyone with the colour, the name, one short reason, the package, the end date and "Open"; no field in the list saves anything; search and filters work, and the Overview\'s lines open the list already filtered');

  // The plans of one client: nothing is saved before Save, what the package leaves out cannot be chosen.
  {await clientPage(c.w,S);const before=(await record(db,'clients',S)).data,plansForm=async()=>{c.$('#main [data-action="client-plans"]').click();await until(()=>c.$('#modal [data-form="client-plans"]'),'the plans');return c.$('#modal form');};
   let f=await plansForm();assert.deepEqual([...f.querySelectorAll('select')].map(x=>[x.name,x.disabled]),[['program_id',false],['cardio_id',false],['nutrition_id',true],['supplement_template_id',true]]);
   const other=[...f.querySelector('[name="program_id"]').options].find(o=>o.value&&!o.disabled&&!o.selected).value,cardio=[...f.querySelector('[name="cardio_id"]').options].find(o=>o.value&&!o.disabled).value;
   f.querySelector('[name="program_id"]').value=other;f.querySelector('[name="program_id"]').dispatchEvent(new c.w.Event('change',{bubbles:true}));await tick(80);assert.equal((await record(db,'clients',S)).data.program_id,before.program_id,'choosing saves nothing');
   f.querySelector('[name="cardio_id"]').value=cardio;c.send(f);await until(()=>!c.$('#modal').open,'saved');let now=(await record(db,'clients',S)).data;assert.deepEqual([now.program_id,now.cardio_id,now.nutrition_id],[other,cardio,before.nutrition_id]);
   await clientPage(c.w,E);f=await plansForm();const pills=f.querySelector('[name="supplement_template_id"]');assert(!pills.disabled);pills.value=[...pills.options].find(o=>o.value&&o.value!=='__clear__'&&!o.disabled).value;const chosen=pills.value;c.send(f);await until(()=>!c.$('#modal').open,'template saved');now=(await record(db,'clients',E)).data;assert.equal(now.supplement_template_id,chosen);assert((await record(db,'supplements',E)).data.items.length);
   f=await plansForm();f.querySelector('[name="supplement_template_id"]').value='__clear__';c.send(f);await until(()=>!c.$('#modal').open,'cleared');now=(await record(db,'clients',E)).data;assert.deepEqual([now.supplement_template_id,(await record(db,'supplements',E)).data.items],[undefined,[]]);
   pass('"Change plans" on the client\'s page replaces the dropdowns of the list: training, cardio, nutrition and supplements in one dialog, saved together with Save, and only what the package includes');}

  // The WhatsApp number.
  await clientPage(c.w,P);c.$('#main [data-action="client-edit"]').click();await until(()=>c.$('#modal [name="phone"]'),'the number');
  const m=c.$('#modal form');m.querySelector('[name="phone"]').value='050 123';c.send(m);await until(()=>/country code/.test(m.querySelector('.form-error').textContent),'refused');m.querySelector('[name="phone"]').value='00971 50-765 4321';c.send(m);await until(()=>!c.$('#modal').open,'saved');assert.equal((await record(db,'clients',P)).data.phone,'+971507654321');
  // The preview loads that client's activity, and a backup everybody's.
  await until(()=>!c.w.PandaCloud.busy);await tick(400);await clientPage(c.w,E);c.$('#main [data-action="view-client"]').click();await until(()=>c.w.PandaServices.preferences().role==='client','preview');assert.deepEqual(c.w.PandaServices.get().activity.map(a=>a.id),[ACT]);assert.equal(await n(db,"panda_records where kind='activity' and owner_id=$1",[E]),1,'opening the preview deletes nothing');await c.w.PandaCloud.refresh();assert.equal(c.w.PandaServices.get().activity.length,1,'kept over a refresh');
  c.$('[data-auth-action="coach"]').click();await until(()=>c.w.PandaServices.preferences().role==='coach','back');await c.w.PandaCloud.refresh();assert.equal(c.w.PandaServices.get().activity.length,0);
  const before=(await db.query("select id,data from panda_records where kind='activity' order by id")).rows;await c.w.PandaCloud.openActivity('all');const file=c.w.PandaServices.get();assert.equal(file.activity.length,before.length);await c.w.PandaCloud.refresh();await c.w.PandaServices.restore(file);assert.deepEqual((await db.query("select id,data from panda_records where kind='activity' order by id")).rows,before,'a restore changes no daily record');
  pass('A WhatsApp number needs its country code; the coach\'s browser loads daily activity only for the client being previewed, and all of it for a backup or a restore');

  // The client: their profile, and no trace of the coach's side.
  await set(db,'clients',E,{access_expires_on:shift(now,10)});await db.query('update panda_accounts set access_expires_on=$2 where user_id=$1',[E,shift(now,10)]);
  await set(db,'clients',E,{status:'onboarding'});await save(db,E,[{kind:'client_intake',id:E,data:filled(E,'submitted'),revision:0}]);await set(db,'clients',E,{status:'active'});
  const e1=await open(E,'client.e');await e1.go('#/profile',()=>e1.$('[data-profile-package]'),'profile');const p=e1.text('#main');
  assert.match(e1.text('[data-profile-package]'),/Package.*Access ends on.*Days left ?10.*Includes.*Training plans.*Weekly check-in/);assert.match(p,/Submitted on \d+ [A-Z][a-z]+ \d{4}/);assert(e1.$('[data-profile-intake] .intake-summaries'));assert.match(p,/\+971501234567/);
  assert.doesNotMatch(JSON.stringify(e1.w.PandaServices.get())+p,/ZQ-PRIVATE/);for(const x of ['panda_overview','client_scores','client_plans','recovery_email'])assert.equal(e1.calls(x),0,x);
  await assert.rejects(()=>e1.w.PandaCloud.overviewRPC('overview'),/Coach access/);e1.w.location.hash='#/client?id='+E;await until(()=>e1.w.location.hash==='#/dashboard','sent Home');assert(!e1.$('[data-client-page]'));
  const s1=await open(S,'client.s');await s1.go('#/profile',()=>s1.$('[data-profile-package]'));assert.match(s1.text('[data-profile-package]'),/No end date/);assert.doesNotMatch(s1.text('[data-profile-package]'),/Weekly check-in|Supplement|Days left/,'only what the package includes');
  pass('My profile shows the client their package and what it includes, the end date, the days left and their intake with its date; the coach\'s page, scores and notes never reach their browser');

  // Arabic, and the DRAFT list.
  c.w.PandaExperience.set('language','ar');await c.go('#/coach',()=>/بلا تسجيل/.test(c.text('[data-overview]')),'Arabic');
  const left_=q=>{const x=c.$(q).cloneNode(true);x.querySelectorAll('[data-no-translate],bdi,svg,[data-whatsapp]').forEach(y=>y.remove());return x.textContent.replace(/%|\d/g,'');};
  assert.doesNotMatch(left_('[data-overview]'),/[A-Za-z]{2,}/,'English left');
  const guide=fs.readFileSync(path.join(root,'docs/DEPLOY.md'),'utf8');for(const M of ['PandaOverview','PandaClientPage'])for(const [en,ar] of Object.entries(c.w[M].AR))assert(guide.includes(`"${en}" → \`${ar}\``),'Not on the DRAFT list in DEPLOY.md: '+en);
  pass('The overview and the client page are in Arabic (DRAFT, every string listed in DEPLOY.md)');

  // Trouble: no colours are shown for an answer that never came; without 045 the earlier list.
  const bare=await open(COACH,'coach',/panda_overview$/);await until(()=>bare.$('.need-list .page-status'),'what the portal knows by itself');assert(!bare.$('.overview-wait'));
  bare.w.PandaServices;const down=await open(COACH,'coach',/nothing/);await until(()=>down.$('[data-client-row]'));down.fail(/panda_overview/);await down.w.PandaOverview.load(0);await until(()=>/Could not be refreshed/.test(down.text('[data-overview]')),'said so');assert(down.$('[data-client-row]'));
  for(const x of windows)assert.deepEqual(x.errors||[],[]);
  pass('Without migration 045 the Overview shows what the portal knows by itself; when the answer cannot be refreshed the page says so');
 }finally{await tick(250);for(const x of windows)x.close?.();await db.close();}
}
module.exports={sql,ui,helpers:{days,old,set}};
