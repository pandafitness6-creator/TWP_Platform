// Today card on Home (migration 043, 25-today.js): what counts on a day, the score, taps that arrive twice or too late, Busy Day, the streak,
// who may read and change a day, and the card itself on a weak connection. Called from verify.cjs.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {helpers:{as,one,install,coachAccount,profile,plans,save,change,record}}=require('./client-intake.cjs');
const {browser:{portal,until,tick,clientPage}}=require('./access-expiry.cjs');
const {backend}=require('./intake-restore.cjs');
const M43='202612290043_today_screen.sql';
const COACH='00000000-0000-4000-9000-000000000001',S='00000000-0000-4000-9000-0000000000b1',P='00000000-0000-4000-9000-0000000000b2',E='00000000-0000-4000-9000-0000000000b3',X='00000000-0000-4000-9000-0000000000b4';
const uuid=()=>crypto.randomUUID(),n=async(db,q,a)=>(await one(db,'select count(*)::int n from '+q,a)).n;
const DAYS=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
const today=(db,uid,who=null)=>as(db,uid,async()=>(await one(db,'select panda_today($1) r',[who])).r);
const send=(db,uid,taps)=>as(db,uid,async()=>(await one(db,'select panda_today_save($1) r',[JSON.stringify(taps)])).r);
const refused=(promise,code)=>assert.rejects(promise,e=>{assert.equal(e.code,code,e.message);return true;});
const set=(db,kind,id,data)=>db.query('update panda_records set data=data||$3::jsonb,revision=revision+1 where kind=$1 and id=$2',[kind,id,JSON.stringify(data)]);
const shift=(day,by)=>new Date(Date.parse(day)+by*864e5).toISOString().slice(0,10);
const PILLS=[{id:'d3',name:'Vitamin D3',dose:'2000 IU',timing:'With breakfast',status:'active'},{id:'pre',name:'Caffeine',dose:'200 mg',timing:'45 min before training',status:'active'},{id:'whey',name:'Whey',dose:'30 g',timing:'Anytime',slot:'post_workout',status:'active'},{id:'mag',name:'Magnesium',dose:'300 mg',timing:'Before bed',status:'active'},{id:'el',name:'Electrolytes',dose:'1 sachet',timing:'Only on hot days',status:'active'},{id:'old',name:'Creatine',dose:'5 g',timing:'Morning',status:'paused'}];

// Three clients, one per package, who train every day; the plans are the published ones.
async function setup(db,{everyDay=true}={}){
 await coachAccount(db);
 const make=async(id,name,pkg)=>{await db.query('insert into auth.users(id) values($1)',[id]);await db.query('select panda_register_client($1,$2,$3)',[id,'client.'+name,JSON.stringify(profile(id,await plans(db,pkg),{name:'Client '+name.toUpperCase(),status:'active',nutrition_id:'nutrition_balanced'}))]);await db.query('update panda_accounts set must_change_password=false where user_id=$1',[id]);};
 await make(S,'s','essential');await make(P,'p','nutrition_only');await make(E,'e','coaching');
 if(everyDay)for(const uid of [S,P,E]){const c=(await record(db,'clients',uid)).data;const p=(await record(db,'programs',c.program_id)).data;await set(db,'programs',c.program_id,{sessions:DAYS.map((d,i)=>({...p.sessions[0],id:'day_'+i,day:d}))});}
 for(const uid of [P,E])await db.query("insert into panda_records(kind,id,owner_id,data) values('supplements',$1,$2,$3) on conflict (kind,id) do update set data=excluded.data",[uid,uid,JSON.stringify({id:uid,items:PILLS})]);
 await longAgo(db);
}
// As if the clients had their plans from the start: a day before a plan was assigned asks for none (migration 056).
const longAgo=async db=>{if((await one(db,"select to_regclass('panda_private.plan_assignments') t")).t)await db.exec('delete from panda_private.plan_assignments where until_at is not null;update panda_private.plan_assignments set from_at=null');};
// Every tap that a day asks for.
const everything=(s,o={})=>[...(s.plan.supplements||[]).map(x=>({item:'supplement',key:x.k,value:true})),...(s.plan.meals||[]).map((k,i)=>({item:'meal',key:k,value:i%2?'swapped':'followed'})),...['steps','water'].filter(k=>s.plan[k]).map(k=>({item:k,value:s.plan[k]})),...(s.plan.workout?[{item:'workout',value:true}]:[])].map(x=>({id:uuid(),day:s.day,...x,...o}));

