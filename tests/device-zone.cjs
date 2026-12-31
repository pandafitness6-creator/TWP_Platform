// The client's time zone from their own device (migration 047, 16-cloud.js, 24-account-ui.js): saved at the first sign-in unless the
// coach chose one, and only asked about after that. Called from verify.cjs.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {helpers:{as,one,install,record,definition}}=require('./client-intake.cjs');
const {browser:{portal,until,tick}}=require('./access-expiry.cjs');
const {backend}=require('./intake-restore.cjs');
const {helpers:{setup,today,S,P,E,COACH}}=require('./today.cjs');
const M47='202612310047_device_timezone.sql',FN='panda_private.sync_client_access()';
const tell=(db,uid,zone,answer=null)=>as(db,uid,async()=>(await one(db,'select panda_device_timezone($1,$2) r',[zone,answer])).r);
const refused=(promise,code)=>assert.rejects(promise,e=>{assert.equal(e.code,code,e.message);return true;});
const account=(db,uid)=>one(db,'select timezone,device_timezone,device_timezone_at from panda_accounts where user_id=$1',[uid]);
const coachSets=async(db,uid,data)=>{const r=await record(db,'clients',uid),next={...r.data,...data};for(const k of Object.keys(data))if(data[k]===undefined)delete next[k];return as(db,COACH,()=>db.query('select panda_save($1::jsonb,$2)',[JSON.stringify([{kind:'clients',id:uid,data:next,revision:Number(r.revision)}]),'Updated client profile']));};
// A zone in which the given date is over already, or not yet begun.
const localDay=(tz,at=Date.now())=>new Intl.DateTimeFormat('en-CA',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit'}).format(at);

async function sql({PGlite,bootstrap,migrations},pass){
 const text=migrations.find(([f])=>f===M47)?.[1];assert(text,'Migration 047 is missing');
 {const bare=await install(PGlite,bootstrap,migrations.filter(([f])=>f<'202611020022'));await assert.rejects(()=>bare.exec(text),/review migration 047/);await bare.exec('rollback');await bare.close();}
 const db=await install(PGlite,bootstrap,migrations.filter(([f])=>f<M47));await setup(db);
 const all=async()=>JSON.stringify((await db.query('select * from panda_records order by kind,id')).rows)+JSON.stringify((await db.query('select user_id,active,access_expires_on,timezone,country_code from panda_accounts order by user_id')).rows),was=await all();
 await db.exec(text);const def=await definition(db,FN);await db.exec(text);assert.equal(await definition(db,FN),def);assert.equal(await all(),was);
 await db.exec(migrations.find(([f])=>f.startsWith('202611020022'))[1]);assert.notEqual(await definition(db,FN),def);await db.exec(text);assert.equal(await definition(db,FN),def);
 for(const [role,on] of [['anon',false],['authenticated',true]])assert.equal((await one(db,"select has_function_privilege($1,'panda_device_timezone(text,text)','execute') p",[role])).p,on,role);
 pass('Migration 047 stops without 022, changes no record, re-runs, and follows a re-run of 022; only a signed-in account may use it');

 // The first sign-in: nobody chose a zone.
 const before=await record(db,'clients',E);let r=await tell(db,E,'Asia/Dubai');assert.equal(r.changed,true);assert.equal(r.timezone,'Asia/Dubai');
 const after=await record(db,'clients',E);assert.deepEqual(after.data,{...before.data,timezone:'Asia/Dubai'},'nothing else on the profile');assert.equal(Number(after.revision),Number(before.revision)+1);
 let a=await account(db,E);assert.equal(a.timezone,'Asia/Dubai');assert.equal(a.device_timezone,'Asia/Dubai');
 const state=await as(db,E,async()=>(await one(db,'select panda_access_status() s')).s);assert.equal(state.timezone,'Asia/Dubai');assert.equal(state.timezone_source,'client');assert.equal((await today(db,E)).today.day,localDay('Asia/Dubai'));
 // The second sign-in, somewhere else: nothing happens without an answer.
 r=await tell(db,E,'Asia/Tokyo');assert.equal(r.changed,false);assert.equal((await account(db,E)).timezone,'Asia/Dubai');assert.equal((await account(db,E)).device_timezone,'Asia/Dubai');
 r=await tell(db,E,'Asia/Tokyo','keep');assert.equal(r.changed,false);a=await account(db,E);assert.equal(a.timezone,"Asia/Dubai");assert.equal(a.device_timezone,"Asia/Tokyo");
 r=await tell(db,E,'Asia/Tokyo','use');assert.equal(r.changed,true);assert.equal((await account(db,E)).timezone,'Asia/Tokyo');assert.equal((await record(db,'clients',E)).data.timezone,'Asia/Tokyo');
 pass('At the first sign-in the zone of the device is saved on the profile; in another zone nothing changes until the client says so, and "keep" is remembered');

 // The coach's choice.
 await coachSets(db,P,{timezone:'Asia/Colombo',country:'LK'});r=await tell(db,P,'Europe/Paris');assert.equal(r.changed,false);a=await account(db,P);assert.equal(a.timezone,'Asia/Colombo');assert.equal(a.device_timezone,'Europe/Paris');
 await tell(db,P,'Europe/Paris','use');assert.equal((await account(db,P)).timezone,'Europe/Paris');await coachSets(db,P,{timezone:'Asia/Colombo'});assert.equal((await account(db,P)).timezone,'Asia/Colombo','the coach can put it back');
 pass('A time zone chosen by the coach stays at the first sign-in; the coach can always set it again');

 // No other way in: the ordinary save, another account, the coach, names that are no place.
 const own=await record(db,'clients',E);
 for(const change of [{timezone:'Asia/Dubai'},{country:'JP'},{access_expires_on:'2100-01-01'}])await assert.rejects(()=>as(db,E,()=>db.query('select panda_save($1::jsonb,$2)',[JSON.stringify([{kind:'clients',id:E,data:{...own.data,...change},revision:Number(own.revision)}]),'x'])));
 await assert.rejects(()=>as(db,E,()=>db.query("update panda_accounts set device_timezone='Asia/Dubai'")),/permission denied/);
 await refused(tell(db,COACH,'Asia/Dubai'),'42501');for(const bad of ['UTC','Etc/GMT-4','Mars/Base','',null])await refused(tell(db,E,bad,'use'),'22023');await refused(tell(db,E,'Asia/Dubai','maybe'),'22023');
 assert.equal((await one(db,"select count(*)::int n from panda_events where label='Updated time zone from device' and owner_id=$1",[E])).n,2);
 pass('A client can change only the zone, only through this question, and not the country or the end of access');

 // The last day of access: a zone in which that day is over would end it at once.
 const far='Pacific/Pago_Pago',ahead='Pacific/Kiritimati';await coachSets(db,S,{timezone:far,access_expires_on:localDay(far)});
 await refused(tell(db,S,ahead,'use'),'22023');assert.equal((await account(db,S)).timezone,far);assert(await as(db,S,async()=>(await one(db,'select panda_private.ready() ok')).ok));
 await coachSets(db,S,{timezone:undefined});await db.query("update panda_records set data=data||jsonb_build_object('default_timezone',$1::text) where kind='settings' and id='brand'",[far]);
 r=await tell(db,S,ahead);assert.equal(r.changed,false);assert.equal(r.timezone,null);assert(await as(db,S,async()=>(await one(db,'select panda_private.ready() ok')).ok));
 pass('A new time zone never ends a client\'s access on the spot: neither the automatic one nor the one they ask for');
 await db.close();
}

async function ui({PGlite,bootstrap,migrations,root},html,pass){
 const db=await install(PGlite,bootstrap,migrations);await setup(db);const windows=[];
 async function open(uid,login,zone){
  const t=portal(html),route=backend(db,[],uid,{zone:true}),net={asked:[],zone};await tick(150);
  // The clock of this device, for the page only.
  const Real=t.w.Intl.DateTimeFormat;t.w.Intl.DateTimeFormat=new Proxy(Real,{construct:(F,[l,o])=>new F(l,{timeZone:net.zone,...o}),apply:(F,_,[l,o])=>new F(l,{timeZone:net.zone,...o})});
  t.w.fetch=async(url,o={})=>{const u=new URL(url);net.asked.push(u.pathname);const [status,data]=await route(u.pathname+u.search,o.body?JSON.parse(o.body):undefined);return {ok:status<300,status,text:async()=>data===undefined?'':JSON.stringify(data)};};
  await until(()=>t.w.document.querySelector('[data-auth-form="login"]'),'login form');
  const f=t.w.document.querySelector('[data-auth-form="login"]');f.querySelector('[name="username"]').value=login;f.querySelector('[name="password"]').value='correct-password';f.dispatchEvent(new t.w.Event('submit',{bubbles:true,cancelable:true}));
  await until(()=>t.w.PandaServices.online,'signed in');await tick(60);
  Object.assign(t,{net,$:q=>t.w.document.querySelector(q),calls:()=>net.asked.filter(x=>x.endsWith('/panda_device_timezone')).length,question:()=>t.w.document.querySelector('.zone-question'),press:a=>t.w.document.querySelector(`[data-auth-action="${a}"]`).click()});windows.push(t);return t;
 }
 try{
  // First sign-in.
  const e1=await open(E,'client.e','Asia/Dubai');assert.equal(e1.calls(),1);assert.equal((await account(db,E)).timezone,'Asia/Dubai');assert.equal(e1.w.PandaCloud.access.timezone,'Asia/Dubai');assert(!e1.question());
  await e1.w.PandaCloud.refresh();assert.equal(e1.calls(),1,'asked once');
  // The profile on this page is the new one: the client's next save is accepted.
  await e1.w.PandaServices.commit(s=>{s.clients[0].goal='Run far';},'Updated profile');assert.equal((await record(db,'clients',E)).data.goal,'Run far');assert.equal((await record(db,'clients',E)).data.timezone,'Asia/Dubai');
  // A zone with the same clock, a browser that hides its place, an older name of a zone.
  for(const same of ['Asia/Muscat','UTC'])assert(!(await open(E,'client.e',same)).question(),same);
  const c=await open(S,'client.s','Asia/Calcutta');assert.equal((await account(db,S)).timezone,'Asia/Kolkata');assert(!c.question());
  const hidden=await open(P,'client.p','UTC');assert.equal(hidden.calls(),0);assert.equal((await account(db,P)).timezone,null);
  pass('The first sign-in saves the zone of the device before the page is drawn, once; UTC is not taken for a place, and a zone with the same clock is not asked about');

  // Travelling, with the portal left open.
  e1.net.zone='Asia/Tokyo';e1.w.document.dispatchEvent(new e1.w.Event('visibilitychange'));await until(()=>e1.question(),'the question');assert.match(e1.question().textContent,/Are you in another time zone\?.*This device:.*Tokyo.*Your portal:.*Dubai/s);
  assert.equal((await account(db,E)).timezone,'Asia/Dubai','only asked');
  e1.press('zone-keep');await until(()=>!e1.question(),'kept');const a=await account(db,E);assert.equal(a.timezone,"Asia/Dubai");assert.equal(a.device_timezone,"Asia/Tokyo");
  const e2=await open(E,'client.e','Asia/Tokyo');assert(!e2.question(),'not asked again on another day');assert.equal(e2.calls(),0);
  await db.query("update panda_accounts set device_timezone_at=now()-interval '31 days' where user_id=$1",[E]);const e3=await open(E,'client.e','Asia/Tokyo');assert(e3.question(),'after a month it asks again');
  e3.press('zone-use');await until(()=>e3.w.PandaCloud.access?.timezone==='Asia/Tokyo'&&!e3.question(),'changed');assert.equal((await record(db,'clients',E)).data.timezone,'Asia/Tokyo');
  await until(()=>e3.w.document.querySelector('[data-today-root]')&&/Tokyo|time of this device/.test(e3.$('#toast').textContent),'told');
  pass('In another zone the client is asked and nothing changes before the answer; "keep" is not asked again for a month, "use" moves the portal to the new time');

  // The coach is never asked, and sees the zone on the client page's form.
  const coach=await open(COACH,'coach','Europe/Paris');assert.equal(coach.calls(),0);assert(!coach.question());assert.equal(coach.w.PandaServices.get().clients.find(x=>x.id===E).timezone,'Asia/Tokyo');
  const guide=fs.readFileSync(path.join(root,'docs/DEPLOY.md'),'utf8');for(const [en,ar] of Object.entries(coach.w.PandaAccountUI.ZONE_AR))assert(guide.includes(`"${en}" → \`${ar}\``),'Not on the DRAFT list in DEPLOY.md: '+en);
  pass('The coach is not asked about a time zone, and sees the one that the client\'s device gave');
 }finally{for(const t of windows)t.close();await db.close();}
}
module.exports={sql,ui};
