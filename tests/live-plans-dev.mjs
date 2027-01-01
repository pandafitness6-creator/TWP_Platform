// Live test of clients without a plan, and of a plan that several clients use, on the DEV project: npm run test:live:plans:dev
// (scripts/target.mjs, which refuses production). Needs the deployed dev portal with migration 056, the dev secret key in
// .env.local and Google Chrome.
//
// It creates a temporary coach and clients of all three packages without a plan (live-<run>-coach|starter|pro|elite|new), looks at
// their pages and at the coach's, and checks in the database what was saved. The plans on dev belong to everyone there: they are only
// read. The one plan it makes, a copy for one client, is removed with the accounts, also after a failure.
// PANDA_LIVE_SHOTS=<folder>: also saves screenshots. It prints PASS/FAIL lines only: never a key, password or token.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {launchChrome,openPage} from '../scripts/demo/cdp.mjs';

const {helpers:{filled}}=createRequire(import.meta.url)('./client-intake.cjs');

const env=process.env;
const REF=env.PANDA_LIVE_REF||'',URL_=String(env.PANDA_LIVE_URL||'').replace(/\/$/,''),PUBLIC=env.PANDA_LIVE_PUBLIC_KEY||'',SECRET=env.PANDA_LIVE_SECRET_KEY||'',PORTAL=String(env.PANDA_LIVE_PORTAL||'').replace(/\/$/,''),CLI=env.PANDA_LIVE_SUPABASE_CLI||'',SHOTS=env.PANDA_LIVE_SHOTS||'';
if(!REF||!URL_||!PUBLIC||!SECRET||!PORTAL||!CLI){console.error('Run this through npm run test:live:plans:dev.');process.exit(1);}
if(new URL(URL_).host!==REF+'.supabase.co'){console.error('The Supabase URL does not belong to '+REF+'. Nothing was done.');process.exit(1);}
const RUN=crypto.randomBytes(3).toString('hex'),LEFTOVER=/^live-[0-9a-f]{6}-(coach|starter|pro|elite|new)$/;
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
async function signIn(username,pw){const r=await http('POST','/auth/v1/token?grant_type=password',{headers:{apikey:PUBLIC},json:{email:username+'@accounts.panda.invalid',password:pw}});need(r.ok,`${username} could not sign in (HTTP ${r.status})`);return r.data.access_token;}
function sql(query){
 const r=spawnSync(process.execPath,[CLI,'db','query','--linked','--project-ref',REF,query],{encoding:'utf8',timeout:120000}),out=String(r.stdout||''),at=out.indexOf('{');
 if(r.status!==0||at<0)throw new Failed('SQL on dev failed: '+String(r.stderr||out).split('\n').filter(l=>l.trim()&&!/new version|recommend/i.test(l)).slice(-2).join(' ').slice(0,300));
 return JSON.parse(out.slice(at)).rows||[];
}

// A statement that ends with an error, so that nothing of it stays: what it said.
const trial=query=>{const r=spawnSync(process.execPath,[CLI,'db','query','--linked','--project-ref',REF,query],{encoding:'utf8',timeout:120000});need(r.status!==0,'the trial was not taken back');return String(r.stdout||'')+String(r.stderr||'');};

