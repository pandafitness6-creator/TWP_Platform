// Live test of the weekly check-in and the client's time zone on the DEV project: npm run test:live:checkin:dev
// (scripts/target.mjs, which refuses production). Needs the deployed dev portal with migrations 047 and 048, the dev secret
// key in .env.local and Google Chrome.
//
// It creates a temporary coach and two clients (live-<run>-coach|elite|review). A client without a time zone signs in, fills in
// half a check-in, closes the portal, finds it again, sends it, and "travels". The coach reads it on one page and answers; the
// next one that waits opens. Everything is touched where a finger would, checked in the database, and removed again, also
// after a failure. Check-ins of others that wait on dev are never opened or answered.
// PANDA_LIVE_SHOTS=<folder>: also saves screenshots. It prints PASS/FAIL lines and tap counts only: never a key, password or token.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {launchChrome,openPage} from '../scripts/demo/cdp.mjs';

const env=process.env;
const REF=env.PANDA_LIVE_REF||'',URL_=String(env.PANDA_LIVE_URL||'').replace(/\/$/,''),PUBLIC=env.PANDA_LIVE_PUBLIC_KEY||'',SECRET=env.PANDA_LIVE_SECRET_KEY||'',PORTAL=String(env.PANDA_LIVE_PORTAL||'').replace(/\/$/,''),CLI=env.PANDA_LIVE_SUPABASE_CLI||'',SHOTS=env.PANDA_LIVE_SHOTS||'';
if(!REF||!URL_||!PUBLIC||!SECRET||!PORTAL||!CLI){console.error('Run this through npm run test:live:checkin:dev.');process.exit(1);}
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
 await must(rpc(users.coach,'panda_save',{changes:[{kind:'clients',id:made.user_id,data:{...row.data,status:'active',onboarding:{profile:true,guidelines:true,plans:true}},revision:row.revision}],label:'Live test'}),'complete the set-up');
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
async function phone(conn,user,language='en',timezone='Asia/Dubai'){
 const page=await openPage(conn,{width:390,height:844,scale:2,mobile:true,timezone}),errors=[],calls=[];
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
 return {...page,run,shot,tap,fill,calls,errors,first,me};
}
const PICTURE=path.resolve(import.meta.dirname,'../src/pwa/icons/icon-512.png');

