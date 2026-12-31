// The coach's own texts (migration 054, 16-cloud.js): the sentences for the coach in the notes of plans and supplements, and hidden
// articles. sql() asks the database as the coach and as clients, also after an older portal saved. ui() compares the two copies of the
// patterns, then signs in to the assembled portal as the coach, who edits a plan, and as the client, and searches all the client's
// browser received. Called from verify.cjs; each check reports through pass().
const assert=require('node:assert/strict');
const {browser:{until,tick}}=require('./access-expiry.cjs');
const {helpers:{as,one,record,save,plans,install,definition}}=require('./client-intake.cjs');
const {helpers:{people,readAll,refused,signIn,ids}}=require('./client-privacy.cjs');
const M54='202612310054_coach_texts.sql',{coach:COACH,ada:ADA,bo:BO}=ids;
const PLAN={program_id:'studio_two_day_start',cardio_id:'panda_cardio_bike_base',nutrition_id:'studio_nutrition_everyday'},PACK='panda_supp_creatine';
// Words of every sentence that is for the coach, in the built-in notes (an article may say "before assigning it" to a client), and what a
// client must still get.
const FOR_COACH=/coach template( for|:)|before publishing|before assignment|before assigning\.|individual review|initially match|adult coaching|not needed; review|نموذج للمدرب|قالب للمدرب|قبل النشر|الأهداف قبل التخصيص|الفردي قبل التخصيص|مراجعة فردية|قالب تدريب للبالغين|احذف ما لا يلزم/i;
const FOR_CLIENT=['Warm up, then use 1–3 lighter rehearsal sets','قم بالإحماء ثم نفّذ','Main ride 25 min plus 5 min easy warm-up','حافظ على القدرة على الكلام','Check allergies, preparation state and product labels.','راجع الحساسية وحالة التحضير','ZQ-OWN take it with breakfast'];
const HIDDEN='ZQ-HIDDEN-ARTICLE',SHOWN='ZQ-SHOWN-ARTICLE',OWN=' ZQ-OWN take it with breakfast';
const rows=async(db,where='')=>(await db.query(`select kind,id,data,revision::int revision from panda_records ${where} order by kind,id`)).rows;
const change=(kind,id,data,revision)=>[{kind,id,data,revision}];
// One client on the built-in plans, as the portal of before migration 054 stored it: every note whole.
async function assigned(db){
 const pack=(await record(db,'supplement_templates',PACK)).data;
 await db.query("update panda_records set data=data||'{\"status\":\"published\"}' where id=any($1)",[Object.values(PLAN)]);
 await db.query("update panda_records set data=data||$2::jsonb where kind='clients' and id=$1",[ADA,JSON.stringify({...PLAN,supplement_template_id:PACK,supplement_plan_name:pack.name,supplement_plan_notes:pack.notes+OWN,supplement_plan_notes_ar:pack.notes_ar})]);
 const a=await one(db,"select id,data from panda_records where kind='articles' and data->>'status'='published' order by id limit 1");
 for(const [id,title,hidden] of [['zq_hidden',HIDDEN,true],['zq_shown',SHOWN,false]])await db.query("insert into panda_records(kind,id,data) values('articles',$1,$2)",[id,JSON.stringify({...a.data,id,title,hidden})]);
 return pack;
}

