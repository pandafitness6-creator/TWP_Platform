// Live test of the client's five tabs on the DEV project: npm run test:live:simple:dev (scripts/target.mjs, which refuses
// production). Needs the deployed dev portal, the dev secret key in .env.local and Google Chrome.
//
// It creates a temporary coach, a daily client for each package and a new client (live-<run>-coach|starter|pro|elite|new) and
// does the everyday tasks with each on a phone-sized screen by touching the screen where a finger would, so a button that is
// covered or off the screen fails. It counts the taps, checks in the database what was saved, opens the portal's old addresses
// and notifications, and removes everything again, also after a failure. While it runs, the dev coach gets three test messages.
// PANDA_LIVE_SHOTS=<folder>: also saves screenshots. PANDA_LIVE_OLD=<address of an earlier dev deployment>: also compares how
// fast Home is there. It prints PASS/FAIL lines and tap counts only: never a key, password or token.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {launchChrome,openPage} from '../scripts/demo/cdp.mjs';

const env=process.env;
const REF=env.PANDA_LIVE_REF||'',URL_=String(env.PANDA_LIVE_URL||'').replace(/\/$/,''),PUBLIC=env.PANDA_LIVE_PUBLIC_KEY||'',SECRET=env.PANDA_LIVE_SECRET_KEY||'',PORTAL=String(env.PANDA_LIVE_PORTAL||'').replace(/\/$/,''),CLI=env.PANDA_LIVE_SUPABASE_CLI||'',SHOTS=env.PANDA_LIVE_SHOTS||'',OLD=String(env.PANDA_LIVE_OLD||'').replace(/\/$/,'');
if(!REF||!URL_||!PUBLIC||!SECRET||!PORTAL||!CLI){console.error('Run this through npm run test:live:simple:dev.');process.exit(1);}
if(new URL(URL_).host!==REF+'.supabase.co'){console.error('The Supabase URL does not belong to '+REF+'. Nothing was done.');process.exit(1);}
if(OLD&&!(OLD.startsWith('https://')&&new URL(OLD).host.endsWith('.'+new URL(PORTAL).host))){console.error('PANDA_LIVE_OLD is not an earlier deployment of '+PORTAL+'. Nothing was done.');process.exit(1);}
const RUN=crypto.randomBytes(3).toString('hex'),KEYS=['coach','starter','pro','elite','new'],LEFTOVER=/^live-[0-9a-f]{6}-(coach|starter|pro|elite|new)$/;
const uuid=()=>crypto.randomUUID(),password=()=>crypto.randomBytes(18).toString('base64url'),day=(n=0)=>new Date(Date.now()+n*864e5).toISOString().slice(0,10);
class Failed extends Error{}
const need=(ok,message)=>{if(!ok)throw new Failed(message);};
let passed=0,failed=0;const pass=label=>{passed++;console.log('PASS '+label);};
const users={};

