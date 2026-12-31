// "View as client" (migration 049): it is logged before it opens, the bar stays in view, and nothing can be saved while it is
// open, whatever is pressed. What the coach used to do there (a measurement, a photo) is on the page of that client.
// Called from verify.cjs; each check reports through pass().
const assert=require('node:assert/strict'),crypto=require('node:crypto');
const {helpers:{as,one,install,record}}=require('./client-intake.cjs');
const {browser:{portal,until,tick,clientPage}}=require('./access-expiry.cjs');
const {backend}=require('./intake-restore.cjs');
const {helpers:{setup,S,P,E,COACH}}=require('./today.cjs');
const M49='202612310049_view_log.sql';
const rpc=(db,uid,f,...a)=>as(db,uid,async()=>(await one(db,`select ${f}(${a.map((_,i)=>'$'+(i+1)).join(',')}) r`,a)).r);
const refused=(promise,code)=>assert.rejects(promise,e=>{assert.equal(e.code,code,e.message);return true;});
async function store(db,uid){const name=uid+'/'+crypto.randomUUID();await as(db,uid,()=>db.query("insert into storage.objects(bucket_id,name) values('progress-photos',$1),('progress-photos',$2)",[name+'.jpg',name+'.thumb.jpg']));return name+'.jpg';}
const views=async(db,uid)=>(await one(db,'select count(*)::int n from panda_private.client_views where client_id=$1',[uid])).n;

async function sql({PGlite,bootstrap,migrations},pass){
 const text=migrations.find(([f])=>f===M49)?.[1];assert(text,'Migration 049 is missing');
 const db=await install(PGlite,bootstrap,migrations.filter(([f])=>f<=M49));await setup(db);await db.exec(text);
 assert((await one(db,"select relrowsecurity r from pg_class where oid='panda_private.client_views'::regclass")).r);
 for(const role of ['anon','authenticated','service_role'])for(const p of ['select','insert','update','delete'])assert(!(await one(db,"select has_table_privilege($1,'panda_private.client_views',$2) p",[role,p])).p,role+' '+p);
 for(const f of ['panda_view_open(uuid)','panda_client_views(uuid)'])assert.deepEqual([(await one(db,"select has_function_privilege('anon',$1,'execute') p",[f])).p,(await one(db,"select has_function_privilege('authenticated',$1,'execute') p",[f])).p],[false,true]);
 assert.deepEqual(await rpc(db,COACH,'panda_client_views',E),[]);
 await rpc(db,COACH,'panda_view_open',E);await rpc(db,COACH,'panda_view_open',E);await rpc(db,COACH,'panda_view_open',P);
 const list=await rpc(db,COACH,'panda_client_views',E);assert.equal(list.length,2);assert.deepEqual(Object.keys(list[0]).sort(),['at','by']);assert.equal(list[0].by,(await one(db,'select username from panda_accounts where user_id=$1',[COACH])).username);
 for(const uid of [E,P]){await refused(rpc(db,uid,'panda_view_open',E),'42501');await refused(rpc(db,uid,'panda_client_views',E),'42501');}
 await refused(rpc(db,COACH,'panda_view_open',COACH),'P0002');
 assert.equal((await one(db,"select count(*)::int n from panda_events where owner_id=$1 and label ilike '%view%'",[E])).n,0,'nothing a client can read');
 await db.query('delete from auth.users where id=$1',[E]);assert.equal(await views(db,E),0);assert.equal(await views(db,P),1);
 pass('Migration 049: each time the coach opens the portal as a client is logged with who, whom and when; only the coach can add to the log or read it, a client is never told, and the log goes with the account');
 await db.close();
}

