// Live test of the coach's overview and the client pages (migration 045) on the DEV project: npm run test:live:overview:dev
// (scripts/target.mjs, which refuses production). Needs the deployed dev portal, scheduled notifications (npm run
// push:schedule:dev), the dev secret key in .env.local and Google Chrome.
//
// It creates a temporary coach and five clients with made-up days, looks at the overview, one client's page and a client's
// profile in a real browser, reads two real notifications at Mozilla's public push service (the coach's, and the friendly
// hello), checks what a client may read, and removes everything again, also after a failure. In an environment that began
// logging days a short time ago every client would still be "New"; so the first day that counts is moved back for the run and
// put back afterwards. The hello goes out from 10:00 to 10:30 the client's time: a run that starts later in an hour than its
// 25th minute leaves that one notification out and says so.
// PANDA_LIVE_SHOTS=<folder>: also saves screenshots there. It prints PASS/FAIL lines only: never a key, password or token.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {createRequire} from 'node:module';
import {spawnSync} from 'node:child_process';
import {launchChrome,openPage} from '../scripts/demo/cdp.mjs';
const {helpers:{filled}}=createRequire(import.meta.url)('./client-intake.cjs');

const env=process.env;
const REF=env.PANDA_LIVE_REF||'',URL_=String(env.PANDA_LIVE_URL||'').replace(/\/$/,''),PUBLIC=env.PANDA_LIVE_PUBLIC_KEY||'',SECRET=env.PANDA_LIVE_SECRET_KEY||'',PORTAL=String(env.PANDA_LIVE_PORTAL||'').replace(/\/$/,''),CLI=env.PANDA_LIVE_SUPABASE_CLI||'',SHOTS=env.PANDA_LIVE_SHOTS||'';
if(!REF||!URL_||!PUBLIC||!SECRET||!PORTAL||!CLI){console.error('Run this through npm run test:live:overview:dev.');process.exit(1);}
if(new URL(URL_).host!==REF+'.supabase.co'){console.error('The Supabase URL does not belong to '+REF+'. Nothing was done.');process.exit(1);}
const RUN=crypto.randomBytes(3).toString('hex'),KEYS=['coach','quiet','slips','behind','track','fresh'],LEFTOVER=/^live-[0-9a-f]{6}-(coach|quiet|slips|behind|track|fresh)$/;
const uuid=()=>crypto.randomUUID(),password=()=>crypto.randomBytes(18).toString('base64url'),day=(n=0)=>new Date(Date.now()+n*864e5).toISOString().slice(0,10);
// A time zone where it is between 10:00 and 10:59 now.
const OFFSET=((10-new Date().getUTCHours()+36)%24)-12,ZONE='Etc/GMT'+(OFFSET>0?'-':'+')+Math.abs(OFFSET);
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
async function createClient(key,name,package_id,extra={}){
 const first=password(),pw=password(),username=`live-${RUN}-${key}`;
 const profile={name,email:'',location:'',goal:'Strength',occupation:'',activity_level:'',preferences:'',allergies:'',limitations:'',sex:'Not specified',age:30,height:170,weight:70,goal_weight:70,package_id,program_id:'plan_strength',nutrition_id:'nutrition_balanced',status:'onboarding',start_date:day(-20),end_date:day(90),checkin_day:'Sunday',training_days:3,steps_target:8000,sleep_target:8,cardio_minutes:0,cardio_days:0,favorites:[],read_articles:[],onboarding:{profile:false,guidelines:false,plans:false}};
 const made=await must(as(users.coach,'POST','/functions/v1/panda-accounts',{json:{action:'create_client',profile,username,password:first}}),'create client '+key);
 users[key]={id:made.user_id,username,pw,name};const token=await signIn(username,first);
 const changed=await must(as({token},'POST','/functions/v1/panda-accounts',{json:{action:'change_password',current_password:first,password:pw}}),'set a password');
 users[key].token=changed.session?.access_token||await signIn(username,pw);
 if(key==='quiet')await must(rpc(users.quiet,'panda_save',{changes:[{kind:'client_intake',id:made.user_id,data:filled(made.user_id,'submitted'),revision:0}],label:'Live test'}),'send the intake');
 const [row]=await must(admin('GET',`/rest/v1/panda_records?kind=eq.clients&id=eq.${made.user_id}&select=revision,data`),'read the profile');
 await must(rpc(users.coach,'panda_save',{changes:[{kind:'clients',id:made.user_id,data:{...row.data,status:'active',timezone:ZONE,...extra,onboarding:{profile:true,guidelines:true,plans:true}},revision:row.revision}],label:'Live test'}),'complete the set-up');
}
// Finished days on the client's own calendar, yesterday first. A number is a logged day, null a day without a log.
const DAYS={quiet:[null,null,null,null,72,88,95,90,85,60,75,92,100,88],slips:[null,null,90,85,95,70,80,88,92,75],behind:[30,42,18,35,25,40,33,45,20,38],track:[95,88,100,92,85,97,90,88,94,100,82,91],fresh:[70]};
function makeDays(){
 const values=Object.entries(DAYS).flatMap(([k,list])=>list.map((s,i)=>s===null?null:`('${users[k].id}'::uuid,${i+1},${s})`).filter(Boolean)).join(',');
 const old=Object.keys(DAYS).filter(k=>k!=='fresh').map(k=>`'${users[k].id}'`).join(',');
 // One statement: the command line tool reads only the first result.
 sql(`with a as (update public.panda_accounts set created_at=now()-interval '20 days' where user_id in (${old}) returning 1),b as (update public.panda_accounts set created_at=now()-interval '2 days' where user_id='${users.fresh.id}' returning 1),h as (update panda_private.plan_assignments set from_at=null where client_id in (${old},'${users.fresh.id}') returning 1),d as (insert into public.panda_days(client_id,day,workout,plan,score) select v.id,(now() at time zone '${ZONE}')::date-v.back,true,'{"steps":8000}',v.score from (values ${values}) v(id,back,score) returning 1) select (select count(*) from a)+(select count(*) from b)+(select count(*) from d) n`);
}
async function sweep(){let n=0;for(const r of await must(admin('GET','/rest/v1/panda_accounts?username=like.live-*&select=user_id,username'),'look for leftovers'))if(LEFTOVER.test(r.username)){await admin('DELETE','/auth/v1/admin/users/'+r.user_id);n++;}return n;}
let countsFrom=null;
async function cleanup(){
 if(countsFrom)sql(`update panda_private.overview_settings set counts_from='${countsFrom}' where id=1 returning counts_from`);
 const ids=Object.values(users).map(u=>u.id).filter(Boolean);
 for(const id of ids){const r=await admin('DELETE','/auth/v1/admin/users/'+id);if(!r.ok&&r.status!==404)console.log('  could not delete a live account: HTTP '+r.status);}
 let left=(await must(admin('GET',`/rest/v1/panda_accounts?username=like.live-${RUN}-*&select=user_id`),'check accounts')).length;
 if(ids.length){const list=ids.map(x=>`'${x}'`).join(',');left+=sql(`select (select count(*) from auth.users where id in (${list}))+(select count(*) from public.panda_records where owner_id in (${list}))+(select count(*) from public.panda_days where client_id in (${list}))+(select count(*) from panda_private.quiet_notices where client_id in (${list}))+(select count(*) from panda_private.plan_assignments where client_id in (${list}))+(select count(*) from panda_private.reminder_settings where client_id in (${list}))+(select count(*) from panda_private.reminder_sent where client_id in (${list}))+(select count(*) from panda_private.push_subscriptions where user_id in (${list}))+(select count(*) from panda_private.push_queue where user_id in (${list})) n`)[0].n*1;}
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

// --- A browser, signed in ------------------------------------------------------------------------------------------------
async function open(conn,user,{phone=false,language='en',ready}){
 const page=await openPage(conn,{width:phone?390:1290,height:phone?844:900,scale:phone?2:1,mobile:phone,timezone:'Asia/Dubai'}),errors=[],calls=[];
 await page.send('Network.enable');page.on('Network.requestWillBeSent',p=>{const u=new URL(p.request.url);if(u.host===REF+'.supabase.co'&&p.request.method!=='OPTIONS')calls.push(u.pathname+u.search);});
 page.on('Runtime.exceptionThrown',p=>errors.push(String(p.exceptionDetails.exception?.description||p.exceptionDetails.text).split('\n')[0]));
 await page.send('Page.addScriptToEvaluateOnNewDocument',{source:`try{localStorage.setItem('panda.presentation.v1',JSON.stringify({language:${JSON.stringify(language)},imagery:'male',confirmed:true}));}catch{}`});
 const run=body=>page.eval(`(async()=>{const $=s=>document.querySelector(s),all=s=>[...document.querySelectorAll(s)],text=s=>($(s)?.innerText||'').replace(/\\s+/g,' '),wait=ms=>new Promise(r=>setTimeout(r,ms));const until=async(f,label,t=30000)=>{const end=Date.now()+t;for(;;){const v=f();if(v)return v;if(Date.now()>end)throw Error('timed out waiting for '+label+' at '+location.hash+': '+text('#main').slice(0,200));await wait(30);}};
  const fill=(f,o)=>{for(const [k,v] of Object.entries(o)){const el=f.elements.namedItem(k);el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}));}},need=(ok,m)=>{if(!ok)throw Error(m);};${body}})()`);
 const shot=async(name,target='')=>{if(!SHOTS)return;await run(`${target?`if(!$(${JSON.stringify(target)})?.offsetHeight)throw Error('not in view: ${name}');`:''}document.getElementById('toast')?.classList.remove('show');${target?`$(${JSON.stringify(target)}).scrollIntoView({block:'start'});scrollBy(0,-90);`:'scrollTo(0,0);'}await document.fonts.ready;await wait(700);`);const {data}=await page.send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(SHOTS,name+'.png'),Buffer.from(data,'base64'));};
 await page.send('Page.navigate',{url:PORTAL+'/'});
 await run(`const f=await until(()=>$('[data-auth-form="login"]'),'the sign-in form',120000);fill(f,{username:${JSON.stringify(user.username)},password:${JSON.stringify(user.pw)}});f.requestSubmit();await until(()=>window.PandaCloud?.ready&&$(${JSON.stringify(ready)}),'the first page',120000);`);
 return {...page,run,shot,calls,errors};
}