// --- Temporary accounts, made the way the portal makes them ------------------------------------------------------------
async function createCoach(){
 const pw=password(),username=`live-${RUN}-coach`,made=await must(admin('POST','/auth/v1/admin/users',{json:{email:username+'@accounts.panda.invalid',password:pw,email_confirm:true}}),'create the temporary coach'),id=made.id||made.user?.id;
 users.coach={id,username,pw};
 await must(admin('POST','/rest/v1/panda_accounts',{headers:{Prefer:'return=minimal'},json:{user_id:id,username,role:'coach',active:true,must_change_password:false}}),'register the temporary coach');
 users.coach.token=await signIn(username,pw);
}
// As "Add client" saves one: no plan at all. The coach makes them active, but for 'new'.
async function createClient(key,name,package_id){
 const first=password(),pw=password(),username=`live-${RUN}-${key}`;
 const profile={name,email:'',location:'',goal:'Strength',occupation:'',activity_level:'',preferences:'',allergies:'',limitations:'',sex:'Not specified',age:30,height:170,weight:70,goal_weight:70,package_id,program_id:'',nutrition_id:'',cardio_id:'',status:'onboarding',start_date:day(),end_date:day(90),checkin_day:'Monday',training_days:3,steps_target:8000,sleep_target:8,cardio_minutes:0,cardio_days:0,favorites:[],read_articles:[],onboarding:{profile:false,guidelines:false,plans:false}};
 const made=await must(as(users.coach,'POST','/functions/v1/panda-accounts',{json:{action:'create_client',profile,username,password:first}}),'create client '+key);
 users[key]={id:made.user_id,username,pw,name};const token=await signIn(username,first);
 const changed=await must(as({token},'POST','/functions/v1/panda-accounts',{json:{action:'change_password',current_password:first,password:pw}}),'set a password');
 users[key].token=changed.session?.access_token||await signIn(username,pw);
 if(key==='new')return;
 const [row]=await rows('clients','&id=eq.'+made.user_id);
 await must(rpc(users.coach,'panda_save',{changes:[{kind:'clients',id:made.user_id,data:{...row.data,status:'active'},revision:row.revision}],label:'Live test'}),'make active');
}
const rows=(kind,more='')=>must(admin('GET',`/rest/v1/panda_records?kind=eq.${kind}${more}&select=id,revision,data`),kind);
const record=async(kind,id)=>(await rows(kind,'&id=eq.'+id))[0]?.data;
// A plan that only a client of this run has, and that was not there before: the copy.
let plansBefore=null;const PLANS=['programs','nutrition_plans'];
async function dropCopies(){
 if(!plansBefore)return 0;let n=0;
 for(const kind of PLANS)for(const r of await rows(kind))if(!plansBefore[kind].has(r.id)&&copies.has(r.id)){await must(admin('DELETE',`/rest/v1/panda_records?kind=eq.${kind}&id=eq.${r.id}`),'delete the copy');n++;}
 return n;
}
const copies=new Set();
async function sweep(){let n=0;for(const r of await must(admin('GET','/rest/v1/panda_accounts?username=like.live-*&select=user_id,username'),'look for leftovers'))if(LEFTOVER.test(r.username)){await admin('DELETE','/auth/v1/admin/users/'+r.user_id);n++;}return n;}
async function cleanup(){
 const ids=Object.values(users).map(u=>u.id).filter(Boolean);
 // What a client of this run has now is a copy when it was not there before.
 if(plansBefore&&ids.length)for(const c of await rows('clients',`&id=in.(${ids.join(',')})`))for(const [k,kind] of [['program_id','programs'],['nutrition_id','nutrition_plans']])if(c.data[k]&&!plansBefore[kind].has(c.data[k]))copies.add(c.data[k]);
 for(const id of ids){const r=await admin('DELETE','/auth/v1/admin/users/'+id);if(!r.ok&&r.status!==404)console.log('  could not delete a live account: HTTP '+r.status);}
 const gone=await dropCopies();
 let left=(await must(admin('GET',`/rest/v1/panda_accounts?username=like.live-${RUN}-*&select=user_id`),'check accounts')).length;
 if(ids.length)for(const [t,c] of [['panda_days','client_id'],['panda_records','owner_id']])left+=(await must(admin('GET',`/rest/v1/${t}?${c}=in.(${ids.join(',')})&select=*`),'check '+t)).length;
 for(const id of ids)if((await admin('GET','/auth/v1/admin/users/'+id)).ok)left++;
 for(const id of copies)left+=(await must(admin('GET',`/rest/v1/panda_records?id=eq.${id}&select=id`),'check the copy')).length;
 if(left){failed++;console.log(`FAIL Clean-up left ${left} row(s) or sign-in(s)`);}else pass(`Clean-up: ${ids.length} temporary account(s) and ${gone} plan copy removed; no sign-in, record, day or plan of this run is left`);
}

// --- A phone and a finger -----------------------------------------------------------------------------------------------
async function phone(conn,user,language='en'){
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
 await page.send('Page.navigate',{url:PORTAL+'/'});const first=await run(login);
 return {...page,run,shot,tap,fill,calls,errors,first,me,home:()=>run(`if($('#modal').open)$('#modal [data-action="close"]').click();location.hash='#/coach';await until(()=>$('.need-list'),'the Overview');scrollTo(0,0);await wait(200);`)};
}
const WAIT=/Your coach is preparing your plan\./;

