// Live test of the reminders (migrations 044 and 055) on the DEV project: npm run test:live:reminders:dev (scripts/target.mjs, which
// refuses production). Needs the deployed dev portal, scheduled notifications (npm run push:schedule:dev), the dev secret key
// in .env.local and Google Chrome.
//
// The notifications are real: the test registers push addresses at Mozilla's public push service, the dev portal sends to
// them, and the test decrypts what arrives. It creates a temporary coach, one client per package and one for the meals, chooses
// reminders on a phone-sized screen, checks the limits, "done is done", the pause for Ramadan, six senders at the same moment and
// a message from the coach, and removes everything again, also after a failure. Near the end of a half hour it first waits for the
// next one (9 minutes at most).
// PANDA_LIVE_SHOTS=<folder>: also saves screenshots there. It prints PASS/FAIL lines only: never a key, password or token.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {launchChrome,openPage} from '../scripts/demo/cdp.mjs';

const env=process.env;
const REF=env.PANDA_LIVE_REF||'',URL_=String(env.PANDA_LIVE_URL||'').replace(/\/$/,''),PUBLIC=env.PANDA_LIVE_PUBLIC_KEY||'',SECRET=env.PANDA_LIVE_SECRET_KEY||'',PORTAL=String(env.PANDA_LIVE_PORTAL||'').replace(/\/$/,''),CLI=env.PANDA_LIVE_SUPABASE_CLI||'',SHOTS=env.PANDA_LIVE_SHOTS||'';
if(!REF||!URL_||!PUBLIC||!SECRET||!PORTAL||!CLI){console.error('Run this through npm run test:live:reminders:dev.');process.exit(1);}
if(new URL(URL_).host!==REF+'.supabase.co'){console.error('The Supabase URL does not belong to '+REF+'. Nothing was done.');process.exit(1);}
const RUN=crypto.randomBytes(3).toString('hex'),LEFTOVER=/^live-[0-9a-f]{6}-(coach|starter|pro|elite|meals)$/;
const uuid=()=>crypto.randomUUID(),password=()=>crypto.randomBytes(18).toString('base64url'),day=(n=0)=>new Date(Date.now()+n*864e5).toISOString().slice(0,10);
// A time zone where it is about two in the afternoon now, the half hour that has begun there, and its weekday.
const OFFSET=((14-new Date().getUTCHours()+36)%24)-12,ZONE='Etc/GMT'+(OFFSET>0?'-':'+')+Math.abs(OFFSET),there=()=>new Date(Date.now()+OFFSET*36e5);
const half=()=>there().toISOString().slice(11,14)+(there().getUTCMinutes()<30?'00':'30'),WEEKDAY=there().toLocaleDateString('en-GB',{weekday:'long',timeZone:'UTC'});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
class Failed extends Error{}
const need=(ok,message)=>{if(!ok)throw new Failed(message);};
let passed=0,failed=0;const pass=label=>{passed++;console.log('PASS '+label);};
const users={};

// --- HTTP and SQL ---------------------------------------------------------------------------------------------------
async function http(method,pathname,{headers={},json}={}){
 const res=await fetch(URL_+pathname,{method,headers:{...headers,...(json!==undefined?{'Content-Type':'application/json'}:{})},...(json!==undefined?{body:JSON.stringify(json)}:{})});
 const text=await res.text();let data=null;try{data=text?JSON.parse(text):null;}catch{}
 return {status:res.status,ok:res.ok,data,text};
}
const admin=(method,pathname,opts={})=>http(method,pathname,{...opts,headers:{apikey:SECRET,...(SECRET.startsWith('sb_')?{}:{Authorization:'Bearer '+SECRET}),...opts.headers}});
const as=(user,method,pathname,opts={})=>http(method,pathname,{...opts,headers:{apikey:PUBLIC,Authorization:'Bearer '+user.token,...opts.headers}});
const rpc=(user,fn,args={})=>as(user,'POST','/rest/v1/rpc/'+fn,{json:args});
const must=async(promise,what)=>{const r=await promise;need(r.ok,`${what}: HTTP ${r.status} ${r.data?.message||r.data?.msg||r.data?.error||''}`.trim());return r.data;};
const refused=async(promise,what)=>{const r=await promise;need([400,401,403].includes(r.status),`${what} was not refused: HTTP ${r.status}`);};
async function signIn(username,pw){const r=await http('POST','/auth/v1/token?grant_type=password',{headers:{apikey:PUBLIC},json:{email:username+'@accounts.panda.invalid',password:pw}});need(r.ok,`${username} could not sign in (HTTP ${r.status})`);return r.data.access_token;}
function sql(query){
 const r=spawnSync(process.execPath,[CLI,'db','query','--linked','--project-ref',REF,query],{encoding:'utf8',timeout:120000}),out=String(r.stdout||''),at=out.indexOf('{');
 if(r.status!==0||at<0)throw new Failed('SQL on dev failed: '+String(r.stderr||out).split('\n').filter(l=>l.trim()&&!/new version|recommend/i.test(l)).slice(-2).join(' ').slice(0,300));
 return JSON.parse(out.slice(at)).rows||[];
}