async function sql({PGlite,bootstrap,migrations},pass){
 const text=migrations.find(([f])=>f===M43)?.[1];assert(text,'Migration 043 is missing');
 {const bare=await install(PGlite,bootstrap,migrations.filter(([f])=>f<'202610'));await assert.rejects(()=>bare.exec(text),/review migration 043/);await bare.exec('rollback');assert.equal((await one(bare,"select to_regclass('public.panda_days') t")).t,null);await bare.close();}
 // Over a running portal with data: nothing that exists changes.
 const db=await install(PGlite,bootstrap,migrations.filter(([f])=>f<M43));await setup(db);
 await db.query("insert into panda_records(kind,id,owner_id,data) values('activity','act_old',$1,$2)",[E,JSON.stringify({id:'act_old',client_id:E,date:'2026-02-01',water:2,steps:5000,cardio:null,sleep:7,habits:{meals:true},notes:'kept'})]);
 const all=async()=>JSON.stringify((await db.query('select * from panda_records order by kind,id')).rows)+JSON.stringify((await db.query('select * from panda_accounts order by user_id')).rows),was=await all();
 const defs=async()=>(await one(db,"select string_agg(pg_get_functiondef(p.oid),'' order by p.oid) d from pg_proc p where p.proname ~ '^(day_|panda_today|client_today)'")).d;
 await db.exec(text);const d1=await defs();await db.exec(text);assert.equal(await defs(),d1);assert.equal(await all(),was);
 assert.equal(await n(db,"pg_trigger where tgname like 'panda_day_activity%'"),2);
 for(const t of ['public.panda_days','panda_private.day_taps']){
  assert((await one(db,'select relrowsecurity r from pg_class where oid=$1::regclass',[t])).r,t);
  for(const role of ['anon','authenticated'])for(const p of ['insert','update','delete','truncate'])assert(!(await one(db,'select has_table_privilege($1,$2,$3) p',[role,t,p])).p,role+' '+p+' '+t);
 }
 for(const [role,t] of [['anon','public.panda_days'],['anon','panda_private.day_taps'],['authenticated','panda_private.day_taps'],['service_role','panda_private.day_taps']])assert(!(await one(db,'select has_table_privilege($1,$2,$3) p',[role,t,'select'])).p);
 const open=(await db.query("select p.proname f from pg_proc p where p.proname ~ '^(day_|panda_today|client_today)' and (has_function_privilege('anon',p.oid,'execute') or (p.pronamespace='panda_private'::regnamespace and has_function_privilege('authenticated',p.oid,'execute')))")).rows;assert.deepEqual(open,[]);
 pass('Migration 043 stops when 010 or 022 is missing, installs over a running portal without changing a row, re-runs without changes; both new tables have RLS and no API role can write to them');

 // What counts, per package; every package reaches exactly 100.
 const want={[S]:['steps','workout'],[P]:['meals','steps','supplements','water','workout'],[E]:['meals','steps','supplements','water','workout']};
 for(const uid of [S,P,E]){
  let a=await today(db,uid);assert.deepEqual(Object.keys(a.today.plan).filter(k=>['workout','steps','water','meals','supplements'].includes(k)).sort(),want[uid]);
  assert.equal(a.today.score,0);assert.equal(a.today.logged,false);assert.equal(await n(db,'panda_days where client_id=$1',[uid]),0,'looking saves nothing');
  a=await send(db,uid,everything(a.today));assert.deepEqual(a.refused,[]);assert.equal(a.today.score,100);assert.equal(a.streak,1);
  assert.equal((await one(db,'select score from panda_days where client_id=$1',[uid])).score,100,'the database keeps the score');
 }
 pass('Only what the package and the assigned plans include counts: Starter steps and workout, Pro and Elite also meals, water and supplements, and each reaches 100%');

 // Slots, training days, menus: fixed dates (2026-12-28 is a Monday).
 const plan=async(uid,day,variant=null)=>(await one(db,'select panda_private.day_plan($1,$2,$3) p',[uid,day,variant])).p;
 let p=await plan(E,'2026-12-28');assert.deepEqual(p.supplements,[{k:'d3',slot:'morning'},{k:'pre',slot:'pre_workout'},{k:'whey',slot:'post_workout'},{k:'mag',slot:'evening'}],'"only on" and paused ones are not asked for');
 assert.equal(p.variant,'training-day');assert.deepEqual(p.variants,['training-day','rest-day','higher-carb-day']);
 const prog=(await record(db,'clients',E)).data.program_id,sessions=(await record(db,'programs',prog)).data.sessions;
 await set(db,'programs',prog,{sessions:sessions.slice(0,1)});
 p=await plan(E,'2026-12-29');assert.equal(p.workout,undefined);assert.equal(p.variant,'rest-day');assert.deepEqual(p.supplements.map(x=>x.k),['d3','mag'],'no pre- or post-workout on a rest day');
 assert.equal((await plan(E,'2026-12-29','higher-carb-day')).variant,'higher-carb-day');assert.equal((await plan(E,'2026-12-29','gone')).variant,'rest-day');
 await set(db,'programs',prog,{sessions:[{...sessions[0],day:'Any day'}]});p=await plan(E,'2026-12-29');assert.equal(p.workout,undefined);assert.equal(p.supplements.length,4,'no known training days: all of them');
 await set(db,'programs',prog,{sessions});
 for(const [x,slot] of [[{name:'Omega 3',timing:'After dinner'},'evening'],[{name:'Pre workout mix',timing:''},'pre_workout'],[{name:'Whey',timing:'After your workout'},'post_workout'],[{name:'Iron',timing:'If needed'},'as_needed'],[{name:'Zinc',timing:'Before bed',slot:'morning'},'morning'],[{name:'Creatine',timing:''},'morning']])assert.equal((await one(db,'select panda_private.day_slot($1) s',[JSON.stringify(x)])).s,slot,JSON.stringify(x));
 pass('Supplements are sorted into morning, pre-workout, post-workout and evening by the coach’s choice or the timing text; optional and paused ones never count, and workout ones and the menu follow training and rest days');

 // Meals: swapped counts fully, no answer is not "missed".
 await db.exec('delete from panda_days;delete from panda_private.day_taps');await db.exec("delete from panda_records where kind='activity' and id<>'act_old'");
 const T=(await today(db,E)).today,day=T.day,yesterday=shift(day,-1),tap=(item,value,key,o={})=>({id:uuid(),day,item,key,value,...o});
 let a=await send(db,E,[tap('meal','followed','breakfast'),tap('meal','swapped','lunch'),tap('meal','missed','snack')]);
 assert.deepEqual(a.today.meals,{breakfast:'followed',lunch:'swapped',snack:'missed'});assert(!('dinner' in a.today.meals));assert.equal(a.today.score,10,'2 of 4 meals, one area of five');
 a=await send(db,E,[tap('meal',null,'snack')]);assert(!('snack' in a.today.meals));assert.equal(a.today.score,10);

 // A tap that arrives twice counts once; more in one request, in order.
 const t1=tap('steps_add',1000);a=await send(db,E,[t1]);a=await send(db,E,[t1]);a=await send(db,E,[t1,tap('steps_add',1000)]);assert.equal(a.today.steps,2000);
 a=await send(db,E,[tap('water_add',.5),tap('water_add',.5),tap('water',2.25),tap('water_add',.5)]);assert.equal(a.today.water,2.75);
 assert.equal(await n(db,"panda_records where kind='activity' and owner_id=$1 and data->>'date'=$2",[E,day]),1,'one record a day, for both numbers');
 const act=a.activity[0];assert.equal(act.data.steps,2000);assert.equal(act.data.water,2.75);assert.equal(act.revision,(await record(db,'activity',act.id)).revision);
 a=await send(db,E,[tap('steps_add',-5000)]);assert.equal(a.today.steps,0);a=await send(db,E,[tap('steps',100000),tap('steps_add',1000)]);assert.equal(a.today.steps,100000);
 // The old pages change the same record, and the score follows at once.
 a=await send(db,E,[tap('steps',0)]);const before=a.today.score,row=await record(db,'activity',act.id);
 await save(db,E,[{kind:'activity',id:act.id,revision:row.revision,data:{...row.data,steps:8000,sleep:8,habits:{routine:true}}}]);
 a=await today(db,E);assert.equal(a.today.steps,8000);assert.equal(a.today.score,before+20);assert.equal((await one(db,'select score s from panda_days where client_id=$1 and day=$2',[E,day])).s,before+20);
 a=await send(db,E,[tap('water_add',.25)]);const kept=(await record(db,'activity',act.id)).data;assert.deepEqual([kept.sleep,kept.habits,kept.steps,kept.water],[8,{routine:true},8000,3],'the card changes only its own number');
 pass('A tap sent again counts once; steps and water live in the one activity record, whichever page changes them, and the saved score follows both ways');

 // Refusals: one bad tap stops no other.
 const bad=[tap('steps',1,null,{day:shift(day,-2)}),tap('steps',1,null,{day:shift(day,1)}),tap('supplement',true,'gone'),tap('meal','followed','gone'),tap('meal','eaten','lunch'),tap('steps','many'),tap('sleep',8),tap('variant','gone'),tap('supplement',1,'d3')];
 a=await send(db,E,[...bad,tap('supplement',true,'d3')]);assert.deepEqual(a.refused.map(x=>x.reason),['closed','closed','plan','plan','value','value','value','plan','value']);assert.equal(a.today.supplements.d3,true);
 for(const x of [null,{},[],Array(201).fill(tap('busy',true)),[{day,item:'busy',value:true}]])await refused(send(db,E,x),'22023');
 a=await send(db,S,[tap('water_add',.5),tap('meal','followed','lunch')]);assert.deepEqual(a.refused.map(x=>x.reason),['plan','plan'],'not in the package');
 a=await send(db,E,[tap('workout',true,null,{day:yesterday}),tap('steps',4000,null,{day:yesterday})]);assert.equal(a.yesterday.workout,true);assert.equal(a.yesterday.steps,4000);assert.equal(a.activity[0].data.date,yesterday);
 pass('A client changes today and yesterday, nothing older and nothing ahead; unknown plan items and wrong values are refused one by one without losing the other taps');

 // Their own time zone: these two never share a date.
 const zone=(uid,z)=>db.query('update panda_accounts set timezone=$2 where user_id=$1',[uid,z]);
 await zone(S,'Pacific/Kiritimati');await zone(P,'Pacific/Pago_Pago');const east=(await today(db,S)).today.day,west=(await today(db,P)).today.day;assert(east>west);
 a=await send(db,P,[{...tap('steps_add',1000),day:west}]);assert.equal(a.refused.length,0);a=await send(db,P,[{...tap('steps_add',1000),day:east}]);assert.equal(a.refused[0].reason,'closed');
 await zone(S,null);await zone(P,null);
 pass('"Today" is the date in the client’s own time zone');

 // Busy Day.
 await db.exec('delete from panda_days;delete from panda_private.day_taps');await db.exec("delete from panda_records where kind='activity' and id<>'act_old'");
 a=await today(db,E);assert.deepEqual(a.today.plan.busy,{workout:false,steps:4000,water:1.5,meals:2});assert.equal(a.today.busy_left,2);
 a=await send(db,E,[tap('busy',true),tap('steps',4000),tap('water',1.5),tap('meal','followed','lunch'),tap('meal','swapped','dinner'),tap('supplement',true,'d3'),tap('supplement',true,'mag')]);
 assert.equal(a.today.score,100,'smaller targets, workout optional and its supplements with it');assert.equal(a.streak,1);
 a=await send(db,E,[tap('busy',false)]);assert(a.today.score<80);assert.equal(a.streak,0,'and back');
 const target={busy_day:{steps:6000,water:2,meals:1,workout:true}},own=await record(db,'clients',E),edit=uid=>save(db,uid,[{kind:'clients',id:E,revision:own.revision,data:{...own.data,...target}}]);
 await assert.rejects(()=>edit(E),'only the coach sets the targets');assert(!('busy_day' in (await record(db,'clients',E)).data));await edit(COACH);a=await today(db,E);assert.deepEqual(a.today.plan.busy,{workout:true,steps:6000,water:2,meals:1});
 a=await send(db,E,[tap('busy',true)]);assert(a.today.score<100);a=await send(db,E,[tap('busy',false)]);await db.query("update panda_records set data=data-'busy_day' where kind='clients' and id=$1",[E]);
 const monday=(await one(db,"select date_trunc('week',$1::date)::date::text m",[day])).m,others=DAYS.map((_,i)=>shift(monday,i)).filter(x=>x!==day&&x!==yesterday);
 await db.query('insert into panda_days(client_id,day,busy) values($1,$2,true),($1,$3,true)',[E,shift(monday,-7),others[0]]);assert.equal((await today(db,E)).today.busy_left,1,'last week does not count');
 await db.query('insert into panda_days(client_id,day,busy) values($1,$2,true)',[E,others[1]]);a=await send(db,E,[tap('busy',true),tap('steps',10)]);assert.deepEqual(a.refused.map(x=>x.reason),['busy_limit']);assert.equal(a.today.busy,false);assert.equal(a.today.steps,10);
 pass('Busy Day asks for about half and no workout, or what the coach set for this client; it can be undone, and a third one from Monday to Sunday is refused');

 // The streak, and a plan that changes later.
 await db.exec('delete from panda_days');await db.exec("delete from panda_records where kind='activity' and id<>'act_old'");
 const past=(by,score,plan={steps:1})=>db.query('insert into panda_days(client_id,day,score,plan) values($1,$2,$3,$4) on conflict (client_id,day) do update set score=excluded.score,plan=excluded.plan',[E,shift(day,-by),score,plan]);
 await past(1,80);await past(2,95);await past(3,null,{});await past(4,100);await past(5,79);await past(6,100);
 assert.equal((await today(db,E)).streak,3,'today is still open, a day without anything planned is skipped, 79 ends it');
 a=await send(db,E,everything((await today(db,E)).today));assert.equal(a.streak,4);
 await db.query('delete from panda_days where day=$1',[shift(day,-1)]);assert.equal((await today(db,E)).streak,1,'a planned day nobody logged ends it');
 await send(db,E,everything((await today(db,E)).yesterday));const old=(await today(db,E)).yesterday;assert.equal(old.score,100);
 await set(db,'clients',E,{steps_target:20000});a=await today(db,E);assert.equal(a.yesterday.score,100);assert.equal(a.yesterday.plan.steps,old.plan.steps);assert.equal(a.today.plan.steps,20000);assert(a.today.score<100);
 await set(db,'clients',E,{steps_target:8000});
 pass('The streak counts days with 80% or more in a row; today never breaks it, days without a plan are skipped, and a plan that changes does not change a day that is over');

 // Who may read and write.
 const events=await n(db,'panda_events');await send(db,E,[tap('supplement',true,'mag')]);
 for(const uid of [S,P]){assert.equal((await as(db,uid,()=>db.query('select 1 from panda_days where client_id=$1',[E]))).rows.length,0);await refused(today(db,uid,E),'42501');}
 assert((await as(db,E,()=>db.query('select 1 from panda_days'))).rows.length>0);assert((await as(db,COACH,()=>db.query('select 1 from panda_days where client_id=$1',[E]))).rows.length>0);
 assert.equal((await today(db,COACH,E)).client_id,E);await refused(today(db,COACH),'42501');await refused(send(db,COACH,[tap('steps',1)]),'42501');
 await db.query('update panda_accounts set active=false where user_id=$1',[P]);await refused(today(db,P),'42501');await refused(send(db,P,[tap('steps',1)]),'42501');await db.query('update panda_accounts set active=true where user_id=$1',[P]);
 for(const q of ['insert into panda_days(client_id,day) values($1,current_date)','update panda_days set score=100 where client_id=$1','delete from panda_days where client_id=$1'])await refused(as(db,E,()=>db.query(q,[E])),'42501');
 assert.equal(await n(db,'panda_events'),events,'taps are not in the activity feed');
 pass('A client reads and logs only their own day, the coach reads but never logs, an ended or switched-off account gets nothing, and nobody writes to the table directly');

 // "Delete client and all data".
 assert(await n(db,'panda_days where client_id=$1',[E])>0&&await n(db,'panda_private.day_taps where client_id=$1',[E])>0);
 const other=await n(db,'panda_days where client_id<>$1',[E]);
 await as(db,COACH,()=>db.query('select panda_delete_client($1,$2)',[E,'Client E']));
 for(const t of ['panda_days','panda_private.day_taps'])assert.equal(await n(db,t+' where client_id=$1',[E]),0,t);assert.equal(await n(db,'panda_days where client_id<>$1',[E]),other);
 await db.close();
 pass('Deleting a client removes their days and saved tap ids, and no one else’s');
}