async function sql({PGlite,bootstrap,migrations},pass){
 const text=migrations.find(([f])=>f===M54)?.[1];assert(text,'Migration 054 is missing');
 {const bare=await install(PGlite,bootstrap,migrations.filter(([f])=>f<'202611130023'));await assert.rejects(()=>bare.exec(text),/review migration 054/);await bare.exec('rollback');await bare.close();}
 const db=await install(PGlite,bootstrap,migrations.filter(([f])=>f<M54));await people(db);const pack=await assigned(db);

 // The update. Ada has a phone with notifications: a plan that changes would tell her.
 await db.query("insert into panda_private.push_subscriptions(user_id,session_id,endpoint,p256dh,auth,events) values($1,$1,'https://fcm.googleapis.com/x',$2,$3,'{plan}')",[ADA,'B'+'a'.repeat(86),'a'.repeat(22)]);
 const others=async()=>JSON.stringify(await Promise.all(['panda_private.push_queue','panda_private.plan_assignments','panda_private.access_history','public.panda_events','public.panda_accounts'].map(async t=>(await db.query('select * from '+t+' order by 1')).rows)));
 await db.query('begin');await db.query("update panda_records set data=data||'{\"weeks\":7}' where id=$1",[PLAN.program_id]);assert.equal((await one(db,'select count(*)::int n from panda_private.push_queue')).n,1,'a changed plan would send a notification');await db.query('rollback');
 const was=await rows(db),quiet=await others();
 await db.exec('alter table panda_records disable trigger panda_push_record');await assert.rejects(()=>db.exec(text),/switched off/);await db.exec('rollback');await db.exec('alter table panda_records enable trigger panda_push_record');
 await db.exec(text);
 assert.equal(await others(),quiet,'the update sends, writes and assigns nothing');
 const now=await rows(db),find=(list,k,id)=>list.find(x=>x.kind===k&&x.id===id);let split=0;
 for(const x of was){const y=find(now,x.kind,x.id),fields=x.kind==='clients'?['supplement_plan_notes','supplement_plan_notes_ar']:['programs','nutrition_plans'].includes(x.kind)?['notes','notes_ar']:[],touched=fields.filter(f=>FOR_COACH.test(x.data[f]||''));
  if(x.kind==='client_private'&&x.id===ADA){assert.deepEqual(y.data,{...x.data,supplement_plan_notes:pack.notes+OWN,supplement_plan_notes_ar:pack.notes_ar});continue;}
  if(!touched.length){assert.deepEqual(y,x,'untouched: '+x.kind+' '+x.id);continue;}
  split++;assert.equal(y.revision,x.revision+1);const rest=r=>Object.fromEntries(Object.entries(r).filter(([k])=>!touched.includes(k)));assert.deepEqual(rest(y.data),rest(x.data));
  const kept=x.kind==='clients'?find(now,'client_private',x.id).data:find(now,'plan_history','notes:'+x.kind+':'+x.id).data;for(const f of touched){assert.equal(kept[f],x.data[f],'kept whole');assert(!FOR_COACH.test(y.data[f]),y.data[f]);assert(y.data[f].length<x.data[f].length);}}
 assert(split>=17,'split: '+split);assert.equal(now.length-was.length,split-1);
 const def=await definition(db,'panda_private.readable(text,text,uuid,jsonb)');await db.exec(text);assert.deepEqual(await rows(db),now);assert.equal(await definition(db,'panda_private.readable(text,text,uuid,jsonb)'),def);
 for(const f of ['client_text(text)','split_coach_texts()'])for(const r of ['anon','authenticated'])assert.equal((await one(db,'select has_function_privilege($1,$2,\'execute\') p',[r,'panda_private.'+f])).p,false);
 pass(`Migration 054 stops without its prerequisites or with a trigger switched off, moves the coach's sentences out of ${split} stored notes and keeps every note whole for the coach; no other field or record changes, no client is notified, no history is written, and a second run changes nothing`);

 // What each account can read.
 const check=async()=>{const got=await readAll(db,ADA),all=JSON.stringify(got);assert(!FOR_COACH.test(all),'sentence for the coach: '+all.match(FOR_COACH)?.[0]);assert(!all.includes(HIDDEN),'hidden article');for(const x of [...FOR_CLIENT,SHOWN])assert(all.includes(x),'missing: '+x);assert.equal(got.asked.plan_history,0);assert.equal(got.asked.client_private,0);
  for(const id of [PLAN.program_id,PLAN.cardio_id,PLAN.nutrition_id])assert(got.records.some(r=>r.id===id),id);
  assert.equal(await as(db,ADA,async()=>(await db.query("select id from panda_records where id='zq_hidden' or data->>'hidden'='true'")).rows.length),0);};
 await check();const bo=JSON.stringify(await readAll(db,BO));assert(!FOR_COACH.test(bo)&&!bo.includes(HIDDEN));
 const coach=JSON.stringify((await readAll(db,COACH)).records);for(const x of [HIDDEN,SHOWN,...FOR_CLIENT])assert(coach.includes(x),x);
 for(const x of was)for(const f of ['notes','notes_ar','supplement_plan_notes','supplement_plan_notes_ar'])if(typeof x.data[f]==='string')assert(coach.includes(JSON.stringify(x.data[f]).slice(1,-1)),'the coach lost '+x.kind+' '+x.id+' '+f);
 const saveSql='select panda_save($1::jsonb)',pid='notes:programs:'+PLAN.program_id;
 for(const [k,id,data,rev] of [['plan_history',pid,{id:pid,notes:'x'},1],['plan_history',pid,null,1],['plan_history','notes:programs:new',{id:'notes:programs:new',notes:'x'},0]])await refused(db,ADA,saveSql,[JSON.stringify(change(k,id,data,rev))],/Access denied|Coach access required/);
 pass('Asked directly, the database gives a client the plans, supplement notes and articles without one sentence for the coach and without a hidden article, by kind, by id or all at once; the instructions for the client still arrive, and the coach reads every note whole and the hidden article');

 // A portal that does not know about it: an older version, or a script.
 const program=await record(db,'programs',PLAN.program_id),whole=find(was,'programs',PLAN.program_id).data.notes,edited=whole+' Ask about the shoulder.';
 await save(db,COACH,change('programs',PLAN.program_id,{...program.data,notes:edited},program.revision));
 assert.equal((await record(db,'plan_history',pid)).data.notes,edited);let row=await record(db,'programs',PLAN.program_id);assert(row.data.notes.endsWith('Ask about the shoulder.'));await check();
 await save(db,COACH,change('programs',PLAN.program_id,{...row.data,weeks:9},row.revision));assert.equal((await record(db,'plan_history',pid)).data.notes,edited,'a short note that comes back does not remove the whole one');
 await save(db,COACH,change('programs','copy_1',{...row.data,id:'copy_1',notes:whole},0));assert.equal((await record(db,'plan_history','notes:programs:copy_1')).data.notes,whole);assert(!FOR_COACH.test((await record(db,'programs','copy_1')).data.notes));
 const own=await record(db,'clients',ADA);await save(db,COACH,change('clients',ADA,{...own.data,supplement_plan_notes:pack.notes},own.revision));
 const priv=(await record(db,'client_private',ADA)).data;assert.equal(priv.supplement_plan_notes,pack.notes);assert(priv.coach_notes,'the private note stays');assert.equal((await record(db,'clients',ADA)).data.supplement_plan_notes,'');
 const mine=await record(db,'clients',ADA);await save(db,ADA,change('clients',ADA,{...mine.data,goal:'Stronger'},mine.revision));assert.deepEqual((await record(db,'client_private',ADA)).data,priv,'a client saving their profile changes nothing for the coach');
 // Written straight to the table, private notes first (scripts/demo/seed.mjs).
 await db.query("delete from panda_records where kind in ('clients','client_private') and id=$1",[BO]);for(const [k,data] of [['client_private',{id:BO,coach_notes:'Mine'}],['clients',{...own.data,id:BO,supplement_plan_notes:pack.notes}]])await db.query('insert into panda_records(kind,id,owner_id,data) values($1,$2::text,$2::text::uuid,$3)',[k,BO,JSON.stringify(data)]);
 assert.deepEqual((await record(db,'client_private',BO)).data,{id:BO,coach_notes:'Mine',supplement_plan_notes:pack.notes});
 const plain=' Eat slowly.\nDrink 2.5 L of water; adjust servings if hungry. ';row=await record(db,'nutrition_plans','nutrition_balanced');await save(db,COACH,change('nutrition_plans','nutrition_balanced',{...row.data,notes:plain},row.revision));assert.equal((await record(db,'nutrition_plans','nutrition_balanced')).data.notes,plain);assert.equal(await record(db,'plan_history','notes:nutrition_plans:nutrition_balanced'),undefined);
 pass('A whole note saved by an older portal, a copied plan or a newly assigned supplement plan is split by the database itself; the coach\'s private note and the kept texts stay, and a note without such sentences is stored letter by letter');

 // The search finds a leak when there is one.
 await db.query("update panda_records set data=data||$2::jsonb where kind='clients' and id=$1",[ADA,JSON.stringify({supplement_plan_notes:OWN.trim()})]);await check();
 await db.exec(def.replace(/ and coalesce\(body->'hidden'[^;]*;/,';'));await assert.rejects(check,/hidden article/);await db.exec(def);await check();
 await db.exec('alter table panda_records disable trigger panda_split_coach_texts');await db.query("update panda_records set data=data||$2::jsonb where kind='programs' and id=$1",[PLAN.program_id,JSON.stringify({notes:whole})]);await assert.rejects(check,/sentence for the coach/);
 await db.close();
 pass('The check itself works: without the rule for hidden articles, or without the trigger, the same search finds the text');
}

async function ui({PGlite,bootstrap,migrations},html,pass){
 const db=await install(PGlite,bootstrap,migrations),open=[];await people(db);await assigned(db);
 const stock=(await rows(db)).filter(x=>['programs','nutrition_plans','supplement_templates'].includes(x.kind));
 try{
  const c=await signIn(html,db,COACH,'coach');open.push(c);const cut=c.w.PandaCloud.clientText;
  // The page and the database take out the same: every built-in note, and sentences in other orders, cases and lines.
  const whole=(await rows(db,"where kind='plan_history' and id like 'notes:%'")).flatMap(x=>[x.data.notes,x.data.notes_ar]).concat(stock.flatMap(x=>[x.data.notes,x.data.notes_ar])).filter(Boolean),parts=whole.flatMap(t=>t.split(/(?<=\.)\s+/)),samples=new Set(['','  ','Coach template','COACH TEMPLATE: x','a\n\ncoach template b\nc','Template portions a require individual review b require individual review. c','Template portions a\nrequire individual review','Remove anything not needed','2.5 L. Adjust servings 2.5 before publishing. Eat.',...whole,...whole.map(t=>t.toUpperCase()),...whole.map(t=>t.replace(/\. /g,'.\n'))]);
  for(let i=0;i<400;i++)samples.add([0,1,2,3].map(j=>parts[(i*7+j*(i%11+3)*5)%parts.length]).join(['\n',' ','','\n\n'][i%4]));
  let cuts=0;for(const s of samples){const {t}=await one(db,'select panda_private.client_text($1) t',[s]);assert.equal(cut(s),t,JSON.stringify(s));if(t!==s.trim())cuts++;assert.equal(cut(t),t,'nothing is left: '+t);}
  assert(cuts>200);pass(`The page and the database take the same sentences out of ${samples.size} notes in English and Arabic: every built-in one, and mixed ones in other orders, cases and lines`);

  // The coach: whole notes, one edit, one removal, a second save without a conflict.
  const note=async(kind,id)=>(await record(db,kind,id))?.data,pid='notes:programs:'+PLAN.program_id,state=()=>c.S.get(),program=()=>state().programs.find(p=>p.id===PLAN.program_id),me=()=>state().clients.find(x=>x.id===ADA);
  const kept=(await note('plan_history',pid)).notes;assert.match(kept,FOR_COACH);assert.equal(program().notes,kept);assert.match(program().notes_ar,FOR_COACH);assert.match(me().supplement_plan_notes,/Adult coaching template.*ZQ-OWN/);assert(state().articles.some(a=>a.title===HIDDEN));
  c.w.location.hash='#/plans';await tick(60);await until(()=>c.w.document.querySelector(`[data-action="plan-edit"][data-id="${PLAN.program_id}"]`),'plans');c.w.document.querySelector(`[data-action="plan-edit"][data-id="${PLAN.program_id}"]`).click();
  await until(()=>c.w.document.querySelector('[data-form="editor"] [name="notes"]'),'builder');assert.equal(c.w.document.querySelector('[data-form="editor"] [name="notes"]').value,kept,'the builder shows all of it');
  c.saves.length=0;await c.S.commit(s=>{s.programs.find(p=>p.id===PLAN.program_id).weeks=9;},'x');assert.deepEqual(c.saves.flat().map(x=>x.kind),['programs'],'only what changed is sent');assert(!FOR_COACH.test(JSON.stringify(c.saves)));
  const edited=kept.replace('Coach template for healthy adults.','Coach template for healthy adults, second version.')+' ZQ-NEW-SENTENCE.';
  await c.S.commit(s=>{s.programs.find(p=>p.id===PLAN.program_id).notes=edited;},'x');assert.equal((await note('plan_history',pid)).notes,edited);assert.match((await note('programs',PLAN.program_id)).notes,/ZQ-NEW-SENTENCE\.$/);assert(!FOR_COACH.test((await note('programs',PLAN.program_id)).notes));
  await c.S.commit(s=>{s.clients.find(x=>x.id===ADA).coach_notes='Second note';},'x');assert.match((await note('client_private',ADA)).supplement_plan_notes,/Adult coaching template/);
  await c.S.commit(s=>{const p=s.nutrition_plans.find(x=>x.id==='studio_nutrition_vegetarian');p.notes='Only this.';p.notes_ar='هذا فقط.';},'x');assert.equal(await note('plan_history','notes:nutrition_plans:studio_nutrition_vegetarian'),undefined);assert.equal((await note('nutrition_plans','studio_nutrition_vegetarian')).notes,'Only this.');
  await c.w.PandaCloud.refresh();assert.equal(program().notes,edited);assert.equal(state().nutrition_plans.find(x=>x.id==='studio_nutrition_vegetarian').notes,'Only this.');assert.match(me().supplement_plan_notes,/Adult coaching template.*ZQ-OWN/);assert.equal(me().coach_notes,'Second note');
  // An older portal changed the client's part on its own: that counts.
  await db.query("update panda_records set data=data||'{\"notes\":\"Changed elsewhere.\"}',revision=revision+1 where kind='programs' and id=$1",[PLAN.program_id]);await c.w.PandaCloud.refresh();assert.equal(program().notes,'Changed elsewhere.');
  await c.S.commit(s=>{s.programs.find(p=>p.id===PLAN.program_id).notes=edited;},'x');assert.equal((await note('plan_history',pid)).notes,edited);assert.deepEqual(c.errors,[]);
  pass('In the portal the coach reads and edits every note whole, in the builder and on the client; the page sends the client\'s part and the coach\'s part apart, sends nothing it did not change, and drops the kept text when the coach removes those sentences');

  // The client, on every page that shows such a text, in both languages.
  const t=await signIn(html,db,ADA,'client.ada');open.push(t);let seen='';
  for(const l of ['en','ar']){t.w.PandaExperience.set('language',l);t.w.PandaPortal.render();for(const r of ['training','cardio','nutrition','supplements','education','dashboard']){t.w.location.hash='#/'+r;await tick(60);seen+=t.w.document.querySelector('#main').textContent;}}
  t.w.PandaExperience.set('language','en');t.w.location.hash='#/education';t.w.PandaPortal.render();await until(()=>t.w.document.querySelector('[data-form="education-search"]'),'education');
  const f=t.w.document.querySelector('[data-form="education-search"]');f.querySelector('[name="query"]').value='ZQ-';f.dispatchEvent(new t.w.Event('submit',{bubbles:true,cancelable:true}));await tick(60);seen+=t.w.document.querySelector('#main').textContent;
  const all=t.received.join('\n')+JSON.stringify(t.S.get())+t.S.export()+t.w.document.body.outerHTML.replace(/<script[\s\S]*?<\/script>/g,'')+Object.values(t.w.localStorage).join('\n');
  assert(!FOR_COACH.test(all),'received: '+all.match(FOR_COACH)?.[0]);assert(!all.includes(HIDDEN));assert(!/"plan_history"|notes:programs/.test(all));
  for(const x of [...FOR_CLIENT,SHOWN,'ZQ-NEW-SENTENCE'])assert(all.includes(x),'missing: '+x);
  for(const x of ['Main ride 25 min plus 5 min easy warm-up','Check allergies, preparation state and product labels.','ZQ-OWN take it with breakfast',SHOWN])assert(seen.includes(x),'not on a page: '+x);
  assert.deepEqual(t.errors,[]);
 }finally{await tick(60);for(const t of open)t.close();await db.close();}
 pass('Signed in to the portal as a client, nothing the browser receives, keeps, shows or exports holds a sentence for the coach or a hidden article; the coach\'s instructions for the client and the other articles are there');
}
module.exports={sql,ui};
