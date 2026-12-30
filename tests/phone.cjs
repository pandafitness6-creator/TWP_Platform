// The client's pages on a phone, in a real browser (see layout.cjs), at 360 and 390 px, in English and Arabic, for each
// package: every address the portal ever had still opens, every notification opens its page, and nothing widens the page.
// Called from verify.cjs; each check reports through pass().
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {helpers:{as,one,install,filled}}=require('./client-intake.cjs');
const {helpers:{setup,S,P,E,COACH,shift}}=require('./today.cjs');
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
  await db.query("update panda_records set data=data||$2::jsonb where kind='clients' and id=$1",[uid,JSON.stringify({name:{starter:'Sam Starter',pro:'Petra Pro',elite:'Alexandria Montgomery'}[name],start_date:shift(today,-60),end_date:shift(today,120),cardio_id:cardio,goal_weight:72,onboarding:{profile:true,guidelines:true,plans:true}})]);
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
function small(scope){
 const out=[],root=document.querySelector(scope);if(!root)return ['missing '+scope];const shown=el=>el.checkVisibility({opacityProperty:true,visibilityProperty:true});
 for(const el of root.querySelectorAll('button,a[href],summary,select,input:not([type=checkbox],[type=radio],[type=hidden],[type=file])')){if(!shown(el)||el.matches('.select-native'))continue;const r=el.getBoundingClientRect();if(r.width<1)continue;if(r.height<47.5||r.width<44)out.push(`${Math.round(r.width)}x${Math.round(r.height)} ${el.tagName.toLowerCase()} "${(el.innerText||el.getAttribute('aria-label')||'').trim().slice(0,30)}"`);}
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
   await tap(page,`#main .tab-rows a[href="#/${row}"]`);await page.until(`PandaPortal.getRoute()==='${row}'&&!!document.querySelector('.tab-back a')`,at(row));await size('.tab-back',row);
   assert.deepEqual(await page.eval("[...document.querySelectorAll('#mobile-nav [aria-current=page]')].map(a=>a.getAttribute('href').slice(2))"),[tab],at(row+' keeps its tab marked'));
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

async function ui({PGlite,bootstrap,migrations,root},html,pass){
 const s=await stage({PGlite,bootstrap,migrations,root},html,{data,route});
 assert(s,'The phone check needs Google Chrome or Microsoft Edge. Install one, or set PANDA_BROWSER to a Chromium-based browser.');
 try{
  for(const language of ['en','ar'])await Promise.all(Object.entries(PEOPLE).map(async([name,uid])=>{
   const page=await s.open(language,phone(uid)),at=x=>`${x}, ${name}, ${language}`;
   await menu(page,name,language,at);
   for(const address of ADDRESSES){
    const want=address.split('?')[0]||'dashboard';await page.go(address||'dashboard');
    assert.equal(await page.eval('PandaPortal.getRoute()'),want,at(address));
    const text=await page.eval("document.querySelector('#main').innerText");
    assert.doesNotMatch(text,/Page not found|الصفحة غير موجودة/,at(address));
    assert.equal(await page.eval("!!document.querySelector('#main .empty a[href=\"#/library\"].btn')&&!document.querySelector('#main .panel')"),WITHOUT[name].includes(want),at(address+': in the package?'));
    for(const width of [360,390]){await page.size(width,844);assert.equal(await wide(page),'',at(`${address} at ${width} px`));}
   }
   for(const address of NOTIFICATIONS){
    if(address==='#/checkins'&&WITHOUT[name].includes('checkins'))continue;
    const want={'#/':'dashboard','#/today':'dashboard'}[address]||address.slice(2).split('?')[0];
    await page.go('settings');await page.eval(`PandaPush.open(${JSON.stringify(address)})`);await page.until(`PandaPortal.getRoute()==='${want}'&&!!document.querySelector('#main h1')`,at('a tap on '+address));
    if(address.includes('peer='))await page.until("!!document.querySelector('[data-chat-form]')&&!document.querySelector('[data-chat-form]').hidden",at('the conversation opens'));
    if(address==='#/today')await page.until("(()=>{const r=document.querySelector('[data-today-root]').getBoundingClientRect();return r.top<innerHeight&&r.bottom>0;})()",at('the Today card is on screen'));
   }
   await page.close();
  }));
  // The portal was closed: the notification opens a new window with ?open=.
  for(const [address,want] of [['#/checkins','checkins'],['#/today','dashboard'],['#/messages?peer='+COACH,'messages']]){
   const page=await s.open('en',{...phone(E,'?open='+encodeURIComponent(address)),ready:`!!window.PandaPortal&&PandaPortal.getRoute()==='${want}'&&!!document.querySelector('#main h1')&&PandaServices.online`});await page.close();
  }
  {const page=await s.open('en',phone(E)),AR=await page.eval('PandaTabs.AR'),guide=fs.readFileSync(path.join(root,'docs/DEPLOY.md'),'utf8');for(const [en,ar] of Object.entries(AR))assert(guide.includes(`"${en}" → \`${ar}\``),'Not on the DRAFT list in DEPLOY.md: '+en);await page.close();}
  pass('On a phone the client has one tab for each part of the package (no Eat for Starter); every other page is a row on its tab with a way back, or behind the profile picture; all are at least 48 px high, in English and Arabic (DRAFT, every string listed in DEPLOY.md)');
  pass('In a real browser on a phone (360 and 390 px, English and Arabic): every address the portal ever had still opens for Starter, Pro and Elite, and no page is wider than the screen');
  pass('In a real browser on a phone: a tap on every kind of notification opens its page, with the portal open or closed');
 }finally{await s.close();}
}
module.exports={ui,helpers:{data,route,phone,PEOPLE}};