// --- Temporary accounts, made the way the portal makes them ------------------------------------------------------------
async function createCoach(){
 const pw=password(),username=`live-${RUN}-coach`,made=await must(admin('POST','/auth/v1/admin/users',{json:{email:username+'@accounts.panda.invalid',password:pw,email_confirm:true}}),'create the temporary coach'),id=made.id||made.user?.id;
 users.coach={id,username,pw};
 await must(admin('POST','/rest/v1/panda_accounts',{headers:{Prefer:'return=minimal'},json:{user_id:id,username,role:'coach',active:true,must_change_password:false}}),'register the temporary coach');
 users.coach.token=await signIn(username,pw);
}
const PILLS=[['Vitamin D3','2000 IU','With breakfast'],['Omega-3','2 capsules','Morning'],['Caffeine','200 mg','45 min before training'],['Whey protein','30 g','After your workout'],['Magnesium','300 mg','Before bed'],['Electrolytes','1 sachet','Only on hot days']];
async function createClient(key,name,package_id){
 const first=password(),pw=password(),username=`live-${RUN}-${key}`;
 const profile={name,email:'',location:'',goal:'Strength',occupation:'',activity_level:'',preferences:'',allergies:'',limitations:'',sex:'Not specified',age:30,height:170,weight:70,goal_weight:70,package_id,program_id:'plan_strength',nutrition_id:'nutrition_balanced',status:'active',start_date:day(-14),end_date:day(90),checkin_day:WEEKDAY,training_days:3,steps_target:8000,sleep_target:8,cardio_minutes:0,cardio_days:0,favorites:[],read_articles:[],onboarding:{profile:false,guidelines:false,plans:false}};
 const made=await must(as(users.coach,'POST','/functions/v1/panda-accounts',{json:{action:'create_client',profile,username,password:first}}),'create client '+key);
 users[key]={id:made.user_id,username,pw,name};const token=await signIn(username,first);
 const changed=await must(as({token},'POST','/functions/v1/panda-accounts',{json:{action:'change_password',current_password:first,password:pw}}),'set a password');
 users[key].token=changed.session?.access_token||await signIn(username,pw);
 const rows=await must(admin('GET',`/rest/v1/panda_records?or=(and(kind.eq.clients,id.eq.${made.user_id}),and(kind.eq.supplements,id.eq.${made.user_id}))&select=kind,revision,data`),'read the profile'),row=rows.find(r=>r.kind==='clients'),pills=rows.find(r=>r.kind==='supplements');
 const changes=[{kind:'clients',id:made.user_id,data:{...row.data,status:'active',timezone:ZONE,onboarding:{profile:true,guidelines:true,plans:true}},revision:row.revision}];
 changes.push({kind:'supplements',id:made.user_id,data:{...pills?.data,id:made.user_id,items:PILLS.map(([name,dose,timing],i)=>({id:'live_'+i,name,dose,timing,purpose:'',notes:'',status:'active'}))},revision:pills?.revision||0});
 await must(rpc(users.coach,'panda_save',{changes,label:'Live test'}),'complete the set-up');
}
async function sweep(){let n=0;for(const r of await must(admin('GET','/rest/v1/panda_accounts?username=like.live-*&select=user_id,username'),'look for leftovers'))if(LEFTOVER.test(r.username)){await admin('DELETE','/auth/v1/admin/users/'+r.user_id);n++;}return n;}
async function cleanup(){
 const ids=Object.values(users).map(u=>u.id).filter(Boolean);
 for(const id of ids){const r=await admin('DELETE','/auth/v1/admin/users/'+id);if(!r.ok&&r.status!==404)console.log('  could not delete a live account: HTTP '+r.status);}
 let left=(await must(admin('GET',`/rest/v1/panda_accounts?username=like.live-${RUN}-*&select=user_id`),'check accounts')).length;
 if(ids.length){const list=ids.map(x=>`'${x}'`).join(',');left+=sql(`select (select count(*) from auth.users where id in (${list}))+(select count(*) from public.panda_records where owner_id in (${list}))+(select count(*) from public.panda_days where client_id in (${list}))+(select count(*) from panda_private.reminder_settings where client_id in (${list}))+(select count(*) from panda_private.reminder_sent where client_id in (${list}))+(select count(*) from panda_private.push_subscriptions where user_id in (${list}))+(select count(*) from panda_private.push_queue where user_id in (${list})) n`)[0].n*1;}
 if(left){failed++;console.log(`FAIL Clean-up left ${left} row(s) or sign-in(s)`);}else pass(`Clean-up: ${ids.length} temporary account(s) removed; no sign-in, record, setting, device or queue row of this run is left`);
}

