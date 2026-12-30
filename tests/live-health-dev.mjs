// Live test of the health log (migrations 040 and 041) on the DEV project: npm run test:live:health:dev (scripts/target.mjs,
// which refuses production). Needs the deployed dev portal and the dev secret key in .env.local.
//
// It creates a temporary coach and two temporary clients (live-<run>-coach|a|b), checks with their own sign-ins what
// each can read and write, walks through the pages on a phone-sized screen, deletes client A through the portal's own
// function, and removes everything again, also after a failure. While it runs, a coach device on dev that has
// notifications on may get one "A client update needs your attention."
// Near the end it switches the health log off on dev for about a minute, checks that it is hidden and refused, and puts
// the switch back as it was, also after a failure.
// PANDA_LIVE_SHOTS=<folder>: also saves screenshots there. It prints PASS/FAIL lines only: never a key, password or token.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {launchChrome,openPage} from '../scripts/demo/cdp.mjs';

const env=process.env;
const REF=env.PANDA_LIVE_REF||'',URL_=String(env.PANDA_LIVE_URL||'').replace(/\/$/,''),PUBLIC=env.PANDA_LIVE_PUBLIC_KEY||'',SECRET=env.PANDA_LIVE_SECRET_KEY||'',PORTAL=String(env.PANDA_LIVE_PORTAL||'').replace(/\/$/,''),CLI=env.PANDA_LIVE_SUPABASE_CLI||'',SHOTS=env.PANDA_LIVE_SHOTS||'';
if(!REF||!URL_||!PUBLIC||!SECRET||!PORTAL||!CLI){console.error('Run this through npm run test:live:health:dev.');process.exit(1);}
if(new URL(URL_).host!==REF+'.supabase.co'){console.error('The Supabase URL does not belong to '+REF+'. Nothing was done.');process.exit(1);}
const RUN=crypto.randomBytes(3).toString('hex'),NAMES={coach:`live-${RUN}-coach`,a:`live-${RUN}-a`,b:`live-${RUN}-b`},LEFTOVER=/^live-[0-9a-f]{6}-(coach|a|b)$/;
const TABLES=['panda_health_issues','panda_health_history','panda_health_notes'];
const day=(n=0)=>new Date(Date.now()+n*864e5).toISOString().slice(0,10),uuid=()=>crypto.randomUUID(),password=()=>crypto.randomBytes(18).toString('base64url'),wait=ms=>new Promise(r=>setTimeout(r,ms));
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
const refused=async(promise,what,statuses=[400,401,403])=>{const r=await promise;need(!r.ok&&statuses.includes(r.status),`${what} was not refused: HTTP ${r.status}`);};
async function signIn(username,pw){const r=await http('POST','/auth/v1/token?grant_type=password',{headers:{apikey:PUBLIC},json:{email:username+'@accounts.panda.invalid',password:pw}});need(r.ok,`${username} could not sign in (HTTP ${r.status})`);return r.data.access_token;}
function sql(query){
 const r=spawnSync(process.execPath,[CLI,'db','query','--linked','--project-ref',REF,query],{encoding:'utf8',timeout:120000}),out=String(r.stdout||''),at=out.indexOf('{');
 if(r.status!==0||at<0)throw new Failed('SQL on dev failed: '+String(r.stderr||out).split('\n').filter(l=>l.trim()&&!/new version|recommend/i.test(l)).slice(-2).join(' ').slice(0,300));
 return JSON.parse(out.slice(at)).rows||[];
}