// --- HTTP and SQL ---------------------------------------------------------------------------------------------------
async function http(method,pathname,{headers={},json}={}){
 // Reading and deleting can be repeated safely when the connection drops.
 const ask=async left=>{try{return await fetch(URL_+pathname,{method,headers:{...headers,...(json!==undefined?{'Content-Type':'application/json'}:{})},...(json!==undefined?{body:JSON.stringify(json)}:{})});}catch(err){if(!left||!['GET','DELETE'].includes(method))throw err;await new Promise(x=>setTimeout(x,4000));return ask(left-1);}};const res=await ask(5);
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
let PROGRAM='plan_strength';
async function createClient(key,name,package_id,fresh=false){
 const first=password(),pw=password(),username=`live-${RUN}-${key}`;
 const profile={name,email:'',location:'',goal:'Strength',occupation:'',activity_level:'',preferences:'',allergies:'',limitations:'',sex:'Not specified',age:30,height:170,weight:70,goal_weight:70,package_id,program_id:PROGRAM,nutrition_id:'nutrition_balanced',status:'active',start_date:day(fresh?0:-30),end_date:day(90),checkin_day:'Monday',training_days:3,steps_target:8000,sleep_target:8,cardio_minutes:0,cardio_days:0,favorites:[],read_articles:[],onboarding:{profile:false,guidelines:false,plans:false}};
 const made=await must(as(users.coach,'POST','/functions/v1/panda-accounts',{json:{action:'create_client',profile,username,password:first}}),'create client '+key);
 users[key]={id:made.user_id,username,pw,name};const token=await signIn(username,first);
 const changed=await must(as({token},'POST','/functions/v1/panda-accounts',{json:{action:'change_password',current_password:first,password:pw}}),'set a password');
 users[key].token=changed.session?.access_token||await signIn(username,pw);
 const rows=await must(admin('GET',`/rest/v1/panda_records?or=(and(kind.eq.clients,id.eq.${made.user_id}),and(kind.eq.supplements,id.eq.${made.user_id}))&select=kind,revision,data`),'read the profile'),row=rows.find(r=>r.kind==='clients'),pills=rows.find(r=>r.kind==='supplements');
 const changes=[{kind:'clients',id:made.user_id,data:{...row.data,status:'active',onboarding:{profile:!fresh,guidelines:!fresh,plans:!fresh}},revision:row.revision}];
 changes.push({kind:'supplements',id:made.user_id,data:{...pills?.data,id:made.user_id,items:PILLS.map(([name,dose,timing],i)=>({id:'live_'+i,name,dose,timing,purpose:'',notes:'',status:'active'}))},revision:pills?.revision||0});
 await must(rpc(users.coach,'panda_save',{changes,label:'Live test'}),'complete the set-up');
}
async function dropPhotos(id){const list=await admin('POST','/storage/v1/object/list/progress-photos',{json:{prefix:id,limit:1000,offset:0}}),names=(Array.isArray(list.data)?list.data:[]).filter(o=>o.id).map(o=>id+'/'+o.name);if(names.length)await must(admin('DELETE','/storage/v1/object/progress-photos',{json:{prefixes:names}}),'delete the test photos');}
async function sweep(){let n=0;for(const r of await must(admin('GET','/rest/v1/panda_accounts?username=like.live-*&select=user_id,username'),'look for leftovers'))if(LEFTOVER.test(r.username)){await dropPhotos(r.user_id);await admin('DELETE','/auth/v1/admin/users/'+r.user_id);n++;}return n;}
async function cleanup(){
 // Photo files first: deleting an account leaves its files behind.
 for(const u of Object.values(users))if(u.id&&u!==users.coach)await dropPhotos(u.id);
 const ids=Object.values(users).map(u=>u.id).filter(Boolean);
 for(const id of ids){const r=await admin('DELETE','/auth/v1/admin/users/'+id);if(!r.ok&&r.status!==404)console.log('  could not delete a live account: HTTP '+r.status);}
 let left=(await must(admin('GET',`/rest/v1/panda_accounts?username=like.live-${RUN}-*&select=user_id`),'check accounts')).length;
 if(ids.length)for(const [t,c] of [['panda_days','client_id'],['panda_records','owner_id']])left+=(await must(admin('GET',`/rest/v1/${t}?${c}=in.(${ids.join(',')})&select=*`),'check '+t)).length;
 for(const id of ids)if((await admin('GET','/auth/v1/admin/users/'+id)).ok)left++;
 if(left){failed++;console.log(`FAIL Clean-up left ${left} row(s) or sign-in(s)`);}else pass(`Clean-up: ${ids.length} temporary account(s) removed; no sign-in, record or day of this run is left`);
}

// --- A phone and a finger -----------------------------------------------------------------------------------------------
async function phone(conn,user,language='en',portal=PORTAL){
 const page=await openPage(conn,{width:390,height:844,scale:2,mobile:true,timezone:'Asia/Dubai'}),errors=[],calls=[];
 await page.send('Network.enable');page.on('Network.requestWillBeSent',p=>{const u=new URL(p.request.url);if(u.host===REF+'.supabase.co'&&p.request.method!=='OPTIONS')calls.push(u.pathname);});
 page.on('Runtime.exceptionThrown',p=>errors.push(String(p.exceptionDetails.exception?.description||p.exceptionDetails.text).split('\n')[0]));
 page.on('Page.javascriptDialogOpening',()=>page.send('Page.handleJavaScriptDialog',{accept:true}).catch(()=>{}));
 await page.send('Page.addScriptToEvaluateOnNewDocument',{source:`try{localStorage.setItem('panda.presentation.v1',JSON.stringify({language:${JSON.stringify(language)},imagery:'male',confirmed:true}))}catch{}`});
 const run=body=>page.eval(`(async()=>{const $=s=>document.querySelector(s),all=s=>[...document.querySelectorAll(s)],text=s=>($(s)?.innerText||'').replace(/\\s+/g,' '),wait=ms=>new Promise(r=>setTimeout(r,ms));const until=async(f,label,t=30000)=>{const end=Date.now()+t;for(;;){const v=f();if(v)return v;if(Date.now()>end)throw Error('timed out waiting for '+label+' at '+location.hash+': '+(text('#modal[open] .form-error')||text('#main')).slice(0,200));await wait(30);}};${body}})()`);
 const fill=(sel,o)=>run(`const f=await until(()=>$(${JSON.stringify(sel)}),'the form');for(const [k,v] of Object.entries(${JSON.stringify(o)})){const el=f.elements.namedItem(k);if(!el)throw Error('no field '+k);el.value=v;for(const t of ['input','change'])el.dispatchEvent(new Event(t,{bubbles:true}));}`);
 const shot=async name=>{if(!SHOTS)return;await run(`document.getElementById('toast')?.classList.remove('show');await document.fonts.ready;await wait(900);`);const {data}=await page.send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(SHOTS,name+'.png'),Buffer.from(data,'base64'));};
 const me={taps:0,scrolls:0};
 // A touch in the middle of the target, after scrolling to it when it is not in sight. What lies there must be the target.
 const tap=async sel=>{
  const p=await run(`const find=()=>all(${JSON.stringify(sel)}).find(x=>x.checkVisibility()&&!x.disabled);let el=await until(find,${JSON.stringify(sel)});for(let last='',same=0,i=0;same<4&&i<80;i++){if(!el.isConnected)el=await until(find,${JSON.stringify(sel)});/* the page drew it again */const b=el.getBoundingClientRect(),next=[b.x,b.y,b.width,b.height].map(Math.round).join();same=next===last?same+1:0;last=next;await wait(60);}const mid=()=>{if(!el.isConnected)el=find()||el;const b=el.getBoundingClientRect();return {x:b.x+b.width/2,y:b.y+b.height/2,h:el.matches('input')&&el.closest('label')?el.closest('label').getBoundingClientRect().height:b.height};},hit=p=>{const at=document.elementFromPoint(p.x,p.y);return !!at&&(el.contains(at)||at.closest('label')?.contains(el)||at.contains(el)&&at.matches('label,a,button'));};let p=mid(),scrolled=0;if(!hit(p)){scrolled=1;el.scrollIntoView({block:'center',behavior:'instant'});await wait(350);p=mid();}if(!hit(p)){const at=document.elementFromPoint(p.x,p.y);throw Error('covered: '+${JSON.stringify(sel)}+' at '+location.hash+' by '+(at?at.outerHTML.slice(0,140):'nothing'));}return {...p,scrolled,what:el.outerHTML.slice(0,120)+' '+getComputedStyle(el).minHeight+' '+document.styleSheets.length};`);
  await page.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:p.x,y:p.y}]});await page.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});me.taps++;me.scrolls+=p.scrolled;need(p.h>=47,`${sel} is only ${Math.round(p.h)} px high: ${p.what}`);
 };
 const login=`const f=await until(()=>$('[data-auth-form="login"]'),'the sign-in form',120000);for(const [k,v] of Object.entries({username:${JSON.stringify(user.username)},password:${JSON.stringify(user.pw)}}))f.elements.namedItem(k).value=v;const t0=performance.now();f.requestSubmit();await until(()=>window.PandaCloud?.ready&&$('#main h1'),'Home',120000);return performance.now()-t0;`;
 await page.send('Page.navigate',{url:portal+'/'});const first=await run(login);
 return {...page,run,shot,tap,fill,calls,errors,first,me,home:()=>run(`if($('#modal').open)$('#modal [data-action="close"]').click();location.hash='#/dashboard';await until(()=>$('.today-ring'),'Home');scrollTo(0,0);await wait(200);`)};
}
const median=a=>[...a].sort((x,y)=>x-y)[Math.floor(a.length/2)];
const TABS={starter:'dashboard training progress messages',pro:'dashboard training nutrition progress messages',elite:'dashboard training nutrition progress messages'};
const ADDRESSES=['','dashboard','training','training?day=0','cardio','nutrition','recipes','library','progress','checkins','health','activity','supplements','education','roadmap','profile','messages','contact','settings'];
const PICTURE=path.resolve(import.meta.dirname,'../src/pwa/icons/icon-512.png');

