// Live test of the Today card (migration 043) on the DEV project: npm run test:live:today:dev (scripts/target.mjs, which
// refuses production). Needs the deployed dev portal, the dev secret key in .env.local and Google Chrome.
//
// It creates a temporary coach and one temporary client per package (live-<run>-coach|starter|pro|elite), logs a whole day
// with each on a phone-sized screen, breaks the connection in the middle, checks who can read and write what, deletes one
// client through the portal's own function, and removes everything again, also after a failure. No plan of the project is
// changed: only the temporary clients get supplements and targets.
// PANDA_LIVE_SHOTS=<folder>: also saves screenshots there. PANDA_LIVE_OLD=<address of an earlier dev deployment>: also
// compares how fast Home is there. It prints PASS/FAIL lines only: never a key, password or token.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {launchChrome,openPage} from '../scripts/demo/cdp.mjs';

const env=process.env;
const REF=env.PANDA_LIVE_REF||'',URL_=String(env.PANDA_LIVE_URL||'').replace(/\/$/,''),PUBLIC=env.PANDA_LIVE_PUBLIC_KEY||'',SECRET=env.PANDA_LIVE_SECRET_KEY||'',PORTAL=String(env.PANDA_LIVE_PORTAL||'').replace(/\/$/,''),CLI=env.PANDA_LIVE_SUPABASE_CLI||'',SHOTS=env.PANDA_LIVE_SHOTS||'',OLD=String(env.PANDA_LIVE_OLD||'').replace(/\/$/,'');
if(!REF||!URL_||!PUBLIC||!SECRET||!PORTAL||!CLI){console.error('Run this through npm run test:live:today:dev.');process.exit(1);}
if(new URL(URL_).host!==REF+'.supabase.co'){console.error('The Supabase URL does not belong to '+REF+'. Nothing was done.');process.exit(1);}
if(OLD&&!(OLD.startsWith('https://')&&new URL(OLD).host.endsWith('.'+new URL(PORTAL).host))){console.error('PANDA_LIVE_OLD is not an earlier deployment of '+PORTAL+'. Nothing was done.');process.exit(1);}
const RUN=crypto.randomBytes(3).toString('hex'),KEYS=['coach','starter','pro','elite'],LEFTOVER=/^live-[0-9a-f]{6}-(coach|starter|pro|elite)$/;
const uuid=()=>crypto.randomUUID(),password=()=>crypto.randomBytes(18).toString('base64url'),day=(n=0)=>new Date(Date.now()+n*864e5).toISOString().slice(0,10);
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
 const profile={name,email:'',location:'',goal:'Strength',occupation:'',activity_level:'',preferences:'',allergies:'',limitations:'',sex:'Not specified',age:30,height:170,weight:70,goal_weight:70,package_id,program_id:'plan_strength',nutrition_id:'nutrition_balanced',status:'active',start_date:day(-14),end_date:day(90),checkin_day:'Sunday',training_days:3,steps_target:8000,sleep_target:8,cardio_minutes:0,cardio_days:0,favorites:[],read_articles:[],onboarding:{profile:false,guidelines:false,plans:false}};
 const made=await must(as(users.coach,'POST','/functions/v1/panda-accounts',{json:{action:'create_client',profile,username,password:first}}),'create client '+key);
 users[key]={id:made.user_id,username,pw,name};const token=await signIn(username,first);
 const changed=await must(as({token},'POST','/functions/v1/panda-accounts',{json:{action:'change_password',current_password:first,password:pw}}),'set a password');
 users[key].token=changed.session?.access_token||await signIn(username,pw);
 const rows=await must(admin('GET',`/rest/v1/panda_records?or=(and(kind.eq.clients,id.eq.${made.user_id}),and(kind.eq.supplements,id.eq.${made.user_id}))&select=kind,revision,data`),'read the profile'),row=rows.find(r=>r.kind==='clients'),pills=rows.find(r=>r.kind==='supplements');
 const changes=[{kind:'clients',id:made.user_id,data:{...row.data,status:'active',onboarding:{profile:true,guidelines:true,plans:true}},revision:row.revision}];
 changes.push({kind:'supplements',id:made.user_id,data:{...pills?.data,id:made.user_id,items:PILLS.map(([name,dose,timing],i)=>({id:'live_'+i,name,dose,timing,purpose:'',notes:'',status:'active'}))},revision:pills?.revision||0});
 await must(rpc(users.coach,'panda_save',{changes,label:'Live test'}),'complete the set-up');
}
async function sweep(){let n=0;for(const r of await must(admin('GET','/rest/v1/panda_accounts?username=like.live-*&select=user_id,username'),'look for leftovers'))if(LEFTOVER.test(r.username)){await admin('DELETE','/auth/v1/admin/users/'+r.user_id);n++;}return n;}
async function cleanup(){
 const ids=Object.values(users).map(u=>u.id).filter(Boolean);
 for(const id of ids){const r=await admin('DELETE','/auth/v1/admin/users/'+id);if(!r.ok&&r.status!==404)console.log('  could not delete a live account: HTTP '+r.status);}
 let left=(await must(admin('GET',`/rest/v1/panda_accounts?username=like.live-${RUN}-*&select=user_id`),'check accounts')).length;
 if(ids.length)for(const [t,c] of [['panda_days','client_id'],['panda_records','owner_id']])left+=(await must(admin('GET',`/rest/v1/${t}?${c}=in.(${ids.join(',')})&select=*`),'check '+t)).length;
 for(const id of ids)if((await admin('GET','/auth/v1/admin/users/'+id)).ok)left++;
 if(left){failed++;console.log(`FAIL Clean-up left ${left} row(s) or sign-in(s)`);}else pass(`Clean-up: ${ids.length} temporary account(s) removed; no sign-in, record or day of this run is left`);
}