async function ui({PGlite,bootstrap,migrations,root},html,pass){
 await inBrowser({PGlite,bootstrap,migrations,root},html,pass);
 const db=await install(PGlite,bootstrap,migrations);await setup(db);await one(db,'select panda_private.health_log_switch(true,true) r');
 const day=(await one(db,'select panda_private.client_today($1)::text d',[E])).d;
 const file=await store(db,E);await as(db,E,()=>db.query("select panda_save($1::jsonb,'x')",[JSON.stringify([{kind:'measurements',id:'m_view',revision:0,data:{id:'m_view',client_id:E,date:day,values:{weight:80},notes:''}},{kind:'photos',id:'p_view',revision:0,data:{id:'p_view',client_id:E,date:day,pose:'Front',path:file}}])]));
 const saves=[],route=backend(db,saves,COACH),t=portal(html);await tick(150);const w=t.w,$=q=>w.document.querySelector(q),all=q=>[...w.document.querySelectorAll(q)];
 let logDown=false;const asked=[];
 try{
 w.fetch=async(url,o={})=>{const u=new URL(url);asked.push((o.method||'GET')+' '+u.pathname);const [status,data]=logDown&&u.pathname.endsWith('/panda_view_open')?[500,{message:'down'}]:await route(u.pathname+u.search,o.body&&typeof o.body==='string'?JSON.parse(o.body):undefined);return {ok:status<300,status,text:async()=>data===undefined?'':JSON.stringify(data)};};
 await until(()=>$('[data-auth-form="login"]'),'login form');const f=$('[data-auth-form="login"]');f.querySelector('[name="username"]').value='coach';f.querySelector('[name="password"]').value='correct-password';f.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
 const V=w.PandaServices,C=w.PandaCloud;await until(()=>V.online&&$('#mobile-nav a'),'signed in');
 const go=async hash=>{w.location.hash=hash;await until(()=>w.PandaPortal.getRoute()===hash.slice(2).split('?')[0]&&$('#main h1'),hash);await tick(30);};
 const open=async uid=>{await clientPage(w,uid);$('#main [data-action="view-client"]').click();};

 // Without a log entry it does not open.
 logDown=true;await open(E);await tick(150);assert.equal(V.preferences().role,'coach');assert.equal(C.viewing,false);assert(!$('.coach-preview-bar'));assert.equal(await views(db,E),0);
 logDown=false;await open(E);await until(()=>V.preferences().role==='client'&&$('.coach-preview-bar'),'the view');assert.equal(C.viewing,true);assert.equal(await views(db,E),1);
 await C.refresh();assert.equal(await views(db,E),1,'a refresh is not another view');
 pass('"See the portal as this client" opens only after its log entry is saved; a refresh adds no second entry');

 // The bar, in both languages, on every page the client has.
 assert(w.document.body.classList.contains('is-viewing'));const bar=()=>$('.coach-preview-bar').textContent.replace(/\s+/g,' ');
 for(const page of ['dashboard','training','nutrition','progress','checkins','activity','health','profile','intake','messages','library','education','roadmap','supplements','settings']){await go('#/'+page);assert.match(bar(),/You are viewing the portal of Client E.*Nothing can be changed here/,page);assert($('.coach-preview-bar [data-auth-action="coach"]'),page);}
 w.PandaExperience.set('language','ar');await tick(60);await go('#/progress');assert.match(bar(),/أنت تعرض بوابة Client E/);w.PandaExperience.set('language','en');await tick(60);

 // Whatever saves something is refused, also when a button is pressed that is not shown.
 const all_=async()=>JSON.stringify((await db.query("select kind,id,data,revision::int from panda_records order by kind,id")).rows),was=await all_(),n=saves.length;
 const no=/You are only viewing/;
 for(const edit of [s=>{s.clients.find(x=>x.id===E).name='X';},s=>{s.measurements=[];},s=>{s.photos=[];},s=>{s.preferences.role='coach';s.brand.coach='X';}])await assert.rejects(()=>V.commit(edit,'x'),no);
 await assert.rejects(()=>C.healthRPC('report',{p_id:E}),no);await assert.rejects(()=>C.todayRPC('save',{p_taps:[]}),no);await assert.rejects(()=>C.storage('POST','/object/progress-photos/x.jpg',{blob:new w.Blob(['x'])}),no);
 await go('#/progress');for(const a of ['weight-entry','photo','measurement','delete-record'])for(const el of all(`#main [data-action="${a}"]`))assert.equal(w.getComputedStyle(el).display,'none',a);
 w.confirm=()=>true;$('#main [data-action="delete-record"]').click();await tick(80);
 await go('#/profile');assert.equal(w.getComputedStyle($('#main [data-action="client-edit"]')).display,'none');$('#main [data-action="client-edit"]').click();await until(()=>$('#modal [data-form="client"]'));$('#modal [name="goal"]').value='changed by the coach';$('#modal form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await until(()=>no.test($('#modal .form-error').textContent),'the form is refused');w.PandaUI.close();
 await go('#/roadmap');assert(all('[data-onboarding]').every(x=>x.disabled));
 assert.equal(await all_(),was);assert.equal(saves.length,n,'nothing was even sent');
 pass('While viewing, the bar with the client\'s name and "Back to coach" is on every page in English and Arabic; the buttons that change something are not shown, and every save, upload, health entry and daily tick is refused before anything is sent');

 // Another client from the menu is another view; back is the coach again, who can save.
 await go('#/dashboard');$('.profile-button').click();await until(()=>$('#modal [data-auth-client]'));const pick=$('#modal [data-auth-client]');pick.value=P;pick.dispatchEvent(new w.Event('change',{bubbles:true}));await until(()=>V.preferences().client_id===P&&/Client P/.test(bar()),'the other client');assert.equal(await views(db,P),1);
 $('.coach-preview-bar [data-auth-action="coach"]').click();await until(()=>V.preferences().role==='coach'&&!$('.coach-preview-bar'),'back');assert(!w.document.body.classList.contains('is-viewing'));

 // On the page of one client: a measurement added, changed and removed; the photo form; the log.
 const now=(await one(db,'select current_date::text d')).d;await db.query("delete from panda_records where id='m_view'");await C.refresh();
 await clientPage(w,E);assert.notEqual(V.preferences().client_id,E);$('#main [data-action="measurement"][data-client]').click();await until(()=>$('#modal [data-form="measurement"]'));const m=$('#modal form');m.querySelector('[name="date"]').value=now;m.querySelector('[name="v_weight"]').value='79.5';m.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
 await until(()=>!$('#modal').open,'saved');const rec=async()=>(await db.query("select id,owner_id,data from panda_records where kind='measurements'")).rows;let r=await rec();assert.equal(r.length,1);assert.deepEqual([r[0].owner_id,r[0].data.client_id,r[0].data.values.weight],[E,E,79.5]);
 await clientPage(w,E);$('#main [data-action="photo"]').click();await until(()=>$('#modal [data-form="photo"]'));assert.equal($('#modal [name="client_id"]').value,E);w.PandaUI.close();await tick(30);
 assert.match($('[data-client-section="views"]').textContent.replace(/\s+/g,' '),/When.*Who.*Only you see this list/);
 $('#main [data-action="delete-record"][data-type="measurements"]').click();await until(()=>!V.get().measurements.length,'removed');assert.equal((await rec()).length,0);
 pass('The page of one client has "Add a measurement", "Add a photo", Edit and Remove for that client, whoever was viewed last, and the list of the coach\'s own views');
 }finally{t.close?.();w.close?.();await db.close();}
}
// In a real browser: the bar keeps its place while the page moves under it, on a phone and a laptop.
async function inBrowser(env,html,pass){
 const {stage}=require('./layout.cjs'),{helpers:{data,small}}=require('./phone.cjs');
 const s=await stage(env,html,{data});assert(s,'This check needs Google Chrome or Microsoft Edge.');
 try{
  for(const [language,width,height,mobile] of [['en',390,844,true],['ar',360,780,true],['en',1280,800,false]]){
   const page=await s.open(language,{user:COACH,start:'#/clients',ready:"PandaServices.online&&!!document.querySelector('#main [data-client-row]')",width,height,mobile}),label=language+' '+width;
   await page.eval(`PandaServices.commit(s=>{s.preferences.role='client';s.preferences.client_id=s.clients[0].id;},'x').then(()=>{PandaPortal.resetView();location.hash='#/progress';})`);
   await page.until("!!document.querySelector('.coach-preview-bar')&&PandaPortal.getRoute()==='progress'",'the view '+label);
   assert.deepEqual(await page.eval(`(${small})('.coach-preview-bar')`),[],label);assert.equal(await page.eval('document.documentElement.scrollWidth<=document.documentElement.clientWidth+1'),true,label+' is not wider');
   for(const y of [0,300,100000]){await page.eval(`window.scrollTo(0,${y})`);const r=await page.eval("(()=>{const r=document.querySelector('.coach-preview-bar').getBoundingClientRect(),b=document.querySelector('.coach-preview-bar .btn').getBoundingClientRect(),top=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2);return {top:r.top,bottom:r.bottom,height:innerHeight,on:!!top?.closest('.coach-preview-bar .btn')};})()");assert(r.top>=-1&&r.bottom<=r.height&&r.on,label+' at '+y+': '+JSON.stringify(r));}
   const shots=process.env.PANDA_TEST_SHOTS;if(shots)await page.shot(require('node:path').join(shots,'view-'+language+'-'+width+'.png'));
   await page.close?.();
  }
  pass('In a real browser, on a phone and a laptop, in English and Arabic: the bar and "Back to coach" stay in view and can be pressed wherever the page is scrolled');
 }finally{await s.close();}
}
module.exports={sql,ui};
