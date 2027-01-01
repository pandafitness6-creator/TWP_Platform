// Plans from the client's page (migration 057, 25-client-plans.js, 26-portal.js): whose a plan is, the first plan that makes a client
// active, and nothing typed or saved that gets lost. Called from verify.cjs; each check reports through pass().
const assert=require('node:assert/strict');
const {browser:{until,tick}}=require('./access-expiry.cjs');
const {helpers:{as,one,record,save,install,profile,filled}}=require('./client-intake.cjs');
const {helpers:{setup,E,COACH}}=require('./today.cjs');
const {helpers:{signIn,refused}}=require('./client-privacy.cjs');
const {helpers:{newClient,assign,queued}}=require('./plans.cjs');
const {helpers:{entry}}=require('./health-log.cjs'),crypto=require('node:crypto');
// A current problem, reported by the client, who agreed to the health log in the wording of the day.
const health=async(db,uid,day)=>{const ask=f=>as(db,uid,()=>one(db,f,[uid])),{r}=await ask('select panda_health_log($1) r'),x=r.consent_ask;await as(db,uid,()=>db.query('select panda_health_report($1,$2,$3,$4)',[crypto.randomUUID(),uid,JSON.stringify(entry({started_on:day})),x?JSON.stringify({language:'en',version:x.version,wording:x.en}):null]));};
const M57='202701010057_client_plans.sql',NIA='22222222-5700-4000-8000-000000000001',OMAR='22222222-5700-4000-8000-000000000002',UMA='22222222-5700-4000-8000-000000000003',BEA='22222222-5700-4000-8000-000000000004',ILL='22222222-5700-4000-8000-000000000005';
const rows=async(db,q,a=[])=>(await db.query(q,a)).rows;
const put=async(db,kind,data)=>save(db,COACH,[{kind,id:data.id,data,revision:(await record(db,kind,data.id))?.revision||0}]);
// A plan of the coach's own, made from a ready-made one.
async function plan(db,id,extra={},kind='programs',from='plan_strength'){const p=(await record(db,kind,from)).data;await put(db,kind,{...p,id,name:'Plan '+id,description:'',notes:'',version:1,...(kind==='supplement_templates'?{}:{versions:[]}),status:'published',...extra});}
const answers=(uid,personal={},status='submitted')=>{const d=filled(uid,status);d.personal={neck_cm:35,waist_cm:80,name:'X',sex:'Female',age:31,height:168,weight:64,goal:'Get strong',...personal};return d;};