// --- A phone -----------------------------------------------------------------------------------------------------------
async function phone(conn,user,language='en',portal=PORTAL){
 const page=await openPage(conn,{width:390,height:844,scale:2,mobile:true,timezone:'Asia/Dubai'}),errors=[],calls=[];
 await page.send('Network.enable');page.on('Network.requestWillBeSent',p=>{const u=new URL(p.request.url);if(u.host===REF+'.supabase.co'&&p.request.method!=='OPTIONS')calls.push(u.pathname);});
 page.on('Runtime.exceptionThrown',p=>errors.push(String(p.exceptionDetails.exception?.description||p.exceptionDetails.text).split('\n')[0]));
 await page.send('Page.addScriptToEvaluateOnNewDocument',{source:`try{localStorage.setItem('panda.presentation.v1',JSON.stringify({language:${JSON.stringify(language)},imagery:'male',confirmed:true}))}catch{}`});
 const run=body=>page.eval(`(async()=>{const $=s=>document.querySelector(s),all=s=>[...document.querySelectorAll(s)],text=s=>($(s)?.innerText||'').replace(/\\s+/g,' '),wait=ms=>new Promise(r=>setTimeout(r,ms));const until=async(f,label,t=30000)=>{const end=Date.now()+t;for(;;){const v=f();if(v)return v;if(Date.now()>end)throw Error('timed out waiting for '+label+' at '+location.hash+': '+text('[data-today-root]').slice(0,200));await wait(30);}};
  const score=()=>$('.today-ring strong')?.textContent,saved=()=>until(()=>PandaToday.waiting===0,'everything saved',60000),press=(a,k='',v)=>{const b=all('#main [data-today="'+a+'"]').find(x=>x.dataset.key===k&&(v===undefined||x.dataset.value===String(v)));if(!b||b.disabled)throw Error('no button '+a+' '+k+' '+(v??''));b.click();return b;};
  const type=async(k,v)=>{press('type',k);const f=await until(()=>$('[data-today-form="'+k+'"]'),'the field');f.elements.namedItem('amount').value=v;f.requestSubmit();};
  const fill=(f,o)=>{for(const [k,v] of Object.entries(o)){const el=f.elements.namedItem(k);el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}));}};${body}})()`);
 const shot=async(name,target='')=>{if(!SHOTS)return;await run(`document.getElementById('toast')?.classList.remove('show');${target?`$(${JSON.stringify(target)})?.scrollIntoView({block:'start'});`:'scrollTo(0,0);'}await document.fonts.ready;await wait(900);`);const {data}=await page.send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(SHOTS,name+'.png'),Buffer.from(data,'base64'));};
 const login=`const f=await until(()=>$('[data-auth-form="login"]'),'the sign-in form',120000);fill(f,{username:${JSON.stringify(user.username)},password:${JSON.stringify(user.pw)}});const t0=performance.now();f.requestSubmit();await until(()=>window.PandaCloud?.ready&&$('#main h1'),'Home',120000);return performance.now()-t0;`;
 await page.send('Page.navigate',{url:portal+'/'});const first=await run(login);
 return {...page,run,shot,calls,errors,first,login,reload:async()=>{await page.send('Page.reload');await new Promise(r=>setTimeout(r,800));}};
}
const median=a=>[...a].sort((x,y)=>x-y)[Math.floor(a.length/2)];

