// Live test of plans made on the client's page, on the DEV project: npm run test:live:client-plans:dev
// (scripts/target.mjs, which refuses production). Needs the deployed dev portal with migration 057, the dev secret key in
// .env.local and Google Chrome.
//
// It creates a temporary coach and clients (live-<run>-plancoach|nia|omar|bea|uma), and goes the coach's way on a phone: choose,
// create, copy, delete, lost connection, two devices. It counts the taps and checks in the database what was saved. The plans on dev
// are only read. The plans it makes belong to its clients, and go with them: that is part of the test.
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
if(!REF||!URL_||!PUBLIC||!SECRET||!PORTAL||!CLI){console.error('Run this through npm run test:live:client-plans:dev.');process.exit(1);}
if(new URL(URL_).host!==REF+'.supabase.co'){console.error('The Supabase URL does not belong to '+REF+'. Nothing was done.');process.exit(1);}
const RUN=crypto.randomBytes(3).toString('hex'),LEFTOVER=/^live-[0-9a-f]{6}-(plancoach|nia|omar|bea|uma)$/;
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
 const pw=password(),username=`live-${RUN}-plancoach`,made=await must(admin('POST','/auth/v1/admin/users',{json:{email:username+'@accounts.panda.invalid',password:pw,email_confirm:true}}),'create the temporary coach'),id=made.id||made.user?.id;
 users.coach={id,username,pw};
 await must(admin('POST','/rest/v1/panda_accounts',{headers:{Prefer:'return=minimal'},json:{user_id:id,username,role:'coach',active:true,must_change_password:false}}),'register the temporary coach');
 users.coach.token=await signIn(username,pw);
}
// As "Add client" saves one: no plan at all. Uma is an active client with a plan already.
async function createClient(key,name,package_id){
 const first=password(),pw=password(),username=`live-${RUN}-${key}`;
 const profile={name,email:'',location:'',goal:'Strength',occupation:'',activity_level:'',preferences:'',allergies:'',limitations:'',sex:'Not specified',age:30,height:170,weight:70,goal_weight:null,package_id,program_id:'',nutrition_id:'',cardio_id:'',status:'onboarding',start_date:day(),end_date:day(90),checkin_day:'Monday',training_days:3,steps_target:8000,sleep_target:8,cardio_minutes:0,cardio_days:0,favorites:[],read_articles:[],onboarding:{profile:false,guidelines:false,plans:false}};
 const made=await must(as(users.coach,'POST','/functions/v1/panda-accounts',{json:{action:'create_client',profile,username,password:first}}),'create client '+key);
 users[key]={id:made.user_id,username,pw,name};const token=await signIn(username,first);
 const changed=await must(as({token},'POST','/functions/v1/panda-accounts',{json:{action:'change_password',current_password:first,password:pw}}),'set a password');
 users[key].token=changed.session?.access_token||await signIn(username,pw);
 if(key!=='uma')return;
 const [row]=await rows('clients','&id=eq.'+made.user_id);
 await must(rpc(users.coach,'panda_save',{changes:[{kind:'clients',id:made.user_id,data:{...row.data,status:'active',program_id:'plan_strength'},revision:row.revision}],label:'Live test'}),'make active');
}
const rows=(kind,more='')=>must(admin('GET',`/rest/v1/panda_records?kind=eq.${kind}${more}&select=id,revision,data`),kind);
const record=async(kind,id)=>(await rows(kind,'&id=eq.'+id))[0]?.data;
// The plans of this run: each belongs to one of its clients. A template it makes carries the run in its name.
const PLANS=['programs','nutrition_plans','supplement_templates'];
const owned=async id=>(await Promise.all(PLANS.map(async k=>(await rows(k,`&data->>client_id=eq.${id}`)).map(r=>({kind:k,...r}))))).flat();
async function sweep(){let n=0;for(const r of await must(admin('GET','/rest/v1/panda_accounts?username=like.live-*&select=user_id,username'),'look for leftovers'))if(LEFTOVER.test(r.username)){await admin('DELETE','/auth/v1/admin/users/'+r.user_id);n++;}return n;}
async function cleanup(){
 const ids=Object.values(users).map(u=>u.id).filter(Boolean);
 for(const id of ids){const r=await admin('DELETE','/auth/v1/admin/users/'+id);if(!r.ok&&r.status!==404)console.log('  could not delete a live account: HTTP '+r.status);}
 let n=0;for(const r of await rows('programs',`&data->>name=like.*${RUN}*`)){await must(admin('DELETE',`/rest/v1/panda_records?kind=eq.programs&id=eq.${r.id}`),'delete the template');await admin('DELETE',`/rest/v1/panda_records?kind=eq.plan_history&id=like.*programs:${r.id}`);n++;}
 let left=(await must(admin('GET',`/rest/v1/panda_accounts?username=like.live-${RUN}-*&select=user_id`),'check accounts')).length;
 if(ids.length)for(const [t,c] of [['panda_days','client_id'],['panda_records','owner_id']])left+=(await must(admin('GET',`/rest/v1/${t}?${c}=in.(${ids.join(',')})&select=*`),'check '+t)).length;
 for(const id of ids){if((await admin('GET','/auth/v1/admin/users/'+id)).ok)left++;left+=(await owned(id)).length;}
 if(left){failed++;console.log(`FAIL Clean-up left ${left} row(s) or sign-in(s)`);}else pass(`Clean-up: ${ids.length} temporary account(s) and ${n} template removed, their own plans went with them; nothing of this run is left`);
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

async function main(){
 console.log(`Live test of plans from the client page on dev (${REF}) and ${PORTAL} · run ${RUN}\n`);if(SHOTS)fs.mkdirSync(SHOTS,{recursive:true});
 let conn=null;const phones={};
 try{
  const left=await sweep();if(left)console.log(`Removed ${left} leftover live account(s) of an earlier run.`);
  need(sql("select to_regprocedure('public.panda_delete_plan(text,text,text[])') is not null o")[0].o,'migration 057 is not on dev (npm run db:push:dev)');
  const before=new Map((await Promise.all(PLANS.map(k=>rows(k)))).flat().map(r=>[r.id,r.revision]));
  await createCoach();const made=await Promise.allSettled([['nia','Nia Live','coaching'],['omar','Omar Plan','coaching'],['bea','Bea Live','essential'],['uma','Uma Live','essential']].map(x=>createClient(...x))),wrong=made.find(x=>x.reason);if(wrong)throw wrong.reason;
  const {coach,nia,omar,bea,uma}=users,cl=u=>record('clients',u.id),prog=id=>record('programs',id);
  const answers=(u,health)=>{const d=filled(u.id,'submitted');d.personal={neck_cm:35,waist_cm:80,name:u.name,sex:'Female',age:31,height:168,weight:64,goal:'Get strong',goal_weight:null};if(!health){d.medical.conditions.back_pain=false;d.medical.injuries_past_5_years={present:false,details:''};}return d;};
  const send=(u,health)=>must(rpc(u,'panda_save',{changes:[{kind:'client_intake',id:u.id,data:answers(u,health),revision:0}],label:'Live test'}),'send the intake');
  await send(bea,false);await send(nia,true);conn=await launchChrome();const p=phones.coach=await phone(conn,coach);
  const page=u=>p.run(`await PandaCloud.refresh();location.hash='#/client?id=${u.id}&part=plans';await until(()=>PandaPortal.getRoute()==='client'&&$('[data-plan-kind=training] [data-client="${u.id}"]'),'the client page');await wait(300);`),idle=(what='saved')=>p.run(`await until(()=>!$('#modal').open&&!PandaCloud.busy,${JSON.stringify(what)}).catch(err=>{throw Error(err.message.slice(0,60)+' · window: '+($('#modal').open?text('#modal').slice(0,300):'closed')+' · message: '+$('#toast')?.textContent);});`),taps=async f=>{const n=p.me.taps;await f();return p.me.taps-n;};
  const reason='.client-reasons [data-action="plan-choose"]',give='#modal [data-action="plan-give"][data-id="plan_strength"]',own='[data-plan-kind=training] [data-action="plan-own-new"]';

  // 1. The first plan, without and with health answers.
  await page(bea);await p.run(`if($('[data-action="client-activate"]'))throw Error('an extra button');scrollTo(0,0);`);await p.shot('1-client-page');
  const simple=await taps(async()=>{await p.tap(reason);await p.run(`await until(()=>$('#modal [data-plan-chooser]'),'the plans');`);await p.shot('2-choose-a-plan');await p.tap(give);await idle();});
  let c=await cl(bea);need(c.status==='active'&&c.program_id==='plan_strength'&&c.goal_weight===null,'Bea: '+JSON.stringify([c.status,c.program_id,c.goal_weight]));need(simple===2,simple+' taps');
  await page(nia);const health=await taps(async()=>{await p.tap(reason);await p.tap(give);await p.run(`await until(()=>$('#modal [data-activate-flag]'),'the health answers');`);need((await cl(nia)).program_id==='','saved too early');await p.shot('3-health-answers');await p.tap('#modal [name="read"]');await p.tap('#modal [type="submit"]');await idle();});
  c=await cl(nia);need(c.status==='active'&&c.program_id==='plan_strength'&&!!c.intake_read,'Nia: '+c.status);need(health===4,health+' taps');
  pass(`From the client page to an assigned plan and an active client: ${simple} taps, ${health} with health answers to confirm; no goal weight needed`);

  // 2. A plan of his own for Omar, whose intake is not in.
  await page(omar);await p.tap(own);await p.run(`await until(()=>/Plan for Omar Plan/.test(text('[data-plan-client]')),'the editor');const x=$('[data-path="name"]');x.value='Push and pull';x.dispatchEvent(new Event('input',{bubbles:true}));$('[data-action="pick-exercise"]').click();(await until(()=>$('#modal [data-action="picker-add"]'),'an exercise')).click();await wait(300);if($('#modal').open)PandaUI.close();await wait(300);scrollTo(0,0);`);await p.shot('4-editor-for-client');
  await p.tap('.editor-save [data-action="editor-draft"]');await p.run(`await until(()=>PandaPortal.getRoute()==='client'&&!PandaCloud.busy,'back at the client');`);
  let mine=await owned(omar.id);need(mine.length===1&&mine[0].data.status==='draft'&&mine[0].data.name==='Push and pull','the draft');need((await cl(omar)).program_id==='','a draft was assigned');const id=mine[0].id;
  need(!(await must(as(omar,'GET',`/rest/v1/panda_records?id=eq.${id}&select=id`),'read as the client')).length,'the client can read a draft');await p.run(`$('[data-plan-kind=training]').scrollIntoView();`);await p.shot('5-draft-on-client-page');
  await p.tap('[data-plan-draft] [data-action="plan-edit"]');await p.tap('.editor-save [data-action="editor-assign"]');await p.run(`await until(()=>PandaPortal.getRoute()==='client'&&!PandaCloud.busy,'back at the client');`);
  c=await cl(omar);need(c.program_id===id&&c.status==='onboarding','Omar: '+c.status);
  const q=phones.omar=await phone(conn,omar);const home=await q.run(`location.hash='#/dashboard';await until(()=>$('[data-intake-reminder]')&&PandaPortal.getRoute()==='dashboard','the reminder');scrollTo(0,0);return text('#main');`);need(/a few answers from you/.test(home)&&!/undefined|NaN/.test(home),home.slice(0,200));await q.shot('6-reminder-on-today');
  await q.run(`location.hash='#/training';await until(()=>PandaPortal.getRoute()==='training'&&$('#main h1')&&!$('[data-plan-waiting]'),'the plan');location.hash='#/intake?step=1';const x=await until(()=>$('[name="goal_weight"]'),'the goal weight');if(x.required)throw Error('required');x.scrollIntoView({block:'center'});`);await q.shot('7-goal-weight-optional');
  pass('A new plan for one client: a draft stays hidden, "Save and assign" goes back to the client; without an intake the client stays in onboarding, sees the plan and a gentle reminder, and the goal weight is optional');

  // 3. The intake arrives afterwards, with a health answer.
  await send(omar,true);const row=u=>`#main [data-client-row="${u.id}"]`;await p.run(`await PandaCloud.refresh();location.hash='#/coach';await until(()=>/Health answer: check the plan/.test(text('${row(omar)}')),'the warning');$('${row(omar)}').scrollIntoView({block:'center'});`);await p.shot('8-check-the-plan');
  await page(omar);await p.tap('.client-reasons [data-action="client-activate"]');await p.tap('#modal [name="read"]');await p.tap('#modal [type="submit"]');await idle();c=await cl(omar);need(c.status==='active'&&c.program_id===id,'Omar: '+c.status);
  pass('An intake that arrives after the plan, with a health answer: "Health answer: check the plan", until the coach confirms and presses "Make active"');

  // 4. Nobody else gets his plan, also not past the page.
  const nr=(await rows('clients','&id=eq.'+nia.id))[0],no=await rpc(coach,'panda_save',{changes:[{kind:'clients',id:nia.id,data:{...nr.data,program_id:id},revision:nr.revision}],label:'Live test'});need(!no.ok&&/belongs to another client/.test(no.text),'the database took it: '+no.text.slice(0,200));
  await p.run(`await PandaCloud.refresh();location.hash='#/plans';await until(()=>$('[data-plan-search]'),'the plans');const x=$('[data-plan-search]');x.value='omar plan';x.dispatchEvent(new Event('input',{bubbles:true}));await wait(200);if(all('[data-plan-cards] article').length!==1||!/For: Omar Plan/.test(text('[data-plan-cards]')))throw Error(text('[data-plan-cards]'));scrollTo(0,0);`);await p.shot('9-plans-for-omar');
  await page(nia);await p.tap('[data-plan-kind=training] [data-action="plan-choose"]');await p.run(`const d=await until(()=>$('#modal .plan-others'),'plans of others');d.open=true;const x=$('[data-plan-option="${id}"]');if(x.querySelector('[data-action="plan-give"]'))throw Error('can be assigned');x.scrollIntoView({block:'center'});`);await p.shot('10-clean-copy');
  await p.tap(`#modal [data-plan-option="${id}"] [data-action="plan-take"]`);await p.run(`await until(()=>/Plan for Nia Live/.test(text('[data-plan-client]')),'the copy');`);await p.tap('.editor-save [data-action="editor-assign"]');await p.run(`await until(()=>PandaPortal.getRoute()==='client'&&!PandaCloud.busy,'assigned');`);
  c=await cl(nia);need(c.program_id!==id&&(await prog(c.program_id)).client_id===nia.id&&!/Omar/.test(JSON.stringify(await prog(c.program_id))),'the clean copy');
  await p.tap('[data-plan-kind=training] .plan-now [data-action="plan-edit"]');await p.run(`const x=await until(()=>$('[data-path="name"]'),'the editor');x.value='Template ${RUN}';x.dispatchEvent(new Event('input',{bubbles:true}));$('[data-action="editor-template"]').click();await until(()=>PandaServices.get().programs.some(p=>p.name==='Template ${RUN}'&&!p.client_id&&p.status==='draft')&&!PandaCloud.busy,'the template');PandaPortal.resetView(false);PandaClientPlans.forget();`);
  pass('A plan of one client: refused for another client by the database, found by the client\'s name, offered as a clean copy; "Also save as a template" works');

  // 5. The page closes while he types, and another device saves first.
  const edit=async()=>{await page(omar);await p.tap('[data-plan-kind=training] .plan-now [data-action="plan-edit"]');await p.run(`await until(()=>$('[data-form="editor"]'),'the editor');`);},type=v=>p.run(`const x=$('[data-path="name"]');x.value=${JSON.stringify(v)};x.dispatchEvent(new Event('input',{bubbles:true}));`);
  await edit();await type('Typed before the page closed');await p.send('Page.navigate',{url:'about:blank'});await new Promise(r=>setTimeout(r,1500));await p.send('Page.navigate',{url:PORTAL+'/#/all-plans'});
  await p.run(`await until(()=>window.PandaCloud?.ready&&$('#main h1')||$('[data-auth-form="login"]'),'the portal',120000);if(!PandaCloud.ready){const f=$('[data-auth-form="login"]');for(const [k,v] of Object.entries({username:${JSON.stringify(coach.username)},password:${JSON.stringify(coach.pw)}}))f.elements.namedItem(k).value=v;f.requestSubmit();await until(()=>PandaCloud.ready&&$('#main h1'),'signed in',120000);}location.hash='#/all-plans';await until(()=>$('[data-plan-kept]'),'what was kept');scrollTo(0,0);`);await p.shot('11-kept');
  await p.tap('[data-action="kept-open"]');await p.run(`await until(()=>$('[data-path="name"]')?.value==='Typed before the page closed','what was typed');`);
  const r=(await rows('programs','&id=eq.'+id))[0];await must(rpc(coach,'panda_save',{changes:[{kind:'programs',id,data:{...r.data,name:'From the other device',version:r.data.version+1},revision:r.revision}],label:'Live test'}),'save on another device');
  await p.tap('.editor-save button');await p.run(`await until(()=>$('[data-plan-conflict]'),'the two versions');scrollTo(0,0);$('[data-plan-conflict]').scrollIntoView({block:'center'});`);need((await prog(id)).name==='From the other device','overwritten');await p.shot('12-two-devices');
  await p.tap('[data-action="editor-split"]');await p.tap('.editor-save [data-action="editor-draft"]');await p.run(`await until(()=>PandaPortal.getRoute()==='client'&&!PandaCloud.busy,'saved apart');`);mine=await owned(omar.id);need(mine.length===2&&mine.some(x=>x.data.status==='draft'&&x.data.name==='Typed before the page closed')&&mine.some(x=>x.id===id&&x.data.name==='From the other device'),'both are there');
  pass('What is typed survives a closed page; when another device saved first nothing is overwritten, and both versions are kept');

  // 6. An upgrade, and the end of a plan.
  const ur=(await rows('clients','&id=eq.'+uma.id))[0];await must(rpc(coach,'panda_save',{changes:[{kind:'clients',id:uma.id,data:{...ur.data,package_id:'nutrition_only'},revision:ur.revision}],label:'Live test'}),'the upgrade');
  await page(uma);await p.run(`if(!/Needs a nutrition plan/.test(text('.client-reasons')))throw Error(text('.client-reasons'));scrollTo(0,0);`);await p.shot('13-needs-nutrition');
  await p.run(`await PandaCloud.refresh();location.hash='#/plans';const b=await until(()=>$('#main [data-action="plan-delete"][data-id="${(await cl(nia)).program_id}"]'),'delete');b.scrollIntoView({block:'center'});b.click();await until(()=>/This plan is used by \\(1\\): Nia Live/.test(text('#modal')),'who uses it');`);await p.shot('14-delete-plan');await p.tap('#modal .btn.danger');await idle('deleted');need((await cl(nia)).program_id==='','still assigned');
  pass('After an upgrade: "Needs a nutrition plan"; deleting a plan shows who uses it first');

  // 7. In Arabic, then the client and his plans go.
  const ar=phones.arabic=await phone(conn,coach,'ar');for(const [name,go,scope] of [['ar-client',`location.hash='#/client?id=${omar.id}&part=plans';await until(()=>$('[data-plan-kind=training]'),'plans');$('[data-plan-kind=training]').scrollIntoView();`,'[data-plan-kind=training] .btn'],['ar-choose',`$('[data-plan-kind=training] [data-action="plan-choose"]').click();await until(()=>$('#modal .plan-option'),'the plans');`,'#modal .plan-option .btn'],['ar-editor',`PandaUI.close();await wait(500);$('[data-plan-kind=training] [data-action="plan-own-new"]').click();await until(()=>$('[data-plan-client]'),'the editor');scrollTo(0,0);`,'.editor-save .btn']]){await ar.run(go+`await wait(300);const en=all(${JSON.stringify(scope)}).map(x=>x.textContent).filter(x=>/[A-Za-z]{3,}/.test(x));if(en.length)throw Error('English: '+en[0]);`);await ar.shot(name);}
  await p.run(`await PandaCloud.refresh();location.hash='#/client?id=${omar.id}';(await until(()=>$('#main [data-action="account-access"]'),'login')).click();const d=await until(()=>$('#modal [data-plans-gone]'),'the plans that go too');if(!/From the other device/.test(d.textContent))throw Error(d.textContent);d.scrollIntoView({block:'center'});`).catch(async()=>{await p.run(`for(const d of all('[data-client-part]'))d.open=true;(await until(()=>$('#main [data-action="account-access"]'),'login')).click();const d=await until(()=>$('#modal [data-plans-gone]'),'the plans that go too');for(let x=d;x;x=x.parentElement)if(x.tagName==='DETAILS')x.open=true;d.scrollIntoView({block:'center'});`);});await p.shot('15-delete-client');
  await p.run(`const f=$('#modal [data-auth-form="delete-client"]');f.elements.namedItem('confirm_name').value='Omar Plan';f.requestSubmit();await until(()=>!$('#modal').open,'deleted',60000);`);need(!(await owned(omar.id)).length&&!(await cl(omar)),'something of Omar is left');need((await prog('plan_strength')),'a template went too');
  const after=new Map((await Promise.all(PLANS.map(k=>rows(k)))).flat().map(r=>[r.id,r.revision]));for(const [k,rev] of before)need(after.get(k)===rev,'a plan of dev changed: '+k);
  for(const [n,d] of Object.entries(phones))need(!d.errors.length,`script error on ${n}: ${d.errors[0]}`);
  pass('"Delete client and all data" names his plans and removes them; no other plan on dev changed; the same pages in Arabic, and no script error');
 }catch(err){failed++;console.log('FAIL '+(err&&err.message||err));}
 finally{if(conn)await conn.close();try{await cleanup();}catch(err){failed++;console.log('FAIL Clean-up: '+(err&&err.message||err));}}
 console.log(`\n${passed} passed, ${failed} failed.`);process.exitCode=failed?1:0;
}
main();
