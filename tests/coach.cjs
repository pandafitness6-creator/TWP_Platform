// The coach's side after the simplification: five tabs, the lists under them, who needs the coach today, the client list,
// the page of one client, the short "Add client" form, the intake's answers and the plan editor. In jsdom, signed in as the
// coach (or a client) against PGlite with every migration. Called from verify.cjs; each check reports through pass().
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {browser:{portal,until,tick,clientPage}}=require('./access-expiry.cjs');
const {helpers:{install}}=require('./client-intake.cjs');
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
  await t.click(`[data-client-row="${E}"] button`,()=>t.$('#modal form')?.dataset.id==='need_old','the review');await t.shut();
  await set(S,{access_expires_on:null});await set(P,{access_expires_on:null});await db.query("delete from panda_records where kind='checkins' and id like 'need_%'");await db.query("update panda_records set data=data-'access_expires_on' where kind='clients' and id=any($1)",[[S,P]]);await t.w.PandaCloud.refresh();await t.go('#/clients');await t.go('#/coach',()=>/Nobody needs you today/.test(t.text('#main')));
  pass('Overview: access that has ended comes before a check-in to review, and that before access that ends soon; "Review" opens the check-in that waits longest; with nothing to do it says so');
 },
 // One client: six parts, everything the old list and the old page could do, and one dialog for every field.
 async client(t,pass,{db}){
  await clientPage(t.w,E);const has=(sel,name)=>assert(t.$('#main '+sel),name+' has no place on the client page');
  assert.equal(t.all('[data-client-part]').length,6);assert.deepEqual(t.all('[data-client-section]').map(x=>x.dataset.clientSection).sort(),['access','checkins','contact',...(t.w.PandaHealth.on?['health']:[]),'intake','invoices','measurements','messages','notes','photos','plans','profile','scores','targets']);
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
 }
};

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
module.exports={ui};
