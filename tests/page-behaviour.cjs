// How the portal page behaves rather than what it shows: session restore on refresh (loading state,
// "Can't reach your account", never the sign-in form while a session might be valid), background
// refresh (focus, visibility, after saves) and the save-then-refresh race, and the Back button
// (dialogs, client previews, training day, intake step and coach content tab addresses).
// The portal assembled from src/ runs against PGlite with every migration, so RLS and panda_save apply.
// Called from verify.cjs; each check reports through pass().
const assert=require('node:assert/strict');
const {JSDOM,VirtualConsole}=require('jsdom');
const {browser:{until,tick,clientPage}}=require('./access-expiry.cjs');
const {helpers:{plans,profile,coachAccount,install}}=require('./client-intake.cjs');
const {backend}=require('./intake-restore.cjs');
const coachId='00000000-0000-4000-9000-000000000001';
const kai='00000000-0000-4000-9400-000000000001';
const URL_BASE='https://test.supabase.co';

// A browser tab after a page refresh: the connection settings and (unless session:false) a saved session
// are in storage before the page's scripts run. `net(path,body)` answers every request; set t.net to change
// it. t.sawLogin records whether the sign-in form was ever put in the page, even for a moment.
function page(html,{user,session=true,expired=false,hash='',net}){
 const errors=[],vc=new VirtualConsole();vc.on('jsdomError',e=>{if(!/Not implemented/.test(e.message))errors.push(e.message);});
 // The coach's overview is asked for by itself, a moment after the page (25-overview.js): not a refresh, so not counted.
 const t={net,errors,sawLogin:false,requests:[]};
 const dom=new JSDOM(html,{url:'https://panda.test/'+hash,runScripts:'dangerously',pretendToBeVisual:true,storageQuota:50000000,virtualConsole:vc,beforeParse(w){
  w.localStorage.setItem('panda:connection:v1',JSON.stringify({supabaseUrl:URL_BASE,publishableKey:'sb_publishable_test',authDomain:'accounts.panda.invalid',mode:'online'}));
  w.localStorage.setItem('panda.presentation.v1',JSON.stringify({language:'en',imagery:'male',confirmed:true}));
  if(session)w.sessionStorage.setItem('panda:session:v1',JSON.stringify({project:URL_BASE,session:{access_token:'h.'+Buffer.from('{"iat":1}').toString('base64')+'.s',refresh_token:'r',expires_at:Math.floor(Date.now()/1000)+(expired?-60:3600),user:{id:user}}}));
  const Observer=w.MutationObserver;w.PANDA_TEST_OBSERVERS=[];w.MutationObserver=class extends Observer{constructor(cb){super(cb);w.PANDA_TEST_OBSERVERS.push(this)}};
  w.structuredClone=structuredClone;w.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});w.scrollTo=()=>{};w.HTMLElement.prototype.scrollIntoView=()=>{};w.HTMLDialogElement.prototype.showModal=function(){this.open=true};w.HTMLDialogElement.prototype.close=function(){if(!this.open)return;this.open=false;setTimeout(()=>this.dispatchEvent(new w.Event('close')),0);};w.HTMLMediaElement.prototype.play=()=>Promise.resolve();w.HTMLMediaElement.prototype.pause=()=>{};w.URL.createObjectURL=()=>'blob:test';w.URL.revokeObjectURL=()=>{};w.ResizeObserver=class{observe(){}unobserve(){}disconnect(){}};w.IntersectionObserver=class{observe(){}unobserve(){}disconnect(){}};w.confirm=()=>true;
  w.WebSocket=class{constructor(){this.readyState=0;}send(){}close(){}};
  w.fetch=async(url,options={})=>{const u=new URL(url),body=options.body?JSON.parse(options.body):undefined;if(!u.pathname.endsWith('/panda_overview'))t.requests.push(u.pathname);const [status,data]=await t.net(u.pathname+u.search,body,w);return {ok:status<300,status,text:async()=>data===undefined?'':JSON.stringify(data)};};
  // Every node ever added, checked as it arrives: a sign-in form drawn and replaced at once still counts.
  new Observer(records=>{for(const r of records)for(const n of r.addedNodes)if(n.nodeType===1&&(n.matches('[data-auth-form="login"]')||n.querySelector('[data-auth-form="login"]')))t.sawLogin=true;}).observe(w.document,{childList:true,subtree:true});
 }});
 const w=dom.window,d=w.document;
 return Object.assign(t,{w,d,$:s=>d.querySelector(s),close(){for(const o of w.PANDA_TEST_OBSERVERS)o.disconnect();w.close();},
  route:()=>w.PandaPortal.getRoute(),
  // Browser Back: resolves after the page has handled it.
  back:async()=>{w.history.back();await tick(60);}});
}
// The answer for a request, held until release() is called (for requests matching `when`).
function gate(){let open,ready=new Promise(r=>open=r);return {wait:()=>ready,release(){open();}};}
const offline=(path,body,w)=>{throw new w.TypeError('Failed to fetch');};

