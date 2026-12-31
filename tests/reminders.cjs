// Scheduled reminders (migration 044, 25-reminders.js, panda-push): when one may be sent in every time zone and over clock changes, the
// daily limit, quiet hours, what counts as done, never twice and never late, who gets none, and the page. Called from verify.cjs.
// reminder_left(client, kind, at) is the database's one answer; it is asked for moments on the calendar, so no clock is faked.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {pathToFileURL}=require('node:url');
const {helpers:{as,one,install,record}}=require('./client-intake.cjs');
const {browser:{portal,until,tick}}=require('./access-expiry.cjs');
const {backend}=require('./intake-restore.cjs');
const {helpers:{setup,everything,today,send,S,P,E,COACH,shift}}=require('./today.cjs');
const M44='202612290044_reminders.sql',KINDS=['supplements','steps','log','checkin'];
const n=async(db,q,a)=>(await one(db,'select count(*)::int n from '+q,a)).n;
const set=(db,kind,id,data)=>db.query('update panda_records set data=data||$3::jsonb,revision=revision+1 where kind=$1 and id=$2',[kind,id,JSON.stringify(data)]);
const read=(db,uid)=>as(db,uid,async()=>(await one(db,'select panda_reminders() r')).r);
const save=(db,uid,changes)=>as(db,uid,async()=>(await one(db,'select panda_reminders_save($1) r',[JSON.stringify(changes)])).r);
const refused=(promise,code)=>assert.rejects(promise,e=>{assert.equal(e.code,code,e.message);return true;});
// Times and pause as they are, past the page's rules: the tests need any moment.
const choose=(db,uid,o={})=>db.query('insert into panda_private.reminder_settings(client_id,supplements,steps,log,checkin,resume_on) values($1,$2,$3,$4,$5,$6) on conflict (client_id) do update set supplements=excluded.supplements,steps=excluded.steps,log=excluded.log,checkin=excluded.checkin,resume_on=excluded.resume_on',[uid,o.supplements||null,o.steps||null,o.log||null,o.checkin||null,o.resume_on||null]);
const zone=(db,uid,tz)=>db.query('update panda_accounts set timezone=$2 where user_id=$1',[uid,tz]);
const left=async(db,uid,kind,at,again=false)=>(await one(db,'select panda_private.reminder_left($1,$2,$3::timestamptz,$4) s',[uid,kind,at,again])).s;
// Every 5 minutes from p_from for so many hours: the local moments at which a reminder may be sent.
const moments=async(db,uid,kind,tz,from,hours)=>(await db.query("select to_char(g at time zone $3,'YYYY-MM-DD HH24:MI') t,g::text at,panda_private.reminder_left($1,$2,g) s from generate_series($4::timestamptz,$4::timestamptz+make_interval(hours=>$5),interval '5 minutes') g where panda_private.reminder_left($1,$2,g) is not null order by g",[uid,kind,tz,from,hours])).rows;
const device=(db,uid,host='fcm.googleapis.com/fcm/send/')=>one(db,"insert into panda_private.push_subscriptions(user_id,session_id,endpoint,p256dh,auth,language,events) values($1,gen_random_uuid(),$2,$3,$4,'en','{}') returning id",[uid,'https://'+host+crypto.randomUUID(),'B'+'x'.repeat(86),'y'.repeat(22)]).then(r=>r.id);
const take=async db=>(await one(db,'select panda_push_take(50) r')).r;
const done=(db,row,sent=row.devices.map(d=>d.id),retry=false)=>db.query("select panda_push_done($1,$2,$3,'{}',$4)",[row.id,row.version,sent,retry]);
// A zone where it is daytime now, and the half hour that has just begun there.
const daytime=async db=>(await one(db,"select z tz,date_bin('30 minutes',now() at time zone z,'2000-01-01')::time::text half,extract(epoch from (date_bin('30 minutes',now() at time zone z,'2000-01-01')+interval '30 minutes'-(now() at time zone z)))::int secs from unnest(array['Etc/GMT+9','Etc/GMT+3','Etc/GMT-3','Etc/GMT-9','Etc/GMT-14']) z where (now() at time zone z)::time between '10:00' and '19:00' limit 1"));

