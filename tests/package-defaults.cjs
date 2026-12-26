// Package defaults (migration 030) and the client screens that depend on package features: the onboarding
// checklist without the roadmap feature, and fixed article links without education. Called from
// verify.cjs; each check reports through pass().
const assert=require('node:assert/strict');
const {JSDOM,VirtualConsole}=require('jsdom');
const {helpers:{install}}=require('./client-intake.cjs');
const MIGRATION='202612110030_package_defaults.sql';
const ALL=['library','training','nutrition','supplements','progress','checkins','activity','education','roadmap'];
const SEEDED={
 essential:{name:'Training Library',features:['training','library','roadmap','education']},
 nutrition_only:{name:'Nutrition Coaching',features:['library','nutrition','supplements','progress','checkins','education','roadmap']},
 coaching:{name:'Complete Coaching',features:['training','library','nutrition','supplements','progress','checkins','activity','education','roadmap']}};
const DEFAULTS={
 essential:{name:'Starter',features:['library','training','progress','activity','education']},
 nutrition_only:{name:'Pro',features:['library','training','nutrition','supplements','progress','activity','education']},
 coaching:{name:'Elite',features:ALL}};

const packages=async db=>Object.fromEntries((await db.query("select id,data,revision from panda_records where kind='packages' order by id")).rows.map(r=>[r.id,{data:r.data,revision:Number(r.revision)}]));
const setData=(db,id,data)=>db.query("update panda_records set data=$2::jsonb,revision=revision+1 where kind='packages' and id=$1",[id,JSON.stringify(data)]);

async function sql({PGlite,bootstrap,migrations},pass){
 const text=migrations.find(([f])=>f===MIGRATION)?.[1];assert(text,'Migration 030 is missing');
 const before=migrations.filter(([f])=>f<MIGRATION);

 // 1. Fresh install: the three packages carry the business's names and features; nothing else changes.
 const old=await install(PGlite,bootstrap,before),seeded=await packages(old);await old.close();
 for(const [id,s] of Object.entries(SEEDED)){assert.equal(seeded[id].data.name,s.name,id);assert.deepEqual(seeded[id].data.features,s.features,id);}
 const db=await install(PGlite,bootstrap,migrations),fresh=await packages(db);
 assert.deepEqual(Object.keys(fresh),Object.keys(seeded));
 for(const [id,want] of Object.entries(DEFAULTS)){
  assert.deepEqual(fresh[id].data,{...seeded[id].data,...want},id);
  assert.equal(fresh[id].revision,seeded[id].revision+1,id);
 }
 await db.exec(text);assert.deepEqual(await packages(db),fresh);await db.close();
 pass('Migration 030 sets the seeded packages to Starter (library, training, progress, activity, education), Pro (+ nutrition, supplements) and Elite (all nine), keeping weeks, price and currency and bumping the revision; a re-run changes nothing');

 // 2. Existing project: anything someone changed is left alone; an untouched package is still set.
 {
  const up=await install(PGlite,bootstrap,before),base=await packages(up);
  await setData(up,'essential',{...base.essential.data,name:'Starter'});                                     // renamed by hand
  await setData(up,'nutrition_only',{...base.nutrition_only.data,features:[...base.nutrition_only.data.features,'activity']}); // features customised
  await setData(up,'coaching',{...base.coaching.data,features:[...base.coaching.data.features].reverse(),archived:true,price:499}); // same set, other order
  const edited=await packages(up);
  await up.exec(text);
  const after=await packages(up);
  assert.deepEqual(after.essential,edited.essential);assert.deepEqual(after.nutrition_only,edited.nutrition_only);
  assert.deepEqual(after.coaching.data,{...edited.coaching.data,...DEFAULTS.coaching});assert.equal(after.coaching.data.archived,true);assert.equal(after.coaching.data.price,499);
  assert.equal(after.coaching.revision,edited.coaching.revision+1);
  await up.exec(text);assert.deepEqual(await packages(up),after);
  await up.close();
  pass('On an existing project migration 030 leaves a renamed package and one with customised features exactly as they are; a package still as seeded (features in any order) is set, keeping archived and price; a re-run changes nothing');
 }

 // 3. A deleted package is not recreated.
 {
  const up=await install(PGlite,bootstrap,before);
  await up.query("delete from panda_records where kind='packages' and id='essential'");
  await up.exec(text);
  const after=await packages(up);
  assert.equal(after.essential,undefined);assert.equal(after.nutrition_only.data.name,'Pro');assert.equal(after.coaching.data.name,'Elite');
  await up.close();
  pass('Migration 030 never recreates a package that no longer exists');
 }
}

// --- Browser (demo data, no backend) ---------------------------------------------------------------
function portal(html){
 const errors=[],vc=new VirtualConsole();vc.on('jsdomError',e=>{if(!/Not implemented/.test(e.message))errors.push(e.message);});
 const dom=new JSDOM(html,{url:'https://panda.test/',runScripts:'dangerously',pretendToBeVisual:true,storageQuota:50000000,virtualConsole:vc,beforeParse(w){
  w.localStorage.setItem('panda.presentation.v1',JSON.stringify({language:'en',imagery:'male',confirmed:true}));
  const Observer=w.MutationObserver;w.PANDA_TEST_OBSERVERS=[];w.MutationObserver=class extends Observer{constructor(cb){super(cb);w.PANDA_TEST_OBSERVERS.push(this)}};
  w.structuredClone=structuredClone;w.fetch=()=>Promise.reject(Error('Network disabled for local test'));w.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});w.scrollTo=()=>{};w.HTMLElement.prototype.scrollIntoView=()=>{};w.HTMLDialogElement.prototype.showModal=function(){this.open=true};w.HTMLDialogElement.prototype.close=function(){this.open=false};w.HTMLMediaElement.prototype.play=()=>Promise.resolve();w.HTMLMediaElement.prototype.pause=()=>{};w.URL.createObjectURL=()=>'blob:test';w.URL.revokeObjectURL=()=>{};w.ResizeObserver=class{observe(){}unobserve(){}disconnect(){}};w.IntersectionObserver=class{observe(){}unobserve(){}disconnect(){}};w.confirm=()=>true;
 }});
 return {w:dom.window,errors,close(){for(const o of dom.window.PANDA_TEST_OBSERVERS)o.disconnect();dom.window.close();}};
}
const tick=(ms=30)=>new Promise(r=>setTimeout(r,ms));
async function until(test,label){for(let i=0;i<200;i++){if(test())return;await tick(20);}throw Error('Timed out: '+label);}

