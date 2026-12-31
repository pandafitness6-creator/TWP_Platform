// The client's pages on a phone, in a real browser (see layout.cjs), at 360 and 390 px, in English and Arabic, for each
// package: every address the portal ever had still opens, every notification opens its page, and nothing widens the page.
// Called from verify.cjs; each check reports through pass().
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {helpers:{as,one,install,filled}}=require('./client-intake.cjs');
const {helpers:{setup,today,S,P,E,COACH,shift}}=require('./today.cjs');
const {stage}=require('./layout.cjs');

// Addresses are never removed: they are in bookmarks, in chat messages and in notifications that were already sent.
const ADDRESSES=['','dashboard','training','training?day=0','cardio','nutrition','recipes','library','library?type=Strength','progress','checkins','health','activity','supplements','education','roadmap','profile','messages','contact','settings','intake','intake?step=2'];
const NOTIFICATIONS=['#/','#/dashboard','#/today','#/checkins','#/messages?peer='+COACH];
// What each package leaves out. The page then says so; it is not an error.
const WITHOUT={starter:['nutrition','recipes','supplements','checkins'],pro:['checkins'],elite:[]};
const PEOPLE={starter:S,pro:P,elite:E};

// Three clients who have used the portal for weeks: setup confirmed, intake sent, weights, a daily record and a check-in.
async function data({PGlite,bootstrap,migrations}){
 const db=await install(PGlite,bootstrap,migrations);await db.exec("set timezone='UTC'");await setup(db);
 const today=(await one(db,'select current_date::text d')).d,put=(kind,id,uid,x)=>db.query('insert into panda_records(kind,id,owner_id,data) values($1,$2,$3,$4)',[kind,id,uid,JSON.stringify({id,client_id:uid,...x})]);
 const cardio=(await one(db,"select id from panda_records where kind='programs' and data->>'plan_type'='cardio' and data->>'status'='published' order by id limit 1")).id;
 for(const [name,uid] of Object.entries(PEOPLE)){
  await db.query("update panda_records set data=data||$2::jsonb where kind='clients' and id=$1",[uid,JSON.stringify({name:{starter:'Sam Starter',pro:'Petra Pro',elite:'Alexandria Montgomery'}[name],timezone:'UTC',start_date:shift(today,-60),end_date:shift(today,120),cardio_id:cardio,goal_weight:72,onboarding:{profile:true,guidelines:true,plans:true}})]);
  await db.query("insert into panda_records(kind,id,owner_id,data) values('client_intake',$1,$2,$3)",[uid,uid,JSON.stringify(filled(uid))]);
  for(const [i,weight] of [84.2,83.6,83.1,82.4].entries())await put('measurements','phone_m_'+name+i,uid,{date:shift(today,-28+i*7),values:{weight,...(i%2?{waist:90-i}:{})},notes:''});
  await put('activity','phone_a_'+name,uid,{date:shift(today,-2),water:2,steps:6400,cardio:20,sleep:7.5,habits:{meals:true},notes:'Felt good'});
 }
 await put('checkins','phone_checkin',E,{date:shift(today,-7),week:shift(today,-7),weight:83,adherence:80,energy:4,sleep_hours:7.5,sleep_quality:4,hunger:3,digestion:4,stress:2,training_days:3,training:'Good week',nutrition:'',wins:'',challenges:'',questions:'',status:'reviewed',coach_feedback:'Well done'});
 await one(db,'select panda_private.health_log_switch(true,true) r');
 return db;
}
// The chat runs its real functions, so the Messages page shows a real conversation.
async function route(db,user,address,body){
 const f=/^\/rest\/v1\/rpc\/(panda_chat_(contacts|inbox|open|history|send|mark_read))$/.exec(address.split('?')[0]);if(!f)return null;
 const k=Object.keys(body||{});
 try{return [200,(await as(db,user,()=>one(db,`select ${f[1]}(${k.map((x,i)=>x+'=>$'+(i+1)).join(',')}) r`,k.map(x=>body[x])))).r];}
 catch(e){return [400,{code:e.code,message:e.message}];}
}
const HOME="!!document.querySelector('#main h1')&&!!document.querySelector('.today-ring')";
const phone=(user,start='#/')=>({user,start,ready:HOME,width:390,height:844,mobile:true});
const wide=page=>page.eval("(()=>{const w=document.documentElement;return w.scrollWidth>w.clientWidth+1?w.scrollWidth+' > '+w.clientWidth:'';})()");