// --- Temporary accounts, made the way the portal makes them ------------------------------------------------------------
async function createCoach(){
 const pw=password(),made=await must(admin('POST','/auth/v1/admin/users',{json:{email:NAMES.coach+'@accounts.panda.invalid',password:pw,email_confirm:true}}),'create the temporary coach'),id=made.id||made.user?.id;
 users.coach={id,username:NAMES.coach,pw};
 await must(admin('POST','/rest/v1/panda_accounts',{headers:{Prefer:'return=minimal'},json:{user_id:id,username:NAMES.coach,role:'coach',active:true,must_change_password:false}}),'register the temporary coach');
 users.coach.token=await signIn(NAMES.coach,pw);
}
async function createClient(key,name,package_id){
 const first=password(),pw=password(),username=NAMES[key];
 const profile={name,email:'',location:'',goal:'Strength',occupation:'',activity_level:'',preferences:'',allergies:'',limitations:'',sex:'Not specified',age:30,height:170,weight:70,goal_weight:70,package_id,program_id:'plan_strength',nutrition_id:'nutrition_balanced',status:'active',start_date:day(),end_date:day(90),checkin_day:'Sunday',training_days:3,steps_target:8000,sleep_target:8,cardio_minutes:0,cardio_days:0,favorites:[],read_articles:[],onboarding:{profile:false,guidelines:false,plans:false}};
 const made=await must(as(users.coach,'POST','/functions/v1/panda-accounts',{json:{action:'create_client',profile,username,password:first}}),'create client '+key);
 users[key]={id:made.user_id,username,pw,name};const token=await signIn(username,first);
 const changed=await must(as({token},'POST','/functions/v1/panda-accounts',{json:{action:'change_password',current_password:first,password:pw}}),'set a password');
 users[key].token=changed.session?.access_token||await signIn(username,pw);
 const row=(await must(admin('GET',`/rest/v1/panda_records?kind=eq.clients&id=eq.${made.user_id}&select=revision,data`),'read the profile'))[0];
 await must(rpc(users.coach,'panda_save',{changes:[{kind:'clients',id:made.user_id,data:{...row.data,status:'active',onboarding:{profile:true,guidelines:true,plans:true}},revision:row.revision}],label:'Live test'}),'complete the set-up');
}
async function sweep(){let n=0;for(const r of await must(admin('GET','/rest/v1/panda_accounts?username=like.live-*&select=user_id,username'),'look for leftovers'))if(LEFTOVER.test(r.username)){await admin('DELETE','/auth/v1/admin/users/'+r.user_id);n++;}return n;}
async function cleanup(){
 const ids=Object.values(users).map(u=>u.id).filter(Boolean);
 for(const id of ids){const r=await admin('DELETE','/auth/v1/admin/users/'+id);if(!r.ok&&r.status!==404)console.log('  could not delete a live account: HTTP '+r.status);}
 let left=(await must(admin('GET',`/rest/v1/panda_accounts?username=like.live-${RUN}-*&select=user_id`),'check accounts')).length;
 if(ids.length)for(const t of [...TABLES,'panda_records'])left+=(await must(admin('GET',`/rest/v1/${t}?${t==='panda_records'?'owner_id':'client_id'}=in.(${ids.join(',')})&select=*`),'check '+t)).length;
 for(const id of ids)if((await admin('GET','/auth/v1/admin/users/'+id)).ok)left++;
 if(left){failed++;console.log(`FAIL Clean-up left ${left} row(s) or sign-in(s)`);}else pass(`Clean-up: ${ids.length} temporary account(s) removed; no sign-in, record or health entry of this run is left`);
}

// --- A phone -----------------------------------------------------------------------------------------------------------
async function phone(conn,user,language='en'){
 const page=await openPage(conn,{width:390,height:844,scale:2,mobile:true,timezone:'Asia/Dubai'}),calls=[],errors=[];
 await page.send('Network.enable');page.on('Network.requestWillBeSent',p=>{const u=new URL(p.request.url);if(u.host===REF+'.supabase.co'&&p.request.method!=='OPTIONS')calls.push(u.pathname);});
 page.on('Runtime.exceptionThrown',p=>errors.push(String(p.exceptionDetails.exception?.description||p.exceptionDetails.text).split('\n')[0]));
 await page.send('Page.addScriptToEvaluateOnNewDocument',{source:`try{localStorage.setItem('panda.presentation.v1',JSON.stringify({language:${JSON.stringify(language)},imagery:'male',confirmed:true}))}catch{}`});
 // Runs an async function body in the page; until(test,label) waits for a condition.
 const run=body=>page.eval(`(async()=>{const $=s=>document.querySelector(s),all=s=>[...document.querySelectorAll(s)],text=s=>($(s)?.innerText||'').replace(/\\s+/g,' ');const until=async(f,label,t=30000)=>{const end=Date.now()+t;for(;;){const v=f();if(v)return v;if(Date.now()>end)throw Error('timed out waiting for '+label+' at '+location.hash+': '+(text('#modal .form-error')||text('#toast')).slice(0,160)+' · dialog '+($('#modal')?.open?'open: '+text('#modal').slice(0,80):'closed')+' · '+text('.health-section').slice(0,160));await new Promise(r=>setTimeout(r,100));}};const fill=(f,o)=>{for(const [k,v] of Object.entries(o)){const first=f.querySelector('[name="'+k+'"]'),el=first?.type==='radio'?f.querySelector('[name="'+k+'"][value="'+v+'"]'):first;if(!el)throw Error('no field '+k);if(el.type==='checkbox')el.checked=v;else if(el.type==='radio')el.checked=true;else el.value=v;for(const t of ['input','change'])el.dispatchEvent(new Event(t,{bubbles:true}));}window.PandaSelects?.enhance(f);};${body}})()`);
 const shot=async(name,target='')=>{if(!SHOTS)return;await run(`document.getElementById('toast')?.classList.remove('show');${target?`$(${JSON.stringify(target)})?.scrollIntoView({block:'start'});`:''}await document.fonts.ready;await new Promise(r=>setTimeout(r,900));`);const {data}=await page.send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(SHOTS,name+'.png'),Buffer.from(data,'base64'));};
 await page.send('Page.navigate',{url:PORTAL+'/'});
 await run(`const f=await until(()=>$('[data-auth-form="login"]'),'the sign-in form',120000);fill(f,{username:${JSON.stringify(user.username)},password:${JSON.stringify(user.pw)}});f.requestSubmit();await until(()=>window.PandaCloud?.ready&&$('#main h1'),'the portal after sign-in',120000);await new Promise(r=>setTimeout(r,1500));`);
 return {...page,run,shot,calls,errors,health:()=>calls.filter(c=>c.includes('panda_health')).length};
}