// --- A device: a real push address, and what arrives there ----------------------------------------------------------------
// Only the connection to the public service is tried again (3 times at most), never a check of the reminders.
async function device(){for(let n=1;;n++)try{return await connect();}catch(e){if(n===3||!(e instanceof Failed))throw e;console.log('  the public push service did not connect; trying again');await wait(3000*n);}}
async function connect(){
 const ec=crypto.createECDH('prime256v1');ec.generateKeys();const auth=crypto.randomBytes(16),got=[],ws=new WebSocket('wss://push.services.mozilla.com/');
 const read=text=>{const b=Buffer.from(text,'base64url'),salt=b.subarray(0,16),theirs=b.subarray(21,21+b[20]),data=b.subarray(21+b[20]),h=(s,k,i,l)=>Buffer.from(crypto.hkdfSync('sha256',k,s,i,l));
  const ikm=h(auth,ec.computeSecret(theirs),Buffer.concat([Buffer.from('WebPush: info\0'),ec.getPublicKey(),theirs]),32),c=crypto.createDecipheriv('aes-128-gcm',h(salt,ikm,'Content-Encoding: aes128gcm\0',16),h(salt,ikm,'Content-Encoding: nonce\0',12));
  c.setAuthTag(data.subarray(-16));return JSON.parse(Buffer.concat([c.update(data.subarray(0,-16)),c.final()]).subarray(0,-1).toString());};
 const endpoint=await new Promise((yes,no)=>{const stop=setTimeout(()=>no(new Failed('The public push service did not answer')),20000),say=x=>ws.send(JSON.stringify(x));
  ws.onopen=()=>say({messageType:'hello',use_webpush:true,uaid:''});ws.onerror=()=>{clearTimeout(stop);no(new Failed('The public push service cannot be reached'));};
  ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.messageType==='hello')say({messageType:'register',channelID:uuid()});else if(m.messageType==='register'){clearTimeout(stop);yes(m.pushEndpoint);}
   else if(m.messageType==='notification'){say({messageType:'ack',updates:[{channelID:m.channelID,version:m.version,code:100}]});got.push({...read(m.data),at:Date.now()});}};});
 return {endpoint,p256dh:ec.getPublicKey('base64url'),auth:auth.toString('base64url'),got,close:()=>ws.close(),until:async(n,label,ms=60000)=>{const end=Date.now()+ms;while(got.length<n){if(Date.now()>end)throw new Failed(`${label}: ${got.length} of ${n} notifications arrived`);await wait(200);}}};
}
const register=(user,d,language='en')=>must(rpc(user,'panda_push_save',{p_endpoint:d.endpoint,p_p256dh:d.p256dh,p_auth:d.auth,p_language:language,p_events:null}),'register a device');

