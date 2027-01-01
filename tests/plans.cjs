// Plans as a whole (25-plans.js, 26-portal.js): a new plan is empty, and a copy of a plan or of a supplement template never carries a
// client's name, description, note or number to anybody else. No automatic plans (migration 056): a new client waits for a plan, and nothing
// is missed meanwhile. Called from verify.cjs; each check reports through pass().
const assert=require('node:assert/strict');
const {portal}=require('./package-defaults.cjs');
const {browser:{until,tick}}=require('./access-expiry.cjs');
const crypto=require('node:crypto');
const {helpers:{as,one,record,save,install,profile}}=require('./client-intake.cjs');
const {helpers:{setup,today,send:tap,E,COACH,shift}}=require('./today.cjs');
const {helpers:{queue,signupHandler,signed,order,send}}=require('./website-signup.cjs');
const {helpers:{people,signIn,ids,refused}}=require('./client-privacy.cjs');
// Every text below is about one client. None of it may reach a new plan or a copy.
const SECRET=/ZQ|Quillon|Marisol|ماريسول/i;

async function demo(html){
 const p=portal(html),{w}=p,$=s=>w.document.querySelector(s);
 await until(()=>$('[data-auth-action="demo"]'),'demo button');$('[data-auth-action="demo"]').click();await until(()=>w.PandaServices?.get().preferences.role==='client'&&$('#sidebar .nav-link'),'demo client');
 await w.PandaServices.commit(s=>{s.preferences.role='coach';},'x');w.PandaPortal.render();
 return Object.assign(p,{$,S:w.PandaServices,text:q=>($(q)?.textContent||'').replace(/\s+/g,' ').trim(),
  go:async hash=>{w.location.hash=hash;await tick(40);w.PandaPortal.render();},
  press:async(html,test,label)=>{const host=w.document.createElement('div');host.innerHTML=html;w.document.body.append(host);host.firstElementChild.click();await until(test,label||html);host.remove();}});
}
const button=(action,data)=>`<button data-action="${action}" ${Object.entries(data).map(([k,v])=>`data-${k}="${v}"`).join(' ')}></button>`;
const fields=w=>[...w.document.querySelectorAll('[data-form="editor"] [data-path]')].map(x=>x.value).join('\n');

// The first plan of each list is the plan of one client, full of what is only about them: the old "Create plan" copied it.
function fill(s){
 const c=s.clients[0];c.name='Marisol Quillon';
 const program=s.programs.find(p=>p.plan_type!=='cardio'),food=s.nutrition_plans[0],cardio=structuredClone(s.programs.find(p=>p.plan_type==='cardio'));
 Object.assign(program,{name:'Marisol · Strength',name_ar:'ماريسول · القوة',description:'ZQ for Marisol after surgery',description_ar:'ZQ وصف',notes:'ZQ knee injury',notes_ar:'ZQ ملاحظة'});
 const x=program.sessions[0].exercises[0];Object.assign(x,{notes:'ZQ careful with the left knee',client_note:'ZQ call me',client_note_ar:'ZQ اتصل'});program.sessions[0].focus='Quillon rehab';program.sessions[0].warmup=[{exercise_id:x.exercise_id,prescription:'2 min',notes:'ZQ slowly'}];
 Object.assign(food,{name:'Marisol Quillon · Nutrition targets',notes:'ZQ diabetic',notes_ar:'ZQ سكري',calorie_calculation:{inputs:{age:47,weight:93}}});Object.assign(food.variants[0].meals[0],{instructions:'ZQ without nuts',recipe_note:'ZQ allergy'});
 Object.assign(cardio,{id:'zq_cardio',name:'Cardio for MARISOL',notes:'ZQ heart',description:'ZQ',versions:[]});s.programs.unshift(cardio);c.cardio_id='zq_cardio';c.program_id=program.id;c.nutrition_id=food.id;
 const t=s.supplement_templates[0];Object.assign(t,{name:'Quillon pack',summary:'ZQ summary',notes:'ZQ blood test'});t.items[0].notes='For Marisol only';
 return {program:program.id,food:food.id,cardio:'zq_cardio',template:t.id};
}

// --- No automatic plans (migration 056) ---------------------------------------------------------------------------------------
const M56='202701010056_no_automatic_plans.sql',NEW={starter:['11111111-5600-4000-8000-000000000001','essential'],pro:['11111111-5600-4000-8000-000000000002','nutrition_only'],elite:['11111111-5600-4000-8000-000000000003','coaching']};
const light=async(db,uid,at)=>(await one(db,'select panda_private.client_light($1,$2::timestamptz) l',[uid,at||new Date().toISOString()])).l;
const queued=async(db,uid)=>(await db.query("select event,pages from panda_private.push_queue where user_id=$1 and event='plan'",[uid])).rows;
// A new client, as "Add client" and the website save them.
async function newClient(db,uid,pkg,extra={}){
 await db.query('insert into auth.users(id) values($1)',[uid]);await db.query('select panda_register_client($1,$2,$3)',[uid,'new.'+uid.slice(-4),JSON.stringify(profile(uid,{pkg,prog:'',nut:''},{name:'New '+pkg,status:'active',...extra}))]);
 await db.query("update panda_accounts set must_change_password=false,timezone='UTC' where user_id=$1",[uid]);
 // A phone that wants every notification.
 await db.query("insert into panda_private.push_subscriptions(user_id,session_id,endpoint,p256dh,auth,events) values($1,$1,$2,$3,$4,'{plan}')",[uid,'https://fcm.googleapis.com/'+uid,'B'+'a'.repeat(86),'a'.repeat(22)]);
}
async function assign(db,uid,fields){const c=await record(db,'clients',uid);await save(db,COACH,[{kind:'clients',id:uid,data:{...c.data,...fields},revision:c.revision}]);}

