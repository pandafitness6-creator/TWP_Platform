// Meal reminders and the pause for Ramadan (migration 055, 25-reminders.js, 26-portal.js, panda-push): whose plan has meals to choose, the
// times suggested from it, when one may be sent, their own limit, one of two that are close together, a plan that changes, and the way from
// the notification to that meal on Eat. The rules they share with the other reminders are in reminders.cjs. Called from verify.cjs.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {pathToFileURL}=require('node:url');
const {helpers:{as,one,install,record}}=require('./client-intake.cjs');
const {browser:{until,tick}}=require('./access-expiry.cjs');
const {helpers:{setup,today,send,S,P,E,COACH,shift}}=require('./today.cjs');
const {helpers:{n,set,read,save,refused,zone,left,moments,device,take,done,daytime,phones,calls,row}}=require('./reminders.cjs');
const M55='202701010055_meal_reminders.sql',PLAN='nutrition_balanced',OFF={supplements:null,steps:null,log:null,checkin:null};
// Settings as they are, past the page's rules. Meals: {slot: time}.
const choose=(db,uid,o={})=>db.query('insert into panda_private.reminder_settings(client_id,supplements,steps,log,checkin,resume_on,meals,ramadan_from,ramadan_until) values($1,$2,$3,$4,$5,$6,$7,$8,$9) on conflict (client_id) do update set supplements=excluded.supplements,steps=excluded.steps,log=excluded.log,checkin=excluded.checkin,resume_on=excluded.resume_on,meals=excluded.meals,ramadan_from=excluded.ramadan_from,ramadan_until=excluded.ramadan_until',
 [uid,o.supplements||null,o.steps||null,o.log||null,o.checkin||null,o.resume_on||null,JSON.stringify(o.meals||{}),o.ramadan?.[0]||null,o.ramadan?.[1]||null]);
const sent=(db,uid,kind,at)=>db.query('insert into panda_private.reminder_sent(client_id,day,kind,at) values($1,$2,$3,$4)',[uid,at.slice(0,10),kind,at]);
const forget=db=>db.exec('delete from panda_private.reminder_sent;delete from panda_private.push_queue');
// An assigned plan cannot be unpublished in the portal; a client can still point to one that is not published.
const publish=async(db,status)=>{await db.exec('alter table panda_records disable trigger user');await set(db,'nutrition_plans',PLAN,{status});await db.exec('alter table panda_records enable trigger user');};
const variants=async db=>structuredClone((await record(db,'nutrition_plans',PLAN)).data.variants);