async function ui(html,pass){
 const p=portal(html),{w}=p,$=s=>w.document.querySelector(s),main=()=>$('#main').textContent;
 await until(()=>$('[data-auth-action="demo"]'),'demo button');$('[data-auth-action="demo"]').click();
 await until(()=>w.PandaServices?.get().preferences.role==='client'&&$('#sidebar .nav-link'),'demo client');
 const S=w.PandaServices,me=()=>S.get().clients.find(c=>c.id===S.get().preferences.client_id);
 // The demo client's package without roadmap and education, and an unfinished checklist.
 const setup=async(features,onboarding)=>{await S.commit(s=>{const c=s.clients.find(x=>x.id===s.preferences.client_id);s.packages.find(x=>x.id===c.package_id).features=features;c.onboarding=onboarding;},'Test package');};
 const go=async route=>{w.location.hash='#/'+route;await tick(60);w.PandaPortal.render();await until(()=>w.PandaPortal.getRoute()===route,route);};
 const menuTile=async()=>{$('#sidebar [data-action="menu"]').click();await until(()=>$('#modal .portal-menu-grid'),'menu');const tile=$('#modal .portal-menu-grid a[href="#/roadmap"]');const text=tile?.textContent||null;w.PandaUI?.close?.()||$('#modal [data-action="close"]')?.click();await tick();return text;};
 const noEducation=ALL.filter(f=>f!=='roadmap'&&f!=='education');

 // 1. No roadmap feature, checklist unfinished: the next step leads to a page that opens and shows only the checklist.
 await setup(noEducation,{profile:false,guidelines:false,plans:false});
 const step=w.PandaAttention.derive(S.get(),new Date().toISOString().slice(0,10)).items.find(x=>x.id==='onboarding');
 assert.equal(step?.route,'roadmap');
 await go('roadmap');
 assert(!/not in your current package/i.test(main()),'roadmap page is refused');
 assert(/Complete your setup/.test(main()));assert(!/The journey/.test(main()),'timeline shown without roadmap');
 assert.equal(w.document.querySelectorAll('#main [data-onboarding]').length,3);
 assert.equal($('#main [data-action="article"][data-id="guidelines"]'),null,'Guidelines link shown without education');
 assert(/Complete your setup/.test(await menuTile()||''),'menu does not offer the checklist');
 for(const key of ['profile','guidelines','plans']){const box=$(`#main [data-onboarding="${key}"]`);box.checked=true;box.dispatchEvent(new w.Event('change',{bubbles:true}));await until(()=>me().onboarding[key]===true,key);await tick();}
 assert(!w.PandaAttention.derive(S.get(),new Date().toISOString().slice(0,10)).items.some(x=>x.id==='onboarding'));
 assert.equal(await menuTile(),null,'menu still offers the checklist after it is complete');
 pass('Without the roadmap feature, "Complete your setup" opens the onboarding checklist (no phase timeline, no "not in your package"); the client can tick all three items, and the menu offers it only while it is unfinished');

 // 2. With roadmap and education: the full roadmap with the timeline, the checklist and the Guidelines link.
 await setup(ALL,{profile:false,guidelines:false,plans:false});
 await go('dashboard');await go('roadmap');
 assert(/Your coaching roadmap/.test(main()));assert(/The journey/.test(main()));
 assert.equal(w.document.querySelectorAll('#main [data-onboarding]').length,3);
 assert($('#main [data-action="article"][data-id="guidelines"]'),'Guidelines link missing with education');
 assert(/Coaching roadmap/.test(await menuTile()||''));
 pass('With the roadmap feature the page keeps the phase timeline and the checklist, and links Guidelines when education is included');

 // 3. Fixed article links appear only when the article can open.
 const links=async()=>{const out={};for(const [route,id] of [['activity','hub-cardio'],['supplements','hub-supplements']]){await go(route);out[route]=!!$(`#main [data-action="article"][data-id="${id}"]`);}return out;};
 assert.deepEqual(await links(),{activity:true,supplements:true});
 await setup(noEducation,me().onboarding);
 assert.deepEqual(await links(),{activity:false,supplements:false});
 await setup(ALL,me().onboarding);
 await S.commit(s=>{s.articles.find(a=>a.id==='hub-cardio').hidden=true;},'Hide article');
 assert.deepEqual(await links(),{activity:false,supplements:true});
 await go('activity');assert(!/This article is not published/.test(main()));
 assert.deepEqual(p.errors,[]);p.close();
 pass('Links to a fixed article (cardio guide on Activity, Supplements HQ on Supplements, Guidelines on the roadmap) are shown only when the package includes education and the article is published and not hidden');
}
module.exports={sql,ui,portal,ALL,DEFAULTS};