async function sql({PGlite,bootstrap,migrations,root},pass){
 const text=migrations.find(([f])=>f===M56)?.[1];assert(text,'Migration 056 is missing');
 {const bare=await install(PGlite,bootstrap,migrations.filter(([f])=>f<'202612300045'));await assert.rejects(()=>bare.exec(text),/review migration 056/);await bare.exec('rollback');await bare.close();}
 const db=await install(PGlite,bootstrap,migrations.filter(([f])=>f<M56));await db.exec("set timezone='UTC'");await setup(db);await db.exec('update panda_private.plan_assignments set from_at=null');
 await assert.rejects(()=>newClient(db,NEW.starter[0],'essential'),/Assign existing plans/);await db.query('delete from auth.users where id=$1',[NEW.starter[0]]);
 const all=async()=>JSON.stringify(await Promise.all(['panda_records order by kind,id','panda_accounts order by user_id','panda_signup_products order by slug','panda_private.plan_assignments order by id','panda_private.push_queue'].map(async t=>(await db.query('select * from '+t)).rows))),was=await all();
 const defs=async()=>(await one(db,"select string_agg(pg_get_functiondef(p.oid),'' order by p.oid) d from pg_proc p where p.pronamespace in ('panda_private'::regnamespace,'public'::regnamespace) and p.prokind='f'")).d;
 const before=await today(db,E);await db.exec(text);const d1=await defs();await db.exec(text);assert.equal(await defs(),d1);assert.equal(await all(),was);assert.deepEqual(await today(db,E),before,'a client with plans has the same day');
 for(const f of ['had_plan(uuid,text,date)','plan_waiting(uuid)'])for(const r of ['anon','authenticated','service_role'])assert.equal((await one(db,"select has_function_privilege($1,$2,'execute') p",[r,'panda_private.'+f])).p,false);
 pass('Migration 056 stops when 045 is missing, changes no client, plan, template, product or history, sends nothing, and re-runs without a change');

 // By hand and from the website, for each package.
 const run=queue(),{handle}=await signupHandler(root,db,run);await db.exec("set timezone='UTC'");let order_=80;
 for(const [name,[uid,pkg]] of Object.entries(NEW)){
  await newClient(db,uid,pkg);const made=await send(handle,signed(order(++order_,{slug:name+'-1-month'})));assert.equal(made.status,201,JSON.stringify(made.body));
  const web=(await one(db,'select user_id u from panda_accounts where username=$1',[made.body.username])).u;
  for(const id of [uid,web]){const c=(await record(db,'clients',id)).data;assert.deepEqual([c.program_id,c.nutrition_id,c.cardio_id||''],['','',''],name);assert.deepEqual((await record(db,'supplements',id)).data.items,[]);assert.deepEqual(await queued(db,id),[],'no alert about a plan that is not there');assert.equal((await one(db,"select count(*)::int n from panda_private.plan_assignments where client_id=$1 and part<>'package'",[id])).n,0);}
 }
 // A plan of the product that is a draft, or gone, no longer stops an order.
 await db.exec("update panda_signup_products set program_id='studio_two_day_start',nutrition_id='nothing' where slug='elite-3-months'");assert.equal((await send(handle,signed(order(90,{slug:'elite-3-months'})))).status,201);
 pass('A new client of Starter, Pro and Elite, added by hand or by the website, starts with no training, cardio, nutrition or supplement plan and gets no alert; an order is no longer refused because of a plan');

 // The day without a plan: steps and water as always, nothing else, and nothing missed.
 const WATER=3;
 for(const [name,[uid,pkg]] of Object.entries(NEW)){
  const f=(await record(db,'packages',pkg)).data.features,day=(await today(db,uid)).today,plan=day.plan;
  for(const k of ['workout','meals','supplements','variants'])assert(!(k in plan),name+' is asked for '+k);
  assert.equal(plan.steps,f.includes('activity')?8000:undefined,name);assert.equal(Number(plan.water)||undefined,f.includes('nutrition')?WATER:undefined,name);
  const taps=[...(plan.steps?[{item:'steps',value:8000}]:[]),...(plan.water?[{item:'water',value:WATER}]:[])].map(x=>({id:crypto.randomUUID(),day:day.day,...x}));
  if(taps.length){const r=await tap(db,uid,taps);assert.deepEqual(r.refused,[]);assert.equal(r.today.score,100,name+': steps and water are the whole day');}
  // What a client saves themself still saves.
  const c=await record(db,'clients',uid);await save(db,uid,[{kind:'clients',id:uid,data:{...c.data,goal:'Run 5 km'},revision:c.revision}]);
  await refused(db,uid,'select panda_save($1::jsonb)',[JSON.stringify([{kind:'clients',id:uid,data:{...c.data,program_id:'plan_strength'},revision:c.revision+1}])],/Only your coach/);
 }
 pass('Without a plan the day asks for steps and water only, and doing both is a full day, for each package; the client can save their profile and cannot give themself a plan');

 // Assigning. This plan has a session on every day (setup in today.cjs).
 const DAILY=(await record(db,'clients',E)).data.program_id;
 const [EL]=NEW.elite,[ST]=NEW.starter;
 await assert.rejects(()=>assign(db,EL,{program_id:'studio_two_day_start'}),/Publish a plan/);await assert.rejects(()=>assign(db,EL,{nutrition_id:'nothing'}),/Publish a plan|existing plans/);
 for(const [uid] of Object.values(NEW)){await assign(db,uid,{program_id:DAILY});assert.deepEqual(await queued(db,uid),[{event:'plan',pages:['training']}],'the alert "plan is ready"');}
 await db.exec('delete from panda_private.push_queue');await assign(db,EL,{nutrition_id:'nutrition_balanced'});assert.deepEqual((await queued(db,EL))[0].pages,['nutrition']);
 await db.exec('delete from panda_private.push_queue');await assign(db,EL,{nutrition_id:''});assert.deepEqual(await queued(db,EL),[]);await assign(db,EL,{nutrition_id:'nutrition_balanced'});
 const now_=(await today(db,EL)).today.plan;assert(now_.meals.length>0);assert.equal(Number(now_.water),Number((await record(db,'nutrition_plans','nutrition_balanced')).data.targets.water));
 pass('The first training plan sends the alert that a plan is ready, for each package, and so does a nutrition plan; a draft or an unknown plan is refused; taking a plan away sends nothing');

 // Days before the plan: nothing in them was missed.
 const T=(await one(db,'select current_date::text d')).d,plan=async(uid,day)=>(await one(db,'select panda_private.day_plan($1,$2::date) p',[uid,day])).p;
 await db.query("update panda_accounts set created_at=now()-interval '40 days' where user_id=any($1)",[[EL,ST]]);await db.exec("update panda_private.overview_settings set counts_from='2026-01-01'");
 const daily=(await record(db,'programs',DAILY)).data;assert.equal(new Set(daily.sessions.map(x=>x.day)).size,7);
 await db.query("update panda_private.plan_assignments set from_at=now()-interval '10 days' where client_id=$1 and from_at is not null and until_at is null",[EL]);await db.query("delete from panda_private.plan_assignments where client_id=$1 and until_at is not null",[EL]);
 for(const [back,has] of [[11,false],[10,true],[1,true],[0,true]]){const p=await plan(EL,shift(T,-back));assert.equal('workout' in p,has,back+' days ago');assert.equal('meals' in p,has,back+' days ago');assert(p.water&&p.steps);}
 // A break without a plan is no miss either.
 await db.query("update panda_private.plan_assignments set until_at=now()-interval '6 days' where client_id=$1 and part='training'",[EL]);await db.query("insert into panda_private.plan_assignments(client_id,part,plan_id,from_at) values($1,'training',$2,now()-interval '3 days')",[EL,DAILY]);
 assert.deepEqual(await Promise.all([7,6,5,4,3].map(async d=>'workout' in await plan(EL,shift(T,-d)))),[true,true,false,false,true]);
 assert('workout' in await plan(E,shift(T,-30))===('workout' in await plan(E,T)),'a client from before the history');
 pass('A past day without a plan asks for no workout and no meals, also after a plan was assigned and during a break between two plans; steps and water stay');

 // The coach's overview.
 const day=n=>new Date(Date.now()-n*864e5).toISOString(),PR=NEW.pro[0];
 await assign(db,PR,{program_id:''});let l=await light(db,PR);assert.deepEqual([l.why,l.colour,l.risk,l.plan_since],['needs_plan','new',false,T],'waits since the plan was taken away');
 const W='11111111-5600-4000-8000-000000000009';await newClient(db,W,'coaching');await db.query("update panda_accounts set created_at=now()-interval '12 days' where user_id=$1",[W]);
 l=await light(db,W);assert.deepEqual([l.why,l.colour,l.risk,l.plan_since],['needs_plan','new',false,day(12).slice(0,10)],'12 days without a plan, and no reproach');assert(l.quiet>=3);
 await assign(db,W,{nutrition_id:'nutrition_balanced'});assert.equal((await light(db,W)).why,'needs_plan','until a training plan is assigned');
 await assign(db,W,{program_id:DAILY});l=await light(db,W);assert.deepEqual([l.why,l.plan_since,l.counted],['first_week',null,0],'the days of waiting are not counted');
 await db.query("update panda_private.plan_assignments set from_at=now()-interval '8 days' where client_id=$1",[W]);l=await light(db,W);assert.deepEqual([l.why,l.risk],['not_logging',true],'from then on as for everybody');
 // A package without training waits for its nutrition plan; one without both waits for nothing.
 const X='11111111-5600-4000-8000-00000000000a';await db.query("insert into panda_records(kind,id,data) select 'packages',x.id,p.data||jsonb_build_object('id',x.id,'features',x.f::jsonb) from panda_records p,(values ('food_only','[\"nutrition\"]'),('read_only','[\"education\"]')) x(id,f) where p.kind='packages' and p.id='coaching'");
 await newClient(db,X,'food_only');assert.equal((await light(db,X)).why,'needs_plan');await assign(db,X,{nutrition_id:'nutrition_balanced'});assert.equal((await light(db,X)).plan_since,null);await assign(db,X,{package_id:'read_only',nutrition_id:''});assert.equal((await light(db,X)).plan_since,null);
 const board=await as(db,COACH,async()=>(await one(db,'select panda_overview() r')).r);assert.equal(board.clients.find(c=>c.id===PR).plan_since,T);
 await db.close();
 pass('The overview tells who needs a plan and since when, until a training plan is assigned, and never calls them "not logging"; the days of waiting are not counted afterwards; a package without training waits for its nutrition plan');
}

