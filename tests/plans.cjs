// Plans as a whole (25-plans.js, 26-portal.js): a new plan is empty, and a copy of a plan or of a supplement template never carries a
// client's name, description, note or number to anybody else. Called from verify.cjs; each check reports through pass().
const assert=require('node:assert/strict');
const {portal}=require('./package-defaults.cjs');
const {browser:{until,tick}}=require('./access-expiry.cjs');
const {helpers:{install}}=require('./client-intake.cjs');
const {helpers:{people,signIn,ids}}=require('./client-privacy.cjs');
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

async function ui({PGlite,bootstrap,migrations},html,pass){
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
  const hers=P.forClient(two,'programs',q,marisol);assert.equal(hers.description,q.description);assert.equal(hers.sessions[0].exercises[0].notes,q.sessions[0].exercises[0].notes);assert.equal(hers.sessions[0].exercises[0].client_note,'');assert.equal(hers.name,'Marisol · Strength');
  const his=P.forClient(two,'programs',q,two.clients[1]);assert.doesNotMatch(his.name,SECRET);assert.equal(his.name,'Otto · Strength');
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
}
module.exports={ui};
