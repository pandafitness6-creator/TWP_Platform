// The weekly check-in in one short form (migration 048, 25-checkin.js): what the database accepts, the numbers of a week, the client's
// form in a real browser on a phone (nothing that was filled in is lost), and the coach's page with the reply. Called from verify.cjs.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {helpers:{as,one,install,record,definition}}=require('./client-intake.cjs');
const {helpers:{setup,S,P,E,COACH,shift}}=require('./today.cjs');
const {stage}=require('./layout.cjs');
const {helpers:{small}}=require('./phone.cjs');
const M48='202612310048_short_checkin.sql';
const save=(db,uid,changes)=>as(db,uid,()=>db.query('select panda_save($1::jsonb,$2)',[JSON.stringify(changes),'Submitted weekly check-in']));
const week=(db,uid,client,d=null)=>as(db,uid,async()=>(await one(db,'select panda_checkin_week($1,$2) r',[client,d])).r);
const set=(db,id,data)=>db.query("update panda_records set data=data||$2::jsonb,revision=revision+1 where kind='clients' and id=$1",[id,JSON.stringify(data)]);
const put=(db,kind,id,uid,x)=>db.query('insert into panda_records(kind,id,owner_id,data) values($1,$2,$3,$4)',[kind,id,uid,JSON.stringify({id,client_id:uid,...x})]);
const refused=(promise,why)=>assert.rejects(promise,e=>{assert.match(e.message,why);return true;});
const old=(id,uid,d,extra={})=>({id,client_id:uid,date:d,week:d,weight:83,adherence:80,energy:4,sleep_hours:7.5,sleep_quality:4,hunger:3,digestion:4,stress:2,training_days:3,training:'Good week',nutrition:'Fine',wins:'',challenges:'',questions:'May I swap lunch?',status:'submitted',coach_feedback:'',...extra});
// One finished day as the Today card leaves it, with the plan it had.
async function day(db,uid,d,{meals={},pills=0,workout=false,steps=null,busy=false}={}){
 const plan=(await one(db,'select panda_private.day_plan($1,$2) p',[uid,d])).p,answers=Object.fromEntries(Object.entries(meals).map(([i,v])=>[plan.meals[i],v]));
 if(Object.keys(answers).length||pills||workout||busy)await db.query('insert into panda_days(client_id,day,busy,meals,supplements,workout,plan) values($1,$2,$3,$4,$5,$6,$7)',[uid,d,busy,JSON.stringify(answers),JSON.stringify(Object.fromEntries(plan.supplements.slice(0,pills).map(x=>[x.k,true]))),workout,JSON.stringify(plan)]);
 if(steps!==null)await put(db,'activity','act_'+d+uid.slice(-2),uid,{date:d,water:0,steps,cardio:0,sleep:0,habits:{},notes:''});
 return plan;
}