async function sql({PGlite,bootstrap,migrations,root},pass){
 const text=migrations.find(([f])=>f===M55)?.[1];assert(text,'Migration 055 is missing');
 {const bare=await install(PGlite,bootstrap,migrations.filter(([f])=>f<'202612300045'));await assert.rejects(()=>bare.exec(text),/review migration 055/);await bare.exec('rollback');assert.equal(await n(bare,"information_schema.columns where table_name='reminder_settings' and column_name='meals'"),0);await bare.close();}
 const db=await install(PGlite,bootstrap,migrations.filter(([f])=>f<M55));await setup(db);
 await db.query("insert into panda_private.reminder_settings(client_id,steps,checkin) values($1,'17:00','10:00')",[E]);await db.query("insert into panda_private.reminder_sent(client_id,day,kind) values($1,'2026-06-01','nudge')",[E]);
 const all=async()=>JSON.stringify(await Promise.all(['panda_records order by kind,id','panda_accounts order by user_id','panda_private.reminder_sent'].map(async t=>(await db.query('select * from '+t)).rows))),was=await all();
 await db.exec(text);await db.exec(text);assert.equal(await all(),was);let r=await read(db,E);assert.deepEqual(r.times,{...OFF,steps:'17:00',checkin:'10:00'});assert(r.meals.every(m=>m.at===null));assert.equal(r.ramadan,null);
 const open=(await db.query("select p.proname f from pg_proc p where p.pronamespace='panda_private'::regnamespace and p.proname ~ '^(meal_|reminder_)' and (has_function_privilege('anon',p.oid,'execute') or has_function_privilege('authenticated',p.oid,'execute') or has_function_privilege('service_role',p.oid,'execute'))")).rows;assert.deepEqual(open,[]);
 for(const [role,f,on] of [['anon','panda_reminders()',false],['anon','panda_reminders_save(jsonb)',false],['authenticated','panda_reminders_save(jsonb)',true],['authenticated','panda_push_take(integer)',false],['service_role','panda_push_take(integer)',true]])assert.equal((await one(db,"select has_function_privilege($1,$2,'execute') p",[role,f])).p,on,role+' '+f);
 await db.exec('delete from panda_private.reminder_settings;delete from panda_private.reminder_sent');
 pass('Migration 055 stops when 045 is missing, installs over a running portal without changing a row or a reminder that is on, re-runs, and opens nothing to the API roles');

 // The coach's own words for a time.
 for(const [words,time] of [['07:30','07:30'],['7:30','07:30'],['12.30 pm','12:30'],['7 am','07:00'],['12 am','00:00'],['12:15 AM','00:15'],['8 P.M.','20:00'],['around 13:00','13:00'],['19:30-20:00','19:30'],['1:30','13:30'],['4:00','16:00'],['04:00','04:00'],['5:30','05:30'],['As planned',null],['',null],[null,null],['2 hours after training',null],['25:00',null],['12:75',null],['Meal 3',null],['150 g',null]])
  assert.equal((await one(db,'select left(panda_private.meal_time($1)::text,5) t',[words])).t,time,String(words));

 // Who can choose, and what is suggested. All three menus of the plan have the same four times.
 await set(db,'clients',E,{checkin_day:'Sunday',start_date:'2026-01-01'});for(const x of [S,P])await set(db,'clients',x,{start_date:'2026-01-01'});
 const original=await variants(db);assert.equal(original.length,3);
 for(const uid of [P,E]){r=await read(db,uid);assert.deepEqual(r.meals.map(m=>[m.slot,m.usual,m.at]),[['0730','07:30',null],['1230','12:30',null],['1600','16:00',null],['1930','19:30',null]]);assert.deepEqual(r.meals.map(m=>m.names.length),[1,1,1,1],'the same meal in three menus is named once');}
 assert.deepEqual((await read(db,S)).meals,[],'Starter');await refused(save(db,S,{meals:{'1230':'12:30'}}),'22023');
 // Starter with a plan left over from before; Pro without a published plan; a client who is paused.
 await set(db,'clients',S,{nutrition_id:PLAN});assert.deepEqual((await read(db,S)).meals,[]);
 await publish(db,'draft');assert.deepEqual((await read(db,P)).meals,[]);await refused(save(db,P,{meals:{'1230':'12:30'}}),'22023');await publish(db,'published');
 await set(db,'clients',P,{status:'paused'});assert.deepEqual((await read(db,P)).meals,[]);await refused(save(db,P,{meals:{'1230':'12:30'}}),'22023');await set(db,'clients',P,{status:'active'});
 // Times outside the hours of reminders, no time at all, and menus that differ.
 const v=structuredClone(original);v[0].meals[0].time='05:30';v[0].meals[3].time='22:30';v[1].meals.forEach(m=>{m.time='As planned';});v[2].meals=v[2].meals.slice(0,1).map(m=>({...m,name:'Late breakfast',time:'10:15'}));
 await set(db,'nutrition_plans',PLAN,{variants:v});r=await read(db,E);
 assert.deepEqual(r.meals.map(m=>[m.slot,m.usual]),[['0530','07:00'],['m1','08:00'],['1015','10:15'],['m2','12:00'],['1230','12:30'],['1600','16:00'],['m3','16:00'],['m4','20:00'],['2230','21:30']]);assert.equal(r.meals[2].names[0].name,'Late breakfast');
 await set(db,'nutrition_plans',PLAN,{variants:original});
 pass('Only Pro and Elite with a published nutrition plan can choose meals, all off; there is one line for each meal time of the plan, with the plan’s time as the suggestion, and one between 07:00 and 21:30 for a plan with other times or none');

 // Saving.
 r=await save(db,E,{meals:{'1230':'12:30','1930':'20:05'}});assert.deepEqual(r.meals.map(m=>m.at),[null,'12:30',null,'20:05']);r=await save(db,E,{steps:'17:00'});assert.equal(r.meals[1].at,'12:30','what is not named stays');
 r=await save(db,E,{meals:{'1230':null}});assert.deepEqual(r.meals.map(m=>m.at),[null,null,null,'20:05']);assert.equal(r.times.steps,'17:00');
 for(const bad of [{'1230':'06:59'},{'1230':'21:31'},{'1230':'24:00'},{'1230':'x'},{'1230':900},{'1230':true},{'1231':'12:30'},{lunch:'12:30'},'12:30',['12:30'],null])await refused(save(db,E,{meals:bad}),'22023');
 for(const bad of [{'1230':'06:59'},{'1230':'21:31'},{'1230':9},[]])await assert.rejects(()=>choose(db,E,{meals:bad}),/check constraint/);
 const now=r.today;r=await save(db,E,{ramadan:{from:shift(now,30),until:shift(now,59)}});assert.deepEqual(r.ramadan,{from:shift(now,30),until:shift(now,59)});assert.equal(r.resume_on,null);assert.equal(r.meals[3].at,'20:05');
 r=await save(db,E,{resume_on:shift(now,1)});assert(r.ramadan,'a pause for a day leaves it alone');r=await save(db,E,{resume_on:null});assert(r.ramadan);r=await save(db,E,{ramadan:null});assert.equal(r.ramadan,null);
 for(const [a,b] of [[0,0],[5,5],[6,5],[0,41],[380,401],[-9,0],[-50,-20]])await refused(save(db,E,{ramadan:{from:shift(now,a),until:shift(now,b)}}),'22023');for(const bad of [{},{from:now},{from:'x',until:'y'},{from:'2027-02-31',until:'2027-03-02'},'2027-02-08',7])await refused(save(db,E,{ramadan:bad}),'22023');
 await save(db,E,{ramadan:{from:shift(now,-10),until:shift(now,1)}});await db.query('update panda_private.reminder_settings set ramadan_from=$1,ramadan_until=$2',[shift(now,-30),now]);assert.equal((await read(db,E)).ramadan,null,'over');
 pass('A meal takes any minute from 07:00 to 21:30 and only meals of the client’s own plan; the pause for Ramadan has a first day and a day on which reminders start again, and is kept apart from the other pause');

 // When. 8 June 2026 is a Monday, 7 June a Sunday, the check-in day.
 await zone(db,E,'Asia/Dubai');const at=(t,d='2026-06-08')=>`${d}T${t}:00+04`,L='meal:1230',lunch={meals:{'1230':'12:30'}},may=(kind,t,d)=>left(db,E,kind,at(t,d));
 await choose(db,E,lunch);
 for(const [tz,utc] of [['Asia/Dubai','08:30'],['America/New_York','16:30'],['Asia/Kathmandu','06:45']]){await zone(db,E,tz);const m=await moments(db,E,L,tz,'2026-06-10T00:00:00Z',24);assert.deepEqual(m.map(x=>x.t.slice(11)),['12:30','12:35','12:40','12:45','12:50','12:55'],tz);assert.equal(new Date(m[0].at.replace(' ','T').replace(/([+-]\d\d)$/,'$1:00')).toISOString().slice(11,16),utc);}
 await zone(db,E,'Asia/Dubai');assert.equal(await may(L,'12:30'),3600);assert.equal(await may(L,'12:29'),null);assert.equal(await may(L,'13:00'),null);
 for(const m of ['0730','1600','1930','m2','9999'])assert.equal(await may('meal:'+m,'12:30'),null,'not chosen: '+m);
 await choose(db,E,{meals:{'1930':'21:30'}});assert.equal(await left(db,E,'meal:1930',at('21:45')),900,'never on a phone after 22:00');await choose(db,E,lunch);
 // Whose, and pauses.
 for(const status of ['onboarding','paused','archived']){await set(db,'clients',E,{status});assert.equal(await may(L,'12:30'),null,status);}await set(db,'clients',E,{status:'active'});
 for(const [col,off,on] of [['active','false','true'],['must_change_password','true','false'],['access_expires_on',"'2026-06-07'",'null']]){await db.query(`update panda_accounts set ${col}=${off} where user_id=$1`,[E]);assert.equal(await may(L,'12:30'),null,col);await db.query(`update panda_accounts set ${col}=${on} where user_id=$1`,[E]);}
 const pkg=(await record(db,'clients',E)).data.package_id;await set(db,'clients',E,{package_id:'essential'});assert.equal(await may(L,'12:30'),null,'no nutrition in the package');await set(db,'clients',E,{package_id:pkg});await zone(db,E,'Asia/Dubai');
 await publish(db,'draft');assert.equal(await may(L,'12:30'),null,'no plan');await publish(db,'published');
 await choose(db,E,{...lunch,resume_on:'2026-06-09'});assert.equal(await may(L,'12:30'),null,'paused');assert(await may(L,'12:30','2026-06-09'));
 await choose(db,E,{...lunch,steps:'09:00',ramadan:['2026-06-09','2026-07-08']});for(const [d,yes] of [['2026-06-08',true],['2026-06-09',false],['2026-06-20',false],['2026-07-07',false],['2026-07-08',true]]){assert.equal(await may(L,'12:30',d)!==null,yes,'Ramadan '+d);assert.equal(await may('steps','09:00',d)!==null,yes,'all reminders rest '+d);}
 pass('A meal reminder comes at its time on the client’s own clock, for 30 minutes and never after 22:00; none for paused, expired or switched-off clients, without nutrition in the package or a published plan, during a pause or in Ramadan, when all reminders rest and then start again by themselves');

 // Logged or not, in the menu that counts today.
 await choose(db,E,lunch);const log=(meals,o={})=>db.query("insert into panda_days(client_id,day,meals,busy,variant) values($1,'2026-06-08',$2,$3,$4) on conflict (client_id,day) do update set meals=excluded.meals,busy=excluded.busy,variant=excluded.variant",[E,JSON.stringify(meals),!!o.busy,o.variant||null]);
 for(const a of ['followed','swapped','missed']){await log({lunch:a});assert.equal(await may(L,'12:30'),null,a);}await log({breakfast:'followed',snack:'missed',dinner:'swapped'});assert(await may(L,'12:30'),'the others do not matter');
 const two=structuredClone(original);two[1].meals=two[1].meals.filter(m=>m.id!=='lunch');await set(db,'nutrition_plans',PLAN,{variants:two});
 await log({});assert(await may(L,'12:30'));await log({},{variant:two[1].id});assert.equal(await may(L,'12:30'),null,'the menu of today has no meal then');await set(db,'nutrition_plans',PLAN,{variants:original});
 // Busy Day: two of the four are enough.
 await log({breakfast:'followed'},{busy:true});assert(await may(L,'12:30'));await log({breakfast:'followed',snack:'missed'},{busy:true});assert(await may(L,'12:30'));await log({breakfast:'followed',dinner:'swapped'},{busy:true});assert.equal(await may(L,'12:30'),null);
 await db.exec('delete from panda_days');
 pass('Only while that meal has no answer in today’s menu (missed is an answer); on a Busy Day only until its smaller number of meals is reached');

 // The limits: 3 meals and 2 others. Four meals, all chosen.
 const four={meals:{'0730':'07:30','1230':'12:30','1600':'16:00','1930':'19:30'}};await choose(db,E,{...four,supplements:'09:00',steps:'17:00',log:'20:30'});
 await sent(db,E,'meal:0730',at('07:30'));assert.equal(await may('meal:0730','07:35'),null,'the same one twice');assert(await may('supplements','09:00'),'an hour and a half later');await sent(db,E,'supplements',at('09:00'));
 assert(await may(L,'12:30'));await sent(db,E,L,at('12:30'));assert(await may('meal:1600','16:00'));await sent(db,E,'meal:1600',at('16:00'));assert.equal(await may('meal:1930','19:30'),null,'a fourth');assert(await may('meal:1930','19:30','2026-06-09'),'the next day');
 assert(await may('steps','17:00'),'three meals take nothing from the others');await sent(db,E,'steps',at('17:00'));assert.equal(await may('log','20:30'),null,'a third of the others');
 await forget(db);await sent(db,E,'supplements',at('09:00'));await sent(db,E,'steps',at('10:00'));assert(await may(L,'12:30'),'two others take nothing from the meals');
 // Two within 30 minutes: one.
 for(const [gap,meal,other,yes] of [[0,'12:30','12:30',false],[30,'12:30','13:00',false],[31,'12:30','13:01',true],[60,'12:30','13:30',true]]){
  await forget(db);await choose(db,E,{meals:{'1230':meal,'1600':other}});await sent(db,E,L,at(meal));assert.equal(await may('meal:1600',other)!==null,yes,`two meals, ${gap} minutes`);
  await choose(db,E,{meals:{'1230':meal},steps:other});assert.equal(await may('steps',other)!==null,yes,`a meal, then another, ${gap} minutes`);
  if(!yes)assert.equal(await left(db,E,'steps',at(other).replace(/T(..):(..)/,(_,h,m)=>`T${h}:${String(+m+29).padStart(2,'0')}`)),null,'not later either');
  await forget(db);await choose(db,E,{steps:meal,meals:{'1230':other}});await sent(db,E,'steps',at(meal));assert.equal(await may(L,other)!==null,yes,`another, then a meal, ${gap} minutes`);
 }
 // As before without a meal: the others among themselves.
 await forget(db);await choose(db,E,{supplements:'09:00',steps:'09:00',log:'09:00'});await sent(db,E,'supplements',at('09:00'));assert(await may('steps','09:00'));
 // The check-in goes first, also when it is due a little later, and only while it is open.
 const sun='2026-06-07';for(const [checkin,yes] of [['12:00',true],['12:30',false],['13:00',false],['13:30',true],['11:30',true]]){await forget(db);await choose(db,E,{...lunch,checkin});assert.equal(await may(L,'12:30',sun)!==null,yes,'the check-in at '+checkin);assert(await may('checkin',checkin,sun),'the check-in itself');}
 await forget(db);await choose(db,E,{...lunch,checkin:'12:00'});assert.equal(await left(db,E,L,at('12:10',sun)),null);await sent(db,E,'checkin',at('12:00',sun));assert.equal(await may(L,'12:30',sun),null,'30 minutes after the check-in');
 await forget(db);await choose(db,E,{...lunch,checkin:'13:00'});assert(await may(L,'12:30'),'not its day');await db.exec('alter table panda_records disable trigger user');await db.query("insert into panda_records(kind,id,owner_id,data) values('checkins','this',$1,$2)",[E,JSON.stringify({id:'this',client_id:E,week:'2026-06-01',date:'2026-06-01',status:'submitted'})]);assert(await may(L,'12:30',sun),'sent already');await db.exec("delete from panda_records where kind='checkins';alter table panda_records enable trigger user");
 pass('At most 3 meals a day and still 2 others, neither takes from the other; of a meal and another reminder within 30 minutes only the earlier one is sent, the other does not follow later, and the weekly check-in always goes first');

 // The coach changes the plan.
 await forget(db);await choose(db,E,{meals:{'1230':'12:45','1930':'20:00'}});const moved=structuredClone(original);for(const x of moved)x.meals.find(m=>m.id==='lunch').time='13:00';await set(db,'nutrition_plans',PLAN,{variants:moved});
 r=await read(db,E);assert.deepEqual(r.meals.map(m=>[m.slot,m.at]),[['0730',null],['1300','12:45'],['1600',null],['1930','20:00']],'the choice goes with the meal, at the client’s time');assert(await may(L,'12:45'));await log({lunch:'followed'});assert.equal(await may(L,'12:45'),null);await db.exec('delete from panda_days');
 for(const x of moved)x.meals.find(m=>m.id==='lunch').time='14:15';await set(db,'nutrition_plans',PLAN,{variants:moved});r=await read(db,E);assert.deepEqual(r.meals.map(m=>m.at),[null,null,null,'20:00'],'too far away: it rests');assert.equal(await may(L,'12:45'),null);
 await set(db,'nutrition_plans',PLAN,{variants:original});assert.equal((await read(db,E)).meals[1].at,'12:45','and is back with the meal');
 // One choice never becomes two, and changing one leaves nothing of the old one behind.
 const split=structuredClone(original);for(const x of split)x.meals.splice(1,1,{...x.meals[1],id:'early',time:'12:00'},{...x.meals[1],id:'late',time:'13:30'});await set(db,'nutrition_plans',PLAN,{variants:split});r=await read(db,E);assert.deepEqual(r.meals.map(m=>m.at),[null,'12:45',null,null,'20:00']);
 r=await save(db,E,{meals:{'1200':null}});assert.deepEqual(r.meals.map(m=>m.at),[null,null,null,null,'20:00']);r=await save(db,E,{meals:{'1330':'13:30'}});assert.deepEqual(r.meals.map(m=>m.at),[null,null,'13:30',null,'20:00']);assert.deepEqual((await one(db,'select meals m from panda_private.reminder_settings')).m,{'1330':'13:30','1930':'20:00'});
 await set(db,'nutrition_plans',PLAN,{variants:original});
 pass('When the coach moves a meal by up to 90 minutes the client’s choice goes with it; a choice that fits no meal rests, sends nothing and is back when the meal is');

 // From the schedule to the device, with the real clock.
 await forget(db);const clock=await daytime(db);assert(clock,'a zone in daytime');if(clock.secs<20)await new Promise(x=>setTimeout(x,(clock.secs+1)*1000));const {tz,half:begun}=await daytime(db),half=begun.slice(0,5);await set(db,'clients',E,{timezone:tz});
 const queue=async()=>(await one(db,'select panda_private.reminder_queue() n')).n,a=await device(db,E);
 await choose(db,E,{meals:{'1230':half,'1600':half},steps:half,supplements:half});assert.equal(await queue(),4);let rows=await take(db);
 assert.equal(rows.length,1,'four at once: one');assert.equal(rows[0].ref,'meal');assert.match(rows[0].url,/^#\/nutrition\?meal=[23]$/);assert(rows[0].ttl>0&&rows[0].ttl<=3600);assert.deepEqual(Object.keys(rows[0]).sort(),['devices','event','id','ref','role','ttl','url','version']);assert.doesNotMatch(JSON.stringify({...rows[0],devices:[]}),/lunch|snack|chicken|1230|1600|kcal/i,'nothing about the meal');
 for(let i=0;i<3;i++){assert.equal(await queue(),0);assert.deepEqual(await take(db),[]);}
 // Not reached: tried again, and not counted twice. Logged in the meantime: not tried again.
 await done(db,rows[0],[],true);await db.exec("update panda_private.push_queue set due_at=now()-interval '1 second'");rows=await take(db);assert.equal(rows.length,1);assert.equal(await n(db,'panda_private.reminder_sent'),1);
 await done(db,rows[0],[],true);await db.exec("update panda_private.push_queue set due_at=now()-interval '1 second'");const st=(await today(db,E)).today;await send(db,E,st.plan.meals.map(key=>({id:crypto.randomUUID(),day:st.day,item:'meal',key,value:'followed'})));assert.deepEqual(await take(db),[]);assert.equal(await n(db,'panda_private.push_queue'),0);
 await forget(db);await choose(db,E,{meals:{'1230':half}});assert.equal(await queue(),0,'logged');await send(db,E,[{id:crypto.randomUUID(),day:st.day,item:'meal',key:'lunch',value:null}]);assert.equal(await queue(),1);await send(db,E,[{id:crypto.randomUUID(),day:st.day,item:'meal',key:'lunch',value:'swapped'}]);assert.deepEqual(await take(db),[],'logged just before sending');assert.equal(await n(db,'panda_private.reminder_sent'),0);
 await db.query('delete from panda_private.push_subscriptions where id=$1',[a]);
 pass('A meal and three others due at once become one notification with the place of the meal to open, and nothing else about it; it is asked again just before sending, and never sent twice');

 // The hello after two quiet days (045) follows a client whose only reminders are for meals.
 await db.exec('delete from panda_days;delete from panda_private.reminder_sent');await db.query("update panda_accounts set created_at='2026-01-01' where user_id=$1",[E]);await db.exec("update panda_private.overview_settings set counts_from='2026-01-01'");await zone(db,E,'Asia/Dubai');await choose(db,E,lunch);
 await db.query("insert into panda_days(client_id,day,workout,score,plan) values($1,'2026-06-05',true,50,'{\"workout\":[\"x\"]}')",[E]);assert(await may('nudge','10:00'));assert.equal(await may('nudge','10:00','2026-06-07'),null);await choose(db,E,{});assert.equal(await may('nudge','10:00'),null,'nothing chosen');
 // "Delete client and all data".
 await choose(db,E,four);await sent(db,E,L,at('12:30'));await choose(db,P,lunch);await as(db,COACH,()=>db.query('select panda_delete_client($1,$2)',[E,'Client E']));assert.equal(await n(db,'panda_private.reminder_sent'),0);assert.equal(await n(db,'panda_private.reminder_settings'),1);
 await db.close();
 pass('Meal reminders count as reminders for the hello after two quiet days, and "Delete client and all data" removes them');

 // The words.
 const {createHandler,TEXT}=await import(pathToFileURL(path.join(root,'supabase/functions/panda-push/handler.js')).href),words=TEXT['client.reminder.meal'];assert(createHandler);
 assert.equal(words.en,'Time for your next meal. Your plan is ready.');assert(/[\u0600-\u06ff]/.test(words.ar));assert.doesNotMatch(words.en,/miss|forgot|fail|late\b|still|calorie|kcal|\d/i);assert(!Object.keys(TEXT).some(k=>/reminder\.meal:/.test(k)));
 pass('The text is the owner’s: "Time for your next meal. Your plan is ready.", with no food, number or reproach');
}

async function ui({PGlite,bootstrap,migrations,root},html,pass){
 const db=await install(PGlite,bootstrap,migrations);await setup(db);const {open,windows}=phones(db,html);
 const plan=await variants(db);for(const x of plan)x.meals[1].time='12:40';await set(db,'nutrition_plans',PLAN,{variants:plan});
 try{
  const p=await open(P,'client.p');await until(()=>p.$('.today-ring'),'Home');const day=(await today(db,P)).today.day,saved=()=>until(()=>/Saved/.test(p.text()),'saved');
  // Settings: a line for each meal, off, with the plan's time.
  await p.settings();await until(()=>p.$('[data-remind-meals]'),'the meals');assert.deepEqual(p.all('[data-remind-meal]').map(x=>[x.dataset.remindMeal,x.checked]),[['0730',false],['1240',false],['1600',false],['1930',false]]);
  assert.deepEqual(p.all('[data-remind-meals] .remind-row>.caption').map(x=>x.textContent),['07:30','12:40','16:00','19:30']);assert.match(p.$(row('meal-1240')).textContent,/Meal 2.*Lunch/);assert.match(p.text(),/At most 2 a day, and 3 more for meals/);assert(!p.$('.remind-ramadan'),'nothing to pause yet');
  p.$(row('meal-1240')+' input').focus();p.change('[data-remind-meal="1240"]',true);assert.equal(p.$('[data-remind-meal-time="1240"]').value,'12:40','the time from the plan, at once');assert.equal(p.w.document.activeElement.dataset.remindMeal,'1240','the focus stays');await saved();
  p.change('[data-remind-meal-time="1240"]','13:00');await saved();let r=await read(db,P);assert.deepEqual(r.meals.map(m=>m.at),[null,'13:00',null,null]);assert.deepEqual(r.times,{supplements:null,steps:null,log:null},'nothing else was switched on');
  assert([...p.$('[data-remind-meal-time="1240"]').options].some(x=>x.value==='12:40'),'the plan’s time can be chosen again');
  p.change('[data-remind-meal="0730"]',true);p.change('[data-remind-meal="0730"]',false);await until(()=>calls(p,'panda_reminders_save')===4,'all saved');await tick(80);assert.deepEqual((await read(db,P)).meals.map(m=>m.at),[null,'13:00',null,null]);
  for(const x of p.all('[data-reminders] select,[data-reminders] input'))assert((x.labels?.[0]?.textContent||x.closest('.field')?.textContent||'').trim(),x.outerHTML);
  pass('Settings has a line for each meal of the plan, off, with the plan’s time as the first choice; a choice and another time show at once and are saved');

  // Ramadan: one tap, expected dates, other dates, cancelled. The other pause stays its own.
  const f=new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn',{month:'numeric',timeZone:'UTC'}),ninth=d=>f.formatToParts(new Date(d+'T12:00:00Z')).find(x=>x.type==='month').value==='9';let from=day;while(!ninth(from))from=shift(from,1);let until_=from;while(ninth(until_))until_=shift(until_,1);
  assert(p.$('.remind-ramadan h4').textContent.includes('Pause for Ramadan'));assert.match(p.$('.remind-ramadan').textContent,/Expected dates/);p.press('ramadan');await saved();r=await read(db,P);assert.deepEqual(r.ramadan,{from,until:until_});assert.equal(r.resume_on,null);assert(p.$('[data-remind="day"]'),'the other pause is still there');
  p.press('day');await saved();assert.deepEqual((await read(db,P)).ramadan,{from,until:until_});p.press('resume');await saved();
  p.press('dates');const change=(a,b)=>{const g=p.$('[data-remind-ramadan]');g.elements.namedItem('from').value=a;g.elements.namedItem('until').value=b;g.dispatchEvent(new p.w.Event('submit',{bubbles:true,cancelable:true}));};
  for(const [a,b] of [['',until_],[until_,from],[from,shift(from,41)],[shift(day,-9),day]]){change(a,b);assert.match(p.$('.remind-ramadan .form-error').textContent,/Check the two dates/);}
  change(shift(day,-1),shift(day,28));await saved();assert.match(p.$('.remind-ramadan').textContent,/Paused for Ramadan/);assert.deepEqual((await read(db,P)).ramadan,{from:shift(day,-1),until:shift(day,28)});
  p.press('no-ramadan');await saved();assert.equal((await read(db,P)).ramadan,null);assert(p.$('[data-remind="ramadan"]'));
  pass('"Pause for Ramadan" has its own heading and button: one tap takes the expected dates, they can be changed or the pause cancelled, and the pause for a day leaves it alone');

  // Eat: the way to the settings, without asking the server for them.
  const asked=calls(p,'panda_reminders');p.w.location.hash='#/nutrition';await until(()=>p.$('[data-remind="meals"]'),'the row on Eat');assert.match(p.$('[data-remind="meals"]').textContent,/pause for Ramadan/);assert.equal(calls(p,'panda_reminders'),asked);assert(!p.$('.is-next'));
  p.press('meals');await until(()=>p.w.location.hash==='#/settings'&&p.$('[data-remind-meals]'),'Settings');
  // A tap on the notification, from another page.
  const views=[];p.w.HTMLElement.prototype.scrollIntoView=function(){if(this.matches('.eat-meal'))views.push([...this.parentElement.children].indexOf(this)+1);};
  await p.w.PandaPush.open('#/nutrition?meal=2');await until(()=>views.length,'the meal in view');assert.equal(p.w.location.hash,'#/nutrition');assert.deepEqual(views,[2]);
  const next=()=>p.$('.eat-meal.is-next');assert.equal(p.all('.is-next').length,1);assert.match(next().textContent,/Next meal.*Lunch/s);assert.equal(next().querySelectorAll('[data-today="meal"]').length,3,'ready to log');assert.equal(p.w.document.activeElement,next());assert.deepEqual((await today(db,P)).today.meals,{},'nothing is logged by the tap');
  // On Eat already, looking at another menu: back to today's.
  p.$('.meal-day-tabs .tab:nth-child(2)').click();await until(()=>!next(),'another menu');await p.w.PandaPush.open('#/nutrition?meal=3');await until(()=>views.length===2,'the other meal');assert.deepEqual(views,[2,3]);assert.match(next().textContent,/Snack/);
  next().querySelector('[data-value="followed"]').click();await until(()=>next().querySelector('[aria-pressed="true"]'),'logged');await p.w.PandaToday.settle(3000);assert.deepEqual((await today(db,P)).today.meals,{snack:'followed'});
  p.w.location.hash='#/dashboard';await until(()=>p.$('.today-ring'),'Home');p.w.location.hash='#/nutrition';await until(()=>p.$('.eat-meal'),'Eat');await tick(150);assert(!next(),'the mark is gone');
  // A place the menu does not have, and an address that is not the portal's.
  await p.w.PandaPush.open('#/nutrition?meal=12');await tick(150);assert(!next()&&p.$('.eat-meal'));p.w.location.hash='#/progress';await tick(100);await p.w.PandaPush.open('#/nutrition?meal=2&x=1');await tick(100);assert.equal(p.w.location.hash,'#/progress');
  pass('A tap on the notification opens Eat at today’s menu with that meal marked, in view and ready to log, from any page or another menu; it logs nothing by itself, and the mark is gone after leaving Eat');

  // Starter has none of it.
  const s=await open(S,'client.s');await s.settings();await until(()=>s.$('[data-remind-row]'),'reminders');assert(!s.$('[data-remind-meals]'));assert.match(s.text(),/At most 2 a day, never between/);
  // A database without 055 answers without meals and Ramadan.
  await save(db,E,{steps:'17:00'});const e=await open(E,'client.e');e.w.fetch=(f0=>async(u,o)=>{const a=await f0(u,o);if(!/panda_reminders$/.test(new URL(u).pathname))return a;const x=JSON.parse(await a.text());delete x.meals;delete x.ramadan;return {...a,text:async()=>JSON.stringify(x)};})(e.w.fetch);await e.settings();await until(()=>e.$('[data-remind-row]'),'as before');assert(!e.$('[data-remind-meals]')&&!e.$('.remind-ramadan')&&e.$('[data-remind="day"]'));
  pass('Starter sees no meals; with an older database the settings stay as they were');

  // Arabic.
  p.w.PandaExperience.set('language','ar');await p.settings();await until(()=>p.$('[data-remind-meals]'),'Arabic');p.press('ramadan');await until(()=>/تم الحفظ/.test(p.text()),'saved');p.press('dates');
  const english=el=>{const copy=el.cloneNode(true);copy.querySelectorAll('bdi').forEach(x=>x.remove());return copy.textContent.match(/[A-Za-z]{2,}/g);};assert.equal(english(p.$('[data-reminders]')),null);p.press('day');await until(()=>/تم الحفظ/.test(p.text()),'saved');
  p.w.location.hash='#/nutrition';await until(()=>p.$('[data-remind="meals"]'),'Eat');assert.equal(english(p.$('[data-remind="meals"]')),null);await p.w.PandaPush.open('#/nutrition?meal=1');await until(()=>next(),'marked');assert.equal(english(p.$('.eat-next')),null);
  const guide=fs.readFileSync(path.join(root,'docs/DEPLOY.md'),'utf8');assert(guide.includes('حان وقت وجبتك التالية. خطتك جاهزة.'));
  for(const x of windows)assert.deepEqual(x.errors,[]);
  pass('Meal reminders, the pause and the mark on Eat are in Arabic (DRAFT, listed in DEPLOY.md)');
 }finally{await tick(250);for(const x of windows)x.close?.();await db.close();}
}
module.exports={sql,ui};