async function main(){
 console.log(`Live Today card test on dev (${REF}) and ${PORTAL} · run ${RUN}\n`);if(SHOTS)fs.mkdirSync(SHOTS,{recursive:true});
 let conn=null;
 try{
  const left=await sweep();if(left)console.log(`Removed ${left} leftover live account(s) of an earlier run.`);
  need(sql("select to_regclass('public.panda_days') is not null o")[0].o,'migration 043 is not on dev; run npm run db:push:dev first');
  await createCoach();const made=await Promise.allSettled([['starter','Sara Live','essential'],['pro','Omar Live','nutrition_only'],['elite','Lina Live','coaching']].map(x=>createClient(...x))),wrong=made.find(x=>x.reason);if(wrong)throw wrong.reason;
  const {coach,starter,pro,elite}=users,now=async u=>must(rpc(u,'panda_today'),'the day'),tap=(d,item,value,key=null,id=uuid())=>({id,day:d,item,key,value});

  // 1. Each package, on a phone: everything it is asked for, up to exactly 100%.
  conn=await launchChrome();const phones={};
  const days_=await Promise.allSettled([['starter',['steps']],['pro',['supplements','meals','steps','water']],['elite',['supplements','meals','steps','water']]].map(async([key,want])=>{
   const u=users[key],p=phones[key]=await phone(conn,u,key==='pro'?'ar':'en');await p.run(`await until(()=>score(),'the card');`);if(key!=='pro')await p.shot(`${key}-1-start`,'[data-today-root]');
   const training=!!(await now(u)).today.plan.workout,parts=[...want,...(training?['workout']:[])];
   const shown=await p.run(`return ['supplements','meals','steps','water','workout'].filter(k=>!$('[data-part="'+k+'"]').hidden);`);need(shown.sort().join()===parts.sort().join(),`${key} is asked for ${shown}, not ${parts}`);
   const taps=await p.run(`let n=0;const t0=performance.now(),go=(...a)=>{press(...a);n++;};
    if($('[data-today="all"]')){go('all');}
    for(const m of all('.today-meal').map((x,i)=>[x.querySelector('[data-today]').dataset.key,i]))go('meal',m[0],m[1]===1?'swapped':'followed');
    for(const k of ['steps','water'])if(!$('[data-part="'+k+'"]').hidden){await type(k,k==='steps'?8000:3);n+=2;}
    if(!$('[data-part="workout"]').hidden)go('workout');
    const shownAt=performance.now()-t0,s=score();await saved();return {n,s,shownAt};`);
   need(taps.s==='100%',`${key} reached ${taps.s}`);const a=await now(u);need(a.today.score===100&&a.streak===1,`the database has ${a.today.score} for ${key}, streak ${a.streak}`);
   const row=(await must(as(u,'GET','/rest/v1/panda_days?select=client_id,score'),'own days'));need(row.length===1&&row[0].client_id===u.id&&row[0].score===100,'the saved score of '+key);
   await p.shot(`${key}-2-done${key==='pro'?'-arabic':''}`,'[data-today-root]');if(key!=='starter')await p.shot(`${key}-3-meals`,'[data-part="meals"]');
   pass(`${key}: asked for ${parts.join(', ')}; a full day is ${taps.n} taps and 100%, on the phone and in the database`);
  }));const stop=days_.find(x=>x.reason);if(stop)throw stop.reason;

  // 2. A weak connection.
  const e=phones.elite;await e.run(`for(let i=0;$('[data-today="undo"]')&&i<40;i++)press('undo');if(score()!=='0%')throw Error('undo ended at '+score());await saved();`);
  let a=await now(elite);need(a.today.score===0&&!a.today.logged&&!a.today.steps&&!a.today.water,'undo left something behind');pass('Undo, tap by tap, back to an empty day');
  await e.send('Network.setBlockedURLs',{urls:['*panda_today_save*']});
  await e.run(`press('add','steps');press('add','steps');press('add','water');press('pill','live_4');await until(()=>/No connection/.test(text('.today-foot')),'the message');if(!/2,000/.test(text('[data-part="steps"]')))throw Error('not shown');`);await e.shot('elite-4-no-connection','[data-part="steps"]');
  await e.reload();const signedIn=await e.run(`await until(()=>$('[data-auth-form="login"]')||$('#main h1'),'the page',120000);return !!$('#main h1');`);if(!signedIn)await e.run(e.login);
  // Leaving the page sends the taps once more, so the database may have them already; the phone does not know, and must not show them twice.
  await e.run(`await until(()=>/kept on this device/.test(text('[data-today-root]')),'the message after a reload');if(PandaToday.waiting!==4)throw Error('taps lost');`);await e.shot('elite-5-after-reload','[data-today-root]');
  await e.send('Network.setBlockedURLs',{urls:[]});await e.run(`dispatchEvent(new Event('online'));await saved();await until(()=>/^Steps 2,000/.test(text('[data-part="steps"]')),'2,000 steps');`);a=await now(elite);need(a.today.steps===2000&&a.today.water===.5&&a.today.supplements.live_4,'the taps did not arrive once: '+a.today.steps);
  const id=uuid(),twice=[tap(a.today.day,'steps_add',1000,null,id)];await Promise.all([1,2,3].map(()=>rpc(elite,'panda_today_save',{p_taps:twice})));need((await now(elite)).today.steps===3000,'one tap sent three times at once counted '+(await now(elite)).today.steps);
  pass('Without a connection taps show at once, survive a reload and arrive once; one tap sent three times at the same moment counts once');

  // 3. Busy Day, yesterday, and the day in another time zone.
  await e.run(`await PandaToday.refresh();press('busy');if(!/4,000/.test(text('[data-part="steps"]')))throw Error('targets');await saved();`);need((await now(elite)).today.busy,'Busy Day');await e.shot('elite-6-busy-day','[data-today-root]');
  await e.run(`press('undo');await saved();press('view','yesterday');await wait(100);press('add','steps');await saved();`);await e.shot('elite-7-yesterday','[data-today-root]');a=await now(elite);need(a.yesterday.steps===1000&&!a.today.busy,'yesterday');
  const old=new Date(Date.parse(a.yesterday.day)-864e5).toISOString().slice(0,10),r=await must(rpc(elite,'panda_today_save',{p_taps:[tap(old,'steps',5),tap(old,'supplement',true,'live_0')]}),'an older day');need(r.refused.length===2&&r.refused.every(x=>x.reason==='closed'),'an older day was changed');
  const zone=async z=>must(admin('PATCH','/rest/v1/panda_accounts?user_id=eq.'+starter.id,{headers:{Prefer:'return=minimal'},json:{timezone:z}}),'time zone');await zone('Pacific/Kiritimati');const east=(await now(starter)).today.day;await zone('Pacific/Pago_Pago');const west=(await now(starter)).today.day;await zone(null);need(east>west,'the time zone does not count');
  pass('Busy Day halves the targets and can be undone; yesterday can be corrected, an older day not; "today" follows the client\'s own time zone');

  // 4. Who can read and write what.
  need((await must(as(starter,'GET',`/rest/v1/panda_days?client_id=eq.${elite.id}&select=*`),'days')).length===0,'a client reads another client\'s day');await refused(rpc(starter,'panda_today',{p_client:elite.id}),'Another client\'s day');
  await refused(as(starter,'PATCH','/rest/v1/panda_days?client_id=eq.'+starter.id,{json:{score:1}}),'A direct change');await refused(as(starter,'POST','/rest/v1/panda_days',{json:{client_id:starter.id,day:day(-3)}}),'A direct insert');await refused(as(starter,'DELETE','/rest/v1/panda_days?client_id=eq.'+starter.id),'A direct delete');
  await refused(http('GET','/rest/v1/panda_days?select=*',{headers:{apikey:PUBLIC}}),'Reading without signing in');await refused(http('POST','/rest/v1/rpc/panda_today',{headers:{apikey:PUBLIC},json:{}}),'Asking without signing in');
  need((await must(rpc(coach,'panda_today',{p_client:elite.id}),'the coach')).client_id===elite.id,'the coach');await refused(rpc(coach,'panda_today_save',{p_taps:[tap(a.today.day,'steps',1)]}),'The coach logging');
  pass('A client reads only their own days and writes to the table never; the coach reads, but cannot log; without signing in nothing is readable');

  // 5. The coach's targets.
  const c=await phone(conn,coach);await c.run(`location.hash='#/client?id=${elite.id}';(await until(()=>$('[data-client-part="plans"]'),'the client page')).open=true;(await until(()=>$('#main [data-action="client-edit"][data-part="targets"]'),'the button')).click();const f=await until(()=>$('#modal[open] [name="busy_steps"]')?.form,'client settings');fill(f,{busy_steps:'3000'});f.elements.namedItem('busy_steps').scrollIntoView({block:'center'});`);
  if(SHOTS){await new Promise(x=>setTimeout(x,600));fs.writeFileSync(path.join(SHOTS,'coach-busy-day-targets.png'),Buffer.from((await c.send('Page.captureScreenshot',{format:'png'})).data,'base64'));}
  await c.run(`$('#modal [data-form="client"]').requestSubmit();await until(()=>!$('#modal').open,'saved');`);need((await now(elite)).today.plan.busy.steps===3000,'the coach\'s target');pass('The coach sets a client\'s Busy Day targets');
  for(const [n,p] of Object.entries({...phones,coach:c}))need(!p.errors.length,`script error on phone ${n}: ${p.errors[0]}`);

  // 6. Home's speed: sign-in to Home, taking turns with an earlier deployment.
  if(OLD){
   const times={now:[],old:[]};let asked=0,before=0;
   for(let i=0;i<5;i++)for(const k of i%2?['old','now']:['now','old']){const p=await phone(conn,elite,'en',k==='old'?OLD:PORTAL);await p.run('await wait(1500);');times[k].push(p.first);if(k==='now')asked=p.calls.length;else before=p.calls.length;await p.close();}
   const [n,o]=[median(times.now),median(times.old)].map(Math.round);console.log(`  sign-in to Home, median of 5: ${n} ms now, ${o} ms before; requests ${asked} now, ${before} before`);need(n<=o*1.25+150,'Home is slower than before');need(asked<=before+1,'more than one extra request');pass('Home is as fast as before, with at most one extra request');
  }

  // 7. Delete client and all data.
  await must(rpc(coach,'panda_delete_client',{p_user:elite.id,p_name:elite.name}),'delete the Elite client');
  need((await must(admin('GET',`/rest/v1/panda_days?client_id=eq.${elite.id}&select=*`),'days')).length===0&&sql(`select count(*)::int n from panda_private.day_taps where client_id='${elite.id}'`)[0].n===0,'days or taps left');
  need((await must(admin('GET',`/rest/v1/panda_days?client_id=eq.${pro.id}&select=*`),'days')).length===1,'another client lost a day');pass('"Delete client and all data" removed the client\'s days and taps, and no one else\'s');
 }catch(err){failed++;console.log('FAIL '+(err&&err.message||err));}
 finally{if(conn)await conn.close();try{await cleanup();}catch(err){failed++;console.log('FAIL Clean-up: '+(err&&err.message||err));}}
 console.log(`\n${passed} passed, ${failed} failed.`);process.exitCode=failed?1:0;
}
main();
