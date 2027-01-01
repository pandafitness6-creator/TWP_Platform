// Live test of the coach's side on the DEV project: npm run test:live:coach:dev (scripts/target.mjs, which refuses
// production). Needs the deployed dev portal with migration 046, the dev secret key in .env.local and Google Chrome.
//
// It creates a temporary coach and clients (live-<run>-coach|quiet|review|fine|new) and does the coach's everyday tasks on a
// phone-sized screen by touching the screen where a finger would, so a button that is covered or off the screen fails. It
// counts the taps, checks in the database what was saved, and removes everything again, also after a failure. For the time
// it runs, the first day the scores count from is moved back, and the dev coach may see the temporary clients.
// PANDA_LIVE_SHOTS=<folder>: also saves screenshots. It prints PASS/FAIL lines and tap counts only: never a key, password or token.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {launchChrome,openPage} from '../scripts/demo/cdp.mjs';

const env=process.env;
const REF=env.PANDA_LIVE_REF||'',URL_=String(env.PANDA_LIVE_URL||'').replace(/\/$/,''),PUBLIC=env.PANDA_LIVE_PUBLIC_KEY||'',SECRET=env.PANDA_LIVE_SECRET_KEY||'',PORTAL=String(env.PANDA_LIVE_PORTAL||'').replace(/\/$/,''),CLI=env.PANDA_LIVE_SUPABASE_CLI||'',SHOTS=env.PANDA_LIVE_SHOTS||'';
if(!REF||!URL_||!PUBLIC||!SECRET||!PORTAL||!CLI){console.error('Run this through npm run test:live:coach:dev.');process.exit(1);}
if(new URL(URL_).host!==REF+'.supabase.co'){console.error('The Supabase URL does not belong to '+REF+'. Nothing was done.');process.exit(1);}
const RUN=crypto.randomBytes(3).toString('hex'),LEFTOVER=/^live-[0-9a-f]{6}-(coach|starter|pro|elite|new|quiet|review|fine)$/;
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
async function createClient(key,name,package_id){
 const first=password(),pw=password(),username=`live-${RUN}-${key}`;
 const profile={name,email:'',location:'',goal:'Strength',occupation:'',activity_level:'',preferences:'',allergies:'',limitations:'',sex:'Not specified',age:30,height:170,weight:70,goal_weight:70,package_id,program_id:'plan_strength',nutrition_id:'nutrition_balanced',status:'active',start_date:day(-30),end_date:day(90),checkin_day:'Monday',training_days:3,steps_target:8000,sleep_target:8,cardio_minutes:0,cardio_days:0,favorites:[],read_articles:[],onboarding:{profile:false,guidelines:false,plans:false}};
 const made=await must(as(users.coach,'POST','/functions/v1/panda-accounts',{json:{action:'create_client',profile,username,password:first}}),'create client '+key);
 users[key]={id:made.user_id,username,pw,name};const token=await signIn(username,first);
 const changed=await must(as({token},'POST','/functions/v1/panda-accounts',{json:{action:'change_password',current_password:first,password:pw}}),'set a password');
 users[key].token=changed.session?.access_token||await signIn(username,pw);
 const [row]=await must(admin('GET',`/rest/v1/panda_records?kind=eq.clients&id=eq.${made.user_id}&select=revision,data`),'read the profile');
 await must(rpc(users.coach,'panda_save',{changes:[{kind:'clients',id:made.user_id,data:{...row.data,status:'active',timezone:'Asia/Dubai',onboarding:{profile:true,guidelines:true,plans:true}},revision:row.revision}],label:'Live test'}),'complete the set-up');
}
async function dropPhotos(id){const list=await admin('POST','/storage/v1/object/list/progress-photos',{json:{prefix:id,limit:1000,offset:0}}),names=(Array.isArray(list.data)?list.data:[]).filter(o=>o.id).map(o=>id+'/'+o.name);if(names.length)await must(admin('DELETE','/storage/v1/object/progress-photos',{json:{prefixes:names}}),'delete the test photos');}
async function sweep(){let n=0;for(const r of await must(admin('GET','/rest/v1/panda_accounts?username=like.live-*&select=user_id,username'),'look for leftovers'))if(LEFTOVER.test(r.username)){await dropPhotos(r.user_id);await admin('DELETE','/auth/v1/admin/users/'+r.user_id);n++;}return n;}
// Finished days, yesterday first: a number is a logged day, null a day without a log.
const DAYS={quiet:[null,null,null,null,72,88,95,90,85,60],fine:[95,88,100,92,85,97,90,88,94,100],review:[90,85,88,95,92,86,90,91,84,90]};
let countsFrom=null;
function makeDays(){
 const values=Object.entries(DAYS).flatMap(([k,list])=>list.map((s,i)=>s===null?null:`('${users[k].id}'::uuid,${i+1},${s})`).filter(Boolean)).join(',');
 countsFrom=sql('select counts_from::text d from panda_private.overview_settings')[0].d;
 // One statement: the command line tool reads only the first result.
 sql(`with a as (update public.panda_accounts set created_at=now()-interval '20 days' where user_id in (${Object.keys(DAYS).map(k=>`'${users[k].id}'`).join(',')}) returning 1),h as (update panda_private.plan_assignments set from_at=null where client_id in (${Object.keys(DAYS).map(k=>`'${users[k].id}'`).join(',')}) returning 1),d as (insert into public.panda_days(client_id,day,workout,plan,score) select v.id,(now() at time zone 'Asia/Dubai')::date-v.back,true,'{"steps":8000}',v.score from (values ${values}) v(id,back,score) returning 1),s as (update panda_private.overview_settings set counts_from=current_date-60 where id=1 returning 1) select (select count(*) from a)+(select count(*) from d)+(select count(*) from s) n`);
}
async function cleanup(){
 if(countsFrom)sql(`update panda_private.overview_settings set counts_from='${countsFrom}' where id=1 returning counts_from`);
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
const TABS='coach clients messages all-plans sources';
// Every address the coach's side ever had, and what a notification opens.
const ADDRESSES=['coach','clients','clients?show=needs','plans','cardio-plans','meal-plans','supplements','recipes','foods','library','cardio-library','content','education','reviews','packages','invoices','contact','settings','sources','messages'];
// The client's answers to the intake, but for the consent. Made up.
function answers(uid){
 const no={present:false,details:''},lift={type:'unknown',value:null,unit:'kg',reps:null,estimated:false};
 return {id:uid,form_version:1,status:'draft',personal:{neck_cm:35,waist_cm:80,name:'Adam Live',sex:'Male',age:41,height:168,weight:64,goal:'Build strength'},
  medical:{conditions:null,conditions_confirmed:true,injuries_past_5_years:no,ongoing_aches:no,exercise_contraindications:no,medications:no},
  training:{experience_years:2,lifts:{squat:lift,bench_press:lift,deadlift:lift}},goals:{focus_muscles:['Back']},schedule:{days_per_week:3,minutes_per_session:60},equipment:null,other:{notes:''},consent:{health_data:null,language:null,wording:null,given_at:null}};
}

async function main(){
 console.log(`Live test of the coach's side on dev (${REF}) and ${PORTAL} · run ${RUN}\n`);if(SHOTS)fs.mkdirSync(SHOTS,{recursive:true});
 let conn=null;const counts={},phones={};
 try{
  const left=await sweep();if(left)console.log(`Removed ${left} leftover live account(s) of an earlier run.`);
  need(sql("select to_regprocedure('panda_private.validate_intake_personal(jsonb,boolean)') is not null o")[0].o,'migration 046 is not on dev (npm run db:push:dev)');
  await createCoach();const made=await Promise.allSettled([['quiet','Nora Live','coaching'],['review','Lina Live','coaching'],['fine','Omar Live','nutrition_only']].map(x=>createClient(...x))),wrong=made.find(x=>x.reason);if(wrong)throw wrong.reason;
  makeDays();const {coach,quiet,review,fine}=users,monday=(()=>{const d=new Date();d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7);return d.toISOString().slice(0,10);})();
  await must(rpc(review,'panda_save',{changes:[{kind:'checkins',id:'live_c_'+RUN,data:{id:'live_c_'+RUN,client_id:review.id,date:day(),week:monday,weight:70,adherence:90,energy:4,sleep_hours:7,sleep_quality:4,hunger:3,digestion:4,stress:2,training_days:3,training:'Good week',nutrition:'',wins:'',challenges:'',questions:'',status:'submitted',coach_feedback:''},revision:0}],label:'Live test'}),'a check-in');
  conn=await launchChrome();const p=phones.coach=await phone(conn,coach),row=u=>`[data-client-row="${u.id}"]`;
  const task=async(name,most,job,scrolls=true)=>{Object.assign(p.me,{taps:0,scrolls:0});await job();counts[name]=p.me.taps;need(p.me.taps<=most,`${name} took ${p.me.taps} taps, more than ${most}`);if(!scrolls)need(!p.me.scrolls,name+' needed scrolling');};
  const record=async(kind,id)=>(await must(admin('GET',`/rest/v1/panda_records?kind=eq.${kind}&id=eq.${id}&select=data`),kind))[0]?.data;
  const tab=r=>p.tap(`#mobile-nav [data-tab="${r}"]`),at=(r,what='#main h1')=>p.run(`await until(()=>PandaPortal.getRoute()===${JSON.stringify(r)}&&$(${JSON.stringify(what)}),${JSON.stringify(r)});`),close=()=>p.run(`if($('#modal').open){$('#modal [data-action="close"]').click();await until(()=>!$('#modal').open,'closed');await wait(300);}`);

  // 1. The Overview: who needs the coach, worst first, in the first screen.
  await p.run(`await until(()=>$('${row(quiet)}')&&$('${row(review)}'),'both clients');`);
  await task('find who needs help',0,async()=>{const r=await p.run(`const rows=all('#main .need-list [data-client-row]'),of=id=>rows.findIndex(x=>x.dataset.clientRow===id),red=rows.map(x=>!!x.querySelector('.light-red')),first=rows[0].getBoundingClientRect();return {quiet:of('${quiet.id}'),review:of('${review.id}'),fine:of('${fine.id}'),why:rows[of('${quiet.id}')].querySelector('.client-why').innerText,order:red.lastIndexOf(true)<(red.indexOf(false)+1||1e9),seen:first.top>=0&&first.bottom<innerHeight,drafts:!!$('#main [data-action="plan-draft"]')};`);
   need(r.quiet>=0&&r.quiet<r.review&&r.fine<0&&r.order&&r.seen&&/No log for 4 days/.test(r.why),'the list: '+JSON.stringify(r));});
  await p.shot('1-overview');need(await p.run(`return all('#mobile-nav a').map(a=>a.dataset.tab).join(' ');`)===TABS,'the tabs');
  await p.run(`$('.notification-btn').click();await until(()=>$('#modal').open,'the bell');if(/draft/i.test(text('#modal')))throw Error('drafts are in the bell');`);await p.shot('2-bell');await close();
  pass('The Overview shows only who needs the coach today, red first, each with one reason, without a tap or scrolling; no plan draft is in the bell');

  // 2. The daily tasks, with a finger.
  await task('review a check-in',2,async()=>{await p.tap(row(review)+' [data-action="review"]');await p.run(`await until(()=>$('#main [data-form="review"]')?.dataset.id==='live_c_${RUN}','the check-in');`);await p.fill('#main [data-form="review"]',{coach_feedback:'Well done'});await p.shot('3-review');await p.tap('#main [data-form="review"] [type="submit"]');await p.run(`await until(()=>$('#main [data-form="review"]')?.dataset.id!=='live_c_${RUN}','saved');`);});
  need((await record('checkins','live_c_'+RUN)).status==='reviewed','the review');await p.run(`location.hash='#/coach';await until(()=>!$('${row(review)}'),'the reviewed client leaves the list');`);
  await task('open the client who needs help',1,async()=>{await p.tap(row(quiet)+' a.btn');await at('client','[data-client-page]');});
  const page=await p.run(`await until(()=>$('[data-client-part="progress"]').open&&$('.score-chart'),'the scores');return {parts:all('[data-client-part]').length,open:all('[data-client-part]').filter(x=>x.open).map(x=>x.dataset.clientPart).join()};`);need(page.parts===6&&page.open==='progress','the client page: '+JSON.stringify(page));await p.shot('4-client');
  await p.run(`$('[data-client-part="progress"]').open=false;scrollTo(0,0);`);
  await task('write to this client',2,async()=>{await p.tap('.client-actions a[href^="#/messages"]');await at('messages');await p.run(`const x=await until(()=>{const x=$('[data-chat-text]');return x&&!x.disabled&&x;},'the conversation');x.value='Hello Nora, how are you?';x.dispatchEvent(new Event('input',{bubbles:true}));`);await p.tap('[data-chat-send]');await p.run(`await until(()=>/how are you/.test(text('[data-chat-log]')),'sent');`);});
  need(sql(`select count(*) n from public.panda_chat_messages where sender_id='${coach.id}'`)[0].n*1===1,'the message');
  await task('switch the plan of a client',5,async()=>{await tab('clients');await at('clients');await p.run(`const s=$('[data-overview-search]');s.value='Nora Live';s.dispatchEvent(new Event('input',{bubbles:true}));await until(()=>all('#main [data-client-row]').length<9&&$('${row(quiet)}'),'found');if($('#main select:not(.select-native)')||$('#main .client-rows select'))throw Error('a menu in the list');`);await p.shot('5-clients');await p.tap(row(quiet)+' a.btn');await at('client','[data-client-page]');
   if(!await p.run(`return $('[data-client-part="plans"]').open;`))await p.tap('[data-client-part="plans"] > summary');await p.tap('#main [data-action="client-plans"]');await p.run(`const s=await until(()=>$('#modal [name="nutrition_id"]'),'the plans');const other=[...s.options].find(o=>o.value&&o.value!==s.value);if(other){s.value=other.value;s.dispatchEvent(new Event('change',{bubbles:true}));}`);await p.shot('6-change-plans');need((await record('clients',quiet.id)).nutrition_id==='nutrition_balanced','a plan changed before Save');await p.tap('#modal [data-form="client-plans"] [type="submit"]');await p.run(`await until(()=>!$('#modal').open,'saved');`);});
  need((await record('clients',quiet.id)).nutrition_id!=='nutrition_balanced','the new plan');
  // The plans on dev belong to everyone there: this one is opened and left as it is.
  await task('open a plan to change it',3,async()=>{await tab('all-plans');await at('all-plans');await p.shot('7-plans');await p.tap('#main .tab-rows a[href="#/plans"]');await at('plans');await p.tap('#main [data-action="plan-edit"]');await at('editor','[data-editor-day]');});
  const editor=await p.run(`const r=()=>{const b=$('[data-action="editor-save"]').getBoundingClientRect();return b.top>=0&&b.bottom<=innerHeight;},top=r(),closed=all('[data-editor-day]').every(d=>!d.open);scrollTo(0,document.documentElement.scrollHeight/2);await wait(200);return {top,middle:r(),closed};`);need(editor.top&&editor.middle&&editor.closed,'the editor: '+JSON.stringify(editor));
  await p.tap('[data-editor-day] > summary');await p.run(`await until(()=>$('[data-editor-day]').open,'a day opens');`);await p.shot('8-editor');await p.run(`$('[data-action="editor-cancel"]').click();`);await at('plans');
  pass('With a finger: a check-in reviewed, a client opened and written to, a plan switched only with Save, a plan opened with its days folded and Save plan in view');

  // 3. A new client with the short form, and the intake that asks for the rest.
  const NAME='Adam Live',user=`live-${RUN}-new`;
  await task('add a client',3,async()=>{await tab('clients');await at('clients');await p.tap('#main [data-action="client-new"]');await p.run(`await until(()=>$('#modal [data-form="client-new"]'),'the form');`);need(await p.run(`return all('#modal form :is(input,select):not([type=hidden])').filter(x=>x.name).length;`)===6,'six fields');await p.fill('#modal [data-form="client-new"]',{name:NAME,login_username:user,package_id:'coaching',email:`live-${RUN}@example.com`});await p.shot('9-add-client');await p.tap('#modal [data-form="client-new"] [type="submit"]');await p.run(`await until(()=>$('#modal [name="issued_password"]'),'the start password',60000);await wait(500);if($('#modal [name="issued_password"]').value.length!==20)throw Error('the start password is not shown');`);});
  const first=await p.run(`return {pw:$('#modal [name="issued_password"]').value,id:new URLSearchParams(location.hash.split('?')[1]).get('id')};`),fresh=users.new={id:first.id,username:user,name:NAME,pw:password()};await close();
  let c=await record('clients',fresh.id);need(!c.program_id&&!c.nutrition_id&&!c.cardio_id,'the new client got a plan');need(c.age===null&&c.height===null&&c.weight===null&&c.status==='onboarding'&&/^\d{4}-\d\d-\d\d$/.test(c.access_expires_on||''),'the new profile');
  need(sql(`select count(*) n from public.panda_recovery_emails where user_id='${fresh.id}'`)[0].n*1===1,'the address for password links');
  await p.run(`await until(()=>/Intake not finished/.test(text('.client-reasons')+text('.client-status')),'"Intake not finished"');if(!/Needs a plan · since today/.test(text('.client-reasons')))throw Error('"Needs a plan" is missing');`);await p.shot('10-new-client');
  await p.run(`$('[data-client-part="plans"]').open=true;(await until(()=>$('#main [data-action="client-plans"]'),'the button')).click();await until(()=>$('#modal [data-intake-missing]'),'the warning');`);await p.shot('11-missing-details');await close();
  // The coach already knows the weight: the intake must not replace it.
  await p.run(`(await until(()=>$('#main [data-action="client-edit"][data-part="profile"]')||$('#main [data-action="client-edit"]'),'edit')).click();const f=await until(()=>$('#modal [data-form="client"]'),'the form');const d=f.querySelector('[data-form-part="profile"]');d.open=true;f.elements.namedItem('weight').value='70';f.elements.namedItem('weight').dispatchEvent(new Event('input',{bubbles:true}));f.requestSubmit();await until(()=>!$('#modal').open,'saved');`);need((await record('clients',fresh.id)).weight===70,'the coach\'s weight');
  pass('A client is added with six fields and without a plan ("Needs a plan · since today"): a sign-in with a start password, the end date from the package, "Intake not finished" on the page, and a warning about missing details when a plan is chosen');

  const token=await signIn(user,first.pw),changed=await must(as({token},'POST','/functions/v1/panda-accounts',{json:{action:'change_password',current_password:first.pw,password:fresh.pw}}),'set a password');fresh.token=changed.session?.access_token||await signIn(user,fresh.pw);
  const q=phones.client=await phone(conn,fresh),lists=await q.run('return {conditions:PandaIntake.CONDITIONS.map(x=>x[0]),equipment:PandaIntake.EQUIPMENT.map(x=>x[0])};'),x=answers(fresh.id);
  x.medical.conditions=Object.fromEntries(lists.conditions.map(k=>[k,false]));x.equipment={items:Object.fromEntries(lists.equipment.map(k=>[k,{available:true,details:''}])),notes:''};
  await must(rpc(fresh,'panda_save',{changes:[{kind:'client_intake',id:fresh.id,data:x,revision:0}],label:'Updated intake questionnaire'}),'the answers');
  await q.run(`await PandaCloud.refresh();location.hash='#/intake?step=1';await wait(200);PandaPortal.render();const f=await until(()=>$('[data-form="intake"]'),'the intake');`);
  await q.run(`location.hash='#/intake?step='+PandaIntake.STEPS.length;await until(()=>$('[data-form="intake"] [name="consent"]'),'the last step');`);await q.run(`const b=$('[name="consent"]');b.checked=true;b.dispatchEvent(new Event('change',{bubbles:true}));`);await q.shot('12-client-intake');await q.tap('[data-action="intake-submit"]');
  await q.run(`await until(()=>/read-only|submitted/i.test(text('.intake-locked')),'sent');`);
  c=await record('clients',fresh.id);need(c.age===41&&c.height===168&&c.goal==='Build strength','the empty fields: '+JSON.stringify([c.age,c.height,c.goal]));need(c.weight===70,'the coach\'s weight was replaced');
  await p.run(`await PandaCloud.refresh();location.hash='#/coach';await until(()=>/Intake to check/.test(text('${row(fresh)}')),'the reason');location.hash='#/client?id=${fresh.id}&part=health';(await until(()=>$('[data-intake-compare] [data-field="weight"]'),'both values')).scrollIntoView({block:'center'});`);await p.shot('13-two-values');
  await p.tap('[data-action="client-intake-use"][data-field="weight"]');await p.run(`await until(()=>!$('[data-intake-compare] .intake-choice[data-field="weight"]'),'chosen');`);need((await record('clients',fresh.id)).weight===64,'the chosen weight');
  pass('The intake fills the empty fields and leaves the coach\'s weight; both values are shown and the coach chooses; the Overview says the intake is in');

  // 4. Behind the profile picture, old addresses and notifications.
  await p.run(`location.hash='#/coach';await until(()=>PandaPortal.getRoute()==='coach','the Overview');scrollTo(0,0);`);await p.tap('.profile-button');const menu=await p.run(`await until(()=>$('#modal').open,'the menu');return all('#modal a[href^="#/"]').map(a=>a.getAttribute('href').slice(2)).join(' ');`);need(['packages','invoices','contact','settings'].every(r=>menu.split(' ').includes(r)),'the menu: '+menu);await p.shot('14-profile-menu');await close();
  for(const a of ADDRESSES){const wide=await p.run(`location.hash=${JSON.stringify('#/'+a)};await until(()=>PandaPortal.getRoute()===${JSON.stringify(a.split('?')[0])}&&$('#main h1'),${JSON.stringify(a)});await wait(120);if(/Page not found/.test(text('#main')))throw Error('no page: '+location.hash);const w=document.documentElement;return w.scrollWidth-w.clientWidth;`);need(wide<=1,`${a} is ${wide} px wider than the screen`);}
  await p.run(`PandaPush.open('#/coach');await until(()=>PandaPortal.getRoute()==='coach','a tap on a notification');PandaPush.open('#/messages?peer=${quiet.id}');await until(()=>PandaPortal.getRoute()==='messages'&&/how are you/.test(text('#main')),'the conversation');`);
  pass(`${ADDRESSES.length} old addresses and two kinds of notification still open their page, and none is wider than the phone`);

  // 5. In Arabic, and on a laptop.
  const ar=phones.arabic=await phone(conn,coach,'ar');for(const r of TABS.split(' ')){await ar.run(`location.hash='#/${r}';await until(()=>PandaPortal.getRoute()==='${r}'&&$('#main h1'),'${r}');scrollTo(0,0);await wait(400);const left=/[A-Za-z]{3,}/.exec($('#mobile-nav').innerText+$('#main h1').innerText);if(left)throw Error('English: '+left[0]);`);await ar.shot('ar-'+r);}
  await ar.run(`location.hash='#/client?id=${quiet.id}';await until(()=>$('[data-client-page]'),'the client');scrollTo(0,0);`);await ar.shot('ar-client');
  await p.send('Emulation.setDeviceMetricsOverride',{width:1366,height:800,deviceScaleFactor:1,mobile:false});need(await p.run(`location.hash='#/coach';await until(()=>PandaPortal.getRoute()==='coach','the Overview');scrollTo(0,0);await wait(300);return all('#sidebar [data-tab]').filter(a=>a.checkVisibility()).map(a=>a.dataset.tab).join(' ');`)===TABS,'the menu on a laptop');await p.shot('laptop-overview');
  for(const [n,d] of Object.entries(phones))need(!d.errors.length,`script error on ${n}: ${d.errors[0]}`);
  pass('The same five entries on a laptop, and the tabs and titles in Arabic');
 }catch(err){failed++;console.log('FAIL '+(err&&err.message||err));}
 finally{if(conn)await conn.close();try{await cleanup();}catch(err){failed++;console.log('FAIL Clean-up: '+(err&&err.message||err));}}
 if(Object.keys(counts).length)console.log('  taps: '+Object.entries(counts).map(([k,n])=>k+' '+n).join(', '));
 console.log(`\n${passed} passed, ${failed} failed.`);process.exitCode=failed?1:0;
}
main();