async function sql({PGlite,bootstrap,migrations},pass){
 const text=migrations.find(([f])=>f===M48)?.[1];assert(text,'Migration 048 is missing');
 {const bare=await install(PGlite,bootstrap,migrations.filter(([f])=>f<'202612290043'));await assert.rejects(()=>bare.exec(text),/review migration 048/);await bare.exec('rollback');await bare.close();}
 const db=await install(PGlite,bootstrap,migrations.filter(([f])=>f<M48));await db.exec("set timezone='UTC'");await setup(db);const today=(await one(db,'select current_date::text d')).d;
 for(const x of [S,P,E])await set(db,x,{start_date:shift(today,-60),end_date:shift(today,60),timezone:'UTC'});
 await put(db,'checkins','first',E,old('first',E,shift(today,-21),{status:'reviewed',coach_feedback:'Yes'}));
 const all=async()=>JSON.stringify((await db.query('select * from panda_records order by kind,id')).rows),was=await all();
 await db.exec(text);const def=await definition(db,'public.panda_save(jsonb,text)');await db.exec(text);assert.equal(await definition(db,'public.panda_save(jsonb,text)'),def);assert.equal(await all(),was);
 for(const [role,f,on] of [['anon','panda_checkin_week(uuid,date)',false],['authenticated','panda_checkin_week(uuid,date)',true],['authenticated','panda_private.checkin_numbers(uuid,date,date,date,date)',false]])assert.equal((await one(db,"select has_function_privilege($1,$2,'execute') p",[role,f])).p,on,role+' '+f);
 pass('Migration 048 stops without 043, changes no record and re-runs; the numbers of a week are for signed-in accounts only');

 // The short form, in one save with its weight; the first form as before.
 const short=(id,extra={})=>({id,client_id:E,week:today,date:today,form:2,feeling:4,note:'Travelled on Monday',photos:['photo_1'],measurement_id:'m1',status:'submitted',coach_feedback:'',reviewed_at:null,...extra}),change=(data,revision=0)=>[{kind:'checkins',id:data.id,data,revision}];
 for(const [extra,why] of [[{feeling:0},/how you feel/],[{feeling:2.5},/how you feel/],[{feeling:undefined},/how you feel/],[{note:7},/note/],[{note:'x'.repeat(6001)},/note/],[{photos:'photo_1'},/Invalid check-in/],[{photos:Array(13).fill('x')},/12 photos/],[{photos:[{}]},/12 photos/],[{weight:80},/Invalid check-in/],[{adherence:0},/Invalid check-in/],[{measurement_id:5},/Invalid check-in/],[{status:'reviewed'},/protected/],[{coach_feedback:'Hi'},/protected/],[{coach_private:'x'},/Private feedback/],[{week:null},/week/],[{form:3},/rating/],[{form:undefined},/rating/]])
  await refused(save(db,E,change(short('bad',extra))),why);
 await save(db,E,[{kind:'measurements',id:'m1',data:{id:'m1',client_id:E,date:today,values:{weight:81.4},notes:''},revision:0},...change(short('c1'))]);
 assert.deepEqual((await record(db,'checkins','c1')).data,JSON.parse(JSON.stringify(short('c1'))),'nothing is copied into it');
 await refused(save(db,E,change(short('c2'))),/already exists for this week/);await refused(save(db,E,change({...short('c1'),note:'Other'},1)),/read-only/);await refused(save(db,E,[{kind:'checkins',id:'c1',data:null,revision:1}]),/cannot be removed/);
 await refused(save(db,E,change(old('c3',E,shift(today,-14),{energy:9}))),/rating/);await save(db,E,change(old('c3',E,shift(today,-14))));
 const answered={...short('c1'),status:'reviewed',coach_feedback:'Well done',reviewed_at:today};
 await refused(save(db,COACH,change({...answered,note:'Changed'},1)),/cannot be changed/);await refused(save(db,COACH,change({...old('c1',E,today),status:'reviewed'},1)),/cannot be changed/);
 await save(db,COACH,change(answered,1));assert.equal((await record(db,'checkins','c1')).data.coach_feedback,'Well done');
 pass('The short check-in holds only how the client feels, a note, and which photos and weight belong to it; the coach can answer but not change it, there is one a week, and the first form is still accepted with its own rules');

 // The numbers: Monday to Sunday or any other 7 days.
 const at=n=>shift(today,-n);
 await day(db,E,at(1),{meals:{0:'followed',1:'missed'},pills:4,workout:true,steps:9000});
 await day(db,E,at(2),{meals:{0:'swapped',1:'followed'},steps:7000});
 await day(db,E,at(3),{pills:2,steps:0});
 const plan=await day(db,E,at(9),{meals:{0:'missed'}}),daily=plan.meals.length,pills=plan.supplements.length;assert.equal(pills,4);
 await put(db,'activity','act_today',E,{date:today,water:0,steps:500,cardio:0,sleep:0,habits:{},notes:''});
 let r=await week(db,E,null);assert.equal(r.client_id,E);assert.equal(r.day,today);assert.deepEqual([r.this.from,r.this.to,r.last.from,r.last.to],[at(6),today,at(13),at(7)]);
 assert.deepEqual(r.this.meals,{done:3,answered:4,planned:7*daily,days:2});assert.deepEqual(r.this.supplements,{taken:6,planned:8,days:2});
 assert.deepEqual(r.this.steps,{average:8000,days:2,target:plan.steps},'today is not over: 500 steps do not pull the average down; 0 steps is not logged');assert.deepEqual(r.this.workouts,{done:1,planned:7});
 assert.deepEqual(r.last.meals,{done:0,answered:1,planned:7*daily,days:1},'a week with only missed meals is really 0%');assert.deepEqual(r.last.supplements,{taken:0,planned:0,days:0},'not logged');assert.deepEqual(r.last.steps,{average:null,days:0,target:plan.steps});assert.deepEqual(r.last.workouts,{done:0,planned:7});
 await db.query("update panda_records set data=data||'{\"steps\":20000}' where id='act_today'");assert.deepEqual((await week(db,E,E)).this.steps,{average:12000,days:3,target:plan.steps},'the target is reached: today counts');
 // A Busy Day asks for less; days before the start are not asked for; an area without a plan is absent.
 await day(db,E,at(4),{busy:true});r=await week(db,E,null);assert.equal(r.this.workouts.planned,6);assert.equal(r.this.meals.planned,6*daily+plan.busy.meals);
 await set(db,E,{start_date:at(2)});r=await week(db,E,null);assert.equal(r.this.workouts.planned,4,'the 3 days since, and the one that was logged before');assert.deepEqual(r.last.workouts,{done:0,planned:1});assert.equal(r.last.meals.answered,1,'what was logged before the start still shows');
 await db.query("delete from panda_records where kind='supplements' and id=$1",[E]);await db.query('delete from panda_days where client_id=$1',[E]);r=await week(db,E,null);assert.equal(r.this.supplements,undefined);
 await refused(week(db,E,null,shift(today,2)),/earlier date/);await refused(week(db,E,P),/Access denied/);await refused(week(db,P,null),/Access denied/);await refused(week(db,S,E),/Access denied/);
 assert.equal((await week(db,COACH,E,at(7))).this.to,at(7));await refused(week(db,COACH,crypto.randomUUID()),/not found/);
 pass('The numbers of a week come from the daily log: meals of those answered, supplements of the days they were ticked, steps of the days with steps, workouts done of planned; what nobody logged is marked as such, never 0%, and only the client and the coach can read them');
 await db.close();
}