async function sql({PGlite,bootstrap,migrations,root},pass){
 const text=migrations.find(([f])=>f===M44)?.[1];assert(text,'Migration 044 is missing');
 {const bare=await install(PGlite,bootstrap,migrations.filter(([f])=>f<'202612290043'));await assert.rejects(()=>bare.exec(text),/review migration 044/);await bare.exec('rollback');assert.equal((await one(bare,"select to_regclass('panda_private.reminder_settings') t")).t,null);await bare.close();}
 const db=await install(PGlite,bootstrap,migrations.filter(([f])=>f<M44));await setup(db);
 const all=async()=>JSON.stringify((await db.query('select * from panda_records order by kind,id')).rows)+JSON.stringify((await db.query('select * from panda_accounts order by user_id')).rows),was=await all();
 await db.exec(text);await db.exec(text);assert.equal(await all(),was);
 for(const t of ['panda_private.reminder_settings','panda_private.reminder_sent']){
  assert((await one(db,'select relrowsecurity r from pg_class where oid=$1::regclass',[t])).r,t);
  for(const role of ['anon','authenticated','service_role'])for(const p of ['select','insert','update','delete'])assert(!(await one(db,'select has_table_privilege($1,$2,$3) p',[role,t,p])).p,role+' '+p+' '+t);
 }
 for(const [role,f,on] of [['anon','panda_reminders()',false],['anon','panda_reminders_save(jsonb)',false],['authenticated','panda_reminders_save(jsonb)',true],['authenticated','panda_push_take(integer)',false],['service_role','panda_push_take(integer)',true],['authenticated','panda_private.reminder_left(uuid,text,timestamptz,boolean)',false]])
  assert.equal((await one(db,"select has_function_privilege($1,$2,'execute') p",[role,f])).p,on,role+' '+f);
 pass('Migration 044 stops when 043 is missing, installs over a running portal without changing a row and re-runs; its tables are closed to every API role');

 // Off by default, and only what the package and plans include.
 await set(db,'clients',E,{checkin_day:'Sunday',start_date:'2026-01-01'});for(const x of [S,P])await set(db,'clients',x,{start_date:'2026-01-01'});
 let r=await read(db,E);assert.deepEqual(r.kinds,KINDS);assert.deepEqual(r.times,{supplements:null,steps:null,log:null,checkin:null});assert.equal(r.resume_on,null);
 const starter=(await read(db,S)).kinds,pro=(await read(db,P)).kinds;assert.deepEqual(starter,['steps','log']);assert(pro.includes('supplements')&&!pro.includes('checkin'));
 for(const k of KINDS)assert.equal(await left(db,E,k,'2026-06-07T09:00:00Z'),null,'off');
 r=await save(db,E,{steps:'17:00'});assert.deepEqual(r.times,{supplements:null,steps:'17:00',log:null,checkin:null});
 r=await save(db,E,{checkin:'10:30'});assert.equal(r.times.steps,'17:00','what is not named stays');assert.equal(r.times.checkin,'10:30');
 for(const bad of [{steps:'06:30'},{steps:'22:00'},{steps:'09:15'},{steps:'x'},{steps:9},{resume_on:r.today},{resume_on:shift(r.today,400)},{resume_on:'2026-02-31'},{limit:9},[]])await refused(save(db,E,bad),'22023');
 for(const [uid,k] of [[S,'supplements'],[S,'checkin'],[P,'checkin']])await refused(save(db,uid,{[k]:'09:00'}),'22023');
 await refused(read(db,COACH),'42501');await refused(save(db,COACH,{}),'42501');
 r=await save(db,E,{resume_on:shift(r.today,7)});assert.equal(r.resume_on,shift(r.today,7));r=await save(db,E,{resume_on:null,steps:null});assert.equal(r.resume_on,null);assert.equal(r.times.steps,null);
 pass('Reminders are off until the client chooses one; Starter can choose steps and the day’s log, Pro also supplements, only Elite the check-in; times run from 07:00 to 21:30 and a pause from tomorrow to a year');

 // Time zones: at 09:00 on the client's own clock, for half an hour, once a day.
 await choose(db,E,{steps:'09:00'});
 for(const [tz,at] of [['Asia/Dubai','05:00'],['America/New_York','13:00'],['Asia/Kolkata','03:30'],['Asia/Kathmandu','03:15'],['Pacific/Pago_Pago','20:00'],['Pacific/Kiritimati','19:00']]){
  await zone(db,E,tz);const m=await moments(db,E,'steps',tz,'2026-06-10T00:00:00Z',24);
  assert.deepEqual(m.map(x=>x.t.slice(11)),['09:00','09:05','09:10','09:15','09:20','09:25'],tz);assert.equal(new Date(m[0].at.replace(' ','T').replace(/([+-]\d\d)$/,'$1:00')).toISOString().slice(11,16),at,tz);
 }
 await zone(db,E,null);assert.equal((await moments(db,E,'steps',(await one(db,'select panda_private.default_timezone() z')).z,'2026-06-10T00:00:00Z',24)).length,6,'no zone set: the portal’s');
 // Clock changes. The hour jumps, the reminder does not: one window each day, at the same time on the client's clock.
 for(const [tz,day] of [['Europe/London','2026-03-29'],['Europe/London','2026-10-25'],['America/New_York','2026-03-08'],['America/New_York','2026-11-01'],['Africa/Cairo','2026-04-24'],['Africa/Cairo','2026-10-30'],['Australia/Lord_Howe','2026-04-05'],['Australia/Lord_Howe','2026-10-04']]){
  await zone(db,E,tz);const offsets=(await one(db,"select ($1::date-1)::timestamp at time zone $2-($1::date-1)::timestamp at time zone 'UTC' a,($1::date+2)::timestamp at time zone $2-($1::date+2)::timestamp at time zone 'UTC' b",[day,tz]));assert.notDeepEqual(offsets.a,offsets.b,tz+' changes its clock on '+day);
  for(const time of ['07:00','09:00','21:30']){await choose(db,E,{steps:time});const m=await moments(db,E,'steps',tz,shift(day,-2)+'T00:00:00Z',120);
   for(const d of [-1,0,1])assert.deepEqual(m.filter(x=>x.t.startsWith(shift(day,d))).map(x=>x.t.slice(11,16)).length,6,`${tz} ${shift(day,d)} ${time}`);assert(m.every(x=>x.t.slice(11)>=time),tz);}
 }
 pass('A reminder is due at the chosen time on the client’s own clock, for 30 minutes, in every time zone tested (half and quarter hours, both sides of the date line) and on the days clocks change in London, New York, Cairo and Lord Howe');

 // Quiet hours, whatever is stored; and never late, on the way to a device either.
 await db.exec('alter table panda_private.reminder_settings drop constraint reminder_settings_steps_check');await zone(db,E,'Asia/Dubai');
 for(const time of ['00:00','03:00','06:45','21:45','22:00','23:45']){await choose(db,E,{steps:time});const m=await moments(db,E,'steps','Asia/Dubai','2026-06-10T00:00:00Z',48);assert(m.every(x=>x.t.slice(11)>='07:00'&&x.t.slice(11)<'22:00'),time);}
 await db.exec("delete from panda_private.reminder_settings;alter table panda_private.reminder_settings add constraint reminder_settings_steps_check check (steps between '07:00' and '21:30')");
 for(const t of ['06:59','21:31','23:00'])await assert.rejects(()=>choose(db,E,{steps:t}),/check constraint/);
 await choose(db,E,{steps:'21:30',log:'12:00'});assert.equal(await left(db,E,'steps','2026-06-10T21:30:00+04'),1800);assert.equal(await left(db,E,'steps','2026-06-10T21:59:50+04'),10);assert.equal(await left(db,E,'steps','2026-06-10T22:00:00+04'),null);
 assert.equal(await left(db,E,'log','2026-06-10T12:00:00+04'),3600);assert.equal(await left(db,E,'log','2026-06-10T12:29:59+04'),1801);assert.equal(await left(db,E,'log','2026-06-10T12:30:00+04'),null);assert.equal(await left(db,E,'log','2026-06-10T11:59:59+04'),null);
 pass('Nothing is sent between 22:00 and 07:00, even with a wrong time stored; nothing starts more than 30 minutes late, and a phone that is off gets it within an hour of the chosen time, before 22:00, or not at all');

 // Done is done. State objects as the Today card has them.
 const plan={workout:['d'],steps:8000,water:3,meals:['a','b'],supplements:[{k:'m',slot:'morning'},{k:'p',slot:'pre_workout'},{k:'e',slot:'evening'}],busy:{workout:false,steps:4000,water:1.5,meals:1}},full={plan,busy:false,supplements:{m:true,p:true,e:true},meals:{a:'followed',b:'swapped'},workout:true,steps:8000,water:3};
 const open=async(o,kind,time='20:00')=>(await one(db,'select panda_private.reminder_open($1,$2,$3) o',[JSON.stringify({...full,...o}),kind,time])).o;
 for(const k of ['supplements','steps','log'])assert.equal(await open({},k),false,k);
 for(const o of [{steps:7999},{steps:null},{water:2.9},{water:null},{workout:false},{meals:{a:'followed'}},{supplements:{m:true,p:true}}])assert.equal(await open(o,'log'),true,JSON.stringify(o));
 assert.equal(await open({meals:{a:'followed',b:'missed'}},'log'),false,'a meal marked missed is logged: nothing to remind of');assert.equal(await open({steps:7999},'steps'),true);
 assert.equal(await open({supplements:{m:true}},'supplements','09:00'),false,'the evening one is not due in the morning');assert.equal(await open({supplements:{m:true}},'supplements','12:00'),true);assert.equal(await open({supplements:{m:true,p:true}},'supplements','16:59'),false);assert.equal(await open({supplements:{m:true,p:true}},'supplements','17:00'),true);
 assert.equal(await open({supplements:{},plan:{...plan,supplements:[plan.supplements[2]]}},'supplements','09:00'),true,'only evening ones: the client’s own choice of time counts');
 const busy={busy:true,steps:4000,water:1.5,meals:{b:'followed'},workout:false,supplements:{m:true,e:true}};assert.equal(await open(busy,'log'),false,'Busy Day targets');assert.equal(await open({...busy,steps:3999},'log'),true);assert.equal(await open({...busy,steps:3999},'steps'),true);
 pass('What is done gets no reminder: supplements by time of day, steps at the target, the log when everything is logged (a missed meal is logged too), with the smaller targets on a Busy Day');

 // The weekly check-in: on its day only, and not once it is sent.
 await choose(db,E,{checkin:'10:00'});   // 7 June 2026 is a Sunday.
 const checkin=()=>left(db,E,'checkin','2026-06-07T10:05:00+04');assert.equal(await checkin(),3300);for(const d of ['06','08','09','10','11','12','13'])assert.equal(await left(db,E,'checkin',`2026-06-${d}T10:05:00+04`),null,d);
 await db.exec('alter table panda_records disable trigger user');
 const write=(id,week,status='submitted')=>db.query("insert into panda_records(kind,id,owner_id,data) values('checkins',$1,$2,$3)",[id,E,JSON.stringify({id,client_id:E,week,date:week,status})]);
 await write('last','2026-05-31');assert.equal(await checkin(),3300,'last week’s');await write('this','2026-06-03');assert.equal(await checkin(),null,'sent this week');await db.exec("delete from panda_records where id='this'");await write('this','2026-06-01','reviewed');assert.equal(await checkin(),null);await db.exec("delete from panda_records where kind='checkins'");
 pass('The check-in reminder comes on the client’s check-in day only, and not once this week’s check-in is sent');

 // Who gets none. Each is put right again.
 await choose(db,E,{steps:'10:00',checkin:'10:00'});const at='2026-06-07T10:05:00+04',both=async(label,yes=false)=>{for(const k of ['steps','checkin'])assert.equal(await left(db,E,k,at)!==null,yes,label+' '+k);};
 await both('active',true);
 for(const status of ['onboarding','paused','archived']){await set(db,'clients',E,{status});await both(status);}await set(db,'clients',E,{status:'active'});
 for(const [col,off,on] of [['active','false','true'],['must_change_password','true','false'],['access_expires_on',"'2026-06-06'",'null']]){await db.query(`update panda_accounts set ${col}=${off} where user_id=$1`,[E]);await both(col);await db.query(`update panda_accounts set ${col}=${on} where user_id=$1`,[E]);}
 await db.query("update panda_accounts set access_expires_on='2026-06-07' where user_id=$1",[E]);await both('last day',true);await db.query('update panda_accounts set access_expires_on=null where user_id=$1',[E]);
 await set(db,'clients',E,{start_date:'2026-06-08'});await both('before the first day');await set(db,'clients',E,{start_date:'2026-01-01'});
 await db.query("update panda_private.reminder_settings set resume_on='2026-06-08'");await both('reminders paused');await db.query("update panda_private.reminder_settings set resume_on='2026-06-07'");await both('back on the day',true);
 // A completed Busy Day: not even the check-in.
 const s=(await one(db,"select panda_private.day_state($1,'2026-06-07','2026-06-07') s",[E])).s,busyPlan=s.plan.busy;
 await db.query("insert into panda_days(client_id,day,busy,supplements,meals) values($1,'2026-06-07',true,$2,$3)",[E,JSON.stringify(Object.fromEntries(s.plan.supplements.map(x=>[x.k,true]))),JSON.stringify(Object.fromEntries(s.plan.meals.map(k=>[k,'followed'])))]);
 await db.query("insert into panda_records(kind,id,owner_id,data) values('activity','busy',$1,$2)",[E,JSON.stringify({id:'busy',client_id:E,date:'2026-06-07',steps:busyPlan.steps,water:busyPlan.water})]);
 assert.equal((await one(db,"select panda_private.day_state($1,'2026-06-07','2026-06-07') s",[E])).s.score,100);await both('completed Busy Day');
 await db.exec("update panda_records set data=data||'{\"steps\":100}' where id='busy'");await both('Busy Day, still open',true);
 await db.exec("delete from panda_days;delete from panda_records where id='busy'");
 // The package no longer has it.
 const pkg=(await record(db,'clients',E)).data.package_id;await set(db,'clients',E,{package_id:'nutrition_only'});assert.equal(await left(db,E,'checkin',at),null);assert(!('checkin' in (await read(db,E)).times));await set(db,'clients',E,{package_id:pkg});await both('again',true);
 pass('No reminder for paused, archived, expired, switched-off or not yet onboarded clients, before the first day, during a pause, on a completed Busy Day, or for something the package no longer includes');

 // The limit: 2 a day on the client's own day, one of them kept for the check-in on its day.
 const sent=(kind,day)=>db.query('insert into panda_private.reminder_sent(client_id,day,kind) values($1,$2,$3)',[E,day,kind]);
 await choose(db,E,{supplements:'10:00',steps:'10:00',log:'10:00',checkin:'18:00'});const mon='2026-06-08',monday=k=>left(db,E,k,mon+'T10:05:00+04'),sunday=k=>left(db,E,k,at);
 assert(await monday('log'));await sent('supplements',mon);assert.equal(await monday('supplements'),null,'the same one twice');assert(await monday('log'));await sent('steps',mon);assert.equal(await monday('log'),null,'a third');assert(await left(db,E,'log','2026-06-09T10:05:00+04'),'the next day');
 assert(await sunday('steps'));await sent('steps','2026-06-07');assert.equal(await sunday('log'),null,'one is kept for the check-in');assert(await left(db,E,'checkin','2026-06-07T18:05:00+04'));
 await db.exec('alter table panda_records disable trigger user');await write('this','2026-06-01');assert(await sunday('log'),'the check-in is sent already: the second is free');await db.exec("delete from panda_records where kind='checkins'");
 // Moving to another time zone brings no second one for the same day.
 await db.exec('delete from panda_private.reminder_sent');await zone(db,E,'Pacific/Auckland');await choose(db,E,{steps:'10:00'});assert(await left(db,E,'steps','2026-06-10T10:05:00+12'));await sent('steps','2026-06-10');await zone(db,E,'America/Los_Angeles');assert.equal(await left(db,E,'steps','2026-06-10T10:05:00-07'),null);assert(await left(db,E,'steps','2026-06-11T10:05:00-07'));
 await db.exec('delete from panda_private.reminder_sent;delete from panda_private.reminder_settings;alter table panda_records enable trigger user');
 pass('At most 2 a day and each kind once a day, whatever is chosen; on the check-in day one of the 2 is kept for it while it is open; a change of time zone sends nothing twice');

 // From the schedule to the devices, with the real clock.
 const now=await daytime(db);assert(now,'a zone in daytime');if(now.secs<20)await new Promise(x=>setTimeout(x,(now.secs+1)*1000));const {tz,half}=await daytime(db);
 const weekday=(await one(db,"select trim(to_char(now() at time zone $1,'Day')) d",[tz])).d;await set(db,'clients',E,{checkin_day:weekday,timezone:tz});
 const queue=async()=>(await one(db,'select panda_private.reminder_queue() n')).n,ever=()=>n(db,'panda_private.reminder_sent');
 await choose(db,E,{supplements:half,steps:half,log:half,checkin:half});assert.equal(await queue(),0,'no device');
 const a=await device(db,E),b=await device(db,E,'web.push.apple.com/');assert(await queue()>=2);await queue();
 let rows=await take(db);assert.equal(rows.length,2,'four were due');assert(rows.some(x=>x.ref==='checkin'&&x.url==='#/checkins'));assert(rows.some(x=>x.ref!=='checkin'&&x.url==='#/today'));assert.equal(await ever(),2);
 for(const x of rows){assert.equal(x.event,'reminder');assert.equal(x.devices.length,2);assert(x.ttl>0&&x.ttl<=3600);assert.deepEqual(Object.keys(x).sort(),['devices','event','id','ref','role','ttl','url','version']);}
 assert.equal(await queue(),0);assert.deepEqual(await take(db),[]);
 // One device was not reached: only that one is tried again, and it does not count again. A pause in between stops it.
 const due=()=>db.exec("update panda_private.push_queue set due_at=now()-interval '1 second'");
 await done(db,rows[0],[a],true);await done(db,rows[1],[a],true);await due();let more=await take(db);assert.deepEqual(more.map(x=>x.devices.map(d=>d.id)),[[b],[b]]);assert.equal(await ever(),2);
 await done(db,more[0],[],true);await done(db,more[1],[],true);await due();await db.query('update panda_private.reminder_settings set resume_on=$1',[shift(new Date().toISOString().slice(0,10),3)]);assert.deepEqual(await take(db),[]);assert.equal(await n(db,'panda_private.push_queue'),0);
 for(let i=0;i<5;i++){assert.equal(await queue(),0);assert.deepEqual(await take(db),[]);}
 pass('Four reminders due at once: two are sent, one of them the check-in; asking again sends nothing more; a device that was not reached is tried again alone, unless the client has paused by then');

 // Done between the schedule and the sending; broken off; too late.
 const again=async o=>{await db.exec('delete from panda_private.reminder_sent;delete from panda_private.push_queue');await choose(db,E,o);return queue();};
 assert.equal(await again({steps:half}),1);const st=(await today(db,E)).today;await send(db,E,[{id:crypto.randomUUID(),day:st.day,item:'steps',value:st.plan.steps}]);assert.deepEqual(await take(db),[]);assert.equal(await ever(),0,'nothing sent, nothing counted');assert.equal(await queue(),0);
 await send(db,E,[{id:crypto.randomUUID(),day:st.day,item:'steps',value:0}]);assert.equal(await queue(),1,'taken back: due again');
 assert.equal((await take(db)).length,1);await db.exec("update panda_private.push_queue set claimed_at=now()-interval '3 minutes'");assert.deepEqual(await take(db),[],'it may have arrived');assert.equal(await queue(),0);assert.equal(await n(db,'panda_private.push_queue'),0);
 await again({steps:half});await db.query("update panda_private.reminder_settings set steps=$1::time-interval '1 hour'",[half]);assert.deepEqual(await take(db),[],'an hour late');
 await again({steps:half});await db.query("update panda_records set data=data||'{\"status\":\"paused\"}' where kind='clients' and id=$1",[E]);assert.deepEqual(await take(db),[]);await set(db,'clients',E,{status:'active'});
 pass('Just before sending the database is asked again: done, paused or too late in the meantime sends nothing; a sending that broke off is never repeated');

 // Messages from the coach are never held back, and count for nothing.
 await again({supplements:half,steps:half});assert.equal((await take(db)).length,2);await db.exec("update panda_private.push_subscriptions set events='{message}'");
 const thread=(await as(db,E,()=>one(db,'select panda_chat_open($1) r',[COACH]))).r,id=thread?.id||thread;await as(db,COACH,()=>db.query('select panda_chat_send($1,$2,$3)',[id,'hello',crypto.randomUUID()]));await due();rows=await take(db);
 assert.deepEqual(rows.map(x=>x.event),['message']);assert(!('ttl' in rows[0]));assert.equal(await ever(),2);
 await db.exec("create or replace function panda_private.reminder_queue(p_at timestamptz default now()) returns integer language plpgsql as $$begin raise exception 'broken'; end$$");await db.exec('select panda_private.push_kick()');await db.exec(text);
 pass('After two reminders a message from the coach is sent as always, and a fault in the reminders does not stop the other notifications');

 // Offered once, after the first logged day.
 await db.exec('delete from panda_private.reminder_settings;delete from panda_private.reminder_sent;delete from panda_days');const offer=async uid=>(await today(db,uid)).remind;
 const d=(await today(db,E)).today.day,step=(day,value)=>send(db,E,[{id:crypto.randomUUID(),day,item:'steps',value}]);
 assert.equal(await offer(E),false);await step(d,500);assert.equal(await offer(E),false,'not on the first day itself');assert.equal((await step(shift(d,-1),500)).remind,true);assert.equal(await offer(E),true);
 assert.equal((await today(db,COACH,E)).remind,false,'not to the coach');await set(db,'clients',E,{status:'onboarding'});assert.equal(await offer(E),false);await set(db,'clients',E,{status:'active'});
 r=await save(db,E,{});assert(Object.values(r.times).every(x=>x===null),'an answer switches nothing on');assert.equal(await offer(E),false);
 await db.exec("delete from panda_private.reminder_settings;delete from panda_days");await db.query("insert into panda_days(client_id,day) values($1,$2)",[E,shift(d,-1)]);assert.equal(await offer(E),false,'a day on which everything was undone was not logged');
 pass('Home offers reminders after the first logged day, to the client only, until it is answered; "No thanks" switches nothing on');

 // "Delete client and all data".
 await choose(db,E,{steps:half});await choose(db,P,{steps:null});await db.query("insert into panda_private.reminder_sent values($1,current_date,'log')",[E]);await as(db,COACH,()=>db.query('select panda_delete_client($1,$2)',[E,'Client E']));
 for(const t of ['settings','sent'])assert.equal(await n(db,`panda_private.reminder_${t} where client_id=$1`,[E]),0);assert.equal(await n(db,'panda_private.reminder_settings'),1);
 await db.close();
 pass('Deleting a client removes their reminders, and no one else’s');
 await handler(root,pass);
}

