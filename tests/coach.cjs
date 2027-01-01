// The coach's side after the simplification: five tabs, the lists under them, who needs the coach today, the client list,
// the page of one client, the short "Add client" form, the intake's answers and the plan editor. In jsdom, signed in as the
// coach (or a client) against PGlite with every migration. Called from verify.cjs; each check reports through pass().
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {browser:{portal,until,tick,clientPage}}=require('./access-expiry.cjs');
const {helpers:{install,filled,save,record,one,as,plans,profile,definition,coachAccount}}=require('./client-intake.cjs');
const {backend}=require('./intake-restore.cjs');
const {helpers:{setup,S,P,E,COACH}}=require('./today.cjs');

// Everything the coach's menu had before. Addresses are never removed: they are in bookmarks and in notifications.
const OLD={coach:'coach',clients:'clients',messages:'messages',plans:'all-plans','cardio-plans':'all-plans','meal-plans':'all-plans',supplements:'all-plans',recipes:'sources',foods:'sources',library:'sources','cardio-library':'sources',content:'sources',sources:'sources',reviews:'coach',packages:'',invoices:'',contact:'',settings:''};

async function open(html,db,uid,login){
 const t=portal(html),saves=[],route=backend(db,saves,uid),asked=[];await tick(150);let answer=null;
 t.w.fetch=async(url,o={})=>{const u=new URL(url),body=o.body?JSON.parse(o.body):undefined;asked.push(u.pathname+u.search);const [status,data]=await answer?.(u.pathname,body)||await route(u.pathname+u.search,body);return {ok:status<300,status,text:async()=>data===undefined?'':JSON.stringify(data)};};
 await until(()=>t.w.document.querySelector('[data-auth-form="login"]'),'login form');
 const f=t.w.document.querySelector('[data-auth-form="login"]');f.querySelector('[name="username"]').value=login;f.querySelector('[name="password"]').value='correct-password';f.dispatchEvent(new t.w.Event('submit',{bubbles:true,cancelable:true}));
 await until(()=>t.w.PandaServices.online&&t.w.document.querySelector('#mobile-nav a'),'signed in');t.w.document.querySelectorAll('body script,body style').forEach(x=>x.remove());
 const $=q=>t.w.document.querySelector(q),all=q=>[...t.w.document.querySelectorAll(q)],text=q=>($(q)?.textContent||'').replace(/\s+/g,' ').trim();
 return Object.assign(t,{asked,saves,$,all,text,answer:x=>{answer=x;},go:async(hash,test)=>{t.w.location.hash=hash;await until(test||(()=>t.w.PandaPortal.getRoute()===hash.slice(2).split('?')[0]&&$('#main h1')),hash);},
  click:async(q,test,label)=>{const el=typeof q==='string'?$(q):q;assert(el,'nothing to click: '+q);el.click();if(test)await until(test,label||String(q));},
  shut:async()=>{t.w.PandaUI.close();await tick();},send:f=>f.dispatchEvent(new t.w.Event('submit',{bubbles:true,cancelable:true}))});
}
const hrefs=(t,q)=>t.all(q).map(a=>a.getAttribute('href').slice(2));

