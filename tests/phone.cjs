// The client's pages on a phone, in a real browser (see layout.cjs), at 360 and 390 px, in English and Arabic, for each
// package: every address the portal ever had still opens, every notification opens its page, and nothing widens the page.
// Called from verify.cjs; each check reports through pass().
const assert=require('node:assert/strict');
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

async function ui({PGlite,bootstrap,migrations,root},html,pass){
 const s=await stage({PGlite,bootstrap,migrations,root},html,{data,route});
 assert(s,'The phone check needs Google Chrome or Microsoft Edge. Install one, or set PANDA_BROWSER to a Chromium-based browser.');
 try{
  for(const language of ['en','ar'])await Promise.all(Object.entries(PEOPLE).map(async([name,uid])=>{
   const page=await s.open(language,phone(uid)),at=x=>`${x}, ${name}, ${language}`;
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
  pass('In a real browser on a phone (360 and 390 px, English and Arabic): every address the portal ever had still opens for Starter, Pro and Elite, and no page is wider than the screen');
  pass('In a real browser on a phone: a tap on every kind of notification opens its page, with the portal open or closed');
 }finally{await s.close();}
}
module.exports={ui,helpers:{data,route,phone,PEOPLE}};