async function ui({PGlite,bootstrap,migrations,root},html,pass){
 const p=await demo(html),{w,$,S}=p;let id;
 try{
  await S.commit(s=>{id=fill(s);s.clients.forEach((c,i)=>{if(i)Object.assign(c,{program_id:'plan_build',nutrition_id:'nutrition_balanced'});});},'x');
  const editing=()=>w.PandaPortal.getRoute()==='editor'&&$('[data-form="editor"]');

  // "Create plan", all four kinds.
  for(const [type,plan,name,days] of [['programs','','New training plan','Training day 1'],['programs','cardio','New cardio plan','Cardio session 1'],['nutrition_plans','','New nutrition plan','Day 1']]){
   await p.go('#/all-plans');await p.press(button('plan-new',{type,plan}),editing);
   const values=fields(w);assert.doesNotMatch(values+p.text('#main'),SECRET);assert(values.includes(name)&&values.includes(days),values);
   for(const f of ['description','notes','notes_ar','description_ar','name_ar'])assert.equal($(`[data-path="${f}"]`)?.value||'','',f);
   assert.equal(w.document.querySelectorAll('.editor-exercise-preview,.food-editor-row').length,0,'no exercise and no food');
   if(type==='nutrition_plans'){assert.deepEqual([...w.document.querySelectorAll('[data-path^="targets."]')].map(x=>Number(x.value)),[0,0,0,0,0,3]);$('[data-path="status"]').value='published';$('[data-path="status"]').dispatchEvent(new w.Event('input',{bubbles:true}));$('[data-path="status"]').dispatchEvent(new w.Event('change',{bubbles:true}));const n=S.get().nutrition_plans.length;$('[data-action="editor-save"]').click();await until(()=>/Enter the calorie target/.test(w.document.body.textContent),'the calorie target is asked for');assert.equal(S.get().nutrition_plans.length,n);}
   w.PandaPortal.resetView(false);
  }
  await p.go('#/supplements');await p.press(button('supplement-template-new',{}),()=>$('#modal form'));assert.doesNotMatch([...w.document.querySelectorAll('#modal input,#modal textarea')].map(x=>x.value).join('\n'),SECRET);w.PandaUI.close();
  pass('"Create plan" opens an empty training, cardio, nutrition or supplement plan: no name, description, note, exercise, meal or target of an existing plan; a nutrition plan is not published without a calorie target');

  // "Duplicate".
  for(const [type,key,name] of [['programs','program','Strength · copy'],['programs','cardio','Cardio plan · copy'],['nutrition_plans','food','Nutrition plan · copy']]){
   const source=S.get()[type].find(x=>x.id===id[key]);
   await p.go('#/plans');await p.press(button('plan-duplicate',{type,id:id[key]}),editing);assert.equal(fields(w).split('\n').filter(x=>SECRET.test(x)).join('|'),'',key);assert.equal($('[data-path="name"]').value,name);assert(/A clean copy/.test(p.text('[data-clean-copy]')));
   const before=S.get()[type].map(x=>x.id);$('[data-action="editor-save"]').click();await until(()=>S.get()[type].length>before.length,'saved '+key);
   const made=S.get()[type].find(x=>!before.includes(x.id)),days=x=>(x.sessions||x.variants).map(d=>(d.exercises||d.meals.flatMap(m=>m.items)).map(e=>[e.exercise_id||e.food_id,e.sets??e.quantity,e.reps,e.rest]));
   assert.doesNotMatch(JSON.stringify(made),SECRET,key);assert.equal(made.calorie_calculation,undefined);assert.equal(made.status,'draft');assert.deepEqual(made.versions,[]);
   assert.deepEqual(days(made),days(source),'the plan itself is the same');assert.deepEqual(made.targets,source.targets);
   assert.deepEqual(S.get()[type].find(x=>x.id===id[key]),source,'the plan of the client is unchanged');
  }
  const rows=S.get().supplement_templates.length;await p.go('#/supplements');await p.press(button('supplement-template-copy',{id:id.template}),()=>S.get().supplement_templates.length>rows&&$('#modal form'));
  const made=S.get().supplement_templates.at(-1);assert.doesNotMatch(JSON.stringify(made),SECRET);assert.equal(made.items.length,S.get().supplement_templates.find(t=>t.id===id.template).items.length);assert.equal(made.status,'draft');w.PandaUI.close();
  pass('"Duplicate" keeps days, exercises, sets, meals, portions and targets and leaves out the client\'s name, description, notes, cues and calorie calculation, in English and Arabic, for training, cardio, nutrition and supplement templates; the original is unchanged');

  // A plan of the portal itself, and the coach's own one, keep the texts that are safe.
  const P=w.PandaPlans,state=S.get(),ready=w.PANDA_PLAN_LIBRARY.programs?.[0]||state.programs.find(x=>x.id==='studio_two_day_start'),copyOf=P.duplicate(state,'programs',state.programs.find(x=>x.id===ready.id));
  assert.equal(copyOf.description,ready.description);assert.equal(copyOf.notes,ready.notes);assert.equal(copyOf.sessions[0].exercises[0].notes,ready.sessions[0].exercises[0].notes);assert.equal(copyOf.name,ready.name+' · copy');
  const build=structuredClone(state.programs.find(x=>x.id==='plan_build'));build.sessions[0].exercises[0].notes='Pause at the bottom';build.sessions[0].exercises[1].notes='Like Marisol does it';build.description='My own words';
  const shared=P.duplicate(state,'programs',build);assert.equal(shared.sessions[0].exercises[0].notes,'Pause at the bottom');assert.equal(shared.sessions[0].exercises[1].notes,'');assert.equal(shared.description,'');
  // Names are found as names, not inside other words.
  const named=(client,text)=>{const s=structuredClone(state);s.clients=[{...s.clients[0],name:client}];s.clients.push({...s.clients[0],id:'b',name:'Zed Other',program_id:'x',nutrition_id:'x',cardio_id:''},{...s.clients[0],id:'c',name:'Yan Other'});const q=structuredClone(build);q.sessions[0].exercises[0].notes=text;return P.duplicate(s,'programs',q).sessions[0].exercises[0].notes;};
  for(const [client,text,kept] of [['Will Smith','You will feel it',true],['Will Smith','As Will did',false],['Ada','Adaptation week',true],['Ada','ADA: lighter',false],['أحمد علي','مثل أحمد تماماً',false],['ada lovelace','ask Ada Lovelace',false],['Jo','Joint friendly',true],['Jo','Ask Jo',false],['R. (Bo) [x','Nothing here',true]])assert.equal(named(client,text)===text,kept,client+': '+text);
  // For one client: their own text stays, text about somebody else goes.
  const marisol=state.clients[0],two=structuredClone(state);two.clients[1].name='Otto Zimmer';const q=two.programs.find(x=>x.id===id.program);q.sessions[0].exercises[0].client_note='Otto: rest more';
  const hers=P.forClient(two,'programs',q,marisol);assert.equal(hers.description,q.description);assert.equal(hers.sessions[0].exercises[0].notes,q.sessions[0].exercises[0].notes);assert.equal(hers.sessions[0].exercises[0].client_note,'');assert.equal(hers.name,'Strength');assert.equal(hers.client_id,marisol.id,'the client is a link, not part of the title');
  const his=P.forClient(two,'programs',q,two.clients[1]);assert.doesNotMatch(his.name,SECRET);assert.equal(his.name,'Strength');assert.equal(his.client_id,two.clients[1].id);
  pass('A copy of a ready-made plan keeps its own description, guidance and cues; of the coach\'s own plan it keeps cues that name nobody; names are found as names and not inside other words; a copy for one client keeps their own text and drops text about somebody else');
  assert.deepEqual(p.errors,[]);
 }finally{await tick(60);p.close();}

 // The texts that came with the database are the ones the page knows as ready-made.
 const db=await install(PGlite,bootstrap,migrations);await people(db);const c=await signIn(html,db,ids.coach,'coach');
 try{
  const s=c.S.get(),P=c.w.PandaPlans;let n=0;
  for(const type of ['programs','nutrition_plans','supplement_templates'])for(const x of s[type])for(const k of ['description','description_ar','notes','notes_ar','summary','summary_ar'])if(x[k]){assert.equal(P.duplicate(s,type,x)[k],x[k],type+' '+x.id+' '+k);n++;}
  assert(n>=40,'checked '+n);pass(`All ${n} descriptions and notes that the database comes with are known as ready-made and stay in a copy`);
 }finally{await tick(60);c.close();await db.close();}

 // No automatic plans: the client's pages for each package, the coach's overview and client page, and a shared plan.
 const db2=await install(PGlite,bootstrap,migrations),open=[];await db2.exec("set timezone='UTC'");await setup(db2);
 for(const [uid,pkg] of Object.values(NEW))await newClient(db2,uid,pkg);
 await db2.query("update panda_accounts set created_at=now()-interval '3 days' where user_id=$1",[NEW.elite[0]]);
 const sign=async(uid,login)=>{const t=await signIn(html,db2,uid,login);open.push(t);const $=q=>t.w.document.querySelector(q);return Object.assign(t,{$,all:q=>[...t.w.document.querySelectorAll(q)],text:(q='#main')=>($(q)?.textContent||'').replace(/\s+/g,' ').trim(),
  go:async(hash,test)=>{t.w.location.hash=hash;await until(test||(()=>t.w.PandaPortal.getRoute()===hash.slice(2).split('?')[0]),hash);await tick(60);},
  click:async(q,test)=>{const b=$(q);assert(b,'no '+q);b.click();await until(test,'after '+q);},send:f=>f.dispatchEvent(new t.w.Event('submit',{bubbles:true,cancelable:true}))});};
 try{
  const WAIT=/Your coach is preparing your plan\./;
  for(const [name,[uid,pkg]] of Object.entries(NEW)){
   const t=await sign(uid,'new.'+uid.slice(-4)),eats=pkg!=='essential',at=x=>name+': '+x;await until(()=>t.$('.today-ring'),at('the day'));
   for(const r of ['#/dashboard','#/training',...(eats?['#/nutrition']:[])]){await t.go(r);assert(t.$('[data-plan-waiting]'),at(r));assert.match(t.text(),WAIT,at(r));assert(t.all('#main a[href="#/messages"]').length||r==='#/dashboard',at(r+' offers the coach'));assert.doesNotMatch(t.text(),/undefined|NaN|null/,at(r));}
   await t.go('#/dashboard',()=>t.$('.today-ring'));assert(!t.$('[data-today=workout]'),at('no workout to tick'));assert.equal(t.all('[data-today=meal]').length,0);assert(t.$('[data-today=add][data-key=steps]'),at('steps'));assert.equal(!!t.$('[data-today=add][data-key=water]:not([hidden] *)'),eats,at('water'));
   for(let i=0;i<8;i++)t.$('[data-today=add][data-key=steps]').click();if(eats)for(let i=0;i<12&&t.$('.today-ring strong').textContent!=='100%';i++)t.$('[data-today=add][data-key=water]').click();
   assert.equal(t.$('.today-ring strong').textContent,'100%',at('steps and water are the whole day'));await until(()=>!t.w.PandaToday.waiting,at('saved'));assert.equal((await today(db2,uid)).today.score,100);
   // Everything else works as always.
   for(const r of ['library','progress','messages','health','settings','profile','education','roadmap','activity',...(pkg==='coaching'?['checkins']:[])]){t.w.location.hash='#/'+r;await tick(80);assert(t.$('#main h1'),at(r));assert.doesNotMatch(t.text(),/Page not found|undefined|NaN|Cannot read/,at(r));}
   await t.go('#/roadmap');assert(!t.$('[data-onboarding=plans]'),at('there is no plan to review yet'));
   await t.go('#/library');const card=t.$('#main [data-action="exercise"]');if(card){card.click();await until(()=>t.$('#modal')?.open||t.w.PandaPortal.getRoute()!=='library',at('an exercise opens'));}
   assert.deepEqual(t.errors,[],name);
   // The coach assigns a plan: the same pages show it.
   await assign(db2,uid,{program_id:'plan_strength',...(eats?{nutrition_id:'nutrition_balanced'}:{})});t.w.PandaUI.close();await t.w.PandaCloud.refresh();
   for(const r of ['#/training',...(eats?['#/nutrition']:[])]){await t.go(r);assert(!t.$('[data-plan-waiting]'),at(r+' shows the plan'));assert.doesNotMatch(t.text(),WAIT);}
   await assign(db2,uid,{program_id:'',...(eats?{nutrition_id:''}:{})});
  }
  pass('Starter, Pro and Elite without a plan: Today, Train and Eat say that the coach is preparing it, steps and water (3 L) fill the day, and the library, messages, health, progress, check-ins and settings open as always; the plan is there as soon as it is assigned');

  await db2.query("delete from panda_private.plan_assignments where client_id=any($1)",[Object.values(NEW).map(x=>x[0])]);
  await db2.query("update panda_records set data=jsonb_set(data,'{status}','\"onboarding\"') where kind='clients' and id=$1",[NEW.pro[0]]);
  const c=await sign(COACH,'coach'),[EL]=NEW.elite,[PR]=NEW.pro,[ST]=NEW.starter,row=id=>c.$(`#main [data-client-row="${id}"]`),why=id=>row(id)?.querySelector('.client-why').textContent;
  await c.go('#/coach',()=>row(EL)&&/3 days/.test(why(EL)));assert.equal(why(EL),'Needs a plan · waiting 3 days');assert.equal(row(EL).dataset.why,'plan');assert.match(why(ST),/^Needs a plan · since today/);assert.match(why(PR),/Needs a plan · since today/,'also while the client is still onboarding');assert(!why(S)?.includes('Needs a plan'));
  await c.go('#/client?id='+EL,()=>c.$('.client-reasons [data-why=plan]'));assert.match(c.text('.client-reasons'),/Needs a plan · waiting 3 days/);assert.doesNotMatch(c.text('[data-client-page]'),/undefined|NaN/);
  await c.go('#/client?id='+EL+'&part=plans',()=>c.$('#main [data-action="client-plans"]'));await c.click('#main [data-action="client-plans"]',()=>c.$('#modal [data-form="client-plans"]'));const f=c.$('#modal form'),pick=(k,v)=>{const s=f.elements.namedItem(k);s.value=v;s.dispatchEvent(new c.w.Event('change',{bubbles:true}));};
  assert.deepEqual([f.elements.namedItem('program_id').value,f.elements.namedItem('nutrition_id').value],['','']);
  // A nutrition plan alone is not what the client waits for.
  pick('nutrition_id','nutrition_balanced');c.send(f);await until(()=>!c.$('#modal').open&&!c.w.PandaCloud.busy,'saved');assert.equal((await record(db2,'clients',EL)).data.nutrition_id,'nutrition_balanced');
  await c.go('#/coach',()=>row(EL));assert.match(why(EL),/Needs a plan/);
  await c.go('#/client?id='+EL,()=>c.$('.client-reasons [data-action="plan-choose"]'));await c.click('.client-reasons [data-action="plan-choose"]',()=>c.$('#modal [data-plan-chooser=training]'));c.$('#modal [data-action="plan-give"][data-id=plan_strength]').click();
  await until(()=>!c.$('#modal').open&&!c.w.PandaCloud.busy,'saved');assert.equal((await record(db2,'clients',EL)).data.program_id,'plan_strength');await until(()=>!c.$('.client-reasons [data-why=plan]'),'no longer waiting');
  assert((await queued(db2,EL)).some(x=>x.pages.includes('training')),'the client is told that the plan is ready');
  await c.go('#/coach',()=>row(ST));assert(!/Needs a plan/.test(why(EL)||''));
  pass('The coach sees "Needs a plan" and how many days the client has waited, on Overview and on the client page with a button to choose one; a nutrition plan alone does not end it, a training plan does, and the client gets the alert');

  // Who still has one of the two standard plans.
  await c.go('#/all-plans',()=>c.$('[data-standard-plans]'));const names=id=>c.S.get().clients.find(x=>x.id===id).name,std=c.S.get().clients.filter(x=>x.program_id==='plan_strength'||x.nutrition_id==='nutrition_balanced'&&x.package_id!=='essential');assert(std.length>1&&std.length<c.S.get().clients.length);
  assert.equal(c.all('[data-standard-plans] a').length,std.length);assert(c.text('[data-standard-plans]').includes(names(EL)));assert(!c.text('[data-standard-plans]').includes(names(ST)));
  pass('Plans lists the clients who still have a standard plan, with a link to each');

  // A plan that two clients use: who they are, and a copy for one of them.
  await assign(db2,ST,{program_id:'plan_strength'});await until(()=>!c.w.PandaCloud.busy);await c.w.PandaCloud.refresh();
  const users=c.S.get().clients.filter(x=>x.program_id==='plan_strength').map(x=>x.id).sort(),was=(await record(db2,'programs','plan_strength')).data;assert(users.includes(EL)&&users.includes(ST)&&users.length>=2);
  await c.go('#/plans');await c.click('#main [data-action="plan-edit"][data-id="plan_strength"]',()=>c.$('[data-plan-users]'));
  for(const id of users)assert(c.text('[data-plan-users] p').includes(names(id)),names(id)+' is named without opening anything');assert.match(c.text('[data-plan-users]'),/Your changes apply to all of them when you save/);assert.equal(c.all('[data-action="plan-copy-for"]').length,users.length);
  const title=c.$('[data-path="sessions.0.name"]');title.value='Only for Elite';title.dispatchEvent(new c.w.Event('input',{bubbles:true}));
  const plansBefore=c.S.get().programs.length;await c.click(`[data-action="plan-copy-for"][data-id="${EL}"]`,()=>c.S.get().programs.length>plansBefore&&!c.w.PandaCloud.busy);
  const mine=(await record(db2,'clients',EL)).data.program_id,copy_=(await record(db2,'programs',mine)).data;assert.notEqual(mine,'plan_strength');assert.equal(copy_.sessions[0].name,'Only for Elite');assert.equal(copy_.status,'published');
  assert.deepEqual((await record(db2,'programs','plan_strength')).data,was,'the shared plan is as it was');for(const id of users.filter(x=>x!==EL))assert.equal((await record(db2,'clients',id)).data.program_id,'plan_strength');
  await until(()=>c.$('[data-plan-client]'),'now editing the copy');assert.equal(copy_.client_id,EL);assert.equal(copy_.name,was.name,'the title has no name in it');assert(c.text('[data-plan-client]').includes(names(EL)));assert(!c.$('[data-plan-users]'));assert.match(c.text('[data-plan-owner]'),/The client sees this plan/);assert.equal(c.all('[data-action="plan-copy-for"]').length,0);c.w.PandaPortal.resetView(false);
  // The exercise form names every field that is missing, and keeps what was typed.
  await c.go('#/library');const had=Object.keys(c.S.get().exercise_edits||{}).length;{const host=c.w.document.createElement('div');host.innerHTML=button('exercise-edit',{});c.w.document.body.append(host);host.firstElementChild.click();await until(()=>c.$('#modal [data-form="exercise-edit"]'),'the form');host.remove();}
  {const f=c.$('#modal form'),el=k=>f.elements.namedItem(k),missing=()=>[...f.querySelectorAll('.field-error')].map(x=>x.id),said=()=>f.querySelector('.form-error').textContent;
   el('description').value='Typed already';el('equipment').value=' ';c.send(f);await until(()=>said(),'the message');assert.equal(said(),'Not saved. Missing: Exercise name, Muscle groups, Equipment, Instructions.');assert.deepEqual(missing(),['missing-name','missing-muscle_groups','missing-equipment','missing-instructions']);assert.equal(c.w.document.activeElement,el('name'));
   el('name').value='Own exercise';el('muscle_groups').value=' , ';el('equipment').value='Cable';c.send(f);await until(()=>/Missing: Muscle groups, Instructions\./.test(said()),'two left');assert.deepEqual(missing(),['missing-muscle_groups','missing-instructions']);assert.equal(c.w.document.activeElement,el('muscle_groups'));assert.equal(el('muscle_groups').getAttribute('aria-invalid'),'true');assert.equal(el('name').hasAttribute('aria-invalid'),false);assert.equal(el('description').value,'Typed already');
   el('muscle_groups').value='Back';el('instructions').value='Pull';c.send(f);await until(()=>Object.keys(c.S.get().exercise_edits||{}).length===had+1,'saved');const made=Object.values(c.S.get().exercise_edits).find(x=>x.name==='Own exercise');assert.deepEqual([made.muscle_groups,made.instructions],[['Back'],['Pull']]);c.w.PandaUI.close();}
  pass('The exercise form says which fields are missing, all of them at once, under each field and in the message, goes to the first one and keeps what was typed');

  // A recipe in a meal plan uses the foods that are there.
  await until(()=>!c.w.PandaCloud.busy);await assign(db2,EL,{nutrition_id:'nutrition_balanced'});await assign(db2,PR,{nutrition_id:'nutrition_balanced'});await c.w.PandaCloud.refresh();
  const R=c.w.PandaRecipes,foods=()=>c.S.get().foods,count=foods().length,recipes=c.S.get().recipes.filter(r=>r.status==='published'),r1=recipes[0];assert(recipes.length>=2);
  for(const r of recipes)for(const x of r.ingredients)assert.equal(R.foodOf(c.S.get(),x)?.id,'ingredient_'+x.id,r.name);
  await R.place(r1.id,EL,0,'add',2,'13:00','');await R.place(r1.id,PR,0,0,1,'','');await R.place(recipes[1].id,EL,0,'add',1,'','');assert.equal(foods().length,count,'no new food');assert.equal((await one(db2,"select count(*)::int n from panda_records where kind='foods' and id like 'recipe_food%'")).n,0);
  {const plan=c.S.get().nutrition_plans.find(x=>x.id===c.S.get().clients.find(x=>x.id===PR).nutrition_id),sum=c.S.totals(plan.variants[0].meals[0].items,c.S.get()),by=k=>r1.ingredients.reduce((n,x)=>n+x[k]*x.quantity/100/r1.servings,0);for(const k of ['protein','carbs','fat'])assert(Math.abs(sum[k]-by(k))<.01,k);}
  // In the editor too.
  await c.go('#/meal-plans');await c.click('#main [data-action="plan-edit"]',()=>c.$('[data-editor-day]'));assert.deepEqual(c.all('[data-path^="targets."]').map(x=>x.dataset.path.slice(8)),['calories','protein','carbs','fat','fiber','water'],'the order of the targets');await c.click('[data-action="meal-from-recipe"]',()=>c.$('#modal [data-action="meal-from-recipe-add"]'));await c.click('#modal [data-action="meal-from-recipe-add"]',()=>!c.$('#modal').open);assert.equal(foods().length,count);assert(c.text('[data-form="editor"]').length);c.w.PandaPortal.resetView(false);
  // An ingredient of the coach's own is added once and used again; other values are another food; a corrected food is used as it is now.
  await c.S.commit(s=>{const r=s.recipes.find(x=>x.id===r1.id);r.ingredients.push({...r.ingredients[0],id:'ingredient_own',name:'Own mix',name_ar:'',protein:11,carbs:22,fat:3,fiber:0,quantity:40});const f=s.foods.find(x=>x.id==='ingredient_'+r.ingredients[0].id);f.protein+=1;},'Saved recipe');
  await c.go('#/foods');assert(!c.$('[data-recipe-copies]'),'nothing to list');
  await R.place(r1.id,EL,0,'add',1,'','');await R.place(r1.id,PR,0,'add',1,'','');assert.equal(foods().length,count+1,'the new ingredient once');
  // Copies from before are listed, and stay.
  await c.S.commit(s=>{const f=s.foods.find(x=>x.id==='ingredient_oats');for(const k of ['recipe_food_old1','recipe_food_old2'])s.foods.push({...f,id:k,unit:'grams'});},'Old copies');
  await c.go('#/foods');c.w.PandaPortal.render();assert.match(c.text('[data-recipe-copies]'),/Copies from recipes \(3\).*Rolled oats · dry · copies: 2 · used in plans: 0/);assert.match(c.text('[data-recipe-copies]'),/Own mix · copies: 1 · used in plans: [1-9]/);assert.equal(c.S.get().foods.filter(f=>R.isCopy(f)).length,3);
  pass('A recipe in a meal plan, from the recipe or in the editor, points to the foods that exist, with the same nutrition; an ingredient of the coach\'s own is added once and used again; copies from before are listed on Foods with how many plans use them, and none is deleted');
  // A cleared plan, and the calculator without one.
  await assign(db2,PR,{nutrition_id:''});await until(()=>!c.w.PandaCloud.busy);await c.w.PandaCloud.refresh();await c.go('#/clients');c.w.PandaPortal.render();
  {const host=c.w.document.createElement('div');host.innerHTML=button('calculator',{id:PR});c.w.document.body.append(host);host.firstElementChild.click();await until(()=>c.$('#modal [data-form="calculator"]'),'the calculator');host.remove();
   const f=c.$('#modal form'),set=(k,v)=>{const el=f.elements.namedItem(k);el.value=v;el.dispatchEvent(new c.w.Event('input',{bubbles:true}));};for(const [k,v] of [['age',30],['weight',70],['height',170],['target_override',2000]])set(k,v);for(const k of ['coefficient','activity']){const s=f.elements.namedItem(k);if(s&&!s.value)s.value=[...s.options].find(o=>o.value).value;}f.elements.namedItem('suitable').checked=true;c.send(f);await until(()=>c.$('.calorie-macros')||f.querySelector('.form-error').textContent,'the result');assert.equal(f.querySelector('.form-error').textContent,'');
   assert.deepEqual(c.all('.calorie-macros>div>span').map(x=>x.textContent),['Protein','Carbs','Fat']);await c.click('#modal [data-action="calorie-draft"]',()=>c.w.PandaPortal.getRoute()==='editor'&&c.$('[data-path="targets.calories"]'));assert.equal(c.$('[data-path="targets.calories"]').value,'2000');assert(!c.all('.food-editor-row').length,'an empty plan');assert.deepEqual(c.all('[data-path^="targets."]').map(x=>x.dataset.path.slice(8)),['calories','protein','carbs','fat','fiber','water']);c.w.PandaPortal.resetView(false);}
  pass('Nutrition targets are always in the order calories, protein, carbs, fat, in the editor and the calculator; for a client without a nutrition plan the calculator starts an empty draft');
  for(const t of open)assert.deepEqual(t.errors||[],[]);
  pass('The editor of a shared plan names everyone who uses it; "Make a copy for this client" gives the changes to that client alone, and the others keep the plan as it was saved');

  const guide=require('node:fs').readFileSync(require('node:path').join(root,'docs/DEPLOY.md'),'utf8');for(const [en,ar] of Object.entries(c.w.PandaPlans.AR)){assert(/[؀-ۿ]/.test(ar),en);assert(guide.includes(`"${en}" → \`${ar}\``),'Not on the DRAFT list in DEPLOY.md: '+en);}
  pass('Every Arabic text about plans is on the DRAFT list in DEPLOY.md');
 }finally{await tick(200);for(const t of open)t.close();await db2.close();}
}
module.exports={sql,ui,helpers:{demo,button,newClient,assign,queued}};