// What each package has at the bottom of the screen, and what its tabs lead to.
const TABS={starter:['dashboard','training','progress','messages'],pro:['dashboard','training','nutrition','progress','messages'],elite:['dashboard','training','nutrition','progress','messages']};
const ROWS={starter:{training:['cardio','library'],progress:['activity'],messages:['health','education']},pro:{training:['cardio','library'],nutrition:['recipes','supplements'],progress:['activity'],messages:['health','education']},elite:{training:['cardio','library'],nutrition:['recipes','supplements'],progress:['activity'],messages:['checkins','health','education']}};
const MENU={starter:['profile','contact','settings'],pro:['profile','contact','settings'],elite:['profile','roadmap','contact','settings']};
// Runs in the page: controls lower or narrower than 48 px (a phone scaled to 360 px may round), and text under 14 px.
// The labels under the five icons are 13 px: a bar has no room for more.
// The points of a chart are as wide as the chart allows; every reading is also in the list under it.
function small(scope){
 const out=[],root=document.querySelector(scope);if(!root)return ['missing '+scope];const shown=el=>el.checkVisibility({opacityProperty:true,visibilityProperty:true});
 for(const el of root.querySelectorAll('button,a[href],summary,select,input:not([type=checkbox],[type=radio],[type=hidden],[type=file])')){if(!shown(el)||el.matches('.select-native,.chart-point'))continue;const r=el.getBoundingClientRect();if(r.width<1)continue;if(r.height<47.5||r.width<44)out.push(`${Math.round(r.width)}x${Math.round(r.height)} ${el.tagName.toLowerCase()} "${(el.innerText||el.getAttribute('aria-label')||'').trim().slice(0,30)}"`);}
 // A box or a round button is as large as its label, which a finger can touch as well.
 for(const el of root.querySelectorAll('input:is([type=checkbox],[type=radio])')){const label=el.closest('label');if(!label||!shown(label)||el.closest('.experience-segments'))continue;const r=label.getBoundingClientRect();if(r.width>1&&r.height<47.5)out.push(`${Math.round(r.width)}x${Math.round(r.height)} choice "${el.name} ${el.value}"`);}
 const walk=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);for(let n;(n=walk.nextNode());){const el=n.parentElement;if(!n.data.trim()||!shown(el)||el.closest('.mobile-nav,.select-native,svg')||el.getBoundingClientRect().width<=1)continue;const px=parseFloat(getComputedStyle(el).fontSize);if(px<13.9)out.push(px+'px "'+n.data.trim().slice(0,30)+'"');}
 return [...new Set(out)];
}
const hrefs=(page,scope)=>page.eval(`[...document.querySelectorAll('${scope} a[href]')].filter(a=>a.checkVisibility()).map(a=>a.getAttribute('href').slice(2).split('?')[0])`);
const tap=(page,q)=>page.eval(`(()=>{const el=document.querySelector(${JSON.stringify(q)});if(!el)throw Error('nothing to tap: '+${JSON.stringify(q)});el.click();})()`);

// The tabs, what is behind each of them and behind the profile picture.
async function menu(page,name,language,at){
 const size=async(scope,where)=>assert.deepEqual(await page.eval(`(${small})(${JSON.stringify(scope)})`),[],at(where));
 const fits=async(scope,where)=>assert.deepEqual((await page.inspect(scope)).filter(x=>!x.startsWith('icon without a tooltip')),[],at(where));
 // Told once what moved; it stays away after "Got it".
 assert.equal(await page.eval("document.querySelectorAll('.moved-note').length"),1,at('the note'));await size('.moved-note','the note');
 const told=await page.eval("document.querySelector('.moved-note').innerText");assert.equal(/Eat|الطعام/.test(told),name!=='starter',at(told));assert.equal(/Weekly check-in|المتابعة الأسبوعية/.test(told),name==='elite',at(told));
 await tap(page,'[data-moved-ok]');await page.go('training');await page.go('dashboard');assert.equal(await page.eval("document.querySelectorAll('.moved-note').length"),0,at('told once'));
 for(const width of [360,390]){await page.size(width,844);await size('#mobile-nav','the tabs');await fits('#mobile-nav','the tabs');}
 assert.deepEqual(await hrefs(page,'#mobile-nav'),TABS[name],at('tabs'));
 for(const tab of TABS[name]){
  await tap(page,`#mobile-nav a[href="#/${tab}"]`);await page.until(`PandaPortal.getRoute()==='${tab}'`,at(tab));
  assert.deepEqual(await page.eval("[...document.querySelectorAll('#mobile-nav [aria-current=page]')].map(a=>a.getAttribute('href').slice(2))"),[tab],at('one tab is marked'));
  assert.equal(await page.eval("document.querySelectorAll('.tab-back').length"),0,at(tab+' has no way back'));
  const rows=ROWS[name][tab]||[];assert.deepEqual(await hrefs(page,'#main .tab-rows'),rows,at('rows of '+tab));if(rows.length){await size('#main .tab-rows',tab);await fits('#main .tab-rows',tab);}
  for(const row of rows){
   await tap(page,`#main .tab-rows :is(a[href="#/${row}"],a[href^="#/${row}?"])`);await page.until(`PandaPortal.getRoute()==='${row}'&&!!document.querySelector('.tab-back a')`,at(row));await size('.tab-back',row);
   assert.deepEqual(await page.eval("[...document.querySelectorAll('#mobile-nav [aria-current=page]')].map(a=>a.getAttribute('href').slice(2))"),[tab],at(row+' keeps its tab marked'));
   // "Report a problem" opens its form by itself, over the page, unless a problem is on the list: close it first, as a person has to.
   if(row==='health'){await page.until("document.querySelector('#modal').open||!!document.querySelector('#main .health-card')",at('the form or the list'));await page.eval('new Promise(done=>{addEventListener("popstate",()=>done(true),{once:true});setTimeout(()=>done(true),400);PandaUI.close();})');}
   await tap(page,'.tab-back a');await page.until(`PandaPortal.getRoute()==='${tab}'`,at('back from '+row));
  }
 }
 await page.go('dashboard');await tap(page,'.profile-button');await page.until("!!document.querySelector('#modal[open] .profile-menu')",at('profile menu'));await page.eval("new Promise(r=>setTimeout(r,300))");
 assert.deepEqual(await hrefs(page,'#modal .menu-rows'),MENU[name],at('profile menu'));await size('#modal .profile-menu','profile menu');await fits('#modal','profile menu');
 if(language==='ar')assert.doesNotMatch(await page.eval("document.querySelector('#modal .menu-rows').innerText+document.querySelector('#mobile-nav').innerText"),/[A-Za-z]/);
 await tap(page,'#modal a[href="#/profile"]');await page.until("PandaPortal.getRoute()==='profile'&&!document.querySelector('#modal').open",at('my profile'));await tap(page,'.tab-back a');await page.until("PandaPortal.getRoute()==='dashboard'",at('back to Today'));
 // The menu follows the language while it is open.
 if(language==='en'){await tap(page,'.profile-button');await page.until("!!document.querySelector('#modal[open] .profile-menu')",'menu');await tap(page,'#modal [data-experience-language="ar"]');await page.until("/ملفي الشخصي/.test(document.querySelector('#modal .menu-rows').innerText)&&/اليوم/.test(document.querySelector('#mobile-nav').innerText)",'Arabic');await tap(page,'#modal [data-experience-language="en"]');await page.until("/My profile/.test(document.querySelector('#modal .menu-rows').innerText)&&/Today/.test(document.querySelector('#mobile-nav').innerText)",'English');await tap(page,'#modal [data-action="close"]');await page.until("!document.querySelector('#modal').open",'closed');}
}