async function main(){
 console.log(`Live test of plans on dev (${REF}) and ${PORTAL} · run ${RUN}\n`);if(SHOTS)fs.mkdirSync(SHOTS,{recursive:true});
 let conn=null;const phones={};
 try{
  const left=await sweep();if(left)console.log(`Removed ${left} leftover live account(s) of an earlier run.`);
  need(sql("select to_regprocedure('panda_private.plan_waiting(uuid)') is not null o")[0].o,'migration 056 is not on dev (npm run db:push:dev)');
  plansBefore=Object.fromEntries(await Promise.all(PLANS.map(async k=>[k,new Map((await rows(k)).map(r=>[r.id,r.revision]))])));
  await createCoach();const made=await Promise.allSettled([['starter','Sara Live','essential'],['pro','Omar Live','nutrition_only'],['elite','Lina Live','coaching'],['new','Adam Live','coaching']].map(x=>createClient(...x))),wrong=made.find(x=>x.reason);if(wrong)throw wrong.reason;
  const {coach,starter,pro,elite,new:fresh}=users,BY=[['starter',starter],['pro',pro],['elite',elite]];
  for(const u of [starter,pro,elite,fresh]){const c=await record('clients',u.id);need(!c.program_id&&!c.nutrition_id&&!c.cardio_id,u.name+' got a plan');need(!((await record('supplements',u.id))?.items||[]).length,u.name+' got supplements');}
  sql(`update public.panda_accounts set created_at=now()-interval '3 days' where user_id='${elite.id}' returning 1`);
  await must(rpc(fresh,'panda_save',{changes:[{kind:'client_intake',id:fresh.id,data:filled(fresh.id,'submitted'),revision:0}],label:'Live test'}),'send the intake');
  conn=await launchChrome();

  // 1. The client's pages, for each package, at the same time.
  const seen=await Promise.allSettled(BY.map(async([name,u])=>{
   const q=phones[name]=await phone(conn,u),eats=name!=='starter';await q.run(`location.hash='#/dashboard';await until(()=>$('.today-ring'),'the day');`);
   for(const r of ['dashboard','training',...(eats?['nutrition']:[])]){const r_=await q.run(`location.hash='#/${r}';await until(()=>PandaPortal.getRoute()==='${r}'&&$('[data-plan-waiting]'),'the notice on ${r}');scrollTo(0,0);await wait(200);const w=document.documentElement;return {text:text('#main'),wide:w.scrollWidth-w.clientWidth};`);need(WAIT.test(r_.text)&&!/undefined|NaN/.test(r_.text)&&r_.wide<=1,`${name} ${r}: ${JSON.stringify(r_)}`);await q.shot(`1-${name}-${r}`);}
   await q.run(`location.hash='#/dashboard';await until(()=>PandaPortal.getRoute()==='dashboard'&&$('.today-ring'),'Today');if($('[data-today=workout]')||$('[data-today=meal]'))throw Error('a workout or meal to tick');`);
   await q.tap('[data-today=open][data-key=steps]');await q.tap('[data-today=add][data-key=steps]');if(eats)await q.tap('[data-today=add][data-key=water]');
   await q.run(`const press=k=>$('[data-today=add][data-key='+k+']').click();for(let i=0;i<7;i++)press('steps');if(${eats})for(let i=0;i<14&&$('.today-ring strong').textContent!=='100%';i++)press('water');if($('.today-ring strong').textContent!=='100%')throw Error('the day is '+$('.today-ring strong').textContent);await until(()=>!PandaToday.waiting,'saved');`);
   const t=(await must(rpc(u,'panda_today'),'the day')).today;need(t.score===100&&!t.plan.workout&&!t.plan.meals&&t.plan.steps===8000&&(!eats||Number(t.plan.water)===3),name+': '+JSON.stringify(t).slice(0,300));
   for(const r of ['library','messages','health','progress','settings'])await q.run(`location.hash='#/${r}';await until(()=>PandaPortal.getRoute()==='${r}'&&$('#main h1'),'${r}');await wait(150);if(/Page not found|undefined|NaN/.test(text('#main')))throw Error('${r}: '+text('#main').slice(0,200));`);
   await q.run(`location.hash='#/library';(await until(()=>$('#main [data-action="exercise"]'),'an exercise')).click();await until(()=>$('#modal').open||PandaPortal.getRoute()!=='library','it opens');if($('#modal').open)$('#modal [data-action="close"]').click();`);
   await q.run(`location.hash='#/messages?peer=${coach.id}';const x=await until(()=>{const x=$('[data-chat-text]');return x&&!x.disabled&&x;},'the conversation');x.value='Hello from ${name}';x.dispatchEvent(new Event('input',{bubbles:true}));`);await q.tap('[data-chat-send]');await q.run(`await until(()=>/Hello from ${name}/.test(text('[data-chat-log]')),'sent');`);
  })),bad=seen.find(x=>x.reason);if(bad)throw bad.reason;
  pass('Starter, Pro and Elite without a plan: "Your coach is preparing your plan" on Today, Train and Eat; steps and water make a full day in the database; library, messages, health, progress and settings work');

  // 2. The coach: who needs a plan, and the intake.
  const p=phones.coach=await phone(conn,coach),row=u=>`#main [data-client-row="${u.id}"]`,why=u=>p.run(`await PandaCloud.refresh();location.hash='#/coach';await until(()=>$('.need-list'),'the Overview');await wait(600);return $('${row(u)}')?.querySelector('.client-why')?.innerText||'';`);
  await p.run(`await until(()=>/3 days/.test(text('${row(elite)}')),'how long Elite waits');`);
  for(const [u,re] of [[elite,/^Needs a plan · waiting 3 days/],[starter,/^Needs a plan · since today/],[pro,/^Needs a plan · since today/],[fresh,/Intake to check/]]){const w=await why(u);need(re.test(w),`${u.name}: "${w}"`);}
  await p.run(`$('${row(elite)}').scrollIntoView({block:'center'});`);await p.shot('2-overview');
  await p.run(`location.hash='#/client?id=${fresh.id}';await until(()=>$('.client-reasons [data-action="client-activate"]'),'the button on the client page');scrollTo(0,0);`);await p.shot('3-intake-client-page');
  need((await record('clients',fresh.id)).status==='onboarding','active too early');
  await p.run(`location.hash='#/coach';await until(()=>$('${row(fresh)} [data-action="client-activate"]'),'the button on Overview');$('${row(fresh)}').scrollIntoView({block:'center'});`);await p.shot('4-intake-overview');
  await p.tap(`${row(fresh)} [data-action="client-activate"]`);await p.run(`await wait(400);if($('#modal').open)throw Error('asked: '+text('#modal'));await until(()=>!/Intake to check/.test(text('${row(fresh)}')),'checked');`);
  need((await record('clients',fresh.id)).status==='active','not active');need(/^Needs a plan/.test(await why(fresh)),'still waits for a plan');
  pass('Overview says "Needs a plan" and for how long; a client whose intake is in stays in "Needs you today" until "Intake checked, make active" is pressed, one tap, and then still needs a plan');

  // 3. Assign a plan. The alert is tried in a transaction that is taken back, so no message goes to a real push service.
  const said=trial(`do $$ declare n int; begin insert into panda_private.push_subscriptions(user_id,session_id,endpoint,p256dh,auth,events) values('${elite.id}','${elite.id}','https://fcm.googleapis.com/live-${RUN}','B'||repeat('a',86),repeat('a',22),'{plan}'); update public.panda_records set data=data||'{"program_id":"plan_strength"}',revision=revision+1 where kind='clients' and id='${elite.id}'; select count(*) into n from panda_private.push_queue where user_id='${elite.id}' and event='plan' and 'training'=any(pages); raise exception 'ALERTS=%',n; end $$`);
  need(/ALERTS=1/.test(said),'the alert: '+said.slice(-300));need(!(await record('clients',elite.id)).program_id,'the trial was not taken back');
  const choose=async(u,values,name)=>{await p.run(`location.hash='#/client?id=${u.id}';await until(()=>$('.client-reasons [data-action="client-plans"]'),'the button to choose a plan');scrollTo(0,0);`);if(name)await p.shot(name+'-needs-plan');await p.tap('.client-reasons [data-action="client-plans"]');await p.fill('#modal [data-form="client-plans"]',values);if(name)await p.shot(name+'-choose');await p.tap('#modal [data-form="client-plans"] [type="submit"]');await p.run(`await until(()=>!$('#modal').open&&!PandaCloud.busy,'saved');`);};
  await choose(elite,{nutrition_id:'nutrition_balanced'},'5');need(/^Needs a plan/.test(await why(elite)),'a nutrition plan alone ended the waiting');
  await choose(elite,{program_id:'plan_strength'});await choose(starter,{program_id:'plan_strength'});await choose(pro,{program_id:'plan_strength',nutrition_id:'nutrition_balanced'});
  for(const [name,u] of BY){need(!/Needs a plan/.test(await why(u)),name+' still needs a plan');const q=phones[name];for(const r of ['training',...(name==='starter'?[]:['nutrition'])])await q.run(`await PandaCloud.refresh();location.hash='#/${r}';await until(()=>PandaPortal.getRoute()==='${r}'&&$('#main h1')&&!$('[data-plan-waiting]'),'the plan on ${r}');scrollTo(0,0);`);await q.shot('6-'+name+'-plan');}
  pass('A nutrition plan alone does not end "Needs a plan", a training plan does, for all three packages; the client gets one alert and sees the plan');

  // 4. A plan that several clients use.
  await p.send('Emulation.setDeviceMetricsOverride',{width:1366,height:900,deviceScaleFactor:1,mobile:false});
  const open=`location.hash='#/plans';(await until(()=>$('#main [data-action="plan-edit"][data-id="plan_strength"]'),'the plan')).click();await until(()=>$('[data-plan-users]'),'who uses it');`;
  const many=await p.run(open+`scrollTo(0,0);return {text:text('[data-plan-users]'),all:text('[data-plan-users] p'),buttons:all('[data-action="plan-copy-for"]').length};`);
  for(const [,u] of BY)need(many.all.includes(u.name),u.name+' is not in the list');need(/Your changes apply to all of them when you save/.test(many.text)&&many.buttons>=3,JSON.stringify(many));await p.shot('7-shared-plan');
  await p.run(`const d=$('[data-plan-users] details');if(d)d.open=true;const x=$('[data-path="sessions.0.name"]');x.value='Only for Lina';x.dispatchEvent(new Event('input',{bubbles:true}));$('[data-action="plan-copy-for"][data-id="${elite.id}"]').click();await until(()=>!PandaCloud.busy&&$('[data-plan-users]')&&/apply to this client/.test(text('[data-plan-users]')),'the copy');scrollTo(0,0);`);await p.shot('8-copy');
  const mine=(await record('clients',elite.id)).program_id;need(mine!=='plan_strength'&&!plansBefore.programs.has(mine),'no copy');copies.add(mine);const copy=await record('programs',mine);need(copy.sessions[0].name==='Only for Lina'&&copy.status==='published','the copy: '+copy.sessions[0].name);
  need((await record('clients',starter.id)).program_id==='plan_strength'&&(await record('clients',pro.id)).program_id==='plan_strength','another client changed');
  const after=new Map((await rows('programs')).map(r=>[r.id,r.revision]));for(const [id,rev] of plansBefore.programs)need(after.get(id)===rev,'a plan of dev changed: '+id);
  await p.run(`PandaPortal.resetView(false);location.hash='#/plans';const b=await until(()=>$('#main [data-action="plan-new"]'),'Create plan');b.click();await until(()=>PandaPortal.getRoute()==='editor'&&$('[data-form="editor"]'),'the editor');`);
  const blank=await p.run(`await wait(300);scrollTo(0,0);return {name:$('[data-path="name"]').value,desc:$('[data-path="description"]')?.value||'',notes:$('[data-path="notes"]')?.value||'',rows:all('.editor-exercise-preview,.food-editor-row').length};`);need(blank.name==='New training plan'&&!blank.desc&&!blank.notes&&!blank.rows,'"Create plan": '+JSON.stringify(blank));await p.shot('9-create-plan');await p.run(`PandaPortal.resetView(false);location.hash='#/all-plans';await until(()=>$('[data-standard-plans]'),'the list');$('[data-standard-plans]').open=true;`);need(await p.run(`return $('[data-standard-plans]').textContent.includes('${starter.name}');`),'the list of standard plans');
  pass('The editor shows who uses a shared plan; "Make a copy for this client" changes one client only and no plan on dev; "Create plan" is empty; the list of standard plans is there');

  // 5. In Arabic.
  const ar=phones.arabic=await phone(conn,fresh,'ar');for(const r of ['dashboard','training','nutrition']){await ar.run(`location.hash='#/${r}';await until(()=>PandaPortal.getRoute()==='${r}'&&$('[data-plan-waiting]'),'${r}');scrollTo(0,0);if(/[A-Za-z]{3,}/.test(text('[data-plan-waiting]')))throw Error('English');`);await ar.shot('ar-'+r);}
  const arc=phones.arabicCoach=await phone(conn,coach,'ar');await arc.run(`await until(()=>$('${row(fresh)} .client-why'),'the client');await wait(600);const w=text('${row(fresh)} .client-why');if(/[A-Za-z]{3,}/.test(w))throw Error('English: '+w);$('${row(fresh)}').scrollIntoView({block:'center'});`);await arc.shot('ar-overview');
  for(const [n,d] of Object.entries(phones))need(!d.errors.length,`script error on ${n}: ${d.errors[0]}`);
  pass('The same in Arabic, and no script error on any page');
 }catch(err){failed++;console.log('FAIL '+(err&&err.message||err));}
 finally{if(conn)await conn.close();try{await cleanup();}catch(err){failed++;console.log('FAIL Clean-up: '+(err&&err.message||err));}}
 console.log(`\n${passed} passed, ${failed} failed.`);process.exitCode=failed?1:0;
}
main();