async function main(){
 console.log(`Live test of the five tabs on dev (${REF}) and ${PORTAL} · run ${RUN}\n`);if(SHOTS)fs.mkdirSync(SHOTS,{recursive:true});
 let conn=null;const counts={};
 try{
  const left=await sweep();if(left)console.log(`Removed ${left} leftover live account(s) of an earlier run.`);
  await createCoach();
  // A published plan with a session on today's weekday, when dev has one: starting it is then measured.
  const weekday=new Date().toLocaleDateString('en-GB',{weekday:'long',timeZone:'Asia/Dubai'}),plans=await must(admin('GET','/rest/v1/panda_records?kind=eq.programs&owner_id=is.null&select=id,data'),'plans');PROGRAM=plans.find(x=>x.data.status==='published'&&x.data.plan_type!=='cardio'&&x.data.sessions?.some(s=>String(s.day||'').startsWith(weekday)))?.id||PROGRAM;
  const made=await Promise.allSettled([['starter','Sara Live','essential'],['pro','Omar Live','nutrition_only'],['elite','Lina Live','coaching'],['new','Noor Live','coaching',true]].map(x=>createClient(...x))),wrong=made.find(x=>x.reason);if(wrong)throw wrong.reason;
  // One coach, as in production: the temporary one is switched off again.
  await must(admin('PATCH','/rest/v1/panda_accounts?user_id=eq.'+users.coach.id,{headers:{Prefer:'return=minimal'},json:{active:false}}),'switch off the temporary coach');
  const records=(u,kind)=>must(admin('GET',`/rest/v1/panda_records?kind=eq.${kind}&owner_id=eq.${u.id}&select=data`),kind),now=async u=>(await must(rpc(u,'panda_today'),'the day')).today;
  conn=await launchChrome();const phones={};

  // 1. The daily tasks, with a finger.
  const work=await Promise.allSettled(['starter','pro','elite'].map(async key=>{
   const u=users[key],p=phones[key]=await phone(conn,u),c=counts[key]={};
   const tab=async r=>{await p.tap(`#mobile-nav a[href="#/${r}"]`);await p.run(`await until(()=>PandaPortal.getRoute()==='${r}','${r}');`);};
   const task=async(name,fn)=>{await p.home();p.me.taps=p.me.scrolls=0;await fn();c[name]=p.me.taps+(p.me.scrolls?` (${p.me.scrolls} scrolls)`:'');};
   await p.run(`await until(()=>$('.moved-note'),'what moved');`);await p.shot(key+'-0-what-moved');await p.tap('[data-moved-ok]');
   need(await p.run(`return all('#mobile-nav a').map(a=>a.getAttribute('href').slice(2)).join(' ');`)===TABS[key],key+': other tabs');await p.home();await p.shot(key+'-1-today');
   const plan=(await now(u)).plan,trains=!!plan.workout,eats=key!=='starter';
   // Due, so Home asks for it before the workout.
   if(key==='elite')await task('send the check-in',async()=>{await p.tap('#main [data-home-main] a[href="#/checkins"]');await p.fill('[data-form="checkin"]',{sleep_hours:'7',training_days:'3',training:'Good',adherence:'90',nutrition:'Good'});for(const k of ['sleep_quality','digestion','energy','hunger','stress'])await p.tap(`[data-form="checkin"] [name="${k}"][value="4"]`);await p.tap('[data-form="checkin"] [type="submit"]');await p.run(`await until(()=>/Check-in complete/.test(text('#main')),'sent');`);need((await records(u,'checkins')).length===1,'the check-in in the database');});
   await task(trains?'start today\'s workout':'see the next workout',async()=>{if(trains||!eats)await p.tap('#main [data-home-main] .page-main');else{await tab('training');await p.tap('#main .page-main');}await p.run(`await until(()=>$('#selected-training-day'),'the workout');`);});await p.shot(key+'-2-workout');
   await task('log the day',async()=>{
    if(trains)await p.tap('[data-today="workout"]');if(eats){await p.tap('[data-today="meals-all"]');await p.tap('[data-today="all"]');}
    await p.tap('[data-today="type"][data-key="steps"]');await p.fill('[data-today-form="steps"]',{amount:'8000'});await p.tap('[data-today-form="steps"] [type="submit"]');if(eats)await p.tap('[data-today="add"][data-key="water"]');await p.run(`await until(()=>PandaToday.waiting===0,'saved',60000);`);});await p.shot(key+'-3-logged');
   const d=await now(u);need(d.steps===8000&&(!trains||d.workout)&&(!eats||Object.values(d.meals).length===plan.meals.length&&Object.values(d.meals).every(x=>x==='followed')&&d.water>0),key+': the day in the database');
   if(eats){await task('see today\'s meals',async()=>{await tab('nutrition');await p.run(`await until(()=>all('.eat-meal').length,'the meals');`);});await p.run(`await until(()=>$('.page-main.is-done'),'the same day on Eat');`);await p.shot(key+'-4-eat');}
   await task('add weight',async()=>{await tab('progress');await p.tap('#main .page-main');await p.fill('[data-form="weight"]',{weight:'70.4'});await p.tap('[data-form="weight"] [type="submit"]');await p.run(`await until(()=>!$('#modal').open&&/70.4/.test(text('.page-main')),'the weight');`);});
   const m=await records(u,'measurements');need(m.length===1&&m[0].data.values.weight===70.4,key+': the weight in the database');
   await task('add a photo',async()=>{await tab('progress');await p.tap('#main [data-action="photo"]');await p.run(`await until(()=>$('[data-form="photo"] [name="file"]'),'the photo');`);
    // Choosing the picture opens the phone's own window: one tap, done here for the browser.
    const {root}=await p.send('DOM.getDocument'),{nodeId}=await p.send('DOM.querySelector',{nodeId:root.nodeId,selector:'[data-form="photo"] [name="file"]'});await p.send('DOM.setFileInputFiles',{nodeId,files:[PICTURE]});p.me.taps++;
    await p.tap('[data-form="photo"] [type="submit"]');await p.run(`await until(()=>!$('#modal').open&&all('[data-photo-id]').length===1,'the photo',60000);`);});await p.shot(key+'-5-progress');
   need((await records(u,'photos')).length===1,key+': the photo in the database');
   await task('message the coach',async()=>{await tab('messages');await p.run(`const f=await until(()=>$('[data-chat-form]:not([hidden]) [data-chat-text]'),'the conversation');f.value='Live test ${RUN}';f.dispatchEvent(new Event('input',{bubbles:true}));`);await p.tap('[data-chat-send]');await p.run(`await until(()=>/Live test ${RUN}/.test(text('[data-chat-log]')),'sent');`);});await p.shot(key+'-6-coach');
   const on=(await rpc(u,'panda_health_log',{p_client:u.id})).ok;
   if(on)await task('report a problem',async()=>{await tab('messages');await p.tap('#main .tab-rows a[href^="#/health"]');for(const [k,v] of [['type','pain'],['area','knee'],['side','left'],['effect','harder']])await p.tap(`#modal [name="${k}"][value="${v}"]`);await p.tap('#modal [name="consent"]');await p.shot(key+'-7-problem');await p.tap('[data-form="health-entry"] [type="submit"]');await p.run(`await until(()=>!$('#modal').open&&all('[data-health-issue]').length===1,'reported');`);});
   else console.log('  The health log is switched off on dev: not tried.');
   // 2. Old addresses and notifications.
   const without={starter:['nutrition','recipes','supplements','checkins'],pro:['checkins'],elite:[]}[key];
   for(const a of ADDRESSES){const r=a.split('?')[0]||'dashboard';const wide=await p.run(`location.hash=${JSON.stringify('#/'+a)};await until(()=>PandaPortal.getRoute()===${JSON.stringify(r)}&&$('#main h1'),${JSON.stringify(a)});await wait(120);if(/Page not found/.test(text('#main')))throw Error('not found: ${a}');return document.documentElement.scrollWidth-document.documentElement.clientWidth;`);need(wide<=1,`${key}: ${a} is wider than the screen`);}
   for(const a of ['#/dashboard','#/today','#/messages',...(without.includes('checkins')?[]:['#/checkins'])]){const r={'#/today':'dashboard'}[a]||a.slice(2);await p.run(`location.hash='#/settings';await until(()=>PandaPortal.getRoute()==='settings','settings');await PandaPush.open(${JSON.stringify(a)});await until(()=>PandaPortal.getRoute()===${JSON.stringify(r)}&&$('#main h1'),'a tap on ${a}');`);}
   pass(`${key}: ${Object.entries(c).map(([k,n])=>k+' '+n).join(', ')}; all of it is in the database; ${ADDRESSES.length} addresses and the notifications open`);
  }));const stop=work.find(x=>x.reason);if(stop)throw stop.reason;

  // 3. A new client: one thing at a time.
  {const u=users.new,p=phones.new=await phone(conn,u),step=k=>p.run(`await until(()=>$('[data-first-week]')?.dataset.firstWeek===${JSON.stringify(k)},'the step ${k}');scrollTo(0,0);`);
   await step('plan');need(await p.run(`return !$('.moved-note');`),'a new client is told about an old menu');await p.shot('new-1-plan');await p.tap('[data-first-week] .page-main');for(const k of ['profile','guidelines','plans']){await p.tap(`[data-onboarding="${k}"]`);await p.run(`await until(()=>PandaServices.get().clients[0].onboarding.${k}===true,'${k}');await wait(200);`);}
   await p.tap('#main .page-main');await step('day');await p.shot('new-2-day');await p.tap('[data-today="type"][data-key="steps"]');await p.fill('[data-today-form="steps"]',{amount:'5000'});await p.tap('[data-today-form="steps"] [type="submit"]');
   await step('weight');await p.shot('new-3-weight');await p.tap('[data-first-week] .page-main');await p.fill('[data-form="weight"]',{weight:'65'});await p.tap('[data-form="weight"] [type="submit"]');await step('photo');await p.tap('[data-action="first-skip"]');await p.run(`await until(()=>!$('[data-first-week]'),'done');`);
   const c=(await records(u,'clients'))[0]?.data||(await must(admin('GET',`/rest/v1/panda_records?kind=eq.clients&id=eq.${u.id}&select=data`),'profile'))[0].data;need(['profile','guidelines','plans'].every(k=>c.onboarding[k]),'the three confirmations');pass('A new client is asked for the plan, the first day, the first weight and the first photo, one at a time');}

  // 4. The same pages in Arabic.
  await Promise.all(['starter','elite'].map(async key=>{const p=await phone(conn,users[key],'ar');phones[key+' in Arabic']=p;await p.run(`(await until(()=>$('[data-moved-ok]'),'what moved')).click();`);for(const r of TABS[key].split(' ')){await p.run(`location.hash='#/${r}';await until(()=>PandaPortal.getRoute()==='${r}'&&$('#main h1'),'${r}');scrollTo(0,0);await wait(400);const left=/[A-Za-z]{3,}/.exec($('#mobile-nav').innerText+$('#main h1').innerText.replace(/Sara|Lina/,''));if(left)throw Error('English left on ${r}: '+left[0]);if(document.documentElement.scrollWidth>document.documentElement.clientWidth+1)throw Error('${r} is too wide');`);await p.shot(`${key}-arabic-${r}`);}}));pass('The tabs in Arabic, for Starter and Elite');
  for(const [n,p] of Object.entries(phones))need(!p.errors.length,`script error on phone ${n}: ${p.errors[0]}`);

  // 5. Home's speed: sign-in to Home, taking turns with an earlier deployment.
  if(OLD){
   const times={now:[],old:[]};let asked=0,before=0;
   for(let i=0;i<5;i++)for(const k of i%2?['old','now']:['now','old']){const p=await phone(conn,users.elite,'en',k==='old'?OLD:PORTAL);await p.run('await wait(1500);');times[k].push(p.first);if(k==='now')asked=p.calls.length;else before=p.calls.length;await p.close();}
   const [n,o]=[median(times.now),median(times.old)].map(Math.round);console.log(`  sign-in to Home, median of 5: ${n} ms now, ${o} ms before; requests ${asked} now, ${before} before`);need(n<=o*1.25+150,'Home is slower than before');need(asked<=before,'more requests than before');pass('Home is as fast as before, with no extra request');
  }
 }catch(err){failed++;console.log('FAIL '+(err&&err.message||err));if(Object.keys(counts).length)console.log('  taps so far: '+JSON.stringify(counts));}
 finally{if(conn)await conn.close();try{await cleanup();}catch(err){failed++;console.log('FAIL Clean-up: '+(err&&err.message||err));}}
 console.log(`\n${passed} passed, ${failed} failed.`);process.exitCode=failed?1:0;
}
main();