const PARTS={
 async menu(t,pass){
  const tabs=['coach','clients','messages','all-plans','sources'],active=()=>t.all('#mobile-nav [aria-current="page"]').map(a=>a.dataset.tab).join();
  for(const nav of ['#mobile-nav','#sidebar .nav-items']){assert.deepEqual(hrefs(t,nav+' a'),tabs,nav);assert.deepEqual(t.all(nav+' a>span:not(.nav-count)').map(x=>x.textContent),['Overview','Clients','Messages','Plans','Library']);}
  assert(!t.$('#mobile-nav button'),'no "More"');
  for(const [route,tab] of Object.entries(OLD)){
   await t.go('#/'+route);assert.doesNotMatch(t.text('#main h1'),/not found/i,route);assert.equal(active(),tab,route+' belongs to '+(tab||'no tab'));
   const back=t.$('#main .tab-back a')?.getAttribute('href');assert.equal(back,route===tab?undefined:'#/'+(tab||'coach'),'the way back from '+route);
  }
  // Nothing lost its way in: every page is a tab, a row on a tab, or behind the profile picture.
  // The contact page says that there is a chat.
  await t.go('#/contact');assert.match(t.text('[data-form="brand"]'),/Clients can write to you in Messages, or use these channels\./);assert.doesNotMatch(t.text(),/no chat/i);
  await t.go('#/all-plans');const rows=hrefs(t,'#main .tab-rows a');assert.deepEqual(rows,['plans','cardio-plans','meal-plans','supplements']);assert(t.$('#main [data-action="calculator"]'));
  await t.click('#main [data-action="plan-kind"]',()=>t.$('#modal [data-action="plan-new"]'));assert.equal(t.all('#modal [data-action="plan-new"]').length,3);assert(t.$('#modal [data-action="supplement-template-new"]'));
  await t.click('#modal [data-action="plan-new"][data-plan="cardio"]',()=>t.w.PandaPortal.getRoute()==='editor','the editor opens');assert.equal(t.text('#main h1'),'Build a cardio plan');t.w.PandaPortal.resetView(false);
  await t.go('#/sources');rows.push(...hrefs(t,'#main .tab-rows a'));assert.match(t.text('#main .tab-rows'),/710 illustrated exercises/);
  await t.click('#main [data-action="supplement-catalogue"]',()=>t.$('#modal').open);await t.shut();
  for(const button of ['.profile-button','#sidebar [data-action="menu"]']){await t.click(button,()=>t.$('#modal .menu-rows'));assert.deepEqual(hrefs(t,'#modal .menu-rows a'),['packages','invoices','contact','settings']);assert(t.$('#modal [data-auth-action="sign-out"]')&&t.$('#modal [data-auth-client]')&&t.$('#modal [data-experience-language="ar"]'));if(button==='.profile-button')await t.shut();}
  rows.push(...hrefs(t,'#modal .menu-rows a'),...tabs,'reviews');await t.shut();
  assert.deepEqual(Object.keys(OLD).filter(x=>!rows.includes(x)),[],'a page without a way in');
  pass('The coach has five tabs on phone and laptop; packages, invoices, contact details and Settings are behind the profile picture; every page the old menu had opens at its old address, shows the way back and still has a way in');
 },
 // An unfinished plan is a number on the Plans page, never something the bell asks for.
 async drafts(t,pass){
  const s=t.w.PandaServices.get(),n=rows=>rows.filter(p=>p.status==='draft').length,training=n(s.programs.filter(p=>p.plan_type!=='cardio')),food=n(s.nutrition_plans);assert(training&&food,'the seed has drafts');
  assert(!t.w.PandaAttention.derive(s,s.preferences.today||new Date().toISOString().slice(0,10)).items.some(x=>x.kind==='draft'));
  await t.go('#/all-plans');const sub=route=>t.text(`#main .tab-row[href="#/${route}"] small`);assert.match(sub('plans'),new RegExp('· '+training+' drafts?$'));assert.match(sub('meal-plans'),new RegExp('· '+food+' drafts?$'));assert.doesNotMatch(sub('cardio-plans'),/draft/);
  pass('Unfinished plans are a number on the Plans page and are no longer on the coach\'s bell');
 },
 // What the portal knows without the daily scores: a check-in to review, access that ends, a health report.
 async needs(t,pass,{db}){
  const iso=n=>new Date(Date.now()+n*864e5).toISOString().slice(0,10),set=(id,x)=>db.query("update panda_records set data=data||$2::jsonb where kind='clients' and id=$1",[id,JSON.stringify(x)]);
  const checkin=(id,uid,week)=>db.query("insert into panda_records(kind,id,owner_id,data) values('checkins',$1,$2,$3)",[id,uid,JSON.stringify({id,client_id:uid,date:week,week,weight:80,adherence:80,energy:4,sleep_hours:7,sleep_quality:4,hunger:3,digestion:4,stress:2,training_days:3,training:'',nutrition:'',wins:'',challenges:'',questions:'',status:'submitted',coach_feedback:''})]);
  await set(S,{access_expires_on:iso(3),timezone:'UTC'});await set(P,{access_expires_on:iso(-2),timezone:'UTC'});await checkin('need_old',E,'2026-11-02');await checkin('need_new',E,'2026-11-09');
  await t.w.PandaCloud.refresh();await t.go('#/clients');await t.go('#/coach',()=>t.all('#main [data-client-row]').length===3);
  assert.deepEqual(t.all('#main [data-client-row]').map(x=>[x.dataset.clientRow,x.dataset.why]),[[P,'ended'],[E,'review'],[S,'ending']]);assert.match(t.text(`[data-client-row="${S}"] .client-why`),/^Access ends in [34] days$/);
  // "Review" opens the check-in that waits longest, straight from the Overview.
  await t.click(`[data-client-row="${E}"] button`,()=>t.$('#main [data-form="review"]')?.dataset.id==='need_old','the review');
  await set(S,{access_expires_on:null});await set(P,{access_expires_on:null});await db.query("delete from panda_records where kind='checkins' and id like 'need_%'");await db.query("update panda_records set data=data-'access_expires_on' where kind='clients' and id=any($1)",[[S,P]]);await t.w.PandaCloud.refresh();await t.go('#/clients');await t.go('#/coach',()=>/Nobody needs you today/.test(t.text('#main')));
  pass('Overview: access that has ended comes before a check-in to review, and that before access that ends soon; "Review" opens the check-in that waits longest; with nothing to do it says so');
 },
 // One client: six parts, everything the old list and the old page could do, and one dialog for every field.
 async client(t,pass,{db}){
  await clientPage(t.w,E);const has=(sel,name)=>assert(t.$('#main '+sel),name+' has no place on the client page');
  assert.equal(t.all('[data-client-part]').length,6);assert.deepEqual(t.all('[data-client-section]').map(x=>x.dataset.clientSection).sort(),['access','checkins','contact',...(t.w.PandaHealth.on?['health']:[]),'history','intake','invoices','measurements','messages','notes','photos','plans','profile','scores','targets','views']);
  for(const [a,name] of [['client-plans','plans'],['supplement-edit','supplements'],['calculator','calories'],['client-edit','the client\'s details'],['account-access','login'],['view-client','the preview'],['plan-edit','the plan editor']])has(`[data-action="${a}"]`,name);has('[data-form="client-notes"]','private notes');has('.client-actions .btn.primary[href="#/messages?peer='+E+'"]','the message button');
  // Each "Edit" opens the same dialog at its own section; every field is there, and saving changes nothing else.
  const FIELDS={contact:['name','email','phone','location'],profile:['age','sex','height','weight','goal_weight','goal','occupation','activity_level','preferences','allergies','limitations'],access:['package_id','status','start_date','end_date','country','timezone','access_expires_on'],plans:['program_id','cardio_id','nutrition_id','cardio_guidance'],targets:['checkin_day','training_days','steps_target','sleep_target','cardio_minutes','cardio_days','busy_steps','busy_workout'],notes:['coach_notes']};
  for(const part of ['contact','profile','access','targets']){
   await t.click(`#main [data-action="client-edit"][data-part="${part}"]`,()=>t.$('#modal [data-form="client"]'));assert.deepEqual(t.all('#modal [data-form-part][open]').map(x=>x.dataset.formPart),[part]);
   for(const [k,names] of Object.entries(FIELDS))for(const n of names)assert(t.$(`#modal [data-form-part="${k}"] [name="${n}"]`),n+' is not under '+k);await t.shut();
  }
  const row=async()=>(await db.query("select data from panda_records where kind='clients' and id=$1",[E])).rows[0].data,before=await row();
  await t.click('#main [data-action="client-edit"][data-part="profile"]',()=>t.$('#modal [name="goal"]'));t.$('#modal [name="goal"]').value='A new goal';t.send(t.$('#modal form'));await until(()=>!t.$('#modal').open,'saved');const after=await row();assert.equal(after.goal,'A new goal');
  for(const k of Object.keys(before))if(k!=='goal')assert.deepEqual(after[k],before[k],k+' changed');
  // A field that needs an answer is never hidden in a closed section.
  await until(()=>!t.w.PandaCloud.busy);await tick(300);await clientPage(t.w,E);await t.click('#main [data-action="client-edit"][data-part="contact"]',()=>t.$('#modal form'));const box=t.$('#modal [name="training_days"]');box.value='';box.checkValidity();assert(box.closest('details').open);await t.shut();
  // An address that names a part opens it, once: what the coach closes stays closed.
  await t.go('#/clients');await t.go('#/client?id='+P+'&part=access',()=>t.$('[data-client-part="access"][open]'));assert.equal(t.all('[data-client-part][open]').length,1);
  t.$('[data-client-part="access"]').open=false;await tick(50);await t.w.PandaPortal.render();await tick(50);assert.equal(t.all('[data-client-part][open]').length,0,'closed stays closed');
  pass('Client page: six parts hold everything the old list and page had; "Edit" opens one dialog, folded into sections, at the right one, with every field; an address can name the part to open');
 },
 // "Add client" asks for six things; the intake asks the client for the rest, and every other field is on the client page.
 async add(t,pass,{db}){
  const NEW='00000000-0000-4000-9500-0000000000aa',sent=[],mail=[],one=async id=>(await db.query("select data from panda_records where kind='clients' and id=$1",[id])).rows[0].data;let mailOk=true;
  t.answer(async(p,body)=>{
   if(p.endsWith('/panda-accounts')&&body.action==='create_client'){sent.push(body);const uid=NEW.slice(0,-1)+sent.length;await db.query('insert into auth.users(id) values($1)',[uid]);await db.query('select panda_register_client($1,$2,$3)',[uid,body.username,JSON.stringify({...body.profile,id:uid})]);return [200,{ok:true,user_id:uid,username:body.username}];}
   if(p.endsWith('/rpc/panda_set_recovery_email')){mail.push(body);return mailOk?[200,{email:body.p_email,source:'coach'}]:[400,{message:'Another client already uses this recovery email.'}];}
  });
  const open=async()=>{await t.go('#/clients');await t.click('#main [data-action="client-new"]',()=>t.$('#modal [data-form="client-new"]'));return t.$('#modal form');},X=t.w.PandaCloud.expiry,today=X.localDay('Asia/Colombo'),packs=t.w.PandaServices.get().packages.filter(p=>!p.archived);
  let f=await open();const boxes=()=>[...f.querySelectorAll('input:not([type=hidden]),select,textarea')].map(x=>[x.name,x.required]);
  assert.deepEqual(boxes(),[['name',true],['login_username',true],['package_id',false],['access_expires_on',false],['email',false],['phone',false]]);assert.match(f.textContent,/the link for a new one goes to this address/);assert.match(f.textContent,/gives you a WhatsApp button/);
  // The end follows the package until the coach chooses a date.
  const end=f.elements.namedItem('access_expires_on'),pick=v=>{const s=f.elements.namedItem('package_id');s.value=v;s.dispatchEvent(new t.w.Event('change',{bubbles:true}));},last=p=>X.addDays(today,p.weeks*7-1);
  assert.equal(end.value,last(packs[0]));pick(packs.at(-1).id);assert.equal(end.value,last(packs.at(-1)));end.value=X.addDays(today,10);pick(packs[0].id);assert.equal(end.value,X.addDays(today,10),'a chosen date stays');
  // Only the four that are needed.
  f.elements.namedItem('name').value='Nora New';f.elements.namedItem('login_username').value='Nora.New';f.elements.namedItem('phone').value='050 123';t.send(f);await until(()=>/country code/.test(f.querySelector('.form-error').textContent),'the number needs its country');assert.equal(sent.length,0);
  f.elements.namedItem('phone').value='';t.send(f);await until(()=>t.$('#modal .credential-box'),'the sign-in details');
  assert.equal(t.$('#modal [name="issued_username"]').value,'nora.new');assert.equal(t.$('#modal [name="issued_password"]').value,sent[0].password);assert(sent[0].password.length>=12);assert.equal(mail.length,0);
  const a=await one(NEW.slice(0,-1)+'1');assert.deepEqual([a.name,a.status,a.package_id,a.access_expires_on,a.end_date,a.age,a.height,a.weight,a.goal_weight,a.goal,a.checkin_day],['Nora New','onboarding',packs[0].id,X.addDays(today,10),X.addDays(today,10),null,null,null,null,'','Sunday']);
  assert.equal(t.w.PandaPortal.getRoute(),'client');assert.match(t.text('#main h1'),/Nora New/);await t.shut();
  // No plan by itself: the coach chooses one (migration 056).
  assert.deepEqual([a.program_id,a.nutrition_id,a.cardio_id||''],['','','']);
  // No end date, an email and a number.
  f=await open();f.elements.namedItem('name').value='Omar Two';f.elements.namedItem('login_username').value='omar.two';f.elements.namedItem('email').value='omar@example.com';f.elements.namedItem('phone').value='00971 50 123 4567';await t.click('#modal [data-action="access-clear"]');mailOk=false;t.send(f);await until(()=>t.$('#modal .credential-box'),'details again');
  const b=await one(NEW.slice(0,-1)+'2');assert(!('access_expires_on' in b));assert.deepEqual([b.phone,b.email],['+971501234567','omar@example.com']);assert.deepEqual(mail,[{p_user:NEW.slice(0,-1)+'2',p_email:'omar@example.com'}]);assert.match(t.text('#toast'),/email for password links was not saved/);await t.shut();
  // The client page can still set everything the form left out, also while the goal and the measurements are empty.
  await until(()=>!t.w.PandaCloud.busy);await tick(300);await clientPage(t.w,NEW.slice(0,-1)+'2');await t.click('#main [data-action="client-edit"][data-part="contact"]',()=>t.$('#modal [data-form="client"]'));const g=t.$('#modal form');assert(g.checkValidity(),'nothing the intake asks for blocks another change');
  g.elements.namedItem('location').value='Dubai';g.elements.namedItem('country_search').value='';g.elements.namedItem('goal_weight').value='80';t.send(g);await until(()=>!t.$('#modal').open,'saved');const c=await one(NEW.slice(0,-1)+'2');assert.deepEqual([c.location,c.goal_weight,c.age],['Dubai',80,null]);
  t.answer(null);
  pass('"Add client" asks for name, username, package and end date, and offers email and phone with the reason; the start password is made and shown once; the rest starts empty and stays editable on the client page');
 },
 // The intake's answers next to what the coach entered, and what is still unknown when a plan is made.
 async intake(t,pass,{db}){
  const A='00000000-0000-4000-9520-000000000001',base=(await one(db,"select data from panda_records where kind='clients' and id=$1",[E])).data,mine={name:'Ina Answers',sex:'Female',age:33,height:168,weight:64,goal:'Run 5 km'};
  await db.query('insert into auth.users(id) values($1)',[A]);await db.query('select panda_register_client($1,$2,$3)',[A,'client.ina',JSON.stringify({...base,id:A,name:'Ina Answers',status:'onboarding',age:null,height:null,weight:70,goal:'',goal_weight:null,sex:'Not specified',supplements:[]})]);await db.query('update panda_accounts set must_change_password=false where user_id=$1',[A]);
  const refresh=async()=>{await until(()=>!t.w.PandaCloud.busy);await t.w.PandaCloud.refresh();await t.go('#/plans');},line=()=>t.text(`[data-client-row="${A}"] .client-why`),row=async()=>(await record(db,'clients',A)).data;
  await refresh();await t.go('#/clients',()=>t.$(`[data-client-row="${A}"]`));assert.equal(line(),'Intake not finished');await clientPage(t.w,A);assert.equal(t.text('.client-reasons'),'','said once');assert.match(t.text('.client-status'),/Intake not finished/);
  // Making a plan now: told what is missing, never stopped.
  await t.click('#main [data-action="client-plans"]',()=>t.$('#modal [data-intake-missing]'));assert.match(t.text('#modal [data-intake-missing]'),/Ina Answers: Intake not finished · Missing: Age, Height, Goal/);assert(t.$('#modal [type="submit"]'));await t.shut();
  await t.click('#main [data-action="plan-edit"]',()=>t.w.PandaPortal.getRoute()==='editor');assert.match(t.text('#main [data-intake-missing]'),/Ina Answers/);t.w.PandaPortal.resetView(false);
  // The client sends it: the empty fields are filled in the same save, the coach's weight stays.
  const d={...filled(A),personal:{neck_cm:35,waist_cm:80,...mine}},p=await record(db,'clients',A);assert.deepEqual({...t.w.PandaIntake.fill(d,p.data)},{sex:'Female',age:33,height:168,goal:'Run 5 km'});
  await save(db,A,[{kind:'clients',id:A,data:{...p.data,...t.w.PandaIntake.fill(d,p.data)},revision:p.revision},{kind:'client_intake',id:A,data:d,revision:0}],'Updated intake questionnaire');
  await refresh();await t.go('#/coach',()=>t.$(`[data-client-row="${A}"]`));assert.match(line(),/^Health answer: check the plan/);assert.match(t.text('.need-list h2'),/Needs you today/);await clientPage(t.w,A);
  assert.deepEqual(t.all('[data-intake-compare] [data-field].intake-choice').map(x=>x.dataset.field),['weight']);assert.match(t.text('[data-intake-compare]'),/On the profile70 kgIn the intake64 kg/);
  await t.click('#main [data-action="client-plans"]',()=>t.$('#modal form'));assert(!t.$('#modal [data-intake-missing]'),'nothing is missing');await t.shut();
  // Keep mine: remembered, nothing else changes. After the next submission the question is asked again.
  await t.click('[data-action="client-intake-keep"]',()=>!t.$('[data-intake-compare]'),'kept');let c=await row();assert.equal(c.weight,70);assert.deepEqual(c.intake_kept.fields,['weight']);
  await refresh();await clientPage(t.w,A);assert(!t.$('[data-intake-compare]'));await db.query("update panda_records set data=jsonb_set(data,'{intake_kept,at}','\"2026-01-01\"'),revision=revision+1 where kind='clients' and id=$1",[A]);
  await refresh();await clientPage(t.w,A);await t.click('[data-action="client-intake-use"]',()=>!t.$('[data-intake-compare]'),'used');c=await row();assert.equal(c.weight,64);assert.equal(c.name,'Ina Answers');
  await refresh();
  pass('The intake fills only empty profile fields; where the coach entered something else, both values are shown and the coach keeps one; "Intake not finished" is in the list and on the client page; a plan made with details missing says which, and can still be saved');

  // "Intake checked, make active": on the Overview and the client page, until it is pressed.
  await db.query("update panda_records set data=jsonb_set(jsonb_set(data,'{medical,conditions,back_pain}','false'),'{medical,injuries_past_5_years}','{\"present\":false,\"details\":\"\"}'),revision=revision+1 where kind='client_intake' and id=$1",[A]);
  const need=()=>!!t.$(`.need-list [data-client-row="${A}"]`),button=`[data-action="client-activate"][data-id="${A}"]`,flagOf=async yes=>{await db.query("update panda_records set data=jsonb_set(data,'{medical,conditions,chest_pain}',$2::jsonb),revision=revision+1 where kind='client_intake' and id=$1",[A,String(yes)]);await refresh();};
  await flagOf(false);await t.go('#/coach',need);assert.equal(t.$(`.need-list [data-client-row="${A}"] ${button}`).textContent,'Intake checked, make active');await clientPage(t.w,A);assert.equal(t.$('.client-reasons '+button).textContent,'Intake checked, make active');
  // Without a plan there is nothing to press: the first plan makes the client active (tests/client-plans.cjs).
  let r=await record(db,'clients',A);const plan=r.data.program_id;await save(db,COACH,[{kind:'clients',id:A,data:{...r.data,program_id:''},revision:r.revision}]);await refresh();await t.go('#/coach',need);assert.match(line(),/^Intake to check · Needs a plan/);assert(!t.$(button));
  r=await record(db,'clients',A);await save(db,COACH,[{kind:'clients',id:A,data:{...r.data,program_id:plan},revision:r.revision}]);await refresh();await t.go('#/coach',need);assert.equal(line(),'Intake to check');
  // What neither the profile nor the intake has is asked for, and nothing is saved without it. The goal weight never is.
  await db.query("update panda_records set data=jsonb_set(data,'{age}','null'),revision=revision+1 where kind='clients' and id=$1",[A]);await db.query("update panda_records set data=jsonb_set(data,'{personal}','{\"neck_cm\":35,\"waist_cm\":80}'),revision=revision+1 where kind='client_intake' and id=$1",[A]);await refresh();await t.go('#/coach',need);
  await t.click(`.need-list ${button}`,()=>t.$('#modal [data-form="client-activate"]'));assert.deepEqual(t.all('#modal input').map(x=>x.name),['age']);assert(!t.$('[data-activate-flag]'));assert(!t.$('#modal form').checkValidity());await t.shut();assert.equal((await row()).status,'onboarding');
  // A health answer is pointed out first, with a way to read it.
  await flagOf(true);await t.go('#/coach',need);assert.match(line(),/^Health answer: check the plan/);await t.click(`.need-list ${button}`,()=>t.$('#modal [data-activate-flag]'));assert.match(t.text('#modal [data-activate-flag]'),/Chest pain/i);assert(t.$('#modal [data-intake-coach]'),'all answers are there to read');
  t.$('#modal [name="age"]').value='33';assert(!t.$('#modal form').checkValidity(),'not confirmed yet');t.$('#modal [name="read"]').checked=true;t.send(t.$('#modal form'));await until(()=>!t.$('#modal').open&&!t.w.PandaCloud.busy,'active');const on=await row();assert.deepEqual([on.status,on.age,on.goal_weight,on.weight,on.program_id],['active',33,null,64,plan]);
  await refresh();await flagOf(false);await t.go('#/coach');await until(()=>!need(),'no longer here');await clientPage(t.w,A);assert(!t.$(button));
  // With everything there, one tap is enough.
  r=await record(db,'clients',A);await save(db,COACH,[{kind:'clients',id:A,data:{...r.data,status:'onboarding'},revision:r.revision}]);await refresh();await clientPage(t.w,A);await t.click('.client-reasons '+button,()=>!t.$(button),'active again');assert.equal((await row()).status,'active');assert(!t.$('#modal').open);
  // Not before the intake is there.
  assert.equal(t.w.PandaOverview.ready(t.w.PandaServices.get(),{id:'none',status:'onboarding'}),false);
  pass('"Intake checked, make active" is on the Overview and the client page for a client who has a plan already, until the coach presses it; missing numbers are asked for, never the goal weight; health answers are listed first and the coach confirms to have read them; with nothing missing one tap is enough');
 },
 // The plan editor: folded days, one "Save plan" that is always there.
 async editor(t,pass,{db}){
  const s=t.w.PandaServices.get(),plan=s.clients.find(c=>c.id===E).program_id,food=s.nutrition_plans.find(p=>p.variants.length>1)||s.nutrition_plans[0],days=()=>t.all('#main [data-editor-day]'),open=()=>days().filter(d=>d.open).map(d=>Number(d.dataset.editorDay)),label=i=>days()[i].querySelector('summary strong').textContent,set=(el,v)=>{el.value=v;el.dispatchEvent(new t.w.Event('input',{bubbles:true}));};
  const edit=async(route,id)=>{await t.go('#/'+route);await t.click(`#main [data-action="plan-edit"][data-id="${id}"]`,()=>days().length,'the editor');};
  await edit('plans',plan);const names=days().map((_,i)=>label(i));assert(names.length>1);assert.deepEqual(open(),[],'every day is folded');assert.match(days()[0].querySelector('summary small').textContent,/· \d+ exercises?$/);
  assert.equal(t.all('#main [data-action="editor-save"]').length,1);assert(t.$('#main form>.page-sticky [data-action="editor-save"]'),'Save is in the bar that stays in view');assert.match(t.text('.editor-save'),/Changes are saved when you select Save plan/);
  // A day stays open when it moves and the page is drawn again; its line follows its name.
  days()[0].open=true;await tick(50);set(t.$('[data-path="sessions.0.name"]'),'Pull day');assert.match(t.text('.editor-save'),/Unsaved changes/);await t.click('[data-editor-day="0"] [data-action="move-day"][data-dir="1"]');await until(()=>label(1)==='Pull day','moved');assert.deepEqual(open(),[1]);assert.equal(label(0),names[1]);
  days()[1].open=false;await tick(50);await t.click('#main [data-action="add-day"]',()=>days().length===names.length+1);assert.deepEqual(open(),[names.length],'the new day is open');
  // Saving with something missing in a folded day: that day opens, nothing is saved.
  t.w.confirm=()=>true;await t.click(`[data-editor-day="${names.length}"] [data-action="remove-day"]`,()=>days().length===names.length);assert.deepEqual(open(),[]);
  const reps=t.$('[data-editor-day="0"] [data-path$=".reps"]'),was=reps.value;set(reps,'');const n=t.saves.length;t.$('#main form').reportValidity=function(){return this.checkValidity();};await t.click('#main [data-action="editor-save"]');await tick(50);assert.equal(t.saves.length,n);assert.deepEqual(open(),[0],'the day with the missing field is open');
  set(t.$('[data-editor-day="0"] [data-path$=".reps"]'),was);await t.click('#main [data-action="editor-save"]',()=>t.w.PandaPortal.getRoute()==='plans','saved');
  const saved=(await record(db,'programs',plan)).data;assert.deepEqual(saved.sessions.map(x=>x.name),[names[1],'Pull day',...names.slice(2)]);assert.doesNotMatch(JSON.stringify(saved),/"open/);
  // The same for the day variants of a nutrition plan.
  await until(()=>!t.w.PandaCloud.busy);await tick(200);await edit('meal-plans',food.id);assert.equal(days().length,food.variants.length);assert.deepEqual(open(),food.variants.length===1?[0]:[]);assert.match(days()[0].querySelector('summary small').textContent,/meals? · [\d,]+ kcal/);
  await t.click('#main [data-action="add-variant"]',()=>days().length===food.variants.length+1);assert(open().includes(food.variants.length));await t.click('#main [data-action="editor-cancel"]',()=>t.w.PandaPortal.getRoute()==='meal-plans');
  pass('Plan editor: every day is one folded line with its name and what is in it; an open day stays open when it moves; "Save plan" is always in view and says whether something is unsaved; a missing field opens the day it is in');
 }
};

// Migration 046: the intake holds the client's own answers about themselves.
async function sql({PGlite,bootstrap,migrations},pass){
 const FILE='202612310046_intake_answers.sql',text=migrations.find(([f])=>f===FILE)[1],before=migrations.filter(([f])=>f<FILE),FNS=['panda_private.validate_client_intake(jsonb,boolean)','panda_private.guard_client_intake()'],defs=async db=>Promise.all(FNS.map(f=>definition(db,f)));
 {const db=await install(PGlite,bootstrap,before.filter(([f])=>f<'202612170032')),was=await defs(db);await assert.rejects(()=>db.exec(text),/Migration 032 .* review migration 046/);await db.exec('rollback');assert.deepEqual(await defs(db),was);await db.close();}
 const db=await install(PGlite,bootstrap,before),ids=[1,2,3].map(n=>'00000000-0000-4000-9510-'+String(n).padStart(12,'0')),[A,B,D]=ids,LABEL='Updated intake questionnaire';
 try{
  await coachAccount(db);const p=await plans(db,'coaching');for(const [i,uid] of ids.entries()){await db.query('insert into auth.users(id) values($1)',[uid]);await db.query('select panda_register_client($1,$2,$3)',[uid,'client.'+i,JSON.stringify(profile(uid,p,{status:'onboarding',...(uid===D?{age:null}:{})}))]);await db.query('update panda_accounts set must_change_password=false where user_id=$1',[uid]);}
  const put=async(uid,data)=>save(db,uid,[{kind:'client_intake',id:uid,data,revision:(await record(db,'client_intake',uid))?.revision||0}],LABEL);
  await put(A,filled(A));const old=await record(db,'client_intake',A);await db.exec(text);const now=await defs(db);await db.exec(text);assert.deepEqual(await defs(db),now);assert.deepEqual(await record(db,'client_intake',A),old,'an earlier intake is not touched');
  for(const f of ['panda_private.validate_intake_personal(jsonb,boolean)','panda_private.intake_snapshot(jsonb,jsonb)'])for(const role of ['anon','authenticated'])assert.equal((await one(db,'select has_function_privilege($1,$2,$3) ok',[role,f,'execute'])).ok,false);
  // The older portal's intake: the snapshot is still the profile.
  await put(B,filled(B,'draft'));const mine={name:'Bo B',sex:'Female',age:41,height:171.5,weight:66,goal:'Run again'},x=filled(B,'draft');
  for(const [bad,why] of [[{age:41},/Invalid personal details/],[{...mine,age:12},/age as a whole number from 16 to 100/],[{...mine,height:20},/height of 100/],[{...mine,weight:null},/weight of 20/],[{...mine,name:' '},/full name/],[{...mine,sex:'x'},/gender/],[{...mine,more:1},/Invalid personal details/]]){await assert.rejects(()=>put(B,{...x,personal:{...x.personal,...bad}}),err=>why.test(err.message)&&!/41|Run again/.test(err.message));}
  await put(B,{...x,personal:{...x.personal,...mine,goal:''}});await assert.rejects(()=>put(B,{...x,status:'submitted',personal:{...x.personal,...mine,goal:''}}),/training goals/);
  await put(B,{...x,status:'submitted',submitted_profile:{name:'Forged'},personal:{...x.personal,...mine}});const b=await record(db,'client_intake',B),c=(await record(db,'clients',B)).data;assert.deepEqual(b.data.submitted_profile,mine);assert.deepEqual([c.age,c.weight,c.goal],[30,70,'Strength'],'the database never writes the profile');
  // 026 stays: without the copy into the empty field, nothing is accepted; with it, both are saved together.
  const d={...filled(D),personal:{neck_cm:35,waist_cm:80,...mine}};await assert.rejects(()=>put(D,d));const r=await record(db,'clients',D);await save(db,D,[{kind:'clients',id:D,data:{...r.data,age:41},revision:r.revision},{kind:'client_intake',id:D,data:d,revision:0}],LABEL);assert.equal((await record(db,'clients',D)).data.age,41);
  // The coach's choice is theirs: a client can neither add nor change it, nor may the coach change an answer.
  const row=await record(db,'clients',B),kept={at:b.data.submitted_at,fields:['weight']};await assert.rejects(()=>save(db,B,[{kind:'clients',id:B,data:{...row.data,intake_kept:kept},revision:row.revision}]));await save(db,'00000000-0000-4000-9000-000000000001',[{kind:'clients',id:B,data:{...row.data,intake_kept:kept},revision:row.revision}]);assert.deepEqual((await record(db,'clients',B)).data.intake_kept,kept);
  await assert.rejects(()=>save(db,'00000000-0000-4000-9000-000000000001',[{kind:'client_intake',id:B,data:{...b.data,status:'reopened',personal:{...b.data.personal,weight:60}},revision:b.revision}]),/cannot change intake answers/);
  pass('Migration 046: the intake keeps the six answers of step 1 itself, checks them, and the snapshot is what the client said; the older form, earlier intakes and the rules of 025, 026 and 032 stay; it stops without 032, and a re-run changes nothing');
 }finally{await db.close();}
}

async function ui({PGlite,bootstrap,migrations,root},html,pass,only=Object.keys(PARTS)){
 const db=await install(PGlite,bootstrap,migrations);await db.exec("set timezone='UTC'");await setup(db);const windows=[];
 const signIn=async(uid=COACH,login='coach')=>{const t=await open(html,db,uid,login);windows.push(t);return t;};
 try{
  const t=await signIn();
  for(const name of only)await PARTS[name](t,pass,{db,signIn,root});
  const guide=fs.readFileSync(path.join(root,'docs/DEPLOY.md'),'utf8');for(const [en,ar] of Object.entries(t.w.PandaCoach.AR)){assert(/[؀-ۿ]/.test(ar),en);assert(guide.includes(`"${en}" → \`${ar}\``),'Not on the DRAFT list in DEPLOY.md: '+en);}
  for(const x of windows)assert.deepEqual(x.errors||[],[]);
  pass('Every Arabic text of the coach\'s new pages is on the DRAFT list in DEPLOY.md');
 }finally{await tick(250);for(const x of windows)x.close?.();await db.close();}
}
module.exports={sql,ui};