// The words and how they are sent.
async function handler(root,pass){
 const {createHandler,TEXT}=await import(pathToFileURL(path.join(root,'supabase/functions/panda-push/handler.js')).href),b64=b=>Buffer.from(b).toString('base64url');
 for(const k of KINDS){const words=TEXT['client.reminder.'+k];assert(words.ar&&/[\u0600-\u06ff]/.test(words.ar));assert.doesNotMatch(words.en,/miss|forgot|fail|late|still|supplement|pill|step count|\d|meal|food|eat|calorie|weight|health|water|workout|score|streak/i,k);}
 const {publicKey,privateKey}=crypto.generateKeyPairSync('ec',{namedCurve:'prime256v1'}),j=publicKey.export({format:'jwk'}),ec=crypto.createECDH('prime256v1');ec.generateKeys();
 const env={SUPABASE_URL:'https://test.supabase.co',SUPABASE_SECRET_KEYS:JSON.stringify({default:'sb_secret_test'}),PANDA_VAPID_PUBLIC_KEY:b64(Buffer.concat([Buffer.from([4]),Buffer.from(j.x,'base64url'),Buffer.from(j.y,'base64url')])),PANDA_VAPID_PRIVATE_KEY:privateKey.export({format:'jwk'}).d,PANDA_ALLOWED_ORIGINS:'https://panda.test'};
 const row=(event,ref,ttl)=>({id:1,version:1,event,role:'client',ref,url:'#/today',...(ttl?{ttl}:{}),devices:[{id:'d',endpoint:'https://fcm.googleapis.com/fcm/send/x',p256dh:b64(ec.getPublicKey()),auth:b64(crypto.randomBytes(16)),language:'en'}]});
 const run=async(r,answer)=>{let rows=[r],ttl=null,finished=null;const log=console.log;console.log=()=>{};
  const h=createHandler({env,fetch:async(u,o)=>{if(u.endsWith('panda_push_authorized'))return Response.json(true);if(u.endsWith('panda_push_take')){const x=rows;rows=[];return Response.json(x);}if(u.endsWith('panda_push_done')){finished=JSON.parse(o.body);return new Response(null,{status:204});}ttl=o.headers.TTL;return answer();}});
  try{await h(new Request('https://x.test/',{method:'POST',headers:{'x-panda-push-key':'k'.repeat(40)}}));}finally{console.log=log;}return {ttl,...finished};};
 const ok=()=>new Response('',{status:201}),lost=()=>{throw new TypeError('timeout');},down=()=>new Response('',{status:503});
 let x=await run(row('reminder','steps',1234),ok);assert.equal(x.ttl,'1234');assert.deepEqual(x.p_sent,['d']);assert.equal((await run(row('reminder','steps'),ok)).ttl,'1');assert.equal((await run(row('reminder','steps',99999),ok)).ttl,'3600');
 assert.equal((await run(row('reminder','steps',900),lost)).p_retry,false,'it may have arrived');assert.equal((await run(row('reminder','steps',900),down)).p_retry,true,'refused by the push service: certainly not');
 x=await run(row('plan','',0),lost);assert.equal(x.ttl,'86400');assert.equal(x.p_retry,true);assert.deepEqual((await run(row('reminder','nonsense',900),ok)).p_sent,[]);
 pass('Reminder texts are friendly and name nothing about health, food or progress; a reminder expires at the push service within the hour, and is not repeated when it may have arrived');
}