async function main(){
 console.log(`Live overview test on dev (${REF}) and ${PORTAL} · run ${RUN}\n`);if(SHOTS)fs.mkdirSync(SHOTS,{recursive:true});
 let conn=null;const devices=[];
 try{
  const left=await sweep();if(left)console.log(`Removed ${left} leftover live account(s) of an earlier run.`);
  need(sql("select to_regclass('panda_private.overview_settings') is not null and exists(select 1 from cron.job where jobname='panda-push-send') o")[0].o,'migration 045 is not on dev (npm run db:push:dev), or notifications are not scheduled (npm run push:schedule:dev)');
  await createCoach();const made=await Promise.allSettled([['quiet','Nora Live','coaching',{phone:'+971500000000',access_expires_on:day(12)}],['slips','Omar Live','coaching'],['behind','Sara Live','essential'],['track','Lina Live','nutrition_only'],['fresh','Adam Live','coaching']].map(x=>createClient(...x))),wrong=made.find(x=>x.reason);if(wrong)throw wrong.reason;
  const {coach,quiet,slips,behind,track,fresh}=users,mine=Object.values(users).map(u=>u.id),overview=async()=>{const t=Date.now(),r=await must(rpc(coach,'panda_overview'),'the overview');return {ms:Date.now()-t,all:r.clients.length,by:Object.fromEntries(r.clients.filter(c=>mine.includes(c.id)).map(c=>[c.id,c]))};};
  makeDays();countsFrom=sql('select counts_from::text d from panda_private.overview_settings')[0].d;sql("update panda_private.overview_settings set counts_from=current_date-60 where id=1 returning counts_from");
  const o=await overview();for(const [u,why,colour,risk] of [[quiet,'not_logging','red',true],[behind,'behind','red',false],[slips,'slipping','yellow',false],[track,'on_track','green',false],[fresh,'first_week','new',false]]){const l=o.by[u.id];need(l&&l.why===why&&l.colour===colour&&l.risk===risk,`${u.name}: ${JSON.stringify(l)}`);}
  need(o.by[slips.id].quiet===2&&o.by[quiet.id].quiet===4&&o.by[behind.id].average===31,'the numbers');need(o.ms<5000,'the overview took '+o.ms+' ms');
  pass(`The database gives every client the right group: not logging, behind, slipping, on track, new (${o.all} clients in ${o.ms} ms)`);

  // 1. Two real notifications: the coach's, without a name, and the friendly hello after two quiet days.
  const hello=new Date().getUTCMinutes()<=25;if(!hello)console.log('  SKIPPED: the friendly hello, too late in this hour. Run the test again in the first 25 minutes of an hour.');
  for(let i=0;i<2;i++)devices.push(await device());const [dCoach,dSlips]=devices;await register(coach,dCoach);await register(slips,dSlips);
  // Only this coach is told: the hourly check itself, which tells every coach, is tested in tests/overview.cjs.
  sql(`with n as (insert into panda_private.quiet_notices(client_id,on_day) values('${quiet.id}',current_date) on conflict (client_id) do update set on_day=excluded.on_day returning 1) select panda_private.push_add('${coach.id}','quiet') from n`);
  if(hello)await must(rpc(slips,'panda_reminders_save',{p_changes:{log:'20:00'}}),'choose a reminder');
  await Promise.all([dCoach.until(1,'the coach',75000),hello&&dSlips.until(1,'the hello',75000)]);const [a]=dCoach.got,[b]=dSlips.got;
  need(a.body==='Someone could use a friendly hello today.'&&a.url==='#/coach'&&!/Nora|Live/.test(JSON.stringify(a)),'the coach got '+JSON.stringify(a));if(hello)need(b.body==='Hello from Panda. Your Today card is here whenever you are ready.'&&b.url==='#/today','the client got '+JSON.stringify(b));
  if(hello)need(sql(`select string_agg(kind,',') k from panda_private.reminder_sent where client_id='${slips.id}'`)[0].k==='nudge','it does not count in the 2 a day');
  pass(!hello?'A real notification arrives for the coach: no name, and it opens the Overview':'Two real notifications arrive: the coach\'s, with no name, opens the Overview; the friendly hello after two quiet days opens the Today card and counts in the 2 a day');

  // 2. The coach, on a computer: the list, then one client's page.
  const thread=await must(rpc(quiet,'panda_chat_open',{peer:coach.id}),'open the chat');await must(rpc(quiet,'panda_chat_send',{thread:thread?.id||thread,message:'Hi coach, back next week.',request_id:uuid()}),'a message');
  await must(rpc(coach,'panda_save',{changes:[{kind:'measurements',id:'live_m_'+RUN,data:{id:'live_m_'+RUN,client_id:quiet.id,date:day(-10),values:{weight:71.5,waist:80}},revision:0},{kind:'invoices',id:'live_i_'+RUN,data:{id:'live_i_'+RUN,number:'LIVE-1',client_id:quiet.id,date:day(-20),currency:'AED',lines:[{name:'Coaching',quantity:1,price:500}],discount:0,tax:0,notes:''},revision:0}],label:'Live test'}),'a measurement and an invoice');
  conn=await launchChrome();const [c,m]=await Promise.all([open(conn,coach,{ready:'[data-client-row]'}),open(conn,coach,{phone:true,language:'ar',ready:'[data-client-row]'})]);
  need(!c.calls.some(x=>/panda_records/.test(x)&&!/kind=neq\.activity/.test(x)),'the coach\'s browser loads the daily activity');
  const rows=`all('#main [data-client-row]').map(x=>x.dataset.clientRow)`;
  await c.run(`await until(()=>$('[data-client-row="${quiet.id}"]'),'the quiet client');const mine=${JSON.stringify([quiet,behind,slips,track,fresh].map(u=>u.id))},want=mine.slice(0,3),seen=${rows}.filter(x=>mine.includes(x));need(seen.join()===want.join(),'who needs the coach, worst first: '+seen);const w=$('[data-client-row="'+want[0]+'"] .client-why').innerText;need(w==='No log for 4 days',w);need(/31%/.test($('[data-client-row="'+want[1]+'"] .client-why').innerText),'the average');`);
  await c.shot('1-overview','[data-overview]');await m.shot('1-overview-phone-arabic','[data-overview]');
  await c.run(`location.hash='#/clients';const s=await until(()=>$('[data-overview-search]'),'the client list');$('[data-overview-filter="on_track"]').click();let x=${rows};need(x.includes('${track.id}')&&!x.includes('${quiet.id}'),'the filter');$('[data-overview-filter=""]').click();s.value='live';s.dispatchEvent(new Event('input',{bubbles:true}));x=${rows};need(${JSON.stringify([quiet,behind,slips,track,fresh].map(u=>u.id))}.every(id=>x.includes(id)),'the search');need(!$('#main .client-rows select'),'a menu in the list');$('.notification-btn').click();const i=await until(()=>all('.attention-item').find(x=>x.innerText.includes('Nora Live')&&/Not logging/i.test(x.innerText)),'the attention list');need(i.querySelector('a[href="#/messages?peer=${quiet.id}"]')&&i.querySelector('[data-whatsapp]'),'the two buttons');`);
  await c.shot('2-attention');await c.run(`$('#modal [data-action="close"]').click();`);
  pass('The Overview has only the clients who need the coach, red first, each with one reason; everyone is in the client list, with search and filter; the attention list has the quiet client with a message button and a normal WhatsApp link');

  const before=c.calls.length;await c.run(`location.hash='#/client?id=${quiet.id}';await until(()=>all('[data-client-part]').length===6,'the six parts');need(all('[data-part-body]').every(x=>!x.innerHTML),'something is drawn before it is opened');`);await wait(500);need(!c.calls.slice(before).some(x=>/client_scores|client_plans|recovery_email|health_log$/.test(x)),'something is asked for before it is opened');
  await c.shot('3-client-page');await m.run(`location.hash='#/client?id=${quiet.id}';await until(()=>all('[data-client-part]').length,'the page');for(const k of ['progress','access']){$('[data-client-part="'+k+'"]').open=true;}await until(()=>$('.score-chart'),'the scores');`);
  const part=(k,rx)=>`{const d=$('[data-client-section="${k}"]');if(!d)throw Error('no section ${k}');await until(()=>${rx}.test(text('[data-client-section="${k}"]')),'section ${k}');}`;
  await c.run("for(const d of all('[data-client-part]'))d.open=true;await until(()=>$('[data-client-section=\"contact\"]')&&$('[data-client-section=\"notes\"]'),'the parts');need($('.client-actions [data-whatsapp]').href==='https://wa.me/971500000000','WhatsApp');"+[['contact','/971500000000/'],['access','/Includes/i'],['scores','/Average, 7 days/i'],['intake','/Submitted on/i'],['health','/No current problems/i'],['plans','/Now/i'],['checkins','/No check-ins yet/i'],['measurements','/71\\.5/'],['photos','/No progress photos/i'],['messages','/back next week/'],['invoices','/LIVE-1/'],['notes','/Private/i']].map(x=>part(...x)).join(''));
  await c.shot('4-scores','[data-client-section="scores"]');await c.shot('5-plans','[data-client-part="plans"]');await m.shot('3-client-page-phone-arabic');await m.shot('4-scores-phone-arabic','[data-client-section="scores"]');
  const NOTE='ZQ-LIVE-PRIVATE '+RUN;await c.run(`const f=$('[data-form="client-notes"]'),b=f.querySelector('textarea');b.value='${NOTE}';b.dispatchEvent(new Event('input',{bubbles:true}));f.requestSubmit();await until(()=>/Private notes saved/.test(text('#toast')),'the note saved');`);
  need(sql(`select count(*) n from public.panda_records where kind='client_private' and id='${quiet.id}' and data::text like '%${NOTE}%'`)[0].n*1===1,'the note is not in the private record');
  pass('One page per client: six parts, nothing asked for or drawn before it is opened, and every part shows its data; a private note is saved to the private record');

  // 3. The client, on a phone: their own profile, and nothing of the coach's side.
  const [p,q]=await Promise.all([open(conn,quiet,{phone:true,ready:'.today-ring'}),open(conn,quiet,{phone:true,language:'ar',ready:'.today-ring'})]);
  for(const x of [p,q])await x.run(`location.hash='#/profile';await until(()=>$('[data-profile-package]')&&$('[data-profile-intake]'),'the profile');`);
  await p.run(`const x=text('[data-profile-package]');need(/Access ends on/i.test(x)&&/Days left/i.test(x)&&/Includes/i.test(x)&&/Weekly check-in/i.test(x),x);need(/Submitted on/i.test(text('#main')),'the intake date');need(!JSON.stringify(PandaServices.get()).includes('ZQ-LIVE')&&!document.body.innerText.includes('ZQ-LIVE'),'the note is in the client\\'s browser');location.hash='#/client?id=${quiet.id}';await until(()=>location.hash==='#/dashboard','sent Home');location.hash='#/profile';await until(()=>$('[data-profile-package]'),'the profile again');`);
  await p.shot('6-my-profile-phone','[data-profile-package]');await q.shot('6-my-profile-phone-arabic','[data-profile-package]');
  need(!p.calls.some(x=>/overview|client_scores|client_plans|recovery_email/.test(x)),'the client\'s browser asks for the coach\'s data');
  const got=await must(as(quiet,'GET','/rest/v1/panda_records?select=*&limit=2000'),'read as the client');need(got.length&&!JSON.stringify(got).includes('ZQ-LIVE')&&!got.some(r=>/_private$/.test(r.kind)),'the client can read the private note');
  for(const u of [quiet,behind]){await refused(rpc(u,'panda_overview'),'The overview for a client');for(const f of ['panda_client_scores','panda_client_plans'])await refused(rpc(u,f,{p_client:quiet.id}),f+' for a client');}
  await refused(http('POST','/rest/v1/rpc/panda_overview',{headers:{apikey:PUBLIC},json:{}}),'Without signing in');
  pass('The client sees their package, what it includes, the end date, the days left and their dated intake; the private note, the scores\' functions and the coach\'s page never reach them');

  // 4. Logging again takes a client off the list at once; deleting removes everything.
  const today=(await must(rpc(quiet,'panda_today'),'the day')).today;await must(rpc(quiet,'panda_today_save',{p_taps:[{id:uuid(),day:today.day,item:'steps',key:null,value:4000}]}),'log');const l=(await overview()).by[quiet.id];need(l.risk===false&&l.quiet===0,'still at risk after logging: '+JSON.stringify(l));
  for(const [n,x] of [['the coach\'s computer',c],['the coach\'s phone',m],['the client\'s phone',p],['the client\'s phone, Arabic',q]])need(!x.errors.length,`script error on ${n}: ${x.errors[0]}`);
  await must(rpc(coach,'panda_delete_client',{p_user:quiet.id,p_name:quiet.name}),'delete a client');need(sql(`select (select count(*) from panda_private.quiet_notices where client_id='${quiet.id}')+(select count(*) from panda_private.plan_assignments where client_id='${quiet.id}') n`)[0].n*1===0,'rows left');
  pass('Logging today takes the client off the list at once; "Delete client and all data" removes the plan history and the notice');
 }catch(err){failed++;console.log('FAIL '+(err&&err.message||err));}
 finally{for(const d of devices)d.close();if(conn)await conn.close();try{await cleanup();}catch(err){failed++;console.log('FAIL Clean-up: '+(err&&err.message||err));}}
 console.log(`\n${passed} passed, ${failed} failed.`);process.exitCode=failed?1:0;
}
main();