// A photo file with its small copy, as PandaMedia.upload leaves them in Storage.
async function store(db,uid){const name=uid+'/'+crypto.randomUUID();await as(db,uid,()=>db.query("insert into storage.objects(bucket_id,name) values('progress-photos',$1),('progress-photos',$2)",[name+'.jpg',name+'.thumb.jpg']));return name+'.jpg';}
const PNG='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
async function data({PGlite,bootstrap,migrations}){
 const db=await install(PGlite,bootstrap,migrations);await db.exec("set timezone='UTC'");await setup(db);const today=(await one(db,'select current_date::text d')).d,at=n=>shift(today,-n);
 for(const [uid,name] of [[E,'Alexandria Montgomery'],[P,'Petra Pro']])await set(db,uid,{name,start_date:at(60),end_date:shift(today,60),timezone:'UTC',goal_weight:72,onboarding:{profile:true,guidelines:true,plans:true}});
 await db.query("insert into panda_records(kind,id,owner_id,data) select 'client_intake',$1,$2,$3",[E,E,JSON.stringify(require('./client-intake.cjs').helpers.filled(E))]);
 await put(db,'measurements','m_old',E,{date:at(9),values:{weight:82.4,waist:88},notes:''});await put(db,'checkins','c_old',E,old('c_old',E,at(8),{status:'reviewed',coach_feedback:'Keep the lunch as it is'}));
 const file=await store(db,E);await save(db,E,[{kind:'photos',id:'p_front',data:{id:'p_front',client_id:E,date:at(8),pose:'Front',path:file},revision:0}]);
 await day(db,E,at(1),{meals:{0:'followed',1:'missed'},steps:9000});await day(db,E,at(8),{pills:4});
 // Petra's package has no check-in any more, but this one still waits. It is the oldest.
 await put(db,'checkins','c_petra',P,old('c_petra',P,at(7)));
 await one(db,'select panda_private.health_log_switch(true,true) r');
 return db;
}
const tapOn=(page,q)=>page.eval(`(()=>{const el=document.querySelector(${JSON.stringify(q)});if(!el)throw Error('nothing to tap: '+${JSON.stringify(q)});el.click();})()`);
const type=(page,name,value)=>page.eval(`(()=>{const el=document.querySelector('[name=${name}]');el.value=${JSON.stringify(value)};el.dispatchEvent(new Event('input',{bubbles:true}));})()`);
const text=(page,q='#main')=>page.eval(`document.querySelector(${JSON.stringify(q)})?.innerText||''`);