async function main(){
 console.log(`Live test of the check-in on dev (${REF}) and ${PORTAL} · run ${RUN}\n`);if(SHOTS)fs.mkdirSync(SHOTS,{recursive:true});
 let conn=null;const counts={},phones={};
 try{
  const left=await sweep();if(left)console.log(`Removed ${left} leftover live account(s) of an earlier run.`);
  need(sql("select to_regprocedure('public.panda_device_timezone(text,text)') is not null and to_regprocedure('public.panda_checkin_week(uuid,date)') is not null o")[0].o,'migrations 047 and 048 are not on dev (npm run db:push:dev)');
  await createCoach();const made=await Promise.allSettled([['elite','Lina Live','coaching'],['review','Omar Live','coaching']].map(x=>createClient(...x))),wrong=made.find(x=>x.reason);if(wrong)throw wrong.reason;
  const {coach,elite,review}=users,records=async(u,kind)=>(await must(admin('GET',`/rest/v1/panda_records?kind=eq.${kind}&owner_id=eq.${u.id}&select=data&order=id`),kind)).map(x=>x.data),zone=async()=>(await records(elite,'clients'))[0].timezone||'';
  const today=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Dubai'}),at=n=>new Date(Date.parse(today)+n*864e5).toISOString().slice(0,10),monday=at(-(new Date(today).getUTCDay()+6)%7),lastWeek=new Date(Date.parse(monday)-7*864e5).toISOString().slice(0,10);

  // 1. The time zone of the device, at the first sign-in.
  need(!await zone(),'the client already has a time zone');conn=await launchChrome();let p=phones.elite=await phone(conn,elite);
  await p.run(`await until(()=>PandaServices.get().clients[0]?.timezone==='Asia/Dubai','the time zone');await wait(300);if($('.zone-question'))throw Error('asked at the first sign-in');`);need(await zone()==='Asia/Dubai','the time zone in the database: '+await zone());
  pass('At the first sign-in the time zone of the device is saved, without a question');

  // What was logged: meals and steps on one day of this week, a meal last week. An earlier check-in of the first form.
  // Their plan was there before these days: a day without a plan has no meals (056).
  sql(`update panda_private.plan_assignments set from_at=null where client_id='${elite.id}' returning 1`);
  sql(`with v(back,meals) as (values (3,true),(9,true)),p as (select back,panda_private.day_plan('${elite.id}',date '${today}'-back,null) plan from v),i as (insert into public.panda_days(client_id,day,meals,plan) select '${elite.id}',date '${today}'-back,jsonb_build_object(plan->'meals'->>0,'followed',plan->'meals'->>1,'missed'),plan from p returning 1) select count(*) n from i`);
  await must(rpc(elite,'panda_save',{changes:[{kind:'activity',id:'live_a_'+RUN,data:{id:'live_a_'+RUN,client_id:elite.id,date:at(-3),steps:9000,cardio:null,water:0,sleep:null,habits:{},notes:''},revision:0},{kind:'measurements',id:'live_m_'+RUN,data:{id:'live_m_'+RUN,client_id:elite.id,date:at(-9),values:{weight:71},notes:''},revision:0},
   {kind:'checkins',id:'live_c_'+RUN,data:{id:'live_c_'+RUN,client_id:elite.id,date:lastWeek,week:lastWeek,weight:71.4,adherence:90,energy:4,sleep_hours:7,sleep_quality:4,hunger:3,digestion:4,stress:2,training_days:3,training:'Good week',nutrition:'',wins:'',challenges:'',questions:'May I swap lunch?',status:'submitted',coach_feedback:''},revision:0}],label:'Live test'}),'what was logged before');
  await must(rpc(review,'panda_save',{changes:[{kind:'checkins',id:'live_o_'+RUN,data:{id:'live_o_'+RUN,client_id:review.id,date:today,week:monday,form:2,feeling:3,note:'All fine',photos:[],status:'submitted',coach_feedback:'',reviewed_at:null},revision:0}],label:'Live test'}),'the check-in of the other client');

  // 2. The form: what is known is shown, half of it is filled in, and the portal is closed.
  const task=async(name,most,job)=>{Object.assign(p.me,{taps:0,scrolls:0});await job();counts[name]=p.me.taps;need(p.me.taps<=most,`${name} took ${p.me.taps} taps, more than ${most}`);};
  const form=`await PandaCloud.refresh();location.hash='#/checkins';await until(()=>$('[data-form="checkin"]')&&/9,000/.test(text('.week-numbers')),'the form with the numbers');`;
  await p.run(form);const known=await p.run(`return {numbers:text('.week-numbers'),fields:[...new Set(all('[data-form="checkin"] :is(input,textarea)').map(x=>x.name||x.type))].join()};`);
  need(/Meals 50% 2 of \d+ meals logged/.test(known.numbers)&&/Average steps 9,000 Logged on 1 of 7 days/.test(known.numbers)&&/Weight Not logged/.test(known.numbers)&&!/\b0%/.test(known.numbers),'the numbers: '+known.numbers);need(known.fields==='feeling,weight,file,note','the fields: '+known.fields);await p.shot('1-form');
  const photo=async pose=>{const {root}=await p.send('DOM.getDocument'),{nodeId}=await p.send('DOM.querySelector',{nodeId:root.nodeId,selector:`[data-checkin-photo="${pose}"]`});await p.send('DOM.setFileInputFiles',{nodeId,files:[PICTURE]});p.me.taps++;await p.run(`await until(()=>$('[data-pose="${pose}"].has-photo'),'the photo',60000);`);};
  await task('fill in the check-in',4,async()=>{await p.tap('[data-form="checkin"] [name="feeling"][value="4"]');await p.fill('[data-form="checkin"]',{weight:'70.2',note:'Busy week, slept well'});await photo('Front');});
  await p.run(`await until(()=>!PandaCheckin.dirty,'saved');`);await p.run(`$('[data-checkin-photos]').scrollIntoView({block:'center'});`);await p.shot('2-form-filled');
  const draft=(await records(elite,'drafts'))[0];need(draft?.note==='Busy week, slept well'&&draft.weight==='70.2'&&draft.feeling==='4','the draft: '+JSON.stringify(draft));
  let photos=await records(elite,'photos');need(photos.length===1&&photos[0].pose==='Front'&&photos[0].date===today,'the photo is in Progress');need(!(await records(elite,'checkins')).some(c=>c.form===2),'nothing is sent yet');
  need(!p.errors.length,'script error: '+p.errors[0]);await p.close?.();p=phones.again=await phone(conn,elite);await p.run(form);
  const back=await p.run(`const f=$('[data-form="checkin"]'),d=new FormData(f);return [d.get('feeling'),d.get('weight'),d.get('note'),!!$('[data-pose="Front"].has-photo')].join('|');`);need(back==='4|70.2|Busy week, slept well|true','after closing the portal: '+back);
  pass('The form shows what the portal knows ("Not logged" for the weight), asks for four things, and is back with every answer and the photo on another device');

  // 3. Sent: one weight, one photo, one check-in.
  await task('send it',1,async()=>{await p.tap('[data-form="checkin"] [type="submit"]');await p.run(`await until(()=>/has not answered yet/.test(text('#main')),'sent');`);});await p.run('scrollTo(0,0);');await p.shot('3-sent');
  const sent=(await records(elite,'checkins')).find(c=>c.form===2),weights=(await records(elite,'measurements')).filter(m=>m.date===today);photos=await records(elite,'photos');
  need(sent&&sent.feeling===4&&!('weight' in sent)&&sent.photos.join()===photos[0].id&&photos.length===1&&weights.length===1&&weights[0].values.weight===70.2&&sent.measurement_id===weights[0].id,'what was saved: '+JSON.stringify({sent,n:[photos.length,weights.length]}));need(!(await records(elite,'drafts')).length,'the draft is still there');
  await p.run(`location.hash='#/progress';await until(()=>/70\\.2 kg/.test(text('#main'))&&$('[data-photo-id="${photos[0].id}"]'),'both in Progress');`);
  await p.run(`location.hash='#/checkins';(await until(()=>$('[data-checkin-row="live_c_${RUN}"] button'),'the earlier one')).click();await until(()=>/May I swap lunch/.test(text('#modal'))&&/71\\.4 kg/.test(text('#modal')),'its answers');`);await p.shot('4-older-check-in');
  pass('Sent: the weight and the photo are saved once and are in Progress, and the earlier check-in of the first form is still readable');

  // 4. The coach: the next that waits is worked out here, so that a check-in of somebody else on dev is never touched.
  const c=phones.coach=await phone(conn,coach),mine=`live_c_${RUN}`;p=c;
  const open=id=>c.run(`location.hash='#/review?id=${id}';await until(()=>$('#main [data-form="review"]')?.dataset.id==='${id}'&&!/Loading/.test(text('.review-page')),'the review');scrollTo(0,0);`);
  const answer=async(id,words)=>{const next=await c.run(`return PandaCheckin.waiting(PandaServices.get()).find(x=>x.id!=='${id}')?.id||'';`);await c.fill('#main [data-form="review"]',{coach_feedback:words});await c.tap('#main [data-form="review"] [type="submit"]');await c.run(next?`await until(()=>$('#main [data-form="review"]')?.dataset.id===${JSON.stringify(next)},'the next one that waits');`:`await until(()=>PandaPortal.getRoute()==='reviews','the list');`);return next;};
  await c.run(`location.hash='#/reviews';await until(()=>$('[data-checkin-row="${mine}"]'),'the list');`);await open(sent.id);const seen=await c.run(`return {table:text('.week-compare'),photos:all('.photo-pair figure').length,note:/Busy week, slept well/.test(text('.review-page')),wide:document.documentElement.scrollWidth-innerWidth};`);
  need(/Feeling Good Not logged/.test(seen.table)&&/Weight 70\.2 kg −\d(\.\d)? kg since the week before 71/.test(seen.table)&&/Meals 50%.*50%/.test(seen.table)&&/Average steps 9,000.*Not logged/.test(seen.table)&&!/\b0%/.test(seen.table)&&seen.photos===2&&seen.note&&seen.wide<=1,'the review: '+JSON.stringify(seen));await c.shot('5-review');
  await c.run(`$('.photo-pair').scrollIntoView({block:'center'});`);await c.shot('6-review-photos');await c.run(`$('#main [data-form="review"]').scrollIntoView({block:'center'});`);await c.shot('7-review-reply');
  await c.send('Emulation.setDeviceMetricsOverride',{width:1366,height:800,deviceScaleFactor:1,mobile:false});await c.run('scrollTo(0,0);');await c.shot('8-review-laptop');await c.send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:2,mobile:true});
  await open(sent.id);await task('answer a check-in',1,()=>answer(sent.id,'Good work. Keep the plan.'));await open(mine);need(/May I swap lunch/.test(await c.run(`return text('.review-page');`)),'the answers of the first form');await answer(mine,'Yes, swap it.');await open('live_o_'+RUN);await answer('live_o_'+RUN,'Well done.');
  for(const [u,id,words] of [[elite,sent.id,'Good work. Keep the plan.'],[elite,mine,'Yes, swap it.'],[review,'live_o_'+RUN,'Well done.']]){const x=(await records(u,'checkins')).find(k=>k.id===id);need(x.status==='reviewed'&&x.coach_feedback===words,'the reply to '+id);}
  pass('The coach reads both weeks next to each other, the photos and the note on one page and answers with one tap; the next one that waits opens');

  // 5. The client reads the reply, in Arabic.
  const ar=phones.arabic=await phone(conn,elite,'ar');await ar.run(`location.hash='#/checkins';await until(()=>/Good work\\. Keep the plan\\./.test(text('.checkin-reply'))&&$('.week-numbers>div:nth-child(3)'),'the reply');scrollTo(0,0);const left=/[A-Za-z]{3,}/.exec(text('.week-numbers')+text('#main h1'));if(left)throw Error('English: '+left[0]);`);await ar.shot('9-reply-arabic');
  const arCoach=phones.arabicCoach=await phone(conn,coach,'ar');p=arCoach;await arCoach.run(`location.hash='#/review?id=${sent.id}';await until(()=>$('.week-compare tbody tr:nth-child(5)'),'the review');scrollTo(0,0);`);await arCoach.shot('10-review-arabic');
  pass('The client sees the reply; both pages in Arabic');

  // 6. Travelling: asked first, and nothing changes without an answer.
  const london=phones.london=await phone(conn,elite,'en','Europe/London');await london.run(`await until(()=>$('.zone-question'),'the question');scrollTo(0,0);`);need(await zone()==='Asia/Dubai','changed without an answer');await london.shot('11-time-zone-question');
  await london.tap('[data-auth-action="zone-keep"]');await london.run(`await until(()=>!$('.zone-question'),'answered');location.reload();await wait(500);`).catch(()=>{});need(await zone()==='Asia/Dubai','"Keep" changed it');
  const tokyo=phones.tokyo=await phone(conn,elite,'en','Asia/Tokyo');await tokyo.run(`await until(()=>$('.zone-question'),'the question');`);await tokyo.tap('[data-auth-action="zone-use"]');await tokyo.run(`await until(()=>!$('.zone-question')&&PandaServices.get().clients[0].timezone==='Asia/Tokyo','the new time zone');`);need(await zone()==='Asia/Tokyo','"Use" did not change it: '+await zone());
  pass('In another time zone the client is asked: "Keep" changes nothing, "Use the time of this device" changes it');
  for(const [n,d] of Object.entries(phones))need(!d.errors.length,`script error on ${n}: ${d.errors[0]}`);
 }catch(err){failed++;console.log('FAIL '+(err&&err.message||err));}
 finally{if(conn)await conn.close();try{await cleanup();}catch(err){failed++;console.log('FAIL Clean-up: '+(err&&err.message||err));}}
 if(Object.keys(counts).length)console.log('  taps: '+Object.entries(counts).map(([k,n])=>k+' '+n).join(', '));
 console.log(`\n${passed} passed, ${failed} failed.`);process.exitCode=failed?1:0;
}
main();