async function main(){
 console.log(`Live health log test on dev (${REF}) and ${PORTAL} · run ${RUN}\n`);if(SHOTS)fs.mkdirSync(SHOTS,{recursive:true});
 let conn=null,wasOn=null;
 try{
  const left=await sweep();if(left)console.log(`Removed ${left} leftover live account(s) of an earlier run.`);
  wasOn=sql('select panda_private.health_on() o')[0].o;need(wasOn,'the health log is off on dev; run npm run health:on:dev first');
  await createCoach();await createClient('a','Sara Live','essential');await createClient('b','Omar Live','coaching');const {a:A,b:B,coach}=users;
  const words=sql('select panda_private.health_consent_current() w')[0].w,consent={language:'en',version:words.version,wording:words.en};
  const entry=o=>({type:'pain',area:'shoulder',side:'right',started_on:day(-10),effect:'harder',note:'',...o}),report=(u,client,e,c=consent,id=uuid())=>rpc(u,'panda_health_report',{p_id:id,p_client:client,p_entry:e,p_consent:c});

  // The coach adds only for a client whose consent is recorded.
  const early=await report(coach,A.id,entry({area:'neck'}),null);need(!early.ok&&/has not given consent/.test(early.data?.message||''),'the coach added an entry without consent: HTTP '+early.status);
  need((await must(rpc(coach,'panda_health_log',{p_client:A.id}),'the log')).may_add===false,'the coach is told that adding is possible');
  // 1. Who can read and write what, with their own sign-ins, against the hosted database.
  await refused(report(A,A.id,entry(),null),'A report without consent');
  const b1=await must(report(B,B.id,entry({area:'shoulder',effect:'some',note:'Sore after bench press'})),'client B reports'),a1=await must(report(A,A.id,entry({area:'hip',note:'Tight after running'})),'client A reports');
  await must(rpc(coach,'panda_health_note',{p_issue:a1.id,p_version:0,p_note:'Ask how physiotherapy is going'}),'the coach writes a private note');
  for(const t of TABLES.slice(0,2)){
   const rows=await must(as(A,'GET',`/rest/v1/${t}?select=*`),t);need(rows.length&&rows.every(r=>r.client_id===A.id),'client A reads rows of someone else in '+t);
   need((await must(as(A,'GET',`/rest/v1/${t}?client_id=eq.${B.id}&select=*`),t)).length===0,'client A reads client B in '+t);
  }
  for(const u of [A,B])need((await must(as(u,'GET','/rest/v1/panda_health_notes?select=*'),'notes')).length===0,'a client reads the coach\'s notes');
  need((await must(as(coach,'GET','/rest/v1/panda_health_notes?note=eq.Ask%20how%20physiotherapy%20is%20going&select=note'),'notes')).length===1,'the coach cannot read the note');
  await refused(rpc(A,'panda_health_log',{p_client:B.id}),'Client A opening client B\'s log');await refused(rpc(A,'panda_health_board'),'A client opening the coach\'s overview');
  const everything=JSON.stringify([await must(rpc(A,'panda_health_log',{p_client:A.id}),'own log'),...await Promise.all([...TABLES,'panda_accounts','panda_events','panda_records'].map(t=>must(as(A,'GET',`/rest/v1/${t}?select=*&limit=1000`),t)))]);
  for(const x of ['Sore after bench press','Ask how physiotherapy is going','seen_version',B.id])need(!everything.includes(x),'client A received '+x);
  pass('Reading: a client gets only their own problems and history, by table and by function, and never the coach\'s private note; nothing of the other client in anything they can read');

  await refused(rpc(A,'panda_health_update',{p_issue:b1.id,p_version:1,p_entry:entry({effect:'all'})}),'Client A changing client B\'s entry');await refused(rpc(A,'panda_health_mistake',{p_issue:b1.id,p_version:1}),'Client A withdrawing client B\'s entry');
  await refused(report(A,B.id,entry()),'Client A reporting for client B');await refused(rpc(A,'panda_health_seen',{p_issue:a1.id,p_version:1}),'A client marking as seen');await refused(rpc(coach,'panda_health_update',{p_issue:a1.id,p_version:1,p_entry:entry()}),'The coach changing the client\'s words');
  await refused(as(A,'PATCH','/rest/v1/panda_health_issues?id=eq.'+a1.id,{json:{note:'x'}}),'A direct change');await refused(as(A,'DELETE','/rest/v1/panda_health_history?client_id=eq.'+A.id),'A direct delete');await refused(as(A,'POST','/rest/v1/panda_health_notes',{json:{issue_id:a1.id,client_id:A.id}}),'A direct insert');
  for(const t of TABLES)await refused(http('GET',`/rest/v1/${t}?select=*`,{headers:{apikey:PUBLIC}}),'Reading '+t+' without signing in');
  const old=await rpc(A,'panda_health_update',{p_issue:a1.id,p_version:7,p_entry:entry()});need(!old.ok&&old.data?.code==='40001'&&/changed in the meantime/.test(old.data.message),`a change from an old version was not refused: HTTP ${old.status} ${old.data?.code||''}`);await refused(report(A,A.id,entry({area:'toe'})),'An unknown answer');
  pass('Writing: nobody changes another client\'s entries, writes to a table directly, uses an old version or an unknown answer; without signing in nothing is readable');

  // 2. The client's phone. (A package without check-ins or nutrition.)
  conn=await launchChrome();
  const a=await phone(conn,A);need(a.health()===0,'Home asked for the health log');
  await a.run(`location.hash='#/library';await until(()=>/Exercise/.test(text('#main h1'))||$('.exercise-card'),'the library');await new Promise(r=>setTimeout(r,1500));`);need(a.health()===0,'the exercise library asked for the health log');
  await a.run(`$('#mobile-nav a[href="#/messages"]').click();await until(()=>$('#main .tab-rows a[href^="#/health"]'),'"Report a problem" on the Coach tab');`);await a.shot('01-client-menu');
  await a.run(`$('#main .tab-rows a[href^="#/health"]').click();await until(()=>$('[data-health-issue]'),'the health log');if(!text('#main').includes('This is not medical advice, and your coach may not see it right away. In an emergency, call your local emergency number or get medical help now.'))throw Error('safety text');`);await a.shot('02-client-health-page','.health-safety');
  pass('On a phone, in the smallest package: the health log is on the Coach tab, with the safety text; Home and the exercise library make no request for it');
  await a.run(`$('[data-action="health-new"]').click();const f=await until(()=>$('#modal[open] [data-form="health-entry"]'),'the form');fill(f,{type:'injury',area:'knee',side:'left',effect:'some',started_on:'${day(-3)}',note:'Twisted it on the stairs.\\nSquats and lunges hurt.'});`);await a.shot('03-client-report-form');
  await a.run(`$('[data-form="health-entry"]').requestSubmit();await until(()=>!$('#modal').open&&all('.health-section [data-health-issue]').length===2,'the report on the page');`);
  await a.run(`const c=all('[data-health-issue]').find(x=>/Knee/i.test(x.innerText));c.querySelector('[data-action="health-update"]').click();const f=await until(()=>$('#modal[open] [data-form="health-entry"]'),'the form');fill(f,{effect:'all'});f.requestSubmit();await until(()=>!$('#modal').open&&/Can’t train/i.test(text('#main')),'the update');`);
  await a.run(`const c=()=>all('[data-health-issue]').find(x=>/Hip/i.test(x.innerText));c().querySelector('[data-action="health-resolve"]').click();(await until(()=>$('#modal[open] [data-form="health-resolve"]'),'the date')).requestSubmit();await until(()=>c().querySelector('[data-action="health-return"]'),'resolved');`);await a.shot('04-client-current-and-past','.health-section');
  await a.run(`const c=all('[data-health-issue]').find(x=>/Hip/i.test(x.innerText));c.querySelector('[data-action="health-return"]').click();const f=await until(()=>$('#modal[open] [data-form="health-entry"]'),'the form');fill(f,{effect:'harder'});f.requestSubmit();await until(()=>!$('#modal').open&&all('.health-section')[0].innerText.toLowerCase().includes('hip'),'back');`);
  await a.send('Network.setBlockedURLs',{urls:['*panda_health_log*']});await a.run(`location.hash='#/dashboard';await until(()=>$('#main').dataset.route==='dashboard','Home');await new Promise(r=>setTimeout(r,15500));location.hash='#/health';await until(()=>$('.health-failed'),'the message');if(/No current problems/i.test(text('#main')))throw Error('says no problems');`);await a.shot('05-client-cannot-load','.health-safety');
  await a.send('Network.setBlockedURLs',{urls:[]});await a.run(`$('[data-action="health-retry"]').click();await until(()=>$('[data-health-issue]'),'the log again');`);
  pass('On the phone: report, update, resolve with a date and "It\'s back" work; when the log cannot load the page says so and never "no problems"');

  // The consent, and the check-in, with a client who has not agreed yet.
  sql(`update public.panda_accounts set health_consent=null where user_id='${B.id}' returning 1 ok`);
  const b=await phone(conn,B,'ar');
  await b.run(`location.hash='#/checkins';const f=await until(()=>$('[data-form="checkin"]'),'the check-in');fill(f,{training:'ثلاث جلسات هذا الأسبوع'});`);await b.shot('06-client-checkin-arabic','.health-question');
  await b.run(`$('[data-action="checkin-health"]').click();await until(()=>location.hash==='#/health'&&$('[data-health-issue]'),'the health log');`);await b.shot('07-client-health-arabic','.health-safety');
  const draft=(await must(as(B,'GET','/rest/v1/panda_records?kind=eq.drafts&select=data'),'the draft'))[0];need(draft?.data.training==='ثلاث جلسات هذا الأسبوع','the check-in draft was not saved');
  await b.run(`$('[data-action="health-new"]').click();const f=await until(()=>$('#modal[open] [data-form="health-entry"]'),'the form');fill(f,{type:'illness',area:'whole_body',side:'none',effect:'harder',consent:true});if(${words.draft}!==/DRAFT|مسودة/.test($('.health-consent').innerText))throw Error('the DRAFT mark does not match the wording in use');`);await b.shot('08-client-consent-arabic','.health-consent');
  await b.run(`$('[data-form="health-entry"]').requestSubmit();await until(()=>!$('#modal').open&&all('.health-section [data-health-issue]').length===2,'the report');`);
  const given=(await must(as(B,'GET','/rest/v1/panda_accounts?select=health_consent'),'consent'))[0].health_consent;need(given.language==='ar'&&given.wording===words.ar&&given.version===words.version&&Math.abs(Date.now()-Date.parse(given.given_at))<120000,'the consent was not saved with its wording, language and date');
  pass('The check-in asks about health and keeps the draft first; the consent is saved with the wording shown, its version, language and date (Arabic)');

  // 3. The coach's phone.
  const c=await phone(conn,coach);
  await c.run(`await until(()=>PandaHealth.board==='ready','the overview');$('.notification-btn').click();await until(()=>/Health problem|health report/i.test(text('#modal'))&&/Sara Live/i.test(text('#modal')),'the attention list');`);await c.shot('09-coach-attention');
  await c.run(`$('#modal [data-action="health-open"][data-id="${A.id}"]').click();await until(()=>$('#modal .health-card'),'the log');`);await c.shot('10-coach-log');
  const seen=()=>as(A,'POST','/rest/v1/rpc/panda_health_log',{json:{p_client:A.id}}).then(r=>r.text),before=await seen();
  await c.run(`while($('#modal [data-action="health-seen"]')){const n=all('#modal [data-action="health-seen"]').length;$('#modal [data-action="health-seen"]').click();await until(()=>all('#modal [data-action="health-seen"]').length<n,'marked as seen');}`);await c.shot('11-coach-seen-and-private-note','#modal .health-private');
  need(await seen()===before,'the client can tell that the coach has seen a report');
  await c.run(`$('#modal [data-action="health-new"]').click();const f=await until(()=>$('#modal[open] [data-form="health-entry"]'),'the form');fill(f,{type:'limitation',area:'lower_back',side:'none',effect:'harder',started_on:'${day(-30)}',note:'Told me on the phone.'});f.requestSubmit();await until(()=>/Lower back/i.test(text('#modal .health-section')),'added');`);
  need((await must(rpc(A,'panda_health_log',{p_client:A.id}),'the log')).issues.some(i=>i.area==='lower_back'&&i.added_by==='coach'),'the client does not see the coach\'s entry');
  pass('The coach\'s phone: reports on the attention list, the log with history, a private note, "Mark as seen" (the client\'s answer is the same before and after) and an entry "Added by coach"');
  await c.run(`$('#modal [data-action="close"]').click();location.hash='#/plans';await until(()=>$('[data-action="plan-edit"][data-id="plan_strength"]')||$('#main h1'),'the plans');const x=document.createElement('button');Object.assign(x.dataset,{action:'plan-edit',id:'plan_strength',type:'programs'});$('#main').append(x);x.click();await until(()=>/Sara Live[\\s\\S]*Omar Live|Omar Live[\\s\\S]*Sara Live/i.test(text('.health-warning')),'both clients in the warning');`);await c.shot('12-coach-plan-warning','[data-health-warning]');
  await c.run(`$('[data-action="editor-cancel"]').click();await until(()=>location.hash==='#/plans','the plans');location.hash='#/clients';await until(()=>/Knee/i.test(text('[data-client-row="${A.id}"] [data-health-warning]')),'the client list');const row=$('[data-client-row="${A.id}"]').getBoundingClientRect();if(document.documentElement.scrollWidth>innerWidth+1||[...$('[data-client-row="${A.id}"]').querySelectorAll('button,a')].some(x=>x.getBoundingClientRect().right>row.right+1))throw Error('the client list is wider than the phone');`);await c.shot('13-coach-client-list',`[data-client-row="${A.id}"]`);
  pass('The plan editor lists both clients who share the plan, and the client list shows each client\'s current problems');
  for(const [n,p] of Object.entries({a,b,c}))need(!p.errors.length,`script error on phone ${n}: ${p.errors[0]}`);

  // 4. One notification for several reports (the row is taken out again before it is sent).
  sql(`insert into panda_private.push_subscriptions(user_id,session_id,endpoint,p256dh,auth,events) values('${coach.id}',gen_random_uuid(),'https://fcm.googleapis.com/fcm/send/live-test-${RUN}',repeat('a',87),repeat('b',22),'{update}') returning 1 ok`);
  for(const area of ['neck','elbow','chest'])await must(report(A,A.id,entry({area,note:'Torn ligament'})),'report');
  const queued=sql(`with q as (delete from panda_private.push_queue where user_id='${coach.id}' returning event,ref,version,pages), s as (delete from panda_private.push_subscriptions where user_id='${coach.id}') select * from q`);
  need(queued.length===1&&queued[0].event==='update'&&queued[0].version===3&&queued[0].ref==='','three reports did not give one notification: '+JSON.stringify(queued));
  pass('Three reports in a row wait as one notification, with nothing about health in it');

  // 5. Switched off: hidden and refused. Then on again, with everything still there.
  const all=u=>rpc(u,'panda_health_log',{p_client:A.id}).then(r=>r.text),keep=await all(A);sql('select panda_private.health_log_switch(false) r');
  const off=async(promise,what)=>{const r=await promise;need(!r.ok&&r.data?.code==='PHOFF'&&/switched off/.test(r.data.message),what+' was not refused as switched off: HTTP '+r.status+' '+(r.data?.code||''));};
  await off(report(A,A.id,entry()),'A report');await off(report(coach,A.id,entry(),null),'An entry by the coach');await off(rpc(B,'panda_health_resolve',{p_issue:b1.id,p_version:1,p_on:day()}),'A change');
  await off(rpc(A,'panda_health_log',{p_client:A.id}),'The client\'s log');await off(rpc(coach,'panda_health_board'),'The coach\'s overview');await off(rpc(coach,'panda_health_note',{p_issue:a1.id,p_version:1,p_note:'x'}),'A private note');
  for(const u of [A,coach])for(const t of TABLES)need((await must(as(u,'GET',`/rest/v1/${t}?select=*`),t)).length===0,'rows of '+t+' are readable while it is off');
  // The same phones, at their next refresh.
  // A closed dialog keeps its old markup in the page: only what is shown counts.
  const gone=`{const left=all('a[href^="#/health"],[data-action^="health-"],[data-health-warning] *,.health-question').filter(x=>!x.closest('dialog:not([open])')),said=/.{0,40}(health log|السجل الصحي).{0,40}/i.exec(document.body.innerText);if(left.length||said)throw Error('something of the health log is shown at '+location.hash+': '+(said?said[0]:left[0].outerHTML.slice(0,160)));}`;
  const refresh=`if($('#modal').open)$('#modal [data-action="close"]').click();await PandaCloud.refresh();PandaPortal.render();await new Promise(r=>setTimeout(r,500));`;
  for(const p of [b,c])await p.run(refresh);const askedB=b.health(),askedC=c.health();
  await b.run(`location.hash='#/checkins';await until(()=>$('[data-form="checkin"]'),'the check-in');${gone}$('#mobile-nav a[href="#/messages"]').click();await until(()=>$('#main .tab-rows a[href="#/checkins"]'),'the Coach tab');${gone}`);await b.shot('14-off-client-menu');
  await b.run(`location.hash='#/health';await until(()=>location.hash==='#/dashboard','sent Home');${gone}`);
  await c.run(`location.hash='#/clients';await until(()=>$('[data-client-row="${A.id}"]'),'the client list');${gone}`);await c.shot('15-off-coach-client-list',`[data-client-row="${A.id}"]`);
  await c.run(`location.hash='#/plans';await until(()=>location.hash==='#/plans'&&$('#main h1'),'the plans');const x=document.createElement('button');Object.assign(x.dataset,{action:'plan-edit',id:'plan_strength',type:'programs'});$('#main').append(x);x.click();await until(()=>$('[data-form="editor"]'),'the editor');${gone}$('[data-action="editor-cancel"]').click();$('.notification-btn').click();await until(()=>$('#modal [data-attention-list]'),'the attention list');${gone}$('#modal [data-action="close"]').click();location.hash='#/settings';await until(()=>/Settings/i.test(text('#main h1')),'Settings');if(/Client updates/i.test(text('#main')))throw Error('the alert setting is shown');${gone}`);
  need(b.health()===askedB&&c.health()===askedC,'the portal asks for the health log while it is off');
  sql('select panda_private.health_log_switch(true,true) r');need(await all(A)===keep,'entries changed while it was off');await b.run(refresh+`location.hash='#/messages';await until(()=>$('#main a[href^="#/health"]'),'the entry on the Coach tab');`);
  for(const [n,p] of Object.entries({b,c}))need(!p.errors.length,`script error on phone ${n}: ${p.errors[0]}`);
  pass('Switched off: clients and the coach see nothing of it (menu, page, check-in, client list, editor, attention list, alert setting), the portal makes no request for it, and the database refuses every entry, change and read; switched on again, every entry is still there');

  // 6. Delete client and all data.
  await must(rpc(coach,'panda_delete_client',{p_user:A.id,p_name:A.name}),'delete client A');
  for(const t of TABLES)need((await must(admin('GET',`/rest/v1/${t}?client_id=eq.${A.id}&select=*`),t)).length===0,'rows left in '+t);
  need((await must(admin('GET',`/rest/v1/panda_health_issues?client_id=eq.${B.id}&select=id`),'client B')).length===2,'client B lost entries');
  pass('"Delete client and all data" removed client A\'s problems, history and notes; client B\'s are still there');
 }catch(err){failed++;console.log('FAIL '+(err&&err.message||err));}
 finally{if(conn)await conn.close();
  if(wasOn)try{sql('select panda_private.health_log_switch(true,true) r');}catch(err){failed++;console.log('FAIL The switch could not be put back. Run npm run health:on:dev. '+(err&&err.message||err));}
  try{await cleanup();}catch(err){failed++;console.log('FAIL Clean-up: '+(err&&err.message||err));}}
 console.log(`\n${passed} passed, ${failed} failed.`);process.exitCode=failed?1:0;
}
main();