async function sql({PGlite,bootstrap,migrations},pass){
 const text=migrations.find(([f])=>f===M57)?.[1];assert(text,'Migration 057 is missing');
 {const bare=await install(PGlite,bootstrap,migrations.filter(([f])=>f<'202701010056'));await assert.rejects(()=>bare.exec(text),/review migration 057/);await bare.exec('rollback');await bare.close();}
 const db=await install(PGlite,bootstrap,migrations.filter(([f])=>f<M57));await db.exec("set timezone='UTC'");await setup(db);
 const all=async()=>JSON.stringify(await Promise.all(['panda_records order by kind,id','panda_accounts order by user_id','panda_private.plan_assignments order by id','panda_private.push_queue'].map(t=>rows(db,'select * from '+t)))),was=await all();
 const defs=async()=>(await one(db,"select string_agg(pg_get_functiondef(p.oid),'' order by p.oid) d from pg_proc p where p.pronamespace in ('panda_private'::regnamespace,'public'::regnamespace) and p.prokind='f'")).d;
 await db.exec(text);const d1=await defs();await db.exec(text);assert.equal(await defs(),d1);assert.equal(await all(),was);
 for(const f of ['panda_private.guard_plan_owner()','panda_private.drop_plans(text,text[])','panda_private.remove_client_plans()'])for(const r of ['anon','authenticated','service_role'])assert.equal((await one(db,"select has_function_privilege($1,$2,'execute') p",[r,f])).p,false,r+' '+f);
 assert.deepEqual(await Promise.all(['anon','authenticated'].map(async r=>(await one(db,"select has_function_privilege($1,'public.panda_delete_plan(text,text,text[])','execute') p",[r])).p)),[false,true]);
 pass('Migration 057 stops when 056 is missing, marks no plan and changes no client, plan or history, and re-runs without a change');

 for(const [uid,pkg] of [[NIA,'coaching'],[OMAR,'coaching']])await newClient(db,uid,pkg,{status:uid===NIA?'active':'onboarding'});
 // Whose plan it is: saved together with the client, in any order, and never for anybody else.
 await plan(db,'nia_plan',{client_id:NIA,notes:'for Nia'});await assign(db,NIA,{program_id:'nia_plan'});await assert.rejects(()=>assign(db,OMAR,{program_id:'nia_plan'}),/belongs to another client/);
 for(const [kind,from,field] of [['nutrition_plans','nutrition_balanced','nutrition_id'],['supplement_templates',(await one(db,"select id from panda_records where kind='supplement_templates' order by id limit 1")).id,'supplement_template_id']]){await plan(db,'nia_'+kind,{client_id:NIA},kind,from);await assert.rejects(()=>assign(db,OMAR,{[field]:'nia_'+kind}),/belongs to another client/,kind);await assign(db,NIA,{[field]:'nia_'+kind});}
 const nia=(await record(db,'programs','nia_plan')).data;await assert.rejects(()=>put(db,'programs',{...nia,client_id:OMAR}),/belongs to another client/);await assert.rejects(()=>plan(db,'lost',{client_id:'nobody'}),/Choose an existing client/);
 await plan(db,'shared');await assign(db,OMAR,{program_id:'shared'});await assert.rejects(async()=>put(db,'programs',{...(await record(db,'programs','shared')).data,client_id:NIA}),/Other clients use this plan/);
 pass('A plan of one client is refused for everybody else by the database, for training, nutrition and supplements, cannot move to another client, and a plan that others use cannot be marked as one client\'s own');

 // Marking a plan is no news for the client; a change is.
 await db.exec('delete from panda_private.push_queue');await put(db,'programs',{...(await record(db,'programs','shared')).data,client_id:OMAR,version:2});assert.deepEqual(await queued(db,OMAR),[]);
 await put(db,'programs',{...(await record(db,'programs','shared')).data,notes:'Slower',version:3});assert.equal((await queued(db,OMAR)).length,1);
 // A draft of a client's own never reaches the client.
 await plan(db,'omar_draft',{client_id:OMAR,status:'draft'});const seen=async(uid,id)=>(await as(db,uid,()=>db.query('select id from panda_records where id=$1',[id]))).rows.length;assert.equal(await seen(OMAR,'omar_draft'),0);assert.equal(await seen(OMAR,'shared'),1);assert.equal(await seen(NIA,'shared'),0);
 pass('Marking an existing plan as a client\'s own sends no notification, a real change does; a draft never reaches the client, and no client can read another client\'s plan');

 // Deleting a plan: the coach only, and only with the clients that were shown.
 const gone=(uid,...a)=>as(db,uid,()=>one(db,'select panda_delete_plan($1,$2,$3) r',a));
 await refused(db,OMAR,'select panda_delete_plan($1,$2,$3)',['programs','shared',[OMAR]],/Coach access required/);
 await assert.rejects(()=>gone(COACH,'programs','shared',[]),/clients who use this plan have changed/);await assert.rejects(()=>gone(COACH,'clients',OMAR,[]),/Choose an existing plan/);await assert.rejects(()=>gone(COACH,'programs','nothing',[]),/no longer exists/);assert(await record(db,'programs','shared'));
 const before=(await record(db,'clients',OMAR)).revision;await gone(COACH,'programs','shared',[OMAR]);const now=await record(db,'clients',OMAR);assert.equal(now.data.program_id,'');assert.equal(now.revision,before+1,'an older page cannot save over it');assert.equal(await record(db,'programs','shared'),undefined);
 assert.equal((await rows(db,"select id from panda_records where kind='plan_history' and id like '%programs:shared'")).length,0);
 pass('Only the coach deletes a plan, and only when the clients who use it are still those the page showed; their assignment is empty afterwards and the versions are gone too');

 // (c) Access ends and the client renews: the plans are still there.
 await put(db,'supplement_templates',{...(await record(db,'supplement_templates','nia_supplement_templates')).data});
 const plansOf=async()=>{const c=(await record(db,'clients',NIA)).data;return [c.program_id,c.nutrition_id,c.supplement_template_id];},had=await plansOf();
 await db.query("update panda_accounts set access_expires_on=current_date-20 where user_id=$1",[NIA]);assert.equal(await seen(NIA,'nia_plan'),0,'nothing to read while access has ended');
 await db.query('select panda_extend_access($1,30)',[NIA]);assert.deepEqual(await plansOf(),had);assert.deepEqual(await Promise.all(['nia_plan','nia_nutrition_plans'].map(id=>seen(NIA,id))),[1,1]);
 pass('After access has ended and the client renews, the same training, nutrition and supplement plans are assigned and readable again');

 // Goal weight is optional; the other three are not.
 const send=d=>save(db,OMAR,[{kind:'client_intake',id:OMAR,data:d,revision:0}],'Updated intake questionnaire');
 await assert.rejects(()=>send(answers(OMAR,{goal_weight:5})),/goal weight of 20–400 kg, or leave it empty/);await assert.rejects(()=>send(answers(OMAR,{wish:5})),/Invalid personal details/);
 for(const personal of [{},{goal_weight:null},{goal_weight:60.5}]){await send(answers(OMAR,personal));const x=(await record(db,'client_intake',OMAR)).data;assert.equal(x.status,'submitted');assert.equal(x.personal.goal_weight,personal.goal_weight);assert(!('goal_weight' in x.submitted_profile));await db.query("delete from panda_records where kind='client_intake'");}
 const c=await record(db,'clients',OMAR);await save(db,COACH,[{kind:'clients',id:OMAR,data:{...c.data,goal_weight:null,status:'active'},revision:c.revision}]);
 for(const k of ['age','height','weight']){const r=await record(db,'clients',OMAR);await assert.rejects(()=>save(db,COACH,[{kind:'clients',id:OMAR,data:{...r.data,[k]:null},revision:r.revision}]),/Invalid client measurements/,k);}
 pass('An active client needs age, height and weight and no goal weight; the intake takes a goal weight, an empty one, or none at all, as intakes sent before');

 // Deleting a client: their own plans go, with versions and notes; templates, shared plans and plans of others stay.
 await plan(db,'template');await plan(db,'loose');await assign(db,NIA,{program_id:'loose'});await plan(db,'nia_cardio',{client_id:NIA,plan_type:'cardio',status:'draft'});
 await put(db,'programs',{...(await record(db,'programs','nia_plan')).data,notes:'again',version:9,versions:[{version:1,saved_at:new Date().toISOString(),snapshot:{}}]}).catch(()=>{});
 const count=async()=>(await rows(db,"select kind,id from panda_records where kind in ('programs','nutrition_plans','supplement_templates') order by kind,id")).map(x=>x.id),all_=await count(),name=(await record(db,'clients',NIA)).data.name;
 await as(db,COACH,()=>db.query('select panda_delete_client($1,$2)',[NIA,name]));await db.query('delete from auth.users where id=$1',[NIA]);const left=await count();
 assert.deepEqual(all_.filter(x=>!left.includes(x)).sort(),['nia_cardio','nia_nutrition_plans','nia_plan','nia_supplement_templates']);assert(left.includes('template')&&left.includes('loose')&&left.includes('omar_draft'));
 assert.equal((await rows(db,"select id from panda_records where kind='plan_history' and id ~ 'nia_'")).length,0);assert.equal((await rows(db,'select 1 from panda_records where data::text like $1',['%'+NIA+'%'])).length,0,'nothing about the client is left');
 pass('"Delete client and all data" deletes the plans made for that client, drafts too, with their versions and notes; templates, unmarked plans and plans of other clients stay');
 await db.close();
}