// The page, signed in against the real database. The browser's notification parts are stand-ins. Also for tests/meal-reminders.cjs.
function phones(db,html){
 const windows=[],key=crypto.createECDH('prime256v1');key.generateKeys();
 const page=html.replace(/window\.PANDA_CONFIG\s*=\s*\{[\s\S]*?\};/,()=>`window.PANDA_CONFIG = ${JSON.stringify({mode:'online',supabaseUrl:'https://test.supabase.co',publishableKey:'sb_publishable_test',authDomain:'accounts.panda.invalid',vapidPublicKey:key.getPublicKey('base64url')})};`);
 async function open(uid,login,{on=true,push=true}={}){
  const t=portal(page),route=backend(db,[],uid),net={mode:'ok',asked:[]};await tick(150);let sub=null;
  const make=()=>({endpoint:'https://fcm.googleapis.com/fcm/send/x',options:{},toJSON:()=>({keys:{p256dh:'x',auth:'y'}}),unsubscribe:async()=>{sub=null;return true;}}),reg={pushManager:{getSubscription:async()=>sub,subscribe:async()=>sub=make()}};if(on)sub=make();
  if(push){Object.defineProperty(t.w.navigator,'serviceWorker',{value:{register:async()=>reg,ready:Promise.resolve(reg),getRegistration:async()=>reg,addEventListener(){}}});t.w.PushManager=class{};t.w.Notification={permission:on?'granted':'default',requestPermission:async()=>t.w.Notification.permission='granted'};}
  t.w.fetch=async(url,o={})=>{const u=new URL(url),body=o.body?JSON.parse(o.body):undefined;net.asked.push(u.pathname);if(net.mode==='offline')throw new TypeError('Failed to fetch');
   const [status,data]=/panda_push_/.test(u.pathname)?[200,{events:['message','checkin','plan']}]:await route(u.pathname+u.search,body);return {ok:status<300,status,text:async()=>data===undefined?'':JSON.stringify(data)};};
  await until(()=>t.w.document.querySelector('[data-auth-form="login"]'),'login form');
  const f=t.w.document.querySelector('[data-auth-form="login"]');f.querySelector('[name="username"]').value=login;f.querySelector('[name="password"]').value='correct-password';f.dispatchEvent(new t.w.Event('submit',{bubbles:true,cancelable:true}));
  await until(()=>t.w.PandaServices.online,'signed in');
  Object.assign(t,{net,$:q=>t.w.document.querySelector(q),all:q=>[...t.w.document.querySelectorAll(q)],text:()=>t.$('[data-reminders]')?.textContent||'',press:a=>{const b=t.$('[data-remind="'+a+'"]');assert(b,'no button '+a);b.click();},
   change:(q,v)=>{const el=t.$(q);assert(el,q);if(el.type==='checkbox')el.checked=v;else el.value=v;el.dispatchEvent(new t.w.Event('change',{bubbles:true}));},
   settings:async()=>{t.w.location.hash='#/settings';await until(()=>t.$('[data-push-panel]'),'settings');}});windows.push(t);return t;
 }
 return {open,windows};
}
const calls=(t,name)=>t.net.asked.filter(x=>x.endsWith('/'+name)).length,row=k=>`[data-remind-row="${k}"]`;
async function ui({PGlite,bootstrap,migrations,root},html,pass){
 const db=await install(PGlite,bootstrap,migrations);await setup(db);const {open,windows}=phones(db,html);
 try{
  // Home: no offer on the first day, one after it, and no extra request.
  const e1=await open(E,'client.e');await until(()=>e1.$('.today-ring'),'the card');assert(!e1.$('.remind-offer'));
  const day=(await today(db,E)).today.day;await send(db,E,[{id:crypto.randomUUID(),day:shift(day,-1),item:'steps',value:4000}]);
  await e1.w.PandaToday.refresh();assert(e1.$('#main [data-today-root] .remind-offer'));assert.equal(calls(e1,'panda_reminders'),0,'Home asks for nothing more');
  e1.press('no');assert(!e1.$('.remind-offer'));assert.match(e1.$('#toast').textContent,/any time/);await until(()=>calls(e1,'panda_reminders_save')===1,'answered');await tick(60);await e1.w.PandaToday.refresh();assert(!e1.$('.remind-offer'));assert.equal((await read(db,E)).times.steps,null);
  pass('Home offers reminders after the first logged day without asking the server for more; "No thanks" ends it for good and switches nothing on');

  // Settings.
  await e1.settings();await until(()=>e1.$('[data-remind-row]'),'reminders');assert.deepEqual(e1.all('[data-remind-row]').map(x=>x.dataset.remindRow).filter(x=>!x.startsWith('meal-')),KINDS);assert(e1.all('[data-remind-kind]').every(x=>!x.checked));assert(!e1.$('[data-remind-time]')&&!e1.$('[data-remind="day"]'));
  e1.$(row('steps')+' input').focus();e1.change('[data-remind-kind="steps"]',true);assert.equal(e1.$('[data-remind-time="steps"]').value,'17:00','shown at once');assert.equal(e1.w.document.activeElement.dataset.remindKind,'steps','the focus stays');
  await until(()=>/Saved/.test(e1.text()),'saved');assert.equal((await read(db,E)).times.steps,'17:00');assert.deepEqual([...e1.$('[data-remind-time="steps"]').options].map(x=>x.value).filter((x,i,a)=>i===0||i===a.length-1),['07:00','21:30']);
  e1.change('[data-remind-time="steps"]','18:30');e1.change('[data-remind-kind="checkin"]',true);await until(()=>calls(e1,'panda_reminders_save')===4,'both saved');await tick(80);let r=await read(db,E);assert.deepEqual([r.times.steps,r.times.checkin],['18:30','10:00']);
  e1.press('week');assert.match(e1.text(),/start again on/i);await until(()=>/Saved/.test(e1.text()),'paused');assert.equal((await read(db,E)).resume_on,shift(day,7));e1.press('resume');await until(()=>/Saved/.test(e1.text()),'resumed');assert.equal((await read(db,E)).resume_on,null);
  const until_=v=>{const f=e1.$('[data-remind-until]');f.elements.namedItem('resume_on').value=v;f.dispatchEvent(new e1.w.Event('submit',{bubbles:true,cancelable:true}));};
  until_(day);assert.match(e1.$('.remind-until .form-error').textContent,/from tomorrow/);until_(shift(day,20));await until(()=>/Saved/.test(e1.text()),'paused until a date');assert.equal((await read(db,E)).resume_on,shift(day,20));e1.press('resume');await until(()=>/Saved/.test(e1.text()),'resumed');
  e1.press('day');await until(()=>/Saved/.test(e1.text()),'one day');assert.equal((await read(db,E)).resume_on,shift(day,1));e1.press('resume');await until(()=>/Saved/.test(e1.text()),'resumed');
  // Not saved: said so, and shown again as the database has it.
  e1.net.mode='offline';e1.change('[data-remind-kind="log"]',true);await until(()=>/could not be saved/.test(e1.text()),'told');e1.net.mode='ok';await e1.w.PandaReminders.load();assert.equal(e1.$('[data-remind-kind="log"]').checked,false);assert.equal(e1.$('[data-remind-kind="steps"]').checked,true);
  // Every control has a name, and saving did not redraw the notification switches.
  for(const x of e1.all('[data-reminders] select,[data-reminders] input'))assert((x.labels?.[0]?.textContent||x.closest('.field')?.textContent||'').trim(),x.outerHTML);assert.equal(e1.all('[data-push-event]').length,3);
  pass('Settings shows only the client’s kinds, all off; a choice, a time and a pause (1 day, 1 week, until a date) show at once and are saved; a failed save says so and shows what is stored');

  // The other packages, a device without notifications, the coach.
  const s=await open(S,'client.s',{on:false});await s.settings();await until(()=>/Turn on notifications on this device first/.test(s.text()),'first the notifications');assert(!s.$('[data-remind-row]'));
  s.$('[data-push-action="on"]').click();await until(()=>s.$('[data-remind-row]'),'choices');assert.deepEqual(s.all('[data-remind-row]').map(x=>x.dataset.remindRow),['steps','log']);
  await save(db,P,{supplements:'09:00'});const p=await open(P,'client.p',{on:false});await p.settings();await until(()=>p.$('[data-remind-row]'),'set on another device');assert.match(p.text(),/only on devices where notifications are on/);
  const c=await open(COACH,'coach');await c.settings();await tick(80);assert(!c.$('[data-reminders]'));assert.equal(calls(c,'panda_reminders'),0);
  await send(db,S,[{id:crypto.randomUUID(),day:shift(day,-1),item:'steps',value:4000}]);const none=await open(S,'client.s',{push:false});await until(()=>none.$('.today-ring'),'the card');assert(!none.$('.remind-offer'),'this browser cannot get notifications');
  s.$('#settings-tab-0').click();await until(()=>s.$('[data-push-panel]').closest('[role="tabpanel"]').hidden,'another section of Settings');
  s.w.location.hash='#/dashboard';await until(()=>s.$('.today-ring'),'Home');await s.w.PandaToday.refresh();s.press('yes');await until(()=>s.w.location.hash==='#/settings'&&s.$('[data-reminders]')&&!s.$('[data-reminders]').closest('[role="tabpanel"]').hidden,'to Settings > Notifications');
  pass('Starter gets its two kinds after switching notifications on; settings made on another device can be changed anywhere; the coach has none; no offer in a browser that cannot get notifications');

  // A tap on a reminder.
  let scrolled=0;e1.w.HTMLElement.prototype.scrollIntoView=function(){if(this.matches('[data-today-root]'))scrolled++;};
  await e1.w.PandaPush.open('#/today');await until(()=>e1.w.location.hash==='#/dashboard'&&scrolled===1,'the Today card');await e1.w.PandaPush.open('#/checkins');await until(()=>e1.w.PandaPortal.getRoute()==='checkins','the check-in');
  pass('A tap opens Home at the Today card, or the check-in');

  // Arabic.
  e1.w.PandaExperience.set('language','ar');await e1.settings();await until(()=>e1.$('[data-remind-row]'),'Arabic');await tick(60);e1.press('week');await until(()=>/تم الحفظ/.test(e1.text()),'saved');
  for(const el of [e1.$('[data-reminders]')]){const copy=el.cloneNode(true);copy.querySelectorAll('bdi').forEach(x=>x.remove());assert.doesNotMatch(copy.textContent,/[A-Za-z]{2,}/,'English left');}
  const guide=fs.readFileSync(path.join(root,'docs/DEPLOY.md'),'utf8');for(const [en,ar] of Object.entries(e1.w.PandaReminders.AR))assert(guide.includes(`"${en}" → \`${ar}\``),'Not on the DRAFT list in DEPLOY.md: '+en);
  for(const x of windows)assert.deepEqual(x.errors,[]);
  pass('Reminders are in Arabic (DRAFT, every string listed in DEPLOY.md)');
  // A database without 044.
  await db.exec('drop function public.panda_reminders()');const bare=await open(E,'client.e');bare.w.fetch=(f0=>async(u,o)=>/panda_reminders$/.test(new URL(u).pathname)?{ok:false,status:404,text:async()=>'{"code":"PGRST202"}'}:f0(u,o))(bare.w.fetch);await bare.settings();await until(()=>!bare.text(),'nothing');assert(bare.$('[data-push-event]'));
  pass('Without migration 044 Settings shows notifications without reminders');
 }finally{await tick(250);for(const x of windows)x.close?.();await db.close();}
}
module.exports={sql,ui,helpers:{n,set,read,save,refused,choose,zone,left,moments,device,take,done,daytime,phones,calls,row}};