// The day on Home: one green button that follows it, a line and one button for each thing, and nothing saved twice.
async function day(page,name,language,at,kept){
 const size=async where=>assert.deepEqual(await page.eval(`(${small})('.today-page')`),[],at(where)),fits=async where=>assert.deepEqual(await page.inspect('.today-page'),[],at(where));
 const saved=()=>page.until("!PandaToday.waiting",at('saved')),parts=()=>page.eval("[...document.querySelectorAll('#main [data-part]:not([hidden])')].map(x=>x.dataset.part).filter(x=>!['head','foot'].includes(x))");
 const main=()=>page.eval("[...document.querySelectorAll('#main .btn.primary')].filter(x=>x.checkVisibility()).map(x=>x.getAttribute('href'))");
 await page.go('dashboard');const eats=name!=='starter';
 assert.deepEqual(await parts(),['workout',...(eats?['meals','supplements']:[]),'steps',...(eats?['water']:[]),'busy','extra'],at('the lines'));
 for(const width of [360,390]){await page.size(width,844);await size('Home at '+width);await fits('Home at '+width);}
 assert(await page.eval("document.querySelector('.today-page').offsetHeight")<=920,at('Home is about one screen'));
 assert.match((await main()).join(),/^#\/training\?day=\d$/,at('one green button: the workout'));
 await tap(page,'#main .page-main');await page.until("PandaPortal.getRoute()==='training'",at('it opens the session'));await page.go('dashboard');
 // A whole day.
 await tap(page,'[data-today=workout]');assert.deepEqual(await main(),[eats?'#/nutrition':'#/training?day='+new Date().getUTCDay()],at('the button follows the day'));
 if(eats){
  await tap(page,'[data-today=open][data-key=meals]');await tap(page,'[data-today=meal][data-value=swapped]');await size('meals open');await fits('meals open');
  // "All followed" fills only what has no answer, and Undo takes back only that.
  const meals=async()=>Object.values((await kept()).meals).sort();
  await tap(page,'[data-today=meals-all]');await saved();assert.deepEqual(await meals(),['followed','followed','followed','swapped']);
  await tap(page,'[data-today=undo]');await saved();assert.deepEqual(await meals(),['swapped'],at('undo'));await tap(page,'[data-today=meals-all]');
  await tap(page,'[data-today=all]');for(let i=0;i<6;i++)await tap(page,'[data-today=add][data-key=water]');
 }
 await tap(page,'[data-today=type][data-key=steps]');await page.eval("(()=>{const f=document.querySelector('[data-today-form=steps]');f.elements.amount.value='8000';})()");await size('typing');await fits('typing');await page.eval("document.querySelector('[data-today-form=steps]').requestSubmit()");
 await saved();assert.equal(await page.eval("document.querySelector('.today-ring strong').textContent"),'100%',at('everything'));let k=await kept();assert.equal(k.score,100);
 // Sleep, cardio, habits and a note, without touching the steps or the water.
 await tap(page,'[data-action=day-extra]');await page.until("!!document.querySelector('#modal[open] [data-form=day-extra]')",at('the form'));
 await page.eval("(()=>{const f=document.querySelector('[data-form=day-extra]').elements;f.sleep.value='25';document.querySelector('[data-form=day-extra]').requestSubmit();})()");await page.until("/0 (to|إلى) 24/.test(document.querySelector('[data-form=day-extra] .form-error').textContent)",at('a wrong number says so'));
 await page.eval("(()=>{const f=document.querySelector('[data-form=day-extra]').elements;f.sleep.value='7.5';f.cardio.value='20';f.habit_routine.checked=true;f.notes.value='Slept well';document.querySelector('[data-form=day-extra]').requestSubmit();})()");await page.until("!document.querySelector('#modal').open&&/7.5/.test(document.querySelector('[data-part=extra]').textContent)",at('sleep on the card'));
 k=await kept();assert.deepEqual([k.record.sleep,k.record.cardio,k.record.notes,k.record.habits.routine,k.record.steps,k.record.water],[7.5,20,'Slept well',true,8000,eats?3:0],at('one record'));
 // Yesterday stays separate.
 await tap(page,'[data-today=view][data-key=yesterday]');await tap(page,'[data-today=workout]');await saved();await tap(page,'[data-today=view][data-key=today]');assert.equal(await page.eval("document.querySelector('.today-ring strong').textContent"),'100%',at('today is as it was'));
 if(language==='ar'){const text=await page.eval("(()=>{const c=document.querySelector('.today-page').cloneNode(true);c.querySelectorAll('bdi').forEach(x=>x.remove());return c.textContent;})()");assert.doesNotMatch(text,/[A-Za-z]{2,}/);}
}

// Train and Eat: the plan first, and the same day as on Home. What is logged here is what Home shows, and the other way round.
async function plans(page,name,at,kept){
 const size=async where=>assert.deepEqual(await page.eval(`(${small})('#main')`),[],at(where)),fits=async where=>assert.deepEqual((await page.inspect('#main')).filter(x=>!x.startsWith('icon without a tooltip')),[],at(where));
 const both=async where=>{for(const width of [360,390]){await page.size(width,844);await size(`${where} at ${width}`);await fits(`${where} at ${width}`);}},saved=()=>page.until("!PandaToday.waiting",at('saved'));
 const main=()=>page.eval("[...document.querySelectorAll('#main .btn.primary')].filter(x=>x.checkVisibility()).length"),ring=async()=>{await page.go('dashboard');return page.eval("document.querySelector('.today-ring strong').textContent");};
 await page.go('training');await page.until("!!document.querySelector('#main .page-main')",at('Train'));await both('Train');assert.equal(await main(),1,at('one green button on Train'));
 assert.equal(await page.eval("document.querySelectorAll('[data-train-sessions] .tab-row').length"),7,at('every session is listed'));assert.equal(await page.eval("document.querySelectorAll('[data-train-sessions] .tab-mark').length"),1,at('today is marked'));
 await page.eval("document.querySelectorAll('#main details').forEach(x=>x.open=true)");assert.equal(await wide(page),'',at('Train, unfolded'));
 await tap(page,'#main .page-main');await page.until("!!document.querySelector('#selected-training-day')",at('the workout'));await page.until("!!document.querySelector('.page-sticky [data-today=workout]')",at('it can be marked'));await both('the workout');assert.equal(await main(),1,at('one green button on the workout'));
 assert(await page.eval("(()=>{const r=document.querySelector('.page-sticky .page-main').getBoundingClientRect(),b=document.querySelector('#mobile-nav').getBoundingClientRect();return r.bottom<=b.top+1&&r.top>0;})()"),at('the button stays above the tabs'));
 await tap(page,'.page-sticky [data-today=workout]');await saved();assert.equal((await kept()).workout,true,at('the workout is saved'));assert.equal(await main(),0,at('done: nothing green is left'));
 await tap(page,'.tab-back a');await page.until("/Today’s workout is done|أنجزت تمرين اليوم/.test(document.querySelector('#main').innerText)",at('Train says so'));await size('Train, done');
 // Another day's workout cannot be marked for today.
 const now=await page.eval("Number(document.querySelector('[data-train-sessions] .tab-row:has(.tab-mark)').dataset.index)");await page.go('training?day='+(now+1)%7);assert.equal(await page.eval("document.querySelectorAll('.page-sticky [data-today]').length"),0,at('not today'));
 if(name==='starter')return;
 await page.go('nutrition');await page.until("!!document.querySelector('[data-today=meals-all]')",at('Eat'));await both('Eat');assert.equal(await main(),1,at('one green button on Eat'));
 assert.equal(await page.eval("document.querySelectorAll('.eat-meal').length"),4);assert.equal(await page.eval("document.querySelector('.page-top [data-action=grocery]').classList.contains('primary')"),false,at('the grocery list is a small button'));
 await tap(page,'.eat-meal:nth-child(2) [data-value=missed]');await tap(page,'.page-main[data-today=meals-all]');await saved();assert.deepEqual(Object.values((await kept()).meals).sort(),['followed','followed','followed','missed'],at('Eat saves the same day'));await both('Eat, logged');
 await tap(page,'[data-today=undo]');await saved();assert.deepEqual(Object.values((await kept()).meals),['missed'],at('undo on Eat'));
 // Another menu: looking at it changes nothing; "Use this menu today" does, on Home too.
 const menu=(await kept()).plan.variant;await tap(page,'.meal-day-tabs .tab:nth-child(2)');assert.equal(await page.eval("document.querySelectorAll('.eat-meal [data-today]').length"),0,at('only looking'));assert.equal((await kept()).plan.variant,menu);await both('another menu');
 await tap(page,'.page-main[data-today=variant]');await saved();assert.notEqual((await kept()).plan.variant,menu,at('the other menu counts'));assert.equal(await page.eval("document.querySelectorAll('.eat-meal').length>0&&document.querySelectorAll('.eat-meal [data-today]').length===3*document.querySelectorAll('.eat-meal').length"),true,at('and can be logged'));
 await tap(page,'.meal-day-tabs .tab:nth-child(1)');await tap(page,'.page-main[data-today=variant]');await saved();assert.equal((await kept()).plan.variant,menu,at('and back'));
 await page.eval("document.querySelectorAll('#main details').forEach(x=>x.open=true)");assert.equal(await wide(page),'',at('Eat, unfolded'));
 await tap(page,'[data-action=grocery]');await page.until("!!document.querySelector('#modal[open]')",at('the grocery list'));await tap(page,'#modal [data-action=close]');
 await tap(page,'.page-main[data-today=meals-all]');await saved();assert.notEqual(await ring(),'0%',at('Home shows it'));await page.go('nutrition');assert.equal(await main(),0,at('all logged: nothing green is left'));
}

// Progress: one number for the weight, without touching what else was measured that day; every daily record can be opened.
async function progress(page,name,at,stored){
 const size=async where=>assert.deepEqual(await page.eval(`(${small})('#main')`),[],at(where)),fits=async where=>assert.deepEqual((await page.inspect('#main')).filter(x=>!x.startsWith('icon without a tooltip')&&!x.includes('chart-point')),[],at(where));
 const both=async where=>{for(const width of [360,390]){await page.size(width,844);await size(`${where} at ${width}`);await fits(`${where} at ${width}`);}},closed=()=>page.until("!document.querySelector('#modal').open",at('saved'));
 const weigh=async value=>{await tap(page,'#main .page-main');await page.until("!!document.querySelector('#modal[open] [data-form=weight]')",at('the weight'));assert.equal(await page.eval("document.querySelectorAll('#modal [data-form=weight] input').length"),1,at('one number'));await page.eval(`(()=>{const f=document.querySelector('[data-form=weight]');f.noValidate=true;f.elements.weight.value='${value}';f.requestSubmit();})()`);};
 await page.go('progress');await both('Progress');assert.equal(await page.eval("[...document.querySelectorAll('#main .btn.primary')].filter(x=>x.checkVisibility()).length"),1,at('one green button on Progress'));
 await weigh('7');await page.until("/20 (to|إلى) 400/.test(document.querySelector('[data-form=weight] .form-error').textContent)",at('a wrong weight says so'));
 await page.eval("(()=>{const f=document.querySelector('[data-form=weight]');f.elements.weight.value='81.9';f.requestSubmit();})()");await closed();await page.until("/81.9/.test(document.querySelector('.page-main').innerText)",at('it is on the page'));
 await page.until("document.querySelector('#toast').classList.contains('show')",at('saved, it says'));assert.deepEqual(await page.eval("(()=>{const t=document.querySelector('#toast').getBoundingClientRect(),b=document.querySelector('#mobile-nav').getBoundingClientRect(),hit=document.elementFromPoint(t.x+t.width/2,t.y+t.height/2);return [t.bottom<=b.top,!!hit.closest('#toast')];})()"),[true,false],at('the message is above the tabs and lets a finger through'));
 let m=await stored('measurements');assert.equal(m.length,1);assert.deepEqual(m[0].values,{weight:81.9});
 // The same day again, after the waist was measured: only the weight changes.
 await tap(page,'#main .page-main');await tap(page,'#modal [data-action=measurement]');await page.until("!!document.querySelector('[data-form=measurement]')",at('the full form'));await page.eval("(()=>{const f=document.querySelector('[data-form=measurement]');f.elements.v_waist.value='86';f.requestSubmit();})()");await closed();
 await weigh('81.5');await closed();m=await stored('measurements');assert.equal(m.length,1,at('still one record'));assert.deepEqual(m[0].values,{weight:81.5,waist:86},at('the waist stays'));
 await page.eval("document.querySelectorAll('#main details').forEach(x=>x.open=true)");await page.eval("new Promise(r=>setTimeout(r,250))");await both('Progress, unfolded');assert.equal(await page.eval("document.querySelectorAll('.progress-history .record-row').length"),5,at('every measurement is listed'));
 // Daily records: an old day opens and can be saved with numbers left out.
 await page.go('activity');await both('Daily records');await tap(page,'.record-row:last-child [data-action=activity-entry]');await page.until("!!document.querySelector('[data-form=activity]')",at('an old day'));
 await page.eval("(()=>{const f=document.querySelector('[data-form=activity]');f.elements.steps.value='';f.elements.cardio.value='25';f.requestSubmit();})()");await closed();const [a]=(await stored('activity',true));assert.deepEqual([a.steps,a.cardio,a.water,a.sleep,a.notes],[null,25,2,7.5,'Felt good'],at('the rest stays'));
}

// The Coach tab: what is due, a problem to report, the guides, and the conversation with its box in sight.
async function talk(page,name,language,at,s,uid){
 const size=async(where,scope='#main')=>assert.deepEqual(await page.eval(`(${small})(${JSON.stringify(scope)})`),[],at(where)),fits=async(where,scope='#main')=>assert.deepEqual((await page.inspect(scope)).filter(x=>!x.startsWith('icon without a tooltip')),[],at(where));
 const reload=()=>page.eval('PandaCloud.refresh().then(()=>{PandaPortal.render();return true;})'),ready=()=>page.until("!!document.querySelector('.one-contact [data-chat-form]')&&!document.querySelector('[data-chat-form]').hidden",at('the conversation'));
 await page.go('messages');await ready();
 for(const width of [360,390]){await page.size(width,844);await size('Coach at '+width);await fits('Coach at '+width);}
 assert.equal(await page.eval("[...document.querySelectorAll('#main .btn.primary')].filter(x=>x.checkVisibility()).length"),1,at('one green button: Send'));
 assert(await page.eval("document.querySelector('[data-chat-send]').getBoundingClientRect().bottom<=document.querySelector('#mobile-nav').getBoundingClientRect().top"),at('Send is in sight without scrolling'));
 const words=`Hello from ${name} ${language}`;await page.eval(`(()=>{document.querySelector('[data-chat-text]').value=${JSON.stringify(words)};document.querySelector('[data-chat-form]').requestSubmit();})()`);await page.until(`document.querySelector('[data-chat-log]').textContent.includes(${JSON.stringify(words)})&&!document.querySelector('[data-chat-text]').value`,at('sent'));
 if(name==='elite'){
  const day=x=>s.run(()=>s.db.query("update panda_records set data=data||$2::jsonb where kind='clients' and id=$1",[uid,JSON.stringify({checkin_day:x})])),was=(await s.run(()=>one(s.db,"select data->>'checkin_day' d from panda_records where kind='clients' and id=$1",[uid]))).d;
  assert.equal(await page.eval("document.querySelectorAll('.is-tiles .tab-mark').length"),0,at('nothing is due'));await day('Monday');await reload();await page.until("!!document.querySelector('.is-tiles a[href=\"#/checkins\"] .tab-mark')",at('the check-in is marked'));await size('due','.is-tiles');
  await page.go('dashboard');assert.equal(await page.eval("document.querySelector('#main .page-main').getAttribute('href')"),'#/checkins',at('Home asks for it'));await day(was);await reload();await page.go('messages');await ready();
 }
 // The conversation could not be loaded: it is tried again by itself.
 await page.go('dashboard');await page.eval("(()=>{const f=PandaCloud.chatRPC;window.__chat=f;PandaChat.reset();PandaCloud.chatRPC=async()=>{throw Error('The connection timed out.');};})()");await page.go('messages');await page.until("/timed out/.test(document.querySelector('[data-chat-status]').textContent)",at('it says so'));await page.eval("(()=>{PandaCloud.chatRPC=window.__chat;return PandaChat.refresh();})()");await ready();
 // Reporting a problem: the form opens at once, and every answer is one tap. With a problem on the list, the list opens.
 await tap(page,'#main .tab-rows a[href^="#/health"]');
 if(language==='en'){
  await page.until("!!document.querySelector('#modal[open] [data-form=health-entry]')",at('the form'));await page.eval("new Promise(r=>setTimeout(r,300))");assert.equal(await page.eval("document.querySelectorAll('[data-form=health-entry] input[type=radio]:checked').length"),0,at('nothing is chosen beforehand'));
  for(const width of [360,390]){await page.size(width,844);await size('the form at '+width,'#modal');await fits('the form at '+width,'#modal');}
  for(const [k,v] of [['type','injury'],['area','knee'],['side','left'],['effect','some']])await tap(page,`#modal [name=${k}][value=${v}]`);await tap(page,'#modal [name=consent]');await page.eval("document.querySelector('[data-form=health-entry]').requestSubmit()");await page.until("!document.querySelector('#modal').open&&document.querySelectorAll('[data-health-issue]').length===1",at('reported'));
  const row=await s.run(()=>one(s.db,'select type,area,side,effect from panda_health_issues where client_id=$1',[uid]));assert.deepEqual({...row},{type:'injury',area:'knee',side:'left',effect:'some'});
 }else{await page.until("document.querySelectorAll('[data-health-issue]').length===1",at('the list'));assert.equal(await page.eval("document.querySelector('#modal').open"),false,at('the list first'));}
 assert.equal(await page.eval('location.hash'),'#/health');await size('the health log');await fits('the health log');
 for(const r of ['education',...(name==='elite'?['checkins']:[])]){await page.go(r);await size(r);await fits(r);}
}

// A new client: one thing at a time, in order, each step done for real. Three confirmations stay three.
async function first(name,language,at,s,uid){
 let page;
 const q=(sql,...a)=>s.run(()=>s.db.query(sql,a)),state=()=>page.eval("(()=>{const x=document.querySelector('[data-first-week]');return x?x.dataset.firstWeek+' '+x.querySelector('bdi').textContent:'';})()");
 const both=async where=>{for(const width of [360,390]){await page.size(width,844);assert.deepEqual(await page.eval(`(${small})('#main')`),[],at(where));assert.deepEqual((await page.inspect('#main')).filter(x=>!x.startsWith('icon without a tooltip')),[],at(where));}};
 const main=()=>page.eval("[...document.querySelectorAll('#main .btn.primary')].filter(x=>x.checkVisibility()).map(x=>x.getAttribute('href')||x.dataset.action)"),reload=async()=>{await page.eval('PandaCloud.refresh().then(()=>{PandaPortal.render();return PandaToday.refresh();}).then(()=>true)');await page.go('dashboard');};
 const keep=(await s.run(()=>s.db.query("select kind,id,owner_id,data from panda_records where owner_id=$1 and kind in ('measurements','activity','photos')",[uid]))).rows,was=(await s.run(()=>one(s.db,"select data from panda_records where kind='clients' and id=$1",[uid]))).data;
 const put=x=>q("update panda_records set data=data||$2::jsonb where kind='clients' and id=$1",uid,JSON.stringify(x)),now=(await s.run(()=>one(s.db,'select current_date::text d'))).d;
 await q("delete from panda_records where owner_id=$1 and kind in ('measurements','activity','photos')",uid);await q('delete from panda_days where client_id=$1',uid);
 // No plan is published yet: the page says so and offers the coach, on Home, Train and Eat.
 // (The database only assigns published plans; the coach can take one back afterwards.)
 await put({start_date:now,onboarding:{profile:false,guidelines:false,plans:false}});await q('set session_replication_role=replica');await put({program_id:'phone_none',nutrition_id:'phone_none_n'});await q('set session_replication_role=origin');page=await s.open(language,{...phone(uid),ready:"!!document.querySelector('#main .page-main')"});
 for(const r of ['dashboard','training',...(name==='starter'?[]:['nutrition'])]){await page.go(r);assert.match(await page.eval("document.querySelector('#main').innerText"),/Your coach is preparing your plan|مدربك يعدّ خطتك/,at(r));assert.deepEqual(await main(),['#/messages'],at(r+' without a plan'));await both(r+' without a plan');}
 await put({program_id:was.program_id,nutrition_id:was.nutrition_id});await reload();
 assert.equal(await state(),'plan 2/5',at('the intake was sent, the plan is next'));assert.deepEqual(await main(),['#/roadmap']);await both('first week, plan');assert.equal(await page.eval("document.querySelectorAll('.moved-note').length"),0,at('nothing about an old menu'));
 await tap(page,'[data-first-week] .page-main');await page.until("document.querySelectorAll('#main [data-onboarding]').length===3",at('three confirmations'));await both('the setup');
 for(const [i,k] of ['profile','guidelines','plans'].entries()){assert.equal(await page.eval("document.querySelectorAll('#main [data-onboarding]:checked').length"),i,at('one tick is one confirmation'));await tap(page,`#main [data-onboarding=${k}]`);await page.until(`PandaServices.get().clients[0].onboarding.${k}===true&&document.querySelectorAll('#main [data-onboarding]:checked').length===${i+1}`,at(k));}
 await page.until("!!document.querySelector('#main .page-main')",at('all three'));
 await tap(page,'#main .page-main');await page.until("PandaPortal.getRoute()==='dashboard'",at('to Today'));assert.equal(await state(),'day 3/5',at('then the first day'));assert.equal((await main()).length,1);await both('first week, day');
 await page.until("!!document.querySelector('[data-today=workout]')",at('the card'));await tap(page,'[data-today=workout]');await page.until("document.querySelector('[data-first-week]')?.dataset.firstWeek==='weight'",at('then the weight'));await page.until('!PandaToday.waiting',at('saved'));assert.equal((await main()).join(),'weight-entry');await both('first week, weight');
 await tap(page,'[data-first-week] .page-main');await page.until("!!document.querySelector('[data-form=weight]')",at('the weight'));await page.eval("(()=>{const f=document.querySelector('[data-form=weight]');f.elements.weight.value='80';f.requestSubmit();})()");await page.until("document.querySelector('[data-first-week]')?.dataset.firstWeek==='photo'",at('then the photo'));
 await tap(page,'[data-action=first-skip]');await page.until("!document.querySelector('[data-first-week]')",at('not now'));assert.equal((await main()).length,1,at('Home as usual'));await reload();assert.equal(await state(),'',at('and it stays away'));
 // Whoever starts today is not asked for a check-in of a day before today; a due one does not wait for the last steps.
 if(name==='elite'){const yesterday=new Date(Date.parse(now)-864e5),monday=new Date(Date.parse(now)).getUTCDay()===1;await put({checkin_day:yesterday.toLocaleDateString('en-GB',{weekday:'long',timeZone:'UTC'})});await reload();assert.equal(await page.eval("PandaAttention.derive(PandaServices.get(),new Date().toISOString().slice(0,10)).checkin.kind"),'reference',at('no check-in on the first day'+(monday?' (Monday)':'')));}
 if(name==='elite'){await q("delete from panda_records where owner_id=$1 and kind='measurements'",uid);await put({start_date:shift(now,-7),checkin_day:'Monday'});await reload();assert.deepEqual(await main(),['#/checkins'],at('a due check-in comes first'));}
 await q("delete from panda_records where owner_id=$1 and kind in ('measurements','activity','photos')",uid);await q('delete from panda_days where client_id=$1',uid);await q("update panda_records set data=$2::jsonb where kind='clients' and id=$1",uid,JSON.stringify(was));for(const x of keep)await q('insert into panda_records(kind,id,owner_id,data) values($1,$2,$3,$4)',x.kind,x.id,x.owner_id,JSON.stringify(x.data));
 await page.close();
}

// Reminders in Settings with everything open, and a tap on a meal reminder. This browser has no notifications, so the panel that holds
// them is made here (the way to it is in reminders.cjs).
async function remind(page,name,language,at){
 const fits=async(scope,where)=>{for(const width of [360,390]){await page.size(width,844);assert.equal(await wide(page),'',at(where+' at '+width));assert.deepEqual((await page.inspect(scope)).filter(x=>!x.startsWith('icon without a tooltip')),[],at(where+' at '+width));assert.deepEqual(await page.eval(`(${small})(${JSON.stringify(scope)})`),[],at(where+': large enough'));}};
 const press=q=>page.eval(`(async()=>{for(const n of [...document.querySelectorAll(${JSON.stringify(q)})].map((x,i)=>i))document.querySelectorAll(${JSON.stringify(q)})[n].click();})()`),quiet=()=>page.until("/Saved|تم الحفظ/.test(document.querySelector('.remind-status').textContent)",at('saved'));
 await page.go('settings');await page.eval("PandaReminders.load().then(()=>{const x=document.createElement('section');x.className='panel';x.id='remind-test';x.innerHTML=PandaReminders.body(true);document.querySelector('#main [role=tabpanel]:not([hidden])').append(x);return true;})");
 await page.until("!!document.querySelector('[data-remind-row]')",at('reminders'));assert.equal(await page.eval("document.querySelectorAll('[data-remind-meal]').length"),name==='starter'?0:4,at('meals'));await fits('#remind-test','reminders, all off');
 await press('[data-reminders] input[type=checkbox]');await quiet();await fits('#remind-test','reminders, all on');
 await press('[data-remind=ramadan]');await quiet();await press('[data-remind=dates]');await page.until("!!document.querySelector('[data-remind-ramadan]')",at('the dates'));await fits('#remind-test','the pause for Ramadan');
 await press('[data-remind=week]');await quiet();await fits('#remind-test','paused');if(process.env.PANDA_SHOTS)await page.shot(path.join(process.env.PANDA_SHOTS,`reminders-${name}-${language}.png`),await page.eval("(()=>{const r=document.querySelector('#remind-test').getBoundingClientRect();return {x:0,y:r.top+scrollY-10,width:innerWidth,height:r.height+20};})()"));
 if(name==='starter')return;
 await page.eval("PandaPush.support=()=>'ok';true");await page.eval("PandaPush.open('#/nutrition?meal=4')");
 await page.until("(()=>{const x=document.querySelector('.eat-meal.is-next .today-choice');if(!x)return false;const r=x.getBoundingClientRect(),hit=document.elementFromPoint(r.left+r.width/6,r.top+r.height/2);return r.top>0&&r.bottom<innerHeight&&x.contains(hit);})()",at('the fourth meal in view, its answers in reach'));
 assert.equal(await page.eval("[...document.querySelectorAll('.eat-meal')].findIndex(x=>x.matches('.is-next'))"),3,at('that meal'));assert.equal(await page.eval("!!document.querySelector('.is-next .eat-next').checkVisibility()"),true);await fits('#main','Eat after a reminder');if(process.env.PANDA_SHOTS)await page.shot(path.join(process.env.PANDA_SHOTS,`eat-${name}-${language}.png`));
 await tap(page,'.is-next [data-value=followed]');await page.until("!document.querySelector('.is-next .eat-next').checkVisibility()",at('answered: no longer the next one'));
}

async function ui({PGlite,bootstrap,migrations,root},html,pass){
 const s=await stage({PGlite,bootstrap,migrations,root},html,{data,route});
 assert(s,'The phone check needs Google Chrome or Microsoft Edge. Install one, or set PANDA_BROWSER to a Chromium-based browser.');
 try{
  for(const language of ['en','ar'])await Promise.all(Object.entries(PEOPLE).map(async([name,uid])=>{
   const page=await s.open(language,phone(uid)),at=x=>`${x}, ${name}, ${language}`;
   await menu(page,name,language,at);
   // Between the pages' own requests, one at a time.
   const clear=async()=>{await s.run(async()=>{await s.db.query('delete from panda_days where client_id=$1',[uid]);await s.db.query("delete from panda_records where kind in ('activity','measurements') and owner_id=$1 and data->>'date'=current_date::text",[uid]);});
   await page.eval('PandaCloud.refresh().then(()=>{PandaPortal.render();return PandaToday.refresh();}).then(()=>true)');};await clear();
   const kept=()=>s.run(async()=>({...(await today(s.db,uid)).today,record:(await one(s.db,"select data from panda_records where kind='activity' and owner_id=$1 and data->>'date'=current_date::text",[uid]))?.data}));
   await day(page,name,language,at,kept);await clear();await plans(page,name,at,kept);
   await progress(page,name,at,(kind,old)=>s.run(async()=>(await s.db.query(`select data from panda_records where kind=$1 and owner_id=$2 and data->>'date'${old?'<>':'='}current_date::text order by data->>'date'`,[kind,uid])).rows.map(x=>x.data)));
   await talk(page,name,language,at,s,uid);
   for(const address of ADDRESSES){
    const want=address.split('?')[0]||'dashboard';await page.go(address||'dashboard');
    assert.equal(await page.eval('PandaPortal.getRoute()'),want,at(address));
    const text=await page.eval("document.querySelector('#main').innerText");
    assert.doesNotMatch(text,/Page not found|الصفحة غير موجودة/,at(address));
    assert.equal(await page.eval("!!document.querySelector('#main .empty a[href=\"#/library\"].btn')&&!document.querySelector('#main .panel')"),WITHOUT[name].includes(want),at(address+': in the package?'));
    for(const width of [360,390]){await page.size(width,844);assert.equal(await wide(page),'',at(`${address} at ${width} px`));}
    if(want!=='intake')assert.deepEqual(await page.eval(`(${small})('#main')`),[],at(address+': large enough'));
   }
   for(const address of NOTIFICATIONS){
    if(address==='#/checkins'&&WITHOUT[name].includes('checkins'))continue;
    const want={'#/':'dashboard','#/today':'dashboard'}[address]||address.slice(2).split('?')[0];
    await page.go('settings');await page.eval(`PandaPush.open(${JSON.stringify(address)})`);await page.until(`PandaPortal.getRoute()==='${want}'&&!!document.querySelector('#main h1')`,at('a tap on '+address));
    if(address.includes('peer='))await page.until("!!document.querySelector('[data-chat-form]')&&!document.querySelector('[data-chat-form]').hidden",at('the conversation opens'));
    if(address==='#/today')await page.until("(()=>{const r=document.querySelector('[data-today-root]').getBoundingClientRect();return r.top<innerHeight&&r.bottom>0;})()",at('the Today card is on screen'));
   }
   await clear();await s.run(()=>s.db.query('delete from panda_private.reminder_settings where client_id=$1',[uid]));await remind(page,name,language,at);
   await page.close();await first(name,language,at,s,uid);
  }));
  // The portal was closed: the notification opens a new window with ?open=.
  for(const [address,want] of [['#/checkins','checkins'],['#/nutrition?meal=2','nutrition'],['#/today','dashboard'],['#/messages?peer='+COACH,'messages']]){
   const page=await s.open('en',{...phone(E,'?open='+encodeURIComponent(address)),ready:`!!window.PandaPortal&&PandaPortal.getRoute()==='${want}'&&!!document.querySelector('#main h1')&&PandaServices.online`});await page.close();
  }
  {const page=await s.open('en',phone(E)),AR=await page.eval('PandaTabs.AR'),guide=fs.readFileSync(path.join(root,'docs/DEPLOY.md'),'utf8');for(const [en,ar] of Object.entries(AR))assert(guide.includes(`"${en}" → \`${ar}\``),'Not on the DRAFT list in DEPLOY.md: '+en);await page.close();}
  pass('On a phone the client has one tab for each part of the package (no Eat for Starter); every other page is a row on its tab with a way back, or behind the profile picture; all are at least 48 px high, in English and Arabic (DRAFT, every string listed in DEPLOY.md)');
  pass('Home on a phone is one green button that follows the day and one line for each thing: a whole day is logged with single taps, "All followed" fills only unanswered meals and Undo takes it back, and sleep, cardio, habits and notes are saved without touching steps or water');
  pass('Train and Eat on a phone: the plan first and one green button; a workout is marked done under its exercises, the meals of today are logged on Eat with the same answers as on Home, another menu is only used when the client says so, and the grocery list is a small button');
  pass('Progress on a phone: one green button and one number add the weight, a second weight or a waist on the same day goes into the same record, every measurement and daily record can be opened, and an old day is saved with numbers left out');
  pass('The Coach tab on a phone: the check-in (marked when it is due), a problem to report and the guides in one line, and the conversation with Send in sight; a problem is reported with one tap for each answer, nothing chosen beforehand, and the list opens instead when a problem is already on it');
  pass('A new client is asked for one thing at a time: the intake, the plan with three separate confirmations, the first day, the first weight, the first photo (the last two can wait), a due check-in goes ahead of them, and without a published plan Home, Train and Eat say that the coach is preparing it');
  pass('In a real browser on a phone (360 and 390 px, English and Arabic): every address the portal ever had still opens for Starter, Pro and Elite, no page is wider than the screen, and outside the intake every text is at least 14 px and every button 48 px');
  pass('In a real browser on a phone: a tap on every kind of notification opens its page, with the portal open or closed');
 }finally{await s.close();}
}
module.exports={ui,helpers:{data,route,phone,PEOPLE,small}};