// --- A phone. Its browser hands out the push address made above: Chrome without a window has none, and as a phone not even
// Notification and PushManager, without which the portal rightly offers nothing. ----------------------
async function phone(conn,user,d,language='en'){
 const page=await openPage(conn,{width:390,height:844,scale:2,mobile:true,timezone:'Asia/Dubai'}),errors=[],calls=[];
 await page.send('Network.enable');page.on('Network.requestWillBeSent',p=>{const u=new URL(p.request.url);if(u.host===REF+'.supabase.co'&&p.request.method!=='OPTIONS')calls.push(u.pathname);});
 page.on('Runtime.exceptionThrown',p=>errors.push(String(p.exceptionDetails.exception?.description||p.exceptionDetails.text).split('\n')[0]));
 await page.send('Page.addScriptToEvaluateOnNewDocument',{source:`try{localStorage.setItem('panda.presentation.v1',JSON.stringify({language:${JSON.stringify(language)},imagery:'male',confirmed:true}));const d=${JSON.stringify({endpoint:d.endpoint,p256dh:d.p256dh,auth:d.auth})},sub={endpoint:d.endpoint,options:{},toJSON:()=>({keys:{p256dh:d.p256dh,auth:d.auth}}),unsubscribe:async()=>{localStorage.removeItem('live-sub');return true;}};
  if(!window.Notification)window.Notification=class{};if(!window.PushManager){window.PushManager=class{};const pm=new PushManager();Object.defineProperty(ServiceWorkerRegistration.prototype,'pushManager',{get:()=>pm});}
  PushManager.prototype.subscribe=async()=>{localStorage.setItem('live-sub','1');return sub;};PushManager.prototype.getSubscription=async()=>localStorage.getItem('live-sub')?sub:null;Object.defineProperty(Notification,'permission',{get:()=>'granted'});Notification.requestPermission=async()=>'granted';}catch{}`});
 const run=body=>page.eval(`(async()=>{const $=s=>document.querySelector(s),all=s=>[...document.querySelectorAll(s)],text=s=>($(s)?.innerText||'').replace(/\\s+/g,' '),wait=ms=>new Promise(r=>setTimeout(r,ms));const until=async(f,label,t=30000)=>{const end=Date.now()+t;for(;;){const v=f();if(v)return v;if(Date.now()>end)throw Error('timed out waiting for '+label+' at '+location.hash+': '+text('[data-reminders]').slice(0,200));await wait(30);}};
  const saved=()=>until(()=>/Saved|تم الحفظ/.test(text('.remind-status')),'saved'),press=a=>{const b=$('[data-remind="'+a+'"]');if(!b)throw Error('no button '+a);b.click();},change=(q,v)=>{const el=$(q);if(!el)throw Error('no '+q);if(el.type==='checkbox')el.checked=v;else el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}));};
  const fill=(f,o)=>{for(const [k,v] of Object.entries(o)){const el=f.elements.namedItem(k);el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}));}};${body}})()`);
 const shot=async(name,target='')=>{if(!SHOTS)return;await run(`${target?`if(!$(${JSON.stringify(target)})?.offsetHeight)throw Error('not in view: ${name}');`:''}document.getElementById('toast')?.classList.remove('show');${target?`$(${JSON.stringify(target)})?.scrollIntoView({block:'start'});scrollBy(0,-90);`:''}await document.fonts.ready;await wait(700);`);const {data}=await page.send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(SHOTS,name+'.png'),Buffer.from(data,'base64'));};
 await page.send('Page.navigate',{url:PORTAL+'/'});
 await run(`const f=await until(()=>$('[data-auth-form="login"]'),'the sign-in form',120000);if(PandaPush.support()!=='ok')throw Error('this browser cannot stand in for a phone: '+PandaPush.support());fill(f,{username:${JSON.stringify(user.username)},password:${JSON.stringify(user.pw)}});f.requestSubmit();await until(()=>window.PandaCloud?.ready&&$('.today-ring'),'Home with the Today card',120000);`);
 return {...page,run,shot,calls,errors};
}