async function ui({PGlite,bootstrap,migrations,root},html,pass){
 const net={down:false},s=await stage({PGlite,bootstrap,migrations,root},html,{data,route:async(db,user,address,body)=>address==='/test/store'?[200,{path:await store(db,user)}]:net.down&&/\/rpc\/panda_save$/.test(address)?[503,{message:'down'}]:/\/storage\/v1\/object\/sign/.test(address)?[200,(body?.paths||[]).map(p=>({path:p,signedURL:'/none'}))]:null});
 assert(s,'This check needs Google Chrome or Microsoft Edge.');
 const db=s.db,rows=kind=>s.run(async()=>(await db.query("select id,data from panda_records where kind=$1 and owner_id=$2 order by data->>'date'",[kind,E])).rows.map(x=>x.data)),today=(await one(db,'select current_date::text d')).d;
 const open=(language,width=390)=>s.open(language,{user:E,start:'#/checkins',ready:"!!document.querySelector('#main .week-numbers')&&PandaServices.online",width,height:844,mobile:true});
 const sizes=async(page,label,scope='#main')=>{for(const w of [360,390]){await page.size(w,844);assert.deepEqual(await page.eval(`(${small})(${JSON.stringify(scope)})`),[],label+' at '+w);assert.deepEqual(await page.inspect(scope),[],label+' at '+w);assert.equal(await page.eval('document.documentElement.scrollWidth<=document.documentElement.clientWidth+1'),true,label+' is not wider than '+w);}};
 const shots=process.env.PANDA_TEST_SHOTS;
 try{
  const page=await open('en');await page.until("/Average steps/.test(document.querySelector('#main .week-numbers').innerText)",'the numbers');
  const seen=await text(page,'.week-numbers');assert.match(seen,/Weight\s+Not logged/);assert.match(seen,/Meals\s+50%\s+2 of \d+ meals logged/);assert.match(seen,/Supplements\s+Not logged/);assert.match(seen,/Average steps\s+9,000\s+Logged on 1 of 7 days/);assert.match(seen,/Workouts\s+Not logged\s+7 planned/);assert.doesNotMatch(seen,/\b0%/);
  assert.deepEqual(await page.eval("[...document.querySelectorAll('[data-form=checkin] [name]')].map(x=>x.name+':'+x.required).filter((x,i,a)=>a.indexOf(x)===i)"),['feeling:false','weight:false','note:false'],'nothing else is asked');
  await sizes(page,'the form');if(shots){await page.size(390,844);await page.shot(path.join(shots,'form.png'),{x:0,y:0,width:390,height:1700});}
  // Nothing is asked twice by accident: sending without a feeling explains itself.
  await page.eval("document.querySelector('[data-form=checkin]').requestSubmit()");await page.until("/Choose how you feel/.test(document.querySelector('[data-form=checkin] .form-error').textContent)",'what is missing');assert.equal((await rows('checkins')).length,1);
  pass('The check-in is one short form: the last 7 days are shown from what was logged ("Not logged" where nothing was, never 0%), and the client is asked only for a feeling, a weight, photos and a note');

  // Saved as it is typed; with the connection gone it stays on the device, also after the page was closed.
  await tapOn(page,'[name=feeling][value="4"]');await type(page,'note','Long week at work');await page.until("document.querySelector('[data-save-state]').textContent==='Saved'",'saved by itself');
  let [draft]=await rows('drafts');assert.equal(draft.note,'Long week at work');assert.equal(draft.feeling,'4');assert.equal(await page.eval("localStorage.getItem('panda:checkin:v1')"),null,'no copy is left on the device');
  net.down=true;await type(page,'note','Long week at work, but better sleep');await page.until("/kept on this device/.test(document.querySelector('[data-save-state]').textContent)",'not saved yet');
  assert.equal((await rows('drafts'))[0].note,'Long week at work');const kept=await page.eval("localStorage.getItem('panda:checkin:v1')");assert.match(kept,/better sleep/);
  // Leaving the page asks nothing and loses nothing.
  await page.go('messages');await page.go('checkins');assert.equal(await page.eval("document.querySelector('[name=note]').value"),'Long week at work, but better sleep');
  net.down=false;await page.eval("window.dispatchEvent(new Event('online'))");await page.until("localStorage.getItem('panda:checkin:v1')===null",'saved when the connection is back');assert.match((await rows('drafts'))[0].note,/better sleep/);
  // Closed in the middle of a sentence: the next opening has it.
  net.down=true;await type(page,'note','Long week at work, but better sleep. Knee is fine');const local=await page.eval("localStorage.getItem('panda:checkin:v1')");await page.close();net.down=false;
  {const again=await s.open('en',{user:E,start:'#/checkins',ready:"!!document.querySelector('[name=note]')&&PandaServices.online",width:390,height:844,mobile:true});
   // A new test browser has an empty storage: the copy is put back, as the phone would have it.
   await again.eval(`localStorage.setItem('panda:checkin:v1',${JSON.stringify(local)});PandaPortal.render()`);
   assert.match(await again.eval("document.querySelector('[name=note]').value"),/Knee is fine/);assert.equal(await again.eval("document.querySelector('[name=feeling]:checked').value"),'4');await again.until("localStorage.getItem('panda:checkin:v1')===null",'and it is saved');assert.match((await rows('drafts'))[0].note,/Knee is fine/);
   pass('A half-finished check-in is saved as the client types, stays on the device while there is no connection, and is back after leaving or closing the page');

   // A photo: saved in Progress at once, once. A weight: into the measurement of today.
   await s.run(()=>put(db,'measurements','m_today',E,{date:today,values:{waist:87},notes:'Morning'}));await again.eval('PandaCloud.refresh().then(()=>{PandaPortal.render();return true;})');
   await again.eval("PandaMedia.upload=async()=>(await (await fetch('https://test.supabase.co/test/store')).json()).path;true");
   const pick=pose=>again.eval(`(async()=>{const b=await (await fetch(${JSON.stringify(PNG)})).blob(),d=new DataTransfer();d.items.add(new File([b],'x.png',{type:'image/png'}));const el=document.querySelector('[data-checkin-photo=${pose}]');el.files=d.files;el.dispatchEvent(new Event('change',{bubbles:true}));return true;})()`);
   await pick('Front');await again.until("!!document.querySelector('[data-pose=Front].has-photo')",'the photo');assert.equal((await rows('photos')).length,2);assert.equal((await rows('photos')).at(-1).date,today);assert.match(await again.eval("document.querySelector('[name=note]').value"),/Knee is fine/,'the note is not touched');
   await pick('Front');await again.until("document.querySelector('#toast').textContent==='Photo saved.'&&!document.querySelector('.is-saving')",'changed');assert.equal((await rows('photos')).length,2,'another choice replaces it');
   await sizes(again,'the form with a photo');
   await type(again,'weight','81.6');await again.eval("document.querySelector('[data-form=checkin]').requestSubmit()");await again.until("/Your coach has not answered yet/.test(document.querySelector('#main').innerText)",'sent');
   const sent=(await rows('checkins')).at(-1),photo=(await rows('photos')).at(-1),m=await rows('measurements');
   assert.deepEqual({...sent,id:0,week:0},{id:0,week:0,client_id:E,date:today,form:2,feeling:4,note:'Long week at work, but better sleep. Knee is fine',photos:[photo.id],measurement_id:'m_today',status:'submitted',coach_feedback:'',reviewed_at:null});
   assert.deepEqual(m.at(-1),{id:'m_today',client_id:E,date:today,values:{waist:87,weight:81.6},notes:'Morning'});assert.equal(m.length,2);assert.equal((await rows('drafts')).length,0);
   assert.match(await text(again,'.week-numbers'),/Good/);assert.match(await text(again),/81\.6 kg/);await sizes(again,'what was sent');
   // Progress shows them, the older check-in can still be read in full.
   await again.go('progress');assert.match(await text(again),/81\.6 kg/);assert.equal(await again.eval(`!!document.querySelector('[data-photo-id="${photo.id}"]')`),true);
   await again.go('checkins');await tapOn(again,'[data-checkin-row=c_old] button');await again.until("document.querySelector('#modal').open",'the older one');for(const x of [/Keep the lunch as it is/,/83 kg/,/4\/5/,/80%/,/May I swap lunch/])assert.match(await text(again,'#modal'),x);await sizes(again,'an older check-in','#modal');await again.close();}
  pass('Weight and photos are saved once: the weight goes into today\'s measurement and leaves the rest of it, a photo is in Progress at once, and the check-in only points at them; earlier check-ins stay readable in full');

  // A draft of the first form becomes the note.
  await s.run(()=>db.query("delete from panda_records where kind='checkins' and data->>'form'='2'"));await s.run(()=>db.query("insert into panda_records(kind,id,owner_id,data) values('drafts',$1::text,$1::uuid,$2)",[E,JSON.stringify({weight:'82',training:'Leg day moved',questions:'More rice?',energy:'4',wins:''})]));
  {const p=await open('en');const note=await p.eval("document.querySelector('[name=note]').value");for(const x of [/Leg day moved/,/More rice\?/,/Energy: 4\/5/])assert.match(note,x);assert.equal(await p.eval("document.querySelector('[name=weight]').value"),'82');assert.match(await text(p,'[data-save-state]'),/earlier answers/);
   await tapOn(p,'[name=feeling][value="2"]');await p.eval("document.querySelector('[data-form=checkin]').requestSubmit()");await p.until("/Your coach has not answered yet/.test(document.querySelector('#main').innerText)",'sent');await p.close();}
  pass('A draft that was started in the first form is not lost: its answers are in the note, its weight in the weight');

  // Arabic, and what the coach's preview may do.
  await s.run(()=>db.query("update panda_records set data=data||'{\"week\":\"2026-01-05\",\"date\":\"2026-01-05\"}' where kind='checkins' and data->>'form'='2'"));
  {const p=await open('ar');await p.until("document.querySelectorAll('#main .week-numbers>div').length===5",'the numbers');await sizes(p,'the form in Arabic');assert.doesNotMatch((await text(p)).replace(/kg/g,''),/[A-Za-z]{4,}/,'no English is left');if(shots){await p.size(390,844);await p.shot(path.join(shots,'form-ar.png'),{x:0,y:0,width:390,height:1700});}
   const AR=await p.eval('PandaCheckin.AR'),guide=fs.readFileSync(path.join(root,'docs/DEPLOY.md'),'utf8');for(const [en,ar] of Object.entries(AR)){assert(/[؀-ۿ]/.test(ar),en);assert(guide.includes(`"${en}" → \`${ar}\``),'Not on the DRAFT list in DEPLOY.md: '+en);}await p.close();}
  await s.run(()=>db.query("update panda_records set data=data||jsonb_build_object('week',$1::text,'date',$1::text,'photos',jsonb_build_array((select id from panda_records where kind='photos' and data->>'date'=$1))) where kind='checkins' and data->>'form'='2'",[today]));
  pass('The check-in is in Arabic (DRAFT, every string listed in DEPLOY.md); on a phone of 360 and 390 px every text is at least 14 px and every button 48 px, and nothing is wider than the screen');

  // The coach: the oldest first, then the next, then none.
  await s.run(()=>db.query("update panda_accounts set health_consent='{\"wording\":\"Yes\",\"language\":\"en\"}' where user_id=$1",[E]));
  await as2(s,()=>db.query('select panda_health_report($1,$2,$3,null)',[crypto.randomUUID(),E,JSON.stringify({type:'injury',area:'knee',side:'left',started_on:today,effect:'some',note:'Since the stairs'})]));
  const mine=(await rows('checkins')).at(-1).id;
  for(const language of ['ar','en']){
   const p=await s.open(language,{start:'#/reviews',ready:"!!document.querySelector('#review-table [data-action=review]')",width:390,height:844,mobile:true});await sizes(p,'the list, '+language);
   assert.equal(await p.eval("document.querySelector('#review-table [data-action=review]').dataset.id"),'c_petra','the oldest first');
   await p.go('review?id='+mine,"!!document.querySelector('.review-page')");await p.until("document.querySelectorAll('.week-compare tbody tr').length===6&&!!document.querySelector('.health-changes')",'numbers and health');await sizes(p,'the review, '+language);
   if(shots){await p.size(390,844);await p.shot(path.join(shots,`review-${language}.png`),{x:0,y:0,width:390,height:2600});}
   if(language==='ar'){assert.doesNotMatch((await text(p)).replace(/Alexandria Montgomery|kg|Since the stairs|Leg day moved|More rice|Energy|Training|Questions|Keep the lunch as it is|May I swap lunch|Good week|Fine/g,''),/[A-Za-z]{4,}/,'no English is left');for(const w of [768,1024,1440]){await p.size(w,900);assert.deepEqual(await p.inspect('body'),[],'review at '+w);}await p.close();continue;}
   const table=await text(p,'.week-compare');assert.match(table,/Feeling\s+Tired/);assert.match(table,/Weight\s+82 kg\s+−1 kg since the week before\s+83 kg/);assert.match(table,/Meals\s+50%[\s\S]*?Not logged/);assert.match(table,/Supplements\s+Not logged\s+100%/);assert.doesNotMatch(table,/\b0%/);
   assert.equal(await p.eval("document.querySelectorAll('.photo-pair figure img').length"),2,'side by side');assert.match(await text(p,'.health-changes'),/Knee.*Injury/);assert.match(await text(p),/Leg day moved/);
   if(shots){await p.size(1290,900);await p.shot(path.join(shots,'review-wide.png'),{x:0,y:0,width:1290,height:2200});await p.size(390,844);}
   // A reply that is not sent is not left behind without asking.
   await type(p,'coach_feedback','Not sent');assert.equal(await p.eval("(()=>{window.__asked=0;window.confirm=()=>{window.__asked++;return false;};location.hash='#/clients';return new Promise(r=>setTimeout(()=>r([window.__asked,PandaPortal.getRoute()].join()),300));})()"),'1,review');
   await type(p,'coach_feedback','Rest the knee, keep the plan');await type(p,'coach_private','Ask about the stairs');await p.eval("document.querySelector('[data-form=review]').requestSubmit()");
   await p.until("location.hash==='#/review?id=c_petra'&&/Petra Pro/i.test(document.querySelector('#main').innerText)",'the next one opens');assert.equal(await p.eval('window.__asked'),1,'no question after sending');assert.match(await text(p,'#toast'),/next check-in/);
   assert.match(await text(p),/All answers[\s\S]*May I swap lunch/i);assert.match(await text(p),/No photos this week/);
   await type(p,'coach_feedback','Yes, swap it');await p.eval("document.querySelector('[data-form=review]').requestSubmit()");await p.until("PandaPortal.getRoute()==='reviews'",'none is left');assert.match(await text(p,'#toast'),/No check-in is waiting/);
   // Changing a reply later goes nowhere else.
   await p.go('review?id=c_petra',"!!document.querySelector('.review-page')");await type(p,'coach_feedback','Yes, swap it for rice');await p.eval("document.querySelector('[data-form=review]').requestSubmit()");await p.until("document.querySelector('#toast').textContent==='Your reply is changed.'",'changed');assert.equal(await p.eval('location.hash'),'#/review?id=c_petra');await p.close();
  }
  const answered=(await rows('checkins')).find(c=>c.id===mine);assert.equal(answered.status,'reviewed');assert.equal(answered.coach_feedback,'Rest the knee, keep the plan');assert(!('coach_private' in answered));
  {const p=await open('en');assert.match(await text(p),/Your coach answered[\s\S]*Rest the knee, keep the plan/i);assert.equal(await p.eval("JSON.stringify(PandaServices.get()).includes('Ask about the stairs')"),false,'the private note stays with the coach');await p.close();}
  pass('The coach reads a check-in on one page: this week next to last week, the photos side by side, health changes and what the client wrote; after the reply the next one that is waiting opens, and the client sees the reply but never the private note');
 }finally{await s.close();}
}
const as2=(s,task)=>s.run(()=>as(s.db,E,task));
module.exports={sql,ui};