async function ui({PGlite,bootstrap,migrations},html,pass){
 const db=await install(PGlite,bootstrap,migrations);
 await coachAccount(db);const full=await plans(db,'coaching');
 await db.query('insert into auth.users(id) values($1)',[kai]);
 await db.query('select panda_register_client($1,$2,$3)',[kai,'client.kai',JSON.stringify(profile(kai,full,{name:'Kai Client'}))]);
 await db.query('update panda_accounts set must_change_password=false where user_id=$1',[kai]);
 const saves=[],coach=backend(db,saves,coachId),client=backend(db,saves,kai);
 const tabs=[];const open=o=>{const t=page(html,o);tabs.push(t);return t;};
 try{
 assert.match(html,/<body class="auth-gate">/);assert.match(html,/<main id="main" tabindex="-1"><section class="portal-loading"/);

 // 1. Refresh with a saved session: a quiet loading state until the session check resolves, then the app.
 let hold=gate();
 let t=open({user:coachId,hash:'#/clients',net:async(path,body)=>{await hold.wait();return coach(path,body);}});
 await tick(80);
 assert(t.$('#main .portal-loading[role="status"]'),'loading state');assert.match(t.$('#main').textContent,/Opening your portal/);
 assert(t.d.body.classList.contains('auth-gate'));assert.equal(t.$('[data-auth-form="login"]'),null);
 hold.release();await until(()=>t.route()==='clients'&&t.$('[data-client-row]'),'coach clients after restore');
 assert.equal(t.sawLogin,false);assert(!t.d.body.classList.contains('auth-gate'));assert.equal(t.w.location.hash,'#/clients');
 pass('Refreshing with a saved session shows a quiet loading state (never the sign-in form) until the session check resolves, then the page that was open');
 t.close();

 // 2. No connection on load: "Can't reach your account" with Try again and Sign out; the session is kept.
 t=open({user:coachId,hash:'#/clients',net:offline});
 await until(()=>t.$('#main .portal-offline'),'offline screen');
 assert.match(t.$('#main h1').textContent,/Can’t reach your account/);assert.match(t.$('#main').textContent,/You are still signed in/);
 assert(t.$('[data-auth-action="retry-start"]'));assert(t.$('[data-auth-action="sign-out"]'));
 assert(t.w.sessionStorage.getItem('panda:session:v1'),'session kept');assert.equal(t.sawLogin,false);
 t.net=coach;t.$('[data-auth-action="retry-start"]').click();
 await until(()=>t.route()==='clients'&&t.$('[data-client-row]'),'clients after retry');assert.equal(t.sawLogin,false);
 pass('With no connection on load the page says "Can’t reach your account" with Try again and Sign out, keeps the session and never shows the sign-in form; Try again opens the portal');
 t.close();
 t=open({user:coachId,net:offline});await until(()=>t.$('#main .portal-offline'),'offline screen');
 t.$('[data-auth-action="sign-out"]').click();await until(()=>t.$('[data-auth-form="login"]'),'sign-in after sign out');
 assert.equal(t.w.sessionStorage.getItem('panda:session:v1'),null);assert.deepEqual(t.errors,[]);
 t.close();
 // A session the server refuses (refresh token rejected) is over: the sign-in form, without a loading loop.
 t=open({user:coachId,expired:true,net:async(path,body)=>path.startsWith('/auth/v1/token')?[400,{error_description:'Invalid Refresh Token'}]:coach(path,body)});
 await until(()=>t.$('[data-auth-form="login"]'),'sign-in for a refused session');assert.equal(t.w.sessionStorage.getItem('panda:session:v1'),null);
 // Without a saved session the sign-in form comes at once; there is nothing to wait for.
 const fresh=open({session:false,net:coach});await tick(60);assert(fresh.$('[data-auth-form="login"]'));
 pass('Sign out from that screen works offline; a session the server refuses, or no saved session, goes straight to the sign-in form');
 t.close();fresh.close();

 // 3. The save-then-refresh race. A refresh whose read started before a save is never put on screen.
 const brand=async()=>(await db.query("select data,revision::int r from panda_records where kind='settings' and id='brand'")).rows[0];
 let held=null;
 t=open({user:coachId,hash:'#/coach',net:async(path,body)=>{if(held&&path.startsWith('/rest/v1/panda_records')){const g=held;held=null;const answer=await coach(path,body);await g.wait();return answer;}return coach(path,body);}});
 await until(()=>t.route()==='coach'&&t.w.PandaCloud.ready,'coach home');
 const S=t.w.PandaServices,C=t.w.PandaCloud;
 // (a) The refresh reads the records, then a save lands before the read is used.
 hold=gate();held=hold;const pending=C.sync();await until(()=>!held,'records read');
 await S.commit(s=>{s.brand.contact='Saved while a refresh was loading';},'Updated coach settings');
 hold.release();const update=await pending;
 assert.equal(S.get().brand.contact,'Saved while a refresh was loading');
 assert.equal(update.apply(),true);assert.equal(S.get().brand.contact,'Saved while a refresh was loading');
 // (b) The refresh finished reading, then a save: applying it afterwards is refused.
 const late=await C.sync();await S.commit(s=>{s.brand.contact='Saved after the refresh read';},'Updated coach settings');
 assert.equal(late.apply(),false);assert.equal(S.get().brand.contact,'Saved after the refresh read');
 // The revisions still match the data: the next save is not mistaken for someone else's change.
 const before=(await brand()).r;await S.commit(s=>{s.brand.contact='Third save';},'Updated coach settings');
 assert.equal((await brand()).r,before+1);assert.equal((await brand()).data.contact,'Third save');
 pass('A refresh that read the data before a save landed is re-read or refused, never shown: the saved change stays on screen and the next save is not refused as "someone updated this record"');

 // 4. Background refresh: shows another device's change at a quiet moment, never over what the user typed.
 const rename=name=>db.query("update panda_records set data=jsonb_set(data,'{name}',to_jsonb($1::text)),revision=revision+1 where kind='clients' and id=$2",[name,kai]);
 const realNow=t.w.Date.now.bind(t.w.Date);let skew=0;t.w.Date.now=()=>realNow()+skew;
 t.w.location.hash='#/clients';await until(()=>t.route()==='clients'&&t.$('[data-client-row]'),'clients');
 await rename('Kai Renamed Elsewhere');
 let count=t.requests.length;t.w.dispatchEvent(new t.w.Event('focus'));await tick(150);
 assert.equal(t.requests.length,count,'no refetch within 30 seconds of the last load');
 skew=31000;t.w.dispatchEvent(new t.w.Event('focus'));await until(()=>/Kai Renamed Elsewhere/.test(t.$('#main').textContent),'renamed client after focus');
 pass('Regaining focus fetches the data again (at most every 30 seconds) and shows another device’s change without a reload');
 // The tab becoming visible works the same way.
 await rename('Kai Visible Again');skew=62000;t.d.dispatchEvent(new t.w.Event('visibilitychange'));
 await until(()=>/Kai Visible Again/.test(t.$('#main').textContent),'renamed client after visibilitychange');
 // Something typed: the refresh waits, and the typed text stays.
 t.w.location.hash='#/settings';await until(()=>t.route()==='settings'&&t.$('[name="default_timezone"]'),'settings');
 const zone=t.$('[name="default_timezone"]'),other=[...zone.options].find(o=>!o.selected).value;
 zone.value=other;zone.dispatchEvent(new t.w.Event('change',{bubbles:true}));
 await rename('Kai While Typing');count=t.requests.length;skew=93000;t.w.dispatchEvent(new t.w.Event('focus'));await tick(150);
 assert.equal(t.requests.length,count,'no refresh while a field is changed');assert.equal(t.$('[name="default_timezone"]').value,other);
 assert.notEqual(S.get().clients.find(c=>c.id===kai).name,'Kai While Typing');
 // Leaving the page is the next quiet moment: the waiting refresh runs then.
 t.w.location.hash='#/clients';await until(()=>/Kai While Typing/.test(t.$('#main').textContent),'refresh after leaving the form');
 // Typing that starts while a refresh is loading: the refresh is dropped, the text stays, and it is fetched again later.
 t.w.location.hash='#/settings';await until(()=>t.route()==='settings'&&t.$('[name="default_timezone"]'),'settings again');
 await rename('Kai During Load');hold=gate();held=hold;skew=124000;t.w.dispatchEvent(new t.w.Event('focus'));await until(()=>!held,'refresh reading');
 const z=t.$('[name="default_timezone"]'),pick=[...z.options].find(o=>!o.selected).value;z.value=pick;z.dispatchEvent(new t.w.Event('input',{bubbles:true}));
 hold.release();await tick(200);
 assert.equal(t.$('[name="default_timezone"]'),z,'form not redrawn');assert.equal(z.value,pick);assert.notEqual(S.get().clients.find(c=>c.id===kai).name,'Kai During Load');
 t.w.location.hash='#/clients';await until(()=>/Kai During Load/.test(t.$('#main').textContent),'refetched after typing ended');
 pass('A refresh never redraws over typing: it waits while a field is changed, is dropped if typing starts while it loads, and runs at the next quiet moment');
 // A dialog open: same.
 await rename('Kai Behind Dialog');t.w.PandaUI.modal('Test dialog','<p>Open</p>');skew=155000;count=t.requests.length;t.w.dispatchEvent(new t.w.Event('focus'));await tick(150);
 assert.equal(t.requests.length,count);t.$('[data-action="close"]').click();
 await until(()=>/Kai Behind Dialog/.test(t.$('#main').textContent),'refresh after the dialog closed');
 // Saving a client's status changes their sign-in access on the server: that is fetched straight away.
 assert.equal(C.accounts.find(a=>a.user_id===kai).active,true);
 await S.commit(s=>{s.clients.find(c=>c.id===kai).status='paused';},'Updated client');
 await until(()=>C.accounts.find(a=>a.user_id===kai).active===false,'access reloaded after a status save');
 await S.commit(s=>{s.clients.find(c=>c.id===kai).status='onboarding';},'Updated client');
 await until(()=>C.accounts.find(a=>a.user_id===kai).active===true,'access reloaded again');
 pass('A dialog holds a refresh back until it closes; saving a client’s status reloads their sign-in access at once (no stale "Access paused")');
 assert.deepEqual(t.errors,[]);

 // 5. Back. A dialog: Back closes it and stays on the page; closing it with its button leaves no extra entry.
 t.w.location.hash='#/coach';await until(()=>t.route()==='coach','coach');t.w.location.hash='#/clients';await until(()=>t.route()==='clients','clients');
 t.w.PandaUI.modal('Test dialog','<p>Hello</p>');assert(t.$('#modal').open);assert(t.w.history.state?.pandaModal);
 await t.back();await until(()=>!t.$('#modal').open,'dialog closed by Back');await tick(60);assert.equal(t.w.location.hash,'#/clients');assert.equal(t.route(),'clients');
 await t.back();await until(()=>t.route()==='coach','Back after the dialog goes to the page before');
 t.w.location.hash='#/clients';await until(()=>t.route()==='clients','clients');
 t.w.PandaUI.modal('Test dialog','<p>Hello</p>');t.$('[data-action="close"]').click();await until(()=>!t.$('#modal').open&&!t.w.history.state?.pandaModal,'dialog entry removed');
 await t.back();await until(()=>t.route()==='coach','one Back after closing a dialog');
 pass('Back with a dialog open closes the dialog and stays on the page; a dialog closed with its own button leaves no extra Back step');
 // A link inside a dialog: Back from the linked page returns to the page under the dialog.
 t.w.location.hash='#/clients';await until(()=>t.route()==='clients','clients');
 t.w.PandaUI.modal('Test dialog','<a href="#/plans" id="dialog-link">Plans</a>');t.$('#dialog-link').click();
 await until(()=>t.route()==='plans'&&!t.$('#modal').open,'linked page');
 await t.back();await until(()=>t.route()==='clients','Back to the page under the dialog');
 await t.back();await until(()=>t.route()==='coach','and the page before it');
 // A page change made by the app from a dialog (here the check-in reminder, which opens Reviews) does the same.
 t.w.location.hash='#/plans';await until(()=>t.route()==='plans','plans');
 t.w.PandaUI.modal('Test dialog','<button type="button" data-action="checkin-reminder" id="dialog-go">Reviews</button>');t.$('#dialog-go').click();
 await until(()=>t.route()==='reviews'&&!t.$('#modal').open,'reviews from the dialog');
 await t.back();await until(()=>t.route()==='plans','Back after a page change from a dialog');
 await t.back();await until(()=>t.route()==='coach','and the page before that');
 pass('A link in a dialog, or a page change made from one, replaces the dialog’s entry: Back returns to the page that was under the dialog');

 // A coach previewing a client: Back into a coach page ends the preview.
 t.w.location.hash='#/packages';await until(()=>t.route()==='packages','packages');
 await clientPage(t.w,kai);
 t.$(`[data-action="view-client"][data-id="${kai}"]`).click();await until(()=>S.get().preferences.role==='client'&&t.route()!=='client','client preview');
 await t.back();await until(()=>t.route()==='client'&&S.get().preferences.role==='coach','the page of the client after Back');
 assert.equal(t.w.location.hash,'#/client?id='+kai);assert(t.$('#sidebar a[href="#/clients"]'));
 await t.back();await until(()=>t.route()==='packages','and Back keeps going');
 pass('Back from a client preview into a coach page ends the preview and shows that coach page; it no longer sends every Back to the client’s Home');

 // Training day: its own address; Back returns to the page it was opened from.
 await clientPage(t.w,kai);
 t.$(`[data-action="view-client"][data-id="${kai}"]`).click();await until(()=>S.get().preferences.role==='client','preview');
 t.w.location.hash='#/training';await until(()=>t.route()==='training'&&t.$('[data-action="open-training-day"]'),'training overview');
 const day=[...t.d.querySelectorAll('[data-action="open-training-day"]')].at(-1).dataset.index;
 t.$(`[data-action="open-training-day"][data-index="${day}"]`).click();await until(()=>t.w.location.hash==='#/training?day='+day&&t.$('.session-breadcrumb'),'training day');
 await t.back();await until(()=>t.w.location.hash==='#/training'&&!t.$('.session-breadcrumb'),'Back to the overview');
 t.w.location.hash='#/training?day=0';await until(()=>t.$('.session-breadcrumb'),'training day from its address');
 pass('A training day has its own address (#/training?day=N): it opens from the address and Back returns to the overview');

 // Coach content tab.
 await S.commit(s=>{s.preferences.role='coach';},'Opened coach workspace');t.w.location.hash='#/content';await until(()=>t.route()==='content'&&t.$('[data-action="content-section"][data-section="supplements"]'),'content');
 t.$('[data-action="content-section"][data-section="supplements"]').click();await until(()=>t.w.location.hash==='#/content?section=supplements'&&/Supplement plan library/.test(t.$('#main').textContent),'supplements tab');
 await t.back();await until(()=>t.w.location.hash==='#/content'&&t.$('[data-action="content-section"][data-section="articles"][aria-pressed="true"]'),'Back to articles');
 pass('The coach content tab has its own address (#/content?section=supplements) and Back returns to the previous tab');
 assert.deepEqual(t.errors,[]);t.close();

 // 6. A client: intake steps have addresses; a coach page typed in the address bar does not trap Back.
 // Without a plan: with one, Home would open and only remind (tests/client-plans.cjs).
 await db.query("update panda_records set data=data||'{\"program_id\":\"\",\"nutrition_id\":\"\"}' where kind='clients' and id=$1",[kai]);
 t=open({user:kai,net:client});
 await until(()=>t.w.location.hash==='#/intake?step=1'&&t.$('[data-form="intake"]'),'intake step 1');
 const step=()=>Number(t.$('[data-form="intake"]')?.dataset.step);
 t.$('[data-form="intake"] [type="submit"]').click();await until(()=>t.w.location.hash==='#/intake?step=2'&&step()===1,'step 2');
 await t.back();await until(()=>t.w.location.hash==='#/intake?step=1'&&step()===0,'Back to step 1');
 t.w.location.hash='#/intake?step=3';await until(()=>step()===2,'step 3 from its address');
 pass('Each intake step has its own address (#/intake?step=N); Back returns to the previous step');
 t.w.location.hash='#/library';await until(()=>t.route()==='library','library');
 t.w.location.hash='#/clients';await until(()=>t.route()!=='clients'&&t.route()!=='library','coach page refused');
 await t.back();await until(()=>t.route()==='library','Back is not trapped');
 assert.deepEqual(t.errors,[]);
 pass('A client who opens a coach address is shown their own Home in its place, without an extra history entry, so Back still works');
 }finally{for(const x of tabs)try{x.close();}catch{}await db.close();}
}
module.exports={ui};