async function main(){
 console.log(`Live reminders test on dev (${REF}) and ${PORTAL} · run ${RUN}\n`);if(SHOTS)fs.mkdirSync(SHOTS,{recursive:true});
 let conn=null;const devices=[];
 try{
  const left=await sweep();if(left)console.log(`Removed ${left} leftover live account(s) of an earlier run.`);
  need(sql("select to_regprocedure('panda_private.meal_slots(uuid)') is not null and exists(select 1 from cron.job where jobname='panda-push-send') o")[0].o,'migration 055 is not on dev (npm run db:push:dev), or notifications are not scheduled (npm run push:schedule:dev)');
  const remaining=()=>30-there().getUTCMinutes()%30-there().getUTCSeconds()/60;if(remaining()<9){console.log(`  waiting ${Math.ceil(remaining())} minute(s) for the next half hour`);await wait(remaining()*6e4+2000);}
  await createCoach();const made=await Promise.allSettled([['starter','Sara Live','essential'],['pro','Omar Live','nutrition_only'],['elite','Lina Live','coaching'],['meals','Maya Live','nutrition_only']].map(x=>createClient(...x))),wrong=made.find(x=>x.reason);if(wrong)throw wrong.reason;
  const {coach,starter,pro,elite,meals}=users,T=half(),now=async u=>must(rpc(u,'panda_today'),'the day'),set=(u,x)=>must(rpc(u,'panda_reminders_save',{p_changes:x}),'save reminders'),sentTo=id=>sql(`select kind from panda_private.reminder_sent where client_id='${id}' order by kind`).map(x=>x.kind);
  const tap=(d,item,value,key=null)=>({id:uuid(),day:d,item,key,value}),log=(u,taps)=>must(rpc(u,'panda_today_save',{p_taps:taps}),'log');
  for(let i=0;i<4;i++)devices.push(await device());const [dElite,dPro,dStarter,dMeals]=devices;
  for(const [u,kinds] of [[starter,'steps,log'],[pro,'supplements,steps,log'],[elite,'supplements,steps,log,checkin'],[meals,'supplements,steps,log']]){const r=await must(rpc(u,'panda_reminders'),'reminders');need(u===starter?!r.meals.length:r.meals.length>2&&r.meals.every(m=>m.at===null&&m.usual>='07:00'&&m.usual<='21:30'&&m.names.length),`${u.name}: the meals of the plan`);need(r.kinds.join()===kinds,`${u.name}: ${r.kinds}`);need(Object.values(r.times).every(x=>x===null),'not off by default');need((await now(u)).remind===false,'offered before a day was logged');}
  pass('Off by default; Starter can choose steps and the log, Pro also supplements, Elite also the check-in; Pro and Elite see the meals of their plan with its times, Starter none; nobody is asked before the first logged day');

  // 1. The offer on Home, then Settings, on a phone.
  for(const u of [elite,pro]){const d=(await now(u)).yesterday.day;need((await log(u,[tap(d,'steps',6000)])).remind===true,'not offered after a logged day');}
  conn=await launchChrome();const [e,a,m]=await Promise.all([phone(conn,elite,dElite),phone(conn,pro,dPro,'ar'),phone(conn,meals,dMeals)]);
  await Promise.all([e,a].map(p=>p.run(`await until(()=>$('.remind-offer'),'the offer');`)));need(!e.calls.some(x=>x.endsWith('/panda_reminders')),'Home asks for the reminders');
  await e.shot('1-home-offer','[data-today-root]');await a.shot('1-home-offer-arabic','[data-today-root]');
  await a.run(`press('no');if($('.remind-offer'))throw Error('still offered');`);await wait(1500);need((await now(pro)).remind===false,'"No thanks" was not kept');need(Object.values((await must(rpc(pro,'panda_reminders'),'r')).times).every(x=>x===null),'"No thanks" switched something on');
  await e.run(`press('yes');await until(()=>$('[data-push-action="on"]')?.offsetHeight&&$('[data-reminders] p')?.offsetHeight,'Settings > Notifications, in view');`);await e.shot('2-settings-before','[data-push-panel]');
  await e.run(`$('[data-push-action="on"]').click();await until(()=>$('[data-remind-row]'),'the choices',60000);if(all('[data-remind-kind]').some(x=>x.checked))throw Error('on by itself');`);
  await e.run(`change('[data-remind-kind="steps"]',true);await saved();press('day');await saved();for(const k of ['supplements','log','checkin']){change('[data-remind-kind="'+k+'"]',true);await saved();}`);await e.shot('3-settings-paused','[data-reminders]');
  await e.run(`for(const k of ['supplements','steps','log','checkin']){change('[data-remind-time="'+k+'"]','${T}');await saved();}`);let r=await must(rpc(elite,'panda_reminders'),'r');need(Object.values(r.times).every(x=>x===T)&&r.resume_on,'the choices were not saved');
  // The meals: from Eat to Settings, a pause for Ramadan that has begun, then two meals and the steps at the same time.
  const first=await must(rpc(meals,'panda_reminders'),'r'),[A,B]=first.meals.map(x=>x.slot),later=n=>new Date(Date.parse(first.today)+n*864e5).toISOString().slice(0,10);
  await m.run(`location.hash='#/nutrition';(await until(()=>$('#main [data-remind="meals"]'),'the row on Eat')).click();await until(()=>$('[data-push-action="on"]')?.offsetHeight,'Settings > Notifications');$('[data-push-action="on"]').click();await until(()=>$('[data-remind-meal]'),'the meals',60000);if(all('[data-remind-meal]').some(x=>x.checked))throw Error('on by itself');`);await m.shot('6-meals-off','[data-reminders]');
  await m.run(`change('[data-remind-meal="${A}"]',true);await saved();if($('[data-remind-meal-time="${A}"]').value!=='${first.meals[0].usual}')throw Error('not the time of the plan');press('ramadan');await saved();`);await m.shot('7-ramadan','.remind-ramadan');r=await must(rpc(meals,'panda_reminders'),'r');need(r.ramadan?.from>first.today&&r.ramadan.until>r.ramadan.from,'the expected dates of Ramadan');
  await m.run(`press('dates');const f=await until(()=>$('[data-remind-ramadan]'),'the dates');fill(f,{from:'${first.today}',until:'${later(3)}'});f.requestSubmit();await saved();change('[data-remind-meal="${B}"]',true);await saved();for(const k of ['${A}','${B}']){change('[data-remind-meal-time="'+k+'"]','${T}');await saved();}change('[data-remind-kind="steps"]',true);await saved();change('[data-remind-time="steps"]','${T}');await saved();`);await m.shot('7-ramadan-begun','.remind-ramadan');
  r=await must(rpc(meals,'panda_reminders'),'r');need(r.meals.filter(x=>x.at===T).map(x=>x.slot).join()===[A,B].join()&&r.times.steps===T&&r.ramadan.from===first.today,'the meals were not saved');
  await wait(18000);need(!dElite.got.length&&!sentTo(elite.id).length,'sent during a pause');need(!dMeals.got.length&&!sentTo(meals.id).length,'sent in Ramadan');
  pass('The offer appears after the first logged day, "No thanks" ends it; after "Turn on notifications" the client chooses kinds and times; nothing is sent during a pause, nor during the pause for Ramadan');

  // 2. Everything due at once. In the meantime: six senders at once for Pro, and a finished day for Starter.
  await register(pro,dPro,'ar');await register(starter,dStarter);
  const st=(await now(starter)).today;await log(starter,[tap(st.day,'steps',st.plan.steps),...(st.plan.workout?[tap(st.day,'workout',true)]:[])]);await set(starter,{steps:T,log:T});
  await e.run(`press('resume');await saved();`);await e.shot('4-settings-on','[data-reminders]');
  await m.run(`press('no-ramadan');await saved();`);await m.shot('8-meals-on','[data-remind-meals]');
  await set(pro,{supplements:T,steps:T,log:T});sql('select panda_private.reminder_queue()');
  const taken=(await Promise.all([1,2,3,4,5,6].map(()=>must(admin('POST','/rest/v1/rpc/panda_push_take',{json:{p_limit:20}}),'take')))).flat();
  // Taken here, so not sent by the portal: handed back, for everyone else's sake.
  for(const x of taken)await admin('POST','/rest/v1/rpc/panda_push_done',{json:{p_id:x.id,p_version:x.version,p_sent:[],p_gone:[],p_retry:true}});
  await Promise.all([dElite.until(2,'Elite',75000),dPro.until(2,'Pro',100000),dMeals.until(1,'The meal',100000)]);const second=Date.now();
  need(sentTo(pro.id).length===2,'six senders at once counted '+sentTo(pro.id));
  const WORDS=/^(A small step from your plan is ready for you\.|Time for some fresh air\? Your day has room for it\.|Got a minute\? Your Today card is ready for you\.)$/;
  const [c,o]=[dElite.got.find(x=>x.url==='#/checkins'),dElite.got.find(x=>x.url==='#/today')];need(c&&o&&/check-in day/.test(c.body)&&WORDS.test(o.body)&&c.title==='Train With Panda','Elite got '+JSON.stringify(dElite.got));need(dPro.got.every(x=>/[\u0600-\u06ff]/.test(x.body)&&x.lang==='ar'),'Pro\'s language');
  pass('Four due at once: two real notifications arrive, one of them the check-in; with six senders at the same moment a client still gets two, in Arabic on an Arabic device');

  // 3. A message from the coach, after both reminders. Then a quiet minute: no third, no repeat, and nothing for a finished day.
  for(const u of [elite,starter]){const thread=await must(rpc(u,'panda_chat_open',{peer:coach.id}),'open the chat');await must(rpc(coach,'panda_chat_send',{thread:thread?.id||thread,message:'Have a good day.',request_id:uuid()}),'the coach\'s message');}
  await Promise.all([dElite.until(3,'the message to Elite'),dStarter.until(1,'the message to Starter')]);need(dElite.got[2].body==='You have a new message.'&&dStarter.got[0].body==='You have a new message.','the message');
  await e.run(`location.hash='#/dashboard';await until(()=>$('.today-ring'),'Home');scrollTo(0,0);location.hash='#/settings';await until(()=>$('[data-reminders]'),'settings');await PandaPush.open(${JSON.stringify(o.url)});await until(()=>{const r=$('[data-today-root]')?.getBoundingClientRect();return location.hash==='#/dashboard'&&r&&r.top>-20&&r.top<200;},'the Today card in view');`);await e.shot('5-after-a-tap');
  await e.run(`await PandaPush.open(${JSON.stringify(c.url)});await until(()=>PandaPortal.getRoute()==='checkins','the check-in');`);
  await wait(Math.max(0,45000-(Date.now()-second)));need(dElite.got.length===3&&dPro.got.length===2&&dStarter.got.length===1&&dMeals.got.length===1&&!sentTo(starter.id).length,`more arrived: ${[dElite,dPro,dStarter,dMeals].map(d=>d.got.length)}`);
  pass('A message from the coach still arrives after two reminders; no third and no repeat in the next minute; a finished day gets none; a tap opens the Today card or the check-in');

  // 4. Meals: of two and the steps at one time, one came. A tap opens Eat with that meal, and it is logged there.
  const MEAL='Time for your next meal. Your plan is ready.',at=x=>Number(/^#\/nutrition\?meal=(\d+)$/.exec(x?.url)?.[1]),near=dMeals.got[0];need(near.body===MEAL&&near.title==='Train With Panda'&&at(near)&&sentTo(meals.id).join()==='meal:'+A,'the meal: '+JSON.stringify([near,sentTo(meals.id)]));
  const tapMeal=x=>m.run(`await PandaPush.open(${JSON.stringify(x.url)});await until(()=>{const el=$('.eat-meal.is-next .today-choice'),r=el?.getBoundingClientRect();return PandaPortal.getRoute()==='nutrition'&&all('.eat-meal').findIndex(y=>y.matches('.is-next'))===${at(x)-1}&&r.top>0&&r.bottom<innerHeight&&el.contains(document.elementFromPoint(r.left+r.width/6,r.top+r.height/2));},'the meal in view, ready to log');`);
  await tapMeal(near);await m.shot('9-meal-after-a-tap');await m.run("$('.is-next [data-value=followed]').click();await until(()=>!$('.is-next .eat-next').checkVisibility(),'logged');");
  let d=(await now(meals)).today;for(const end=Date.now()+20000;Object.keys(d.meals||{}).length!==1;d=(await now(meals)).today){need(Date.now()<end,'the meal was not logged');await wait(500);}need(Object.values(d.meals)[0]==='followed'&&d.plan.meals.indexOf(Object.keys(d.meals)[0])===at(near)-1,'another meal was logged');
  pass('Two meals and another reminder due together: one real notification, "'+MEAL+'"; a tap opens Eat with that meal marked and in view, and one tap logs it');
  // What was sent is forgotten, so only the log and the limit decide: the logged meal stays quiet, the other one comes.
  const forget="delete from panda_private.reminder_sent where client_id='"+meals.id+"'";
  await set(meals,{steps:null});sql(forget);await dMeals.until(2,'The other meal',60000);need(sentTo(meals.id).join()==='meal:'+B&&dMeals.got[1].body===MEAL&&at(dMeals.got[1])&&at(dMeals.got[1])!==at(near),'a logged meal: '+JSON.stringify([dMeals.got[1],sentTo(meals.id)]));
  const three=['0701','0702','0703'].map(x=>`('${meals.id}','${first.today}','meal:${x}',now()-interval '3 hours')`).join();sql(`insert into panda_private.reminder_sent(client_id,day,kind,at) values ${three}`);sql(forget+" and kind='meal:"+B+"'");
  await wait(20000);need(dMeals.got.length===2,'a fourth meal reminder');sql(forget+" and kind='meal:0701'");await dMeals.until(3,'The third meal',60000);need(dMeals.got.length===3&&sentTo(meals.id).length===3,'more meals: '+sentTo(meals.id));
  pass('A meal that is logged gets no reminder, the other one does; after three on a day no more meal reminders come');
  await refused(rpc(starter,'panda_reminders_save',{p_changes:{meals:{[A]:'12:00'}}}),'A meal reminder for Starter');await refused(rpc(meals,'panda_reminders_save',{p_changes:{meals:{[A]:'22:15'}}}),'A meal at night');

  // 5. Who can do what.
  await refused(http('POST','/rest/v1/rpc/panda_reminders',{headers:{apikey:PUBLIC},json:{}}),'Without signing in');await refused(rpc(coach,'panda_reminders'),'The coach');await refused(rpc(starter,'panda_reminders_save',{p_changes:{checkin:'09:00'}}),'A check-in reminder for Starter');await refused(rpc(elite,'panda_reminders_save',{p_changes:{steps:'23:00'}}),'A time at night');await refused(rpc(elite,'panda_push_take',{p_limit:1}),'Taking the queue');
  pass('Only the client reads and changes their own reminders, within their package and from 07:00 to 21:30');
  await a.run(`location.hash='#/settings';(await until(()=>$('#settings-tab-3'),'settings')).click();await until(()=>$('[data-remind-row]')?.offsetHeight,'the choices',60000);`);await a.shot('4-settings-arabic','[data-reminders]');await a.shot('8-meals-arabic','[data-remind-meals]');await a.shot('7-ramadan-arabic','.remind-ramadan');
  await a.run(`await PandaPush.open('#/nutrition?meal=2');await until(()=>$('.eat-meal.is-next')?.getBoundingClientRect().top>0,'the meal');`);await a.shot('9-meal-arabic');
  for(const [n,p] of [['elite',e],['pro',a],['meals',m]])need(!p.errors.length,`script error on phone ${n}: ${p.errors[0]}`);
  await must(rpc(coach,'panda_delete_client',{p_user:elite.id,p_name:elite.name}),'delete the Elite client');
  need(sql(`select (select count(*) from panda_private.reminder_settings where client_id='${elite.id}')+(select count(*) from panda_private.reminder_sent where client_id='${elite.id}') n`)[0].n*1===0&&sentTo(pro.id).length===2,'reminders left, or another client\'s removed');pass('"Delete client and all data" removes the client\'s reminders, and no one else\'s');
 }catch(err){failed++;console.log('FAIL '+(err&&err.message||err));}
 finally{for(const d of devices)d.close();if(conn)await conn.close();try{await cleanup();}catch(err){failed++;console.log('FAIL Clean-up: '+(err&&err.message||err));}}
 console.log(`\n${passed} passed, ${failed} failed.`);process.exitCode=failed?1:0;
}
main();