async function ui({PGlite,bootstrap,migrations,root},html,pass){
 const db=await install(PGlite,bootstrap,migrations),open=[];await db.exec("set timezone='UTC'");await setup(db);
 const none={goal_weight:null,status:'onboarding'};await newClient(db,NIA,'coaching',{...none,name:'Nia New',age:null});await newClient(db,OMAR,'coaching',{...none,name:'Omar Open'});await newClient(db,UMA,'essential',{name:'Uma Upgrade',program_id:'plan_strength'});
 {const c=await record(db,'clients',NIA);await save(db,NIA,[{kind:'clients',id:NIA,data:{...c.data,age:31},revision:c.revision},{kind:'client_intake',id:NIA,data:answers(NIA),revision:0}],'Updated intake questionnaire');}
 // Nothing to read about Bea; Ilse answered no to everything in the intake and has a problem in the health log, which is on as on production.
 await one(db,'select panda_private.health_log_switch(true,true) r');const day=(await one(db,'select current_date::text d')).d;
 for(const [uid,name] of [[BEA,'Bea Brief'],[ILL,'Ilse Ill']]){await newClient(db,uid,'coaching',{...none,name});const d=answers(uid);d.medical.conditions.back_pain=false;d.medical.injuries_past_5_years={present:false,details:''};await save(db,uid,[{kind:'client_intake',id:uid,data:d,revision:0}],'Updated intake questionnaire');}
 await health(db,ILL,day);
 const sign=async(uid,login)=>{const t=await signIn(html,db,uid,login);open.push(t);const $=q=>t.w.document.querySelector(q);return Object.assign(t,{$,all:q=>[...t.w.document.querySelectorAll(q)],text:(q='#main')=>($(q)?.textContent||'').replace(/\s+/g,' ').trim(),
  go:async(hash,test)=>{t.w.location.hash=hash;await until(test||(()=>t.w.PandaPortal.getRoute()===hash.slice(2).split('?')[0]),hash);await tick(60);},
  click:async(q,test=()=>true)=>{const b=$(q);assert(b,'no '+q);b.click();try{await until(test,'after '+q);}catch(err){throw Error(err.message+' · '+t.w.PandaPortal.getRoute()+' · '+t.text('#toasts')+t.text('[role=status]')+' · '+t.all('.form-error').map(x=>x.textContent).join('|')+' · '+t.text('#modal').slice(0,200));}},
  type:(q,v)=>{const el=$(q);assert(el,'no '+q);el.value=v;el.dispatchEvent(new t.w.Event('input',{bubbles:true}));},
  send:()=>$('#modal form').dispatchEvent(new t.w.Event('submit',{bubbles:true,cancelable:true})),
  fresh:async()=>{await until(()=>!t.w.PandaCloud.busy);await t.w.PandaCloud.refresh();t.w.PandaPortal.render();},
  toast:()=>t.text('#toast')||t.text('.toast')});};
 const row=async id=>(await record(db,'clients',id)).data,prog=async id=>(await record(db,'programs',id))?.data;
 try{
  const c=await sign(COACH,'coach'),page=id=>c.go('#/client?id='+id+'&part=plans',()=>c.w.PandaPortal.getRoute()==='client'&&c.$(`[data-plan-kind=training] [data-client="${id}"]`)),saved=()=>until(()=>!c.w.PandaCloud.busy,'saved'),closed=()=>until(()=>!c.$('#modal').open&&!c.w.PandaCloud.busy,'closed and saved'),CP=c.w.PandaClientPlans;
  const A=(a,id)=>`[data-action="${a}"]`+(id?`[data-id="${id}"]`:'');

  // 1. The first plan. The intake is in: numbers from it, health answers first, and the client is active in the same save.
  await page(NIA);assert.match(c.text('.client-reasons'),/Needs a plan/);assert(!c.$(A('client-activate')),'no extra button: the plan does it');assert.deepEqual(c.all('[data-plan-kind]').map(x=>x.dataset.planKind),['training','cardio','nutrition','supplements']);
  for(const k of ['training','cardio','nutrition','supplements'])assert.deepEqual(c.all(`[data-plan-kind=${k}] .plan-actions button`).map(x=>x.textContent),['Choose a plan','Copy and change','Create new plan'],k);
  let taps=0;const tap=async(q,test)=>{taps++;await c.click(q,test);};
  await tap(`.client-reasons ${A('plan-choose')}`,()=>c.$('#modal [data-plan-chooser=training]'));assert.match(c.text('#modal .plan-client summary'),/Plan for Nia New.*Goal weight: Not set.*Back pain/);assert(!c.$(`#modal ${A('plan-give')}[data-id="studio_two_day_start"]`)||(await prog('studio_two_day_start')).status==='published','a draft cannot be assigned');
  await tap(`#modal ${A('plan-give','plan_strength')}`,()=>c.$('#modal [data-form="client-activate"]'));assert.match(c.text('#modal [data-activate-flag]'),/Back pain.*Ankle sprain 2023/);assert(!c.$('#modal input:not([name=read])'),'the age is in the intake: nothing to type');assert.equal((await row(NIA)).program_id,'','nothing saved yet');
  assert(!c.$('#modal form').checkValidity());c.send();await until(()=>/Confirm that you have read/.test(c.text('#modal .form-error')),'not without reading');c.$('#modal [name=read]').checked=true;taps+=2;c.send();await closed();
  let n=await row(NIA);assert.deepEqual([n.status,n.program_id,n.age,n.goal_weight],['active','plan_strength',31,null]);assert.equal(n.intake_read,(await record(db,'client_intake',NIA)).data.submitted_at);assert.equal(taps,4);assert.equal((await queued(db,NIA)).length,1);assert(!c.$('.client-reasons [data-why=flag]'),'read, so not asked again');
  pass('The first training plan makes the client active in the same save: age, height and weight come from the intake, nothing asks for a goal weight, and every health answer is listed and must be confirmed; 4 taps from the client page');

  await page(BEA);taps=0;await tap(`.client-reasons ${A('plan-choose')}`,()=>c.$('#modal [data-plan-chooser=training]'));await tap(`#modal ${A('plan-give','plan_strength')}`,()=>!c.$('#modal').open);await saved();assert.deepEqual([(await row(BEA)).status,(await row(BEA)).program_id,taps],['active','plan_strength',2]);
  await page(ILL);await c.click(`.client-reasons ${A('plan-choose')}`,()=>c.$('#modal [data-plan-chooser=training]'));await c.click(`#modal ${A('plan-give','plan_strength')}`,()=>c.$('#modal [data-form="client-activate"]'));assert(!c.$('#modal [data-activate-flag]'));assert.match(c.text('#modal'),/Current health problems/);assert(c.$('#modal [name=read]').required);c.w.PandaUI.close();assert.equal((await row(ILL)).status,'onboarding');
  pass('Without a health answer two taps make the client active; a current problem in the health log must be read first, also when the intake says nothing');

  // 2. Create for a client: a draft, then assigned. Without an intake the client stays in onboarding.
  await page(OMAR);await c.click(`[data-plan-kind=training] ${A('plan-own-new')}`,()=>c.w.PandaPortal.getRoute()==='editor'&&c.$('[data-form=editor]'));assert.match(c.text('[data-plan-client] summary'),/Plan for Omar Open.*Intake not finished/);assert(!c.$('[data-path=status]'));assert.deepEqual(c.all('.editor-save button').map(x=>x.textContent),['Save as draft','Save and assign']);
  c.type('[data-path=name]','Push and pull');await c.click(A('pick-exercise'),()=>c.$('#modal '+A('picker-add')));await c.click('#modal '+A('picker-add'),()=>c.$('.exercise-editor-row,[data-path^="sessions.0.exercises.0"]'));if(c.$('#modal').open)c.w.PandaUI.close();await c.click('.editor-save '+A('editor-draft'),()=>c.w.PandaPortal.getRoute()==='client');await saved();
  const mine=(await rows(db,"select id,data from panda_records where kind='programs' and data->>'client_id'=$1",[OMAR]))[0];assert.equal(mine.data.status,'draft');assert.equal(mine.data.name,'Push and pull','the name of the client is not in the title');assert.equal((await row(OMAR)).program_id,'');assert(c.w.location.hash.includes(OMAR));assert.match(c.text('[data-plan-kind=training]'),/None.*Draft Push and pull.*Continue/);
  await c.click(`[data-plan-draft] ${A('plan-edit')}`,()=>c.$('[data-form=editor]'));
  await c.click('.editor-save '+A('editor-assign'),()=>c.w.PandaPortal.getRoute()==='client');await saved();let o=await row(OMAR);assert.deepEqual([o.program_id,o.status],[mine.id,'onboarding']);assert.equal((await prog(mine.id)).status,'published');assert(!c.$(A('client-activate')),'not before the intake');
  // The client: Home opens, with a gentle reminder; the intake has the optional question.
  const t=await sign(OMAR,'new.'+OMAR.slice(-4));await until(()=>t.$('.today-ring')||t.$('[data-intake-reminder]'),'Home');assert.equal(t.w.PandaPortal.getRoute(),'dashboard');assert.match(t.text('[data-intake-reminder]'),/Your coach still needs a few answers from you\. Finish the questions/);
  await t.go('#/training');assert(!t.$('[data-plan-waiting]'));await t.go('#/intake?step=1',()=>t.$('[data-form=intake]'));assert(t.$('[name=goal_weight]')&&!t.$('[name=goal_weight]').required);assert.match(t.text('[data-form=intake]'),/Goal weight · kg \(optional\)/);
  await t.go('#/profile');assert.match(t.text(),/Goal weight.*Not set/);for(const r of ['#/progress','#/dashboard','#/roadmap']){await t.go(r);assert.doesNotMatch(t.text(),/undefined|NaN|null|\b0 kg/,r);}
  pass('"Create new plan" keeps the client and the intake in view, "Save as draft" does not assign, "Save and assign" returns to the client; without an intake the client stays in onboarding, sees the plan, and Today reminds them gently to finish the questions, with an optional goal weight that shows "Not set"');

  // (a) The intake arrives after the plan, with a health answer.
  await save(db,OMAR,[{kind:'client_intake',id:OMAR,data:answers(OMAR),revision:0}],'Updated intake questionnaire');await c.fresh();await c.go('#/coach',()=>c.$(`[data-client-row="${OMAR}"]`));assert.match(c.text(`[data-client-row="${OMAR}"] .client-why`),/^Health answer: check the plan/);
  await page(OMAR);assert.match(c.text('.client-reasons'),/Health answer: check the plan.*Read the answers/);await c.click('.client-reasons '+A('client-activate'),()=>c.$('#modal [data-activate-flag]'));assert.match(c.text('#modal'),/The client already has a plan\. Check it against these answers\./);c.$('#modal [name=read]').checked=true;c.send();await closed();
  o=await row(OMAR);assert.equal(o.status,'active');assert.equal(o.program_id,mine.id);await c.go('#/coach');assert(!/Health answer/.test(c.text(`[data-client-row="${OMAR}"]`)));
  pass('An intake that arrives after the plan, with a health answer, warns the coach to check the plan, on Overview and on the client page, until the coach confirms the answers with "Make active"');

  // 3 and 4. Whose plan: the lists, and a clean copy for anybody else.
  await c.go('#/plans',()=>c.$('[data-plan-list]'));const cards=()=>c.all('[data-plan-cards]>*').filter(x=>x.matches('article')),show=g=>c.click(`[data-plan-show="${g}"]`);assert.match(c.text('[data-plan-list]'),/For: Omar Open/);
  await show('clients');assert.equal(cards().length,1);await show('templates');assert(cards().length>1&&!/For: /.test(c.text('[data-plan-cards]')));await show('drafts');assert(cards().every(x=>!/Omar/.test(x.textContent)));await show('');c.type('[data-plan-search]','omar');assert.equal(cards().length,1);assert(!c.$('[data-plan-cards] '+A('plan-unpublish')),'a client plan is assigned, not published');c.type('[data-plan-search]','zzz');assert.match(c.text('[data-plan-cards]'),/No plans match/);
  await c.S.commit(s=>{const p=s.programs.find(x=>x.id===mine.id);p.notes='Omar: knee';p.sessions[0].exercises[0].client_note='Like Omar said';},'Notes');await saved();
  await page(NIA);await c.click(`[data-plan-kind=training] ${A('plan-choose')}`,()=>c.$('#modal [data-plan-chooser]'));const other=`#modal .plan-others [data-plan-option="${mine.id}"]`;assert(c.$(other));assert(!c.$(other+' '+A('plan-give')));assert.match(c.text(other),/For: Omar Open.*Make a clean copy/);assert.throws(()=>c.S.validate({...c.S.get(),clients:c.S.get().clients.map(x=>x.id===NIA?{...x,program_id:mine.id}:x)}),/belongs to another client/);
  await c.click(other+' '+A('plan-take'),()=>c.$('[data-form=editor]'));assert.match(c.text('[data-plan-client] summary'),/Nia New/);await c.click('.editor-save '+A('editor-assign'),()=>c.w.PandaPortal.getRoute()==='client');await saved();
  const hers=await prog((await row(NIA)).program_id);assert.notEqual(hers.id,mine.id);assert.equal(hers.client_id,NIA);assert.doesNotMatch(JSON.stringify({...hers,versions:[]}),/Omar|knee/);assert.deepEqual(hers.sessions.map(x=>x.exercises.length),[1]);assert.equal((await row(OMAR)).program_id,mine.id);
  // "Change plans" and the client form do not offer it either.
  await c.click(A('client-plans'),()=>c.$('#modal [data-form="client-plans"]'));assert(!c.$(`#modal option[value="${mine.id}"]`)&&c.$(`#modal option[value="${hers.id}"]`));c.w.PandaUI.close();
  // A template from a client's plan.
  await c.click(`[data-plan-kind=training] ${A('plan-edit',hers.id)}`,()=>c.$('[data-form=editor]'));assert.deepEqual(c.all('.editor-save button').map(x=>x.textContent),['Save plan']);const many=c.S.get().programs.length;await c.click(A('editor-template'),()=>c.S.get().programs.length===many+1);await saved();const tpl=c.S.get().programs.at(-1);assert.equal(tpl.client_id,undefined);assert.equal(tpl.status,'draft');c.w.PandaPortal.resetView(false);
  pass('Plans shows "For: [name]" or "Template", filters templates, client plans and drafts, and finds a plan by the client\'s name; a client plan is offered to nobody else, only as a clean copy without names and notes, and "Also save as a template" makes a draft for anybody');

  // 5. A plan from before that one client uses: suggested, and only marked by the coach.
  await plan(db,'solo');await assign(db,E,{program_id:'solo'});await c.fresh();await db.exec('delete from panda_private.push_queue');assert.equal((await prog('solo')).client_id,undefined);
  await page(E);assert.match(c.text('[data-plan-kind=training] [data-plan-suggest]'),/Only Client E uses this plan\..*Mark as client plan/);await c.click(`[data-plan-kind=training] ${A('plan-link','solo')}`,()=>!c.$('[data-plan-kind=training] [data-plan-suggest]'));await saved();assert.equal((await prog('solo')).client_id,E);assert.deepEqual(await queued(db,E),[]);assert.equal(c.all('[data-plan-suggest]').length,0,'not for a plan that came with the portal');
  pass('A plan that one client uses is suggested as a client plan; it is marked only when the coach says so, without a notification, and never for a plan that came with the portal');

  // (b) An upgrade adds nutrition.
  await page(UMA);assert(!c.$('[data-plan-kind=nutrition]'));assert(!/nutrition plan/.test(c.text('.client-reasons')));await assign(db,UMA,{package_id:'nutrition_only'});await c.fresh();assert.match(c.text('.client-reasons [data-why=food]'),/Needs a nutrition plan.*Choose a plan/);await c.go('#/coach',()=>c.$(`[data-client-row="${UMA}"]`));assert.match(c.text(`[data-client-row="${UMA}"]`),/Needs a nutrition plan/);
  await page(UMA);await c.click(`.client-reasons ${A('plan-choose')}`,()=>c.$('#modal [data-plan-chooser=nutrition]'));await c.click(`#modal ${A('plan-give','nutrition_balanced')}`,()=>!c.$('#modal').open);await saved();assert.equal((await row(UMA)).nutrition_id,'nutrition_balanced');assert(!c.$('.client-reasons [data-why=food]'));
  pass('After an upgrade that adds nutrition the coach sees "Needs a nutrition plan", on Overview and on the client page, until one is assigned');

  // (d) Deleting a plan in use.
  await plan(db,'used');await assign(db,UMA,{program_id:'used'});await c.fresh();await c.go('#/plans',()=>c.$('[data-plan-list]'));assert(!c.$(A('plan-delete','plan_strength')),'a plan of the portal is only set to draft');
  await c.click(A('plan-delete','used'),()=>c.$('#modal [data-form="plan-delete"]'));assert.match(c.text('#modal [data-plan-users]'),/This plan is used by \(1\): Uma Upgrade/);await assign(db,E,{program_id:'used'});c.send();await until(()=>/used by \(2\)/.test(c.text('#modal [data-plan-users]')),'somebody else has it now');assert(await prog('used'),'nothing deleted');
  c.send();await closed();assert.equal(await prog('used'),undefined);assert.deepEqual([(await row(UMA)).program_id,(await row(E)).program_id],['','']);assert(!c.$(`[data-action="plan-edit"][data-id="used"]`));
  pass('Deleting a plan shows who uses it and asks first; if somebody else got it meanwhile nothing is deleted and the window shows the new list');

  // (e) What was typed is kept: a closed page, and a lost connection.
  const edit=()=>c.click(`[data-plan-kind=training] ${A('plan-edit',mine.id)}`,()=>c.$('[data-form=editor]'));await page(OMAR);await edit();c.type('[data-path="sessions.0.name"]','Typed on the train');c.w.dispatchEvent(new c.w.Event('pagehide'));c.w.PandaPortal.resetView(false);
  await c.go('#/all-plans',()=>c.$('[data-plan-kept]'));assert.match(c.text('[data-plan-kept]'),/Push and pull · For: Omar Open/);await page(OMAR);assert(c.$('[data-plan-kept]'));await c.click('[data-plan-kept] '+A('kept-open'),()=>c.$('[data-form=editor]'));assert.equal(c.$('[data-path="sessions.0.name"]').value,'Typed on the train');assert(c.$('[data-plan-restored]'));
  const net=c.w.fetch;c.w.fetch=async()=>{throw new TypeError('Failed to fetch');};await c.click(A('editor-save'));await tick(80);assert(c.$('[data-form=editor]'));assert.equal(CP.kept().length,1,'still here without a connection');c.w.fetch=net;
  await until(()=>!c.w.PandaCloud.busy);await c.click('.editor-save button',()=>c.w.PandaPortal.getRoute()==='client');await saved();assert.equal((await prog(mine.id)).sessions[0].name,'Typed on the train');assert.equal(CP.kept().length,0);assert(!c.$('[data-plan-kept]'));
  pass('What is typed in a plan stays on the device when the page is closed or the connection is lost, is offered under Plans and on the client page, and is gone once it is saved');

  // (f) Two devices. The plan was saved elsewhere while this page has it open.
  const elsewhere=async name=>{const r=await record(db,'programs',mine.id);await save(db,COACH,[{kind:'programs',id:mine.id,data:{...r.data,name,version:r.data.version+1},revision:r.revision}]);};
  await edit();c.type('[data-path="sessions.0.name"]','From the laptop');await elsewhere('From the phone');await c.click('.editor-save button',()=>c.$('[data-plan-conflict]'));assert.equal((await prog(mine.id)).name,'From the phone');assert.equal((await prog(mine.id)).sessions[0].name,'Typed on the train','nothing is overwritten');assert.equal(c.$('[data-path="sessions.0.name"]').value,'From the laptop','and nothing typed is lost');
  await c.click(A('editor-split'),()=>!c.$('[data-plan-conflict]')&&c.$('.editor-save '+A('editor-draft')));await c.click('.editor-save '+A('editor-draft'),()=>c.w.PandaPortal.getRoute()==='client');await saved();const drafts=c.S.get().programs.filter(p=>p.client_id===OMAR&&p.status==='draft');assert.equal(drafts.length,1);assert.equal(drafts[0].sessions[0].name,'From the laptop');assert.equal((await row(OMAR)).program_id,mine.id);
  await edit();assert.equal(c.$('[data-path=name]').value,'From the phone');await elsewhere('Phone again');await c.fresh();assert.equal(c.$('[data-path=name]').value,'Phone again','nothing typed: the newer plan is shown');c.w.PandaPortal.resetView(false);
  // What was kept and is older than the plan becomes a draft of its own.
  await page(OMAR);await edit();c.type('[data-path=name]','Kept and old');c.w.dispatchEvent(new c.w.Event('pagehide'));c.w.PandaPortal.resetView(false);await elsewhere('Newest');await c.fresh();await page(OMAR);await c.click('[data-plan-kept] '+A('kept-open'),()=>c.$('[data-form=editor]'));assert.equal(c.$('[data-path=name]').value,'Kept and old');assert.equal((await prog(mine.id)).name,'Newest');assert(c.$('.editor-save '+A('editor-assign')),'a new draft');c.w.PandaPortal.resetView(false);CP.forget();
  // The client form of an older page.
  const editor='#main [data-action="client-edit"][data-part="profile"]';await c.go('#/client?id='+NIA+'&part=health',()=>c.$(editor));await c.click('#main [data-action="client-edit"][data-part="profile"]',()=>c.$('#modal [name=goal]'));assert.equal(c.$('#modal [name=goal_weight]').required,false);c.$('#modal [name=goal]').value='Older page';await assign(db,NIA,{goal:'Newer phone'});c.send();await until(()=>c.text('#modal .form-error'),'refused');assert.equal((await row(NIA)).goal,'Newer phone');c.w.PandaUI.close();await until(()=>!c.w.PandaCloud.busy);await c.fresh();
  pass('The same plan or client on two devices: an older page never overwrites newer work; the coach keeps the own changes as a separate draft or opens the newer plan, and with nothing typed the newer plan is shown');

  // Supplements: the same three ways, and the client's copy follows their own plan.
  await page(NIA);const sup=`[data-plan-kind=supplements] `;await c.click(sup+A('plan-own-new'),()=>c.$('#modal [data-form="supplement-template"]'));assert.match(c.text('#modal .plan-client summary'),/Nia New/);assert(!c.$('#modal [name=template_status]'));await c.click('#modal '+A('supplement-custom'),()=>c.$('#modal [name=supp_0_name]'));
  c.type('#modal [name=template_name]','Basics');for(const [k,v] of [['name','Creatine'],['dose','5 g'],['timing','Daily']])c.type(`#modal [name=supp_0_${k}]`,v);await c.click('#modal '+A('supplement-save')+'[data-mode=draft]',()=>!c.$('#modal').open);await saved();assert.match(c.text(sup),/None.*Draft Basics.*Continue/);assert.deepEqual((await row(NIA)).supplement_template_id,undefined);
  await c.click(sup+'[data-plan-draft] button',()=>c.$('#modal [data-form="supplement-template"]'));c.send();await closed();const items=async()=>(await record(db,'supplements',NIA)).data.items.map(x=>x.name+' '+x.dose);assert.deepEqual(await items(),['Creatine 5 g']);assert.match(c.text(sup),/Basics/);
  await c.click(sup+A('supplement-edit'),()=>c.$('#modal [data-form="supplement-template"]'));c.type('#modal [name=supp_0_dose]','3 g');await tick(350);assert.equal(CP.kept()[0]?.type,'supplement_templates');c.send();await closed();assert.deepEqual(await items(),['Creatine 3 g'],'the client gets the change');assert.equal(CP.kept().length,0);
  await c.go('#/content?section=supplements',()=>c.$('[data-supplement-library]'));assert.match(c.text('[data-supplement-library]'),/For: Nia New/);
  pass('A supplement plan can be chosen, copied or created on the client page; a draft is not assigned, and a change of the client\'s own plan reaches the client\'s supplements');

  // 6. What goes with the client, before it happens; and the texts.
  const gone=c.w.document.createElement('div');gone.innerHTML=CP.leaving(c.S.get(),c.S.get().clients.find(x=>x.id===NIA));assert.match(gone.querySelector('[data-plans-gone]').textContent,/Push and pull/);assert.match(gone.textContent,/Basics/);assert(!/Omar/.test(gone.textContent));
  for(const x of open)assert.deepEqual(x.errors||[],[]);
  const guide=require('node:fs').readFileSync(require('node:path').join(root,'docs/DEPLOY.md'),'utf8');for(const [en,ar] of Object.entries(CP.AR)){assert(/[؀-ۿ]/.test(ar),en);assert(guide.includes(`"${en}" → \`${ar}\``),'Not on the DRAFT list in DEPLOY.md: '+en);}
  pass('The window that deletes a client names the plans that go too; every new Arabic text is on the DRAFT list in DEPLOY.md');
 }finally{await tick(200);for(const t of open)t.close();await db.close();}
}
module.exports={sql,ui};