// The page: signed in against the real database, with a connection that can fail in every way.
async function ui({PGlite,bootstrap,migrations,root},html,pass){
 const db=await install(PGlite,bootstrap,migrations);await setup(db);const saves=[],windows=[];
 async function open(uid,login,{box,hold,mode='ok'}={}){
  const t=portal(html),route=backend(db,saves,uid),net={mode,asked:[],sent:[],hold};await tick(150);
  if(box)t.w.localStorage.setItem('panda:today:v1:'+uid,box);
  t.w.fetch=async(url,o={})=>{const u=new URL(url),body=o.body?JSON.parse(o.body):undefined;net.asked.push(u.pathname);const save=u.pathname.endsWith('/panda_today_save');
   if(save)net.sent.push(body.p_taps);
   if(net.mode==='offline')throw new TypeError('Failed to fetch');
   if(u.pathname.endsWith('/panda_today')&&net.hold)await net.hold;
   if(save&&net.mode==='busy')return {ok:false,status:503,text:async()=>'{}'};
   if(save&&net.mode==='bad')return {ok:false,status:400,text:async()=>'{"code":"22023","message":"Invalid taps"}'};
   const [status,data]=await route(u.pathname+u.search,body);
   if(save&&net.mode==='lost')throw new TypeError('Failed to fetch');   // saved, but the answer never arrives
   return {ok:status<300,status,text:async()=>data===undefined?'':JSON.stringify(data)};};
  await until(()=>t.w.document.querySelector('[data-auth-form="login"]'),'login form');
  const f=t.w.document.querySelector('[data-auth-form="login"]');f.querySelector('[name="username"]').value=login;f.querySelector('[name="password"]').value='correct-password';f.dispatchEvent(new t.w.Event('submit',{bubbles:true,cancelable:true}));
  await until(()=>t.w.PandaServices.online,'signed in');
  Object.assign(t,{net,$:q=>t.w.document.querySelector(q),all:q=>[...t.w.document.querySelectorAll(q)],
   part:k=>t.$('#main [data-today-root] [data-part="'+k+'"]'),score:()=>t.$('.today-ring strong')?.textContent,
   press:(a,key='',value)=>{const b=t.all('#main [data-today="'+a+'"]').find(x=>x.dataset.key===key&&(value===undefined||x.dataset.value===String(value)));assert(b&&!b.disabled,'no button '+a+' '+key);b.click();},
   type:(k,v)=>{const g=t.$('[data-today-form="'+k+'"]');g.elements.namedItem('amount').value=v;g.dispatchEvent(new t.w.Event('submit',{bubbles:true,cancelable:true}));},
   go:async(h,ok)=>{t.w.location.hash=h;await until(ok,h);await tick(40);},saved:()=>until(()=>!t.w.PandaToday.waiting,'saved'),online:()=>{net.mode='ok';t.w.dispatchEvent(new t.w.Event('online'));}});
  windows.push(t);return t;
 }
 const kept=async uid=>(await today(db,uid)).today;
 try{
  // Home does not wait for the card: one small request, sent beside the data.
  let release;const hold=new Promise(r=>release=r),e1=await open(E,'client.e',{hold});
  await until(()=>e1.$('#main h1')&&e1.$('[data-today-root]'),'Home');assert.match(e1.$('[data-today-root]').textContent,/Loading your day/);assert.match(e1.$('#main .page-main').textContent,/Start workout/,'the button does not wait for the card');
  release();e1.net.hold=null;await until(()=>e1.score()==='0%','the card');assert.equal(e1.net.asked.filter(x=>x.endsWith('/panda_today')).length,1);
  const guest=await open(S,'client.s');await until(()=>guest.score()==='0%','Starter');for(const [k,on] of [['supplements',false],['meals',false],['water',false],['steps',true],['workout',true]])assert.equal(!guest.part(k).hidden,on,k);
  guest.press('type','steps');guest.type('steps','8000');guest.press('workout');assert.equal(guest.score(),'100%');await guest.saved();assert.equal((await kept(S)).score,100);
  pass('Home shows at once while the card loads with one extra request; Starter sees only steps and workout and reaches 100%');

  // A whole day, a few taps. Each shows before anything is sent.
  const sent=e1.net.sent.length;assert.deepEqual(e1.all('.today-slot h4').map(x=>x.textContent),['Morning','Pre-workout','Post-workout','Evening']);assert.equal(e1.all('.today-meal small').filter(x=>/Not logged$/.test(x.textContent)).length,4);
  e1.press('pill','d3');assert.equal(e1.score(),'5%');e1.press('all');assert.equal(e1.score(),'20%');assert.equal(e1.net.sent.length,sent,'shown before it is sent');
  e1.press('meal','breakfast','followed');e1.press('meal','lunch','swapped');e1.press('meal','snack','missed');assert.equal(e1.score(),'30%');assert.match(e1.part('meals').textContent,/Breakfast[^]*Followed[^]*Swapped/);
  e1.press('add','steps');e1.press('add','steps');e1.press('add','water');assert.match(e1.part('steps').textContent,/2,000/);assert.equal(e1.$('.today-steps [role=progressbar]').getAttribute('aria-valuenow'),'2000');
  e1.press('workout');await e1.saved();let k=await kept(E);assert.equal(k.score+'%',e1.score());assert.deepEqual([k.steps,k.water,k.workout,Object.keys(k.supplements).length],[2000,.5,true,4]);assert.deepEqual(k.meals,{breakfast:'followed',lunch:'swapped',snack:'missed'});
  // Typing: a wrong number says so, the right one replaces.
  e1.press('type','water');e1.type('water','16');assert.match(e1.part('water').textContent,/from 0 to 15/);e1.type('water','2.4');await e1.saved();assert.equal((await kept(E)).water,2.4);
  // Undo, all the way back.
  for(let i=0;e1.$('[data-today="undo"]');i++){assert(i<30);e1.press('undo');}
  assert.equal(e1.score(),'0%');await e1.saved();k=await kept(E);assert.deepEqual([k.score,k.steps,k.water,k.workout,k.supplements,k.meals],[0,0,0,false,{},{}]);
  // Yesterday.
  e1.press('view','yesterday');e1.press('workout');await e1.saved();let a=await today(db,E);assert.equal(a.yesterday.workout,true);assert.equal(a.today.workout,false);e1.press('undo');await e1.saved();assert.equal((await today(db,E)).yesterday.workout,false);e1.press('view','today');
  pass('One tap each for supplements, meals, steps, water and workout; the ring moves before anything is sent and the database agrees; everything can be undone, today and yesterday');

  // Weak connection: no answer, a server error, an answer that got lost.
  e1.net.mode='offline';e1.press('add','steps');e1.press('pill','mag');await until(()=>/No connection/.test(e1.part('foot').textContent),'told');assert.match(e1.part('steps').textContent,/1,000/);assert.equal((await kept(E)).steps,0);
  const box=e1.w.localStorage.getItem('panda:today:v1:'+E);assert.equal(JSON.parse(box).length,2);assert.doesNotMatch(box,/Magnesium|Vitamin/);
  e1.online();await e1.saved();assert.equal((await kept(E)).steps,1000);assert.equal(e1.w.localStorage.getItem('panda:today:v1:'+E),null);
  // The same queue, found again by a page that was closed before it knew.
  const again=await open(E,'client.e',{box});await until(()=>again.score()&&!again.w.PandaToday.waiting,'sent again');assert.equal((await kept(E)).steps,1000,'not counted twice');
  // Closed before the answer came, and saving still fails at the next visit: the taps are in both places, and are not shown twice.
  {const half=await open(E,'client.e',{box,mode:'busy'});await until(()=>/kept on this device/.test(half.$('[data-today-root]').textContent)||half.score(),'told');assert(!half.score(),'shown twice: '+half.part('steps')?.textContent);half.online();await until(()=>half.score(),'the card');assert.equal(half.$('.today-steps [role=progressbar]').getAttribute('aria-valuenow'),'1000');}
  for(const mode of ['busy','lost']){const was=(await kept(E)).steps;again.net.mode=mode;again.press('add','steps');await until(()=>/No connection/.test(again.part('foot').textContent),mode);assert.equal((await kept(E)).steps,was+(mode==='lost'?1000:0));again.online();await again.saved();assert.equal((await kept(E)).steps,was+1000,mode);assert.match(again.part('steps').textContent,new RegExp((was+1000).toLocaleString('en')));}
  // Never accepted: said once, taken off, and the card shows what is saved.
  again.net.mode='bad';again.press('add','steps');await until(()=>!again.w.PandaToday.waiting,'dropped');again.net.mode='ok';await until(()=>/3,000/.test(again.part('steps').textContent),'the saved number');
  // Signing out waits for the last tap; the next account finds nothing.
  again.press('add','steps');await again.w.PandaCloud.signOut();assert.equal((await kept(E)).steps,4000);assert.equal(again.w.localStorage.getItem('panda:today:v1:'+E),null);
  pass('Taps are kept through no connection, a server error, a lost answer, a reload and signing out, and each counts exactly once');

  // One number: the card, the water button and the Activity page.
  await e1.w.PandaCloud.refresh();e1.w.PandaPortal.render();await until(()=>/4,000/.test(e1.part('steps').textContent),'the newest');
  e1.press('add','water');const button=e1.w.document.createElement('button');button.dataset.action='activity-entry';e1.$('#main').append(button);button.click();await until(()=>e1.$('#modal [data-form="activity"]'),'activity');
  const f=e1.$('#modal [data-form="activity"]');assert.equal(f.elements.namedItem('steps').value,'4000');assert.equal(Number(f.elements.namedItem('water').value),.5,'the tap was saved first');assert(!f.elements.namedItem('habit_meals'),'meals are asked in one place');
  for(const [x,v] of [['steps','8000'],['water','3'],['cardio','0'],['sleep','8']])f.elements.namedItem(x).value=v;f.dispatchEvent(new e1.w.Event('submit',{bubbles:true,cancelable:true}));
  await until(()=>e1.$('.today-steps [role=progressbar]')?.getAttribute('aria-valuenow')==='8000','the card follows');assert.equal((await kept(E)).water,3);assert.equal(await n(db,"panda_records where kind='activity' and owner_id=$1 and data->>'date'=$2",[E,(await kept(E)).day]),1);
  e1.press('add','steps');await e1.saved();await e1.w.PandaServices.commit(s=>{s.activity.find(x=>x.steps===9000).notes='n';},'Saved activity reflection');assert.equal((await kept(E)).steps,9000,'the other pages have the new revision');
  // Busy Day.
  assert.match(e1.part('supplements').textContent,/1\/4/);e1.press('busy');assert.match(e1.part('steps').textContent,/4,000/);assert.match(e1.part('supplements').textContent,/1\/2/,'the counter shows what the score counts');assert.match(e1.part('meals').textContent,/0\/2/);assert.match(e1.part('workout').textContent,/Optional/);await e1.saved();assert.equal((await kept(E)).busy,true);assert.equal((await kept(E)).score+'%',e1.score());
  pass('Steps and water are the same number on the card and the Activity page, without a revision conflict; Busy Day changes the targets at once');

  // The page and the database work out the same score.
  const rnd=(m)=>Math.floor(Math.random()*m),cases=[];
  for(let i=0;i<400;i++){const pl={busy:{}},s={supplements:{},meals:{},workout:rnd(2)===1,busy:rnd(2)===1,steps:rnd(3)?rnd(20000):null,water:rnd(3)?rnd(60)/20:null};
   if(rnd(4)){pl.supplements=Array.from({length:1+rnd(6)},(_,j)=>({k:'s'+j,slot:['morning','pre_workout','post_workout','evening'][rnd(4)]}));for(const x of pl.supplements)if(rnd(2))s.supplements[x.k]=true;}
   if(rnd(4)){pl.meals=Array.from({length:1+rnd(6)},(_,j)=>'m'+j);pl.busy.meals=rnd(pl.meals.length+1);for(const x of pl.meals){const v=[null,'followed','swapped','missed'][rnd(4)];if(v)s.meals[x]=v;}}
   if(rnd(4)){pl.steps=1+rnd(15000);pl.busy.steps=rnd(pl.steps+1);}if(rnd(4)){pl.water=(1+rnd(40))/10;pl.busy.water=rnd(pl.water*10+1)/10;}if(rnd(3)){pl.workout=['x'];pl.busy.workout=rnd(2)===1;}cases.push({...s,plan:pl});}
  const theirs=(await db.query("select panda_private.day_score(x->'plan',(x->>'busy')::boolean,x->'supplements',x->'meals',(x->>'workout')::boolean,(x->>'steps')::numeric,(x->>'water')::numeric) s from jsonb_array_elements($1::jsonb) with ordinality e(x,o) order by o",[JSON.stringify(cases)])).rows;
  cases.forEach((c,i)=>assert.equal(e1.w.PandaToday.score(c),theirs[i].s,JSON.stringify(c)));
  pass('The page and the database work out the same score for 400 random days');

  // The coach: looks, cannot log; sets the Busy Day targets and the time of a supplement.
  const c=await open(COACH,'coach');await c.w.PandaServices.commit(s=>{s.preferences.role='client';s.preferences.client_id=E;},'x');c.w.PandaPortal.resetView(false);
  await c.go('#/dashboard',()=>c.score());assert.match(c.part('head').textContent,/Only the client can log it/);assert(c.all('#main [data-today]').every(x=>x.disabled||['view','open'].includes(x.dataset.today)));assert.equal(c.net.sent.length,0);
  await c.w.PandaServices.commit(s=>{s.preferences.role='coach';},'x');c.w.PandaPortal.resetView(false);await clientPage(c.w,E);
  c.$('#main [data-action="client-edit"]').click();await until(()=>c.$('#modal [name="busy_steps"]'),'client settings');const g=c.$('#modal [data-form="client"]');g.elements.namedItem('busy_steps').value='3000';g.elements.namedItem('busy_workout').value='yes';g.dispatchEvent(new c.w.Event('submit',{bubbles:true,cancelable:true}));
  await until(()=>!c.$('#modal').open,'saved');assert.deepEqual((await record(db,'clients',E)).data.busy_day,{steps:3000,workout:true});assert.deepEqual((await kept(E)).plan.busy,{workout:true,steps:3000,water:1.5,meals:2});
  assert.throws(()=>c.w.PandaServices.validate((()=>{const s=c.w.PandaServices.get();s.clients[0].busy_day={steps:-1};return s;})()),/Busy Day/);
  pass('The coach sees the client’s day but cannot log it, and sets Busy Day targets per client');

  // Arabic: no English of ours left, and every string on the DRAFT list.
  e1.w.PandaExperience.set('language','ar');await until(()=>e1.w.PandaExperience.get().language==='ar','Arabic');e1.w.PandaPortal.render();await tick(60);
  const copy=e1.$('[data-today-root]').cloneNode(true);copy.querySelectorAll('.today-pill strong,.today-pill small,bdi').forEach(x=>x.remove());assert.doesNotMatch(copy.textContent,/[A-Za-z]{2,}/,'English left: '+(copy.textContent.match(/[A-Za-z][A-Za-z ]+/)||[''])[0]);
  const guide=fs.readFileSync(path.join(root,'docs/DEPLOY.md'),'utf8');for(const [en,ar] of Object.entries(e1.w.PandaToday.AR))assert(guide.includes(`"${en}" → \`${ar}\``),'Not on the DRAFT list in DEPLOY.md: '+en);
  for(const x of windows)assert.deepEqual(x.errors,[]);
  pass('The card is in Arabic (DRAFT, every string listed in DEPLOY.md)');
  // A database without 043.
  await db.exec('drop function public.panda_today(uuid)');const bare=await open(S,'client.s');bare.w.fetch=(f0=>async(u,o)=>/panda_today$/.test(new URL(u).pathname)?{ok:false,status:404,text:async()=>'{"code":"PGRST202"}'}:f0(u,o))(bare.w.fetch);
  await bare.w.PandaToday.refresh();bare.w.PandaPortal.render();await tick(60);assert(bare.$('#main .page-main'));assert(!bare.$('[data-today-root]'));assert(bare.$('#main .dashboard-plan-row')||bare.$('#main .quick-grid'),'the plans are shown instead');
  pass('Without migration 043 the portal shows Home without the card');
 }finally{await tick(250);for(const x of windows)x.close?.();await db.close();}
}
module.exports={sql,ui,helpers:{setup,longAgo,everything,today,send,PILLS,S,P,E,COACH,shift}};
