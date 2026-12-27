// Notifications and "Stay signed in" (migration 039, the panda-push function, src/pwa/sw.js, 16-cloud.js and
// 23-push.js). Runs the real handler, service worker and portal page; the push services are stand-ins here
// that decrypt what they get, as a browser would. No notification leaves this machine.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const {pathToFileURL}=require('node:url');
const {browser:{until,tick}}=require('./access-expiry.cjs');
const {helpers:{as,one,install,coachAccount,profile,plans}}=require('./client-intake.cjs');
const signup=require('./website-signup.cjs');
const {queue,wire,SECRET}=signup.helpers;
const M39='202612270039_push_notifications.sql',KEY='k'.repeat(40);
const COACH='00000000-0000-4000-9000-000000000001',A='00000000-0000-4000-9000-0000000000a1',B='00000000-0000-4000-9000-0000000000a2';
const b64=b=>Buffer.from(b).toString('base64url'),n=async(db,q,a)=>(await one(db,'select count(*)::int n from '+q,a)).n;

// --- A browser's push address with real keys, and what it reads from a message (RFC 8291) ------------------
function device(host='fcm.googleapis.com/fcm/send/'){const e=crypto.createECDH('prime256v1');e.generateKeys();return {endpoint:'https://'+host+crypto.randomUUID(),p256dh:b64(e.getPublicKey()),auth:b64(crypto.randomBytes(16)),e};}
function decrypt(d,body){
 const b=Buffer.from(body),salt=b.subarray(0,16),len=b[20],theirs=b.subarray(21,21+len),data=b.subarray(21+len),h=(s,k,i,l)=>Buffer.from(crypto.hkdfSync('sha256',k,s,i,l));
 const ikm=h(Buffer.from(d.auth,'base64url'),d.e.computeSecret(theirs),Buffer.concat([Buffer.from('WebPush: info\0'),d.e.getPublicKey(),theirs]),32);
 const c=crypto.createDecipheriv('aes-128-gcm',h(salt,ikm,'Content-Encoding: aes128gcm\0',16),h(salt,ikm,'Content-Encoding: nonce\0',12));c.setAuthTag(data.subarray(-16));
 const text=Buffer.concat([c.update(data.subarray(0,-16)),c.final()]);assert.equal(text.at(-1),2);return text.subarray(0,-1).toString();
}
// Supabase's auth.sessions, and the session id in the token.
const AUTH=`create table auth.sessions(id uuid primary key,user_id uuid references auth.users(id) on delete cascade,created_at timestamptz default now(),refreshed_at timestamp,not_after timestamptz);
create or replace function auth.jwt() returns jsonb language sql stable as $$select jsonb_build_object('iat',9999999999,'session_id',current_setting('request.jwt.claim.sid',true))$$;`;
const sessions={};
async function login(db,uid){sessions[uid]=crypto.randomUUID();await db.query('insert into auth.sessions(id,user_id) values($1,$2)',[sessions[uid],uid]);}
const me=async(db,uid,q,args,sid=sessions[uid])=>{await db.query("select set_config('request.jwt.claim.sid',$1,false)",[sid||'']);return (await as(db,uid,()=>one(db,`select ${q} r`,args))).r;};
const save=(db,uid,d,events=null,language='en')=>me(db,uid,'panda_push_save($1,$2,$3,$4,$5)',[d.endpoint,d.p256dh,d.auth,language,events]);
async function client(db,id,username){await db.query('insert into auth.users(id) values($1)',[id]);await db.query('select panda_register_client($1,$2,$3)',[id,username,JSON.stringify(profile(id,await plans(db,'coaching'),{name:'Secret Name',status:'active'}))]);await db.query('update panda_accounts set must_change_password=false where user_id=$1',[id]);await login(db,id);}
// Rows are written directly for the event tests, with the other record triggers off: only the queue is tested there.
const onlyPush=db=>db.exec('alter table panda_records disable trigger user;alter table panda_records enable trigger panda_push_record');
const allTriggers=db=>db.exec('alter table panda_records enable trigger user');
const due=db=>db.exec("update panda_private.push_queue set due_at=now()-interval '1 second',claimed_at=null");
const take=async db=>(await one(db,'select panda_push_take(50) r')).r;
const done=(db,row,sent=row.devices.map(d=>d.id),gone=[],retry=false)=>db.query('select panda_push_done($1,$2,$3,$4,$5)',[row.id,row.version,sent,gone,retry]);

async function sql({PGlite,bootstrap,migrations,root},pass){
 const db=await install(PGlite,bootstrap,migrations.filter(([f])=>f<M39)),text=migrations.find(([f])=>f===M39)[1];
 await db.exec(AUTH);await coachAccount(db);await login(db,COACH);await client(db,A,'client.a');await client(db,B,'client.b');
 await db.exec(text);const phone=device(),desk=device('wns2-by3p.notify.windows.com/w/?token='),coachDevice=device('web.push.apple.com/');
 await save(db,A,phone);await db.exec(text);assert.equal(await n(db,'panda_private.push_subscriptions'),1);
 for(const role of ['anon','authenticated','service_role']){await db.exec('set role '+role);try{
  for(const t of ['push_subscriptions','push_queue','push_shown','push_access_notices','push_settings'])await assert.rejects(()=>db.query('select * from panda_private.'+t),/permission denied/);
  if(role!=='service_role')for(const q of ['panda_push_take(1)',"panda_push_done(1,1,'{}','{}',false)","panda_push_authorized('x')"])await assert.rejects(()=>db.query('select '+q),/permission denied/);
  if(role==='anon')await assert.rejects(()=>db.query('select panda_push_off()'),/permission denied/);
 }finally{await db.exec('reset role');}}
 for(const endpoint of ['http://fcm.googleapis.com/x','https://evil.example/x','https://fcm.googleapis.com.evil.example/x','https://evil.example/fcm.googleapis.com/','https://169.254.169.254/x'])await assert.rejects(()=>save(db,A,{...device(),endpoint}),/cannot receive notifications/,endpoint);
 await assert.rejects(()=>save(db,A,{...device(),p256dh:'short'}),/cannot receive notifications/);
 assert.deepEqual((await save(db,A,phone,['message','access','nonsense'])).events,['message'],'a client cannot choose coach events');
 assert.deepEqual((await save(db,A,phone)).events,['message','checkin','plan']);assert.deepEqual((await save(db,COACH,coachDevice)).events,['message','checkin','intake','access']);
 pass('Migration 039 installs over a running portal and re-runs; its tables are closed to every API role; a device can only be registered by a signed-in person, at the four browser push services, for the events of their role');

 // Messages: one per conversation until read or for an hour.
 const send=(from,body)=>me(db,from,'panda_chat_send($1,$2,$3)',[thread,body,crypto.randomUUID()]),thread=await me(db,A,'panda_chat_open($1)',[COACH]).then(r=>r?.id||r);
 for(let i=0;i<3;i++)await send(A,'private words '+i);
 assert.equal(await n(db,'panda_private.push_queue'),1);assert.deepEqual(await take(db),[],'a short wait first, so a reader at the screen is not disturbed');
 await due(db);let rows=await take(db);assert.equal(rows.length,1);assert.equal(rows[0].url,'#/messages?peer='+A);assert.equal(rows[0].role,'coach');assert.equal(rows[0].devices.length,1);
 assert.doesNotMatch(JSON.stringify(rows),/private words|Secret Name/);assert.deepEqual(await take(db),[],'held while it is being sent');await done(db,rows[0]);
 assert.equal(await n(db,'panda_private.push_queue'),0);
 await send(A,'again');await due(db);assert.deepEqual(await take(db),[]);assert.equal(await n(db,'panda_private.push_queue'),0);
 await db.exec("update panda_private.push_shown set shown_at=now()-interval '61 minutes'");await send(A,'later');await due(db);rows=await take(db);assert.equal(rows.length,1);await done(db,rows[0]);
 const last=(await one(db,'select max(id) m from panda_chat_messages')).m;await me(db,COACH,'panda_chat_mark_read($1,$2)',[thread,String(last)]);
 await send(A,'after reading');await due(db);rows=await take(db);assert.equal(rows.length,1);
 // Read before it is sent: nothing. A message that arrives during sending is not lost.
 await send(A,'during sending');await done(db,rows[0]);assert.equal(await n(db,'panda_private.push_queue'),1);
 await me(db,COACH,'panda_chat_mark_read($1,$2)',[thread,String((await one(db,'select max(id) m from panda_chat_messages')).m)]);await due(db);assert.deepEqual(await take(db),[]);
 await send(COACH,'reply');await due(db);rows=await take(db);assert.equal(rows[0].url,'#/messages?peer='+COACH);assert.equal(rows[0].role,'client');await done(db,rows[0]);
 await send(B,'x').then(()=>assert.fail(),()=>{});
 pass('Several messages give one notification per conversation, until it is read or an hour has passed; a message read before sending gives none; the queue holds no text or name');

 // Check-ins, intakes and plans.
 await onlyPush(db);
 const row=(kind,id,owner,data)=>db.query('insert into panda_records(kind,id,owner_id,data) values($1,$2,$3,$4) on conflict (kind,id) do update set data=excluded.data',[kind,id,owner,JSON.stringify(data)]);
 await row('checkins','c1',A,{id:'c1',status:'submitted'});await row('checkins','c2',B,{id:'c2',status:'submitted'});await db.query("delete from panda_records where kind='client_intake'");await row('client_intake',A,A,{id:A,status:'submitted'});
 await due(db);rows=await take(db);assert.deepEqual(rows.map(r=>r.event+r.url).sort(),['checkin#/reviews','intake#/clients']);for(const r of rows)await done(db,r);
 await row('checkins','c1',A,{id:'c1',status:'reviewed'});await row('checkins','c1',A,{id:'c1',status:'reviewed',feedback:'edited'});
 await due(db);rows=await take(db);assert.deepEqual(rows.map(r=>r.role+r.event+r.url),['clientcheckin#/checkins']);await done(db,rows[0]);
 const c=(await one(db,"select data from panda_records where kind='clients' and id=$1",[A])).data,edit=(kind,id,patch)=>db.query('update panda_records set data=data||$3 where kind=$1 and id=$2',[kind,id,JSON.stringify(patch)]);
 for(let i=0;i<4;i++)await edit('programs',c.program_id,{notes:'edit '+i});
 assert.equal(await n(db,'panda_private.push_queue'),1);const wait=await one(db,'select extract(epoch from due_at-now())::int s from panda_private.push_queue');assert(wait.s>590&&wait.s<=600);
 await db.exec("update panda_private.push_queue set created_at=now()-interval '55 minutes'");await edit('programs',c.program_id,{notes:'more'});assert((await one(db,'select extract(epoch from due_at-now())::int s from panda_private.push_queue')).s<=300,'an hour at most');
 await db.exec("update panda_private.push_queue set created_at=now()");await due(db);rows=await take(db);assert.equal(rows[0].url,'#/training');await done(db,rows[0]);
 await edit('programs',c.program_id,{versions:[1],version:99});await edit('clients',A,{weight:71});assert.equal(await n(db,'panda_private.push_queue'),0,'bookkeeping and profile edits are not plan changes');
 await edit('programs',c.program_id,{notes:'z'});await edit('nutrition_plans',c.nutrition_id,{notes:'z'});await due(db);rows=await take(db);assert.equal(rows.length,1);assert.equal(rows[0].url,'#/dashboard');await done(db,rows[0]);
 await edit('clients',A,{nutrition_id:''});await edit('clients',A,{nutrition_id:c.nutrition_id});await due(db);assert.equal((rows=await take(db))[0].url,'#/nutrition');await done(db,rows[0]);
 await edit('clients',A,{nutrition_id:''});await edit('clients',A,{nutrition_id:c.nutrition_id});await edit('clients',A,{nutrition_id:''});await due(db);assert.deepEqual(await take(db),[],'taken away again before sending');await edit('clients',A,{nutrition_id:c.nutrition_id});
 await db.exec('delete from panda_private.push_queue');
 pass('Submitted check-ins and intakes notify the coach, a review and a published, changed or assigned plan the client; plan edits wait 10 minutes after the last save (an hour at most) and give one notification; each opens its page');

 // Access ending: 7 days, then 1 day, once each, one notification for all, in the coach's daytime.
 const at=async h=>(await one(db,"select ((now() at time zone panda_private.default_timezone())::date+make_time($1,0,0)) at time zone panda_private.default_timezone() t",[h])).t,check=async h=>(await one(db,'select panda_private.push_access_check($1) n',[await at(h)])).n;
 const ends=(id,d)=>db.query('update panda_accounts set access_expires_on=(now() at time zone panda_private.default_timezone())::date+$2::int where user_id=$1',[id,d]),again=()=>db.exec('update panda_private.push_settings set access_checked_on=null');
 await ends(A,7);await ends(B,5);assert.equal(await check(6),0);assert.equal(await check(9),2);assert.equal(await n(db,"panda_private.push_queue where event='access'"),1);
 assert.equal(await check(10),0);await again();assert.equal(await check(10),0);await ends(A,1);await again();assert.equal(await check(10),1);await ends(B,30);await again();assert.equal(await check(10),0);
 await due(db);rows=await take(db);assert.deepEqual(rows.map(r=>r.event+r.url),['access#/coach']);await done(db,rows[0]);await ends(A,null);await ends(B,null);
 pass('The coach hears once when a client\'s access is 7 days and once when it is 1 day from ending: one notification for all clients, between 08:00 and 20:00 in the coach\'s time zone');

 // Failures, switches, expiry, and everything that stops notifications.
 const event=()=>edit('checkins','c1',{status:'submitted'}).then(()=>db.exec("delete from panda_private.push_queue")).then(()=>edit('checkins','c1',{status:'reviewed'})).then(()=>due(db)).then(()=>take(db));
 await save(db,A,desk);rows=await event();assert.equal(rows[0].devices.length,2);
 const [first,second]=rows[0].devices.map(d=>d.id);await done(db,rows[0],[first],[],true);assert.deepEqual(await take(db),[]);await due(db);rows=await take(db);assert.deepEqual(rows[0].devices.map(d=>d.id),[second]);
 for(let i=0;i<4&&rows.length;i++){await done(db,rows[0],[],[],true);await due(db);rows=await take(db);}assert.equal(await n(db,'panda_private.push_queue'),0,'given up after five tries');
 rows=await event();await done(db,rows[0],[first],[second]);assert.equal(await n(db,'panda_private.push_subscriptions where user_id=$1',[A]),1);
 const left=(await one(db,'select endpoint from panda_private.push_subscriptions where user_id=$1',[A])).endpoint,mine=left===phone.endpoint?phone:desk;
 await save(db,A,mine,['message']);assert.deepEqual(await event(),[],'switched off for this device');await save(db,A,mine);
 await db.query("update panda_accounts set access_expires_on=current_date-3 where user_id=$1",[A]);assert.deepEqual(await event(),[]);
 await db.query("update panda_accounts set access_expires_on=null where user_id=$1",[A]);assert.equal((await event()).length,1,'renewed: they arrive again');
 pass('A failed device is tried again (5 times at most) without repeating the others; an address the push service no longer knows is deleted; a switched-off event is not sent; an expired client gets nothing until renewed');

 const has=id=>n(db,'panda_private.push_subscriptions where user_id=$1',[id]),live=id=>n(db,'auth.sessions where user_id=$1',[id]);
 await db.query('delete from auth.sessions where user_id=$1',[A]);assert.deepEqual(await event(),[],'the sign-in it belonged to ended');
 await login(db,A);assert.deepEqual((await me(db,A,'panda_push_sync($1,$2)',[mine.endpoint,'ar'])).events,['message','checkin','plan']);rows=await event();assert.equal(rows[0].devices[0].language,'ar');
 // Another person signs in on the same browser.
 assert.equal(await me(db,B,'panda_push_sync($1,$2)',[mine.endpoint,'en']),null);assert.equal(await has(A),0);
 await save(db,A,phone);await save(db,A,desk);await me(db,A,'panda_push_off($1)',[desk.endpoint]);assert.equal(await has(A),1);await me(db,A,'panda_push_off()');assert.equal(await has(A),0);
 await save(db,A,phone);await db.query('update panda_accounts set session_cutoff=now() where user_id=$1',[A]);assert.equal(await has(A),0,'password reset');
 await allTriggers(db);
 for(const status of ['paused','archived']){
  await save(db,A,phone);if(!await live(A))await login(db,A);
  const set=async s=>{const r=await one(db,"select data,revision from panda_records where kind='clients' and id=$1",[A]);await me(db,COACH,'panda_save($1::jsonb,$2)',[JSON.stringify([{kind:'clients',id:A,data:{...r.data,status:s},revision:Number(r.revision)}]),'Status']);};
  await set(status);assert.equal(await has(A),0,status);assert.equal(await live(A),0,status);await set('active');assert.equal(await live(A),0,'giving access back does not bring the sign-in back');await login(db,A);
 }
 await save(db,B,desk);await me(db,COACH,'panda_delete_client($1,$2)',[B,'Secret Name']);assert.equal(await has(B),0);assert.equal(await live(B),0);
 // Unused for 30 days.
 await db.query("update auth.sessions set created_at=now()-interval '90 days',refreshed_at=(now() at time zone 'utc')-interval '29 days' where user_id=$1",[A]);await db.exec('select panda_private.push_housekeeping()');assert.equal(await live(A),1);
 await db.query("update auth.sessions set refreshed_at=(now() at time zone 'utc')-interval '31 days' where user_id=$1",[A]);await db.exec('select panda_private.push_housekeeping()');assert.equal(await live(A),0);assert.equal(await live(COACH),1);await login(db,A);
 pass('Signing out of all devices, a password reset, pausing, archiving and deleting remove the person\'s devices; pausing and archiving also end their sessions for good; sessions unused for 30 days end; another person on the same browser never gets the first one\'s notifications');

 // A broken queue never stops a save.
 await save(db,COACH,coachDevice);await save(db,A,phone);const good=(await one(db,"select pg_get_functiondef('panda_private.push_add(uuid,text,text,text,interval)'::regprocedure) d")).d;
 await db.exec("create or replace function panda_private.push_add(p_user uuid,p_event text,p_ref text default '',p_page text default null,p_delay interval default interval '10 seconds') returns void language plpgsql as $$begin raise exception 'broken'; end$$");
 assert((await send(A,'still arrives')).id);
 {const r=await one(db,"select data,revision from panda_records where kind='programs' and id=$1",[c.program_id]);await me(db,COACH,'panda_save($1::jsonb,$2)',[JSON.stringify([{kind:'programs',id:c.program_id,data:{...r.data,versions:[],name:'Renamed'},revision:Number(r.revision)}]),'Plan']);
  assert.equal((await one(db,"select data->>'name' x from panda_records where kind='programs' and id=$1",[c.program_id])).x,'Renamed');}
 await db.exec('drop table panda_private.push_queue cascade');assert((await send(A,'and this')).id);
 await db.query('update panda_accounts set active=false where user_id=$1',[A]);assert.equal((await one(db,'select active a from panda_accounts where user_id=$1',[A])).a,false);assert.equal(await live(A),0,'the sessions end even so');
 assert(good);assert.doesNotMatch(text.slice(text.indexOf('-- 3. The triggers'),text.indexOf('-- 4. The device')),/net\.http|perform pg_sleep/);
 await db.close();
 pass('With the notification queue broken or missing, messages, plan saves and pausing a client still work; the triggers make no network call');
 await handler({root},pass);await worker(root,pass);build(root,pass);
}

async function handler({root},pass){
 const load=f=>import(pathToFileURL(path.join(root,'supabase/functions/panda-push',f)).href),{encrypt,vapidKey}=await load('webpush.js'),{createHandler,TEXT}=await load('handler.js');
 // RFC 8291, appendix A.
 {
  const pub='BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',p=Buffer.from(pub,'base64url'),jwk={kty:'EC',crv:'P-256',x:b64(p.subarray(1,33)),y:b64(p.subarray(33))},curve={name:'ECDH',namedCurve:'P-256'};
  const keys={publicKey:await crypto.subtle.importKey('jwk',jwk,curve,true,[]),privateKey:await crypto.subtle.importKey('jwk',{...jwk,d:'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'},curve,false,['deriveBits'])};
  const out=await encrypt('When I grow up, I want to be a watermelon',{p256dh:'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',auth:'BTBZMqHH6r4Tts7J_aSIgg'},{salt:Buffer.from('DGv6ra1nlYgDCS1FRnbzlw','base64url'),keys});
  assert.equal(b64(out),'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
 }
 const {publicKey,privateKey}=crypto.generateKeyPairSync('ec',{namedCurve:'prime256v1'}),j=publicKey.export({format:'jwk'}),pub=b64(Buffer.concat([Buffer.from([4]),Buffer.from(j.x,'base64url'),Buffer.from(j.y,'base64url')])),priv=privateKey.export({format:'jwk'}).d;
 await assert.rejects(()=>vapidKey(pub,'short'));
 const env={SUPABASE_URL:'https://test.supabase.co',SUPABASE_SECRET_KEYS:JSON.stringify({default:SECRET}),PANDA_VAPID_PUBLIC_KEY:pub,PANDA_VAPID_PRIVATE_KEY:priv,PANDA_ALLOWED_ORIGINS:'https://panda.test'};
 const devices=['fcm.googleapis.com/fcm/send/','wns2-x.notify.windows.com/w/','updates.push.services.mozilla.com/wpush/','web.push.apple.com/'].map(h=>device(h)),answers=[201,410,500,403],got=[],finished=[],logs=[];
 let rows=[];const fetchStub=async(url,init)=>{
  if(url.startsWith(env.SUPABASE_URL)){assert.equal(init.headers.apikey,SECRET);const name=url.split('/').pop(),args=JSON.parse(init.body);
   if(name==='panda_push_authorized')return Response.json(args.p_key===KEY);if(name==='panda_push_take'){const r=rows;rows=[];return Response.json(r);}if(name==='panda_push_done'){finished.push(args);return new Response(null,{status:204});}throw Error(name);}
  const i=devices.findIndex(d=>d.endpoint===url);assert(i>=0,'only known devices');assert.equal(init.redirect,'manual');
  const [,token,k]=/^vapid t=([^,]+), k=(.+)$/.exec(init.headers.Authorization),[h,p,s]=token.split('.'),claims=JSON.parse(Buffer.from(p,'base64url'));
  assert.equal(k,pub);assert(crypto.verify('sha256',Buffer.from(h+'.'+p),{key:publicKey,dsaEncoding:'ieee-p1363'},Buffer.from(s,'base64url')));assert.equal(claims.aud,new URL(url).origin);assert.equal(claims.sub,'https://panda.test');assert(claims.exp*1000-Date.now()<864e5);
  got.push(JSON.parse(decrypt(devices[i],init.body)));return new Response('',{status:answers[i]});};
 const call=(h,key=KEY,method='POST')=>h(new Request('https://x.test/',{method,headers:{'x-panda-push-key':key}})),log=console.log,err=console.error;
 console.log=(...a)=>logs.push(a.join(' '));console.error=(...a)=>logs.push(a.join(' '));
 try{
  const h=createHandler({env,fetch:fetchStub});assert.equal((await call(h,KEY,'GET')).status,405);assert.equal((await call(h,'')).status,401);assert.equal((await call(h,'w'.repeat(40))).status,401);
  assert.equal((await call(createHandler({env:{...env,PANDA_VAPID_PRIVATE_KEY:''},fetch:fetchStub}))).status,503);
  rows=[{id:7,version:2,event:'message',role:'client',ref:'t1',url:'#/messages?peer='+COACH,devices:devices.map((d,i)=>({id:'d'+i,endpoint:d.endpoint,p256dh:d.p256dh,auth:d.auth,language:i?'ar':'en'}))}];
  const r=await call(h);assert.deepEqual(await r.json(),{ok:true,sent:1,gone:1,retry:1,failed:1});
  assert.deepEqual(finished,[{p_id:7,p_version:2,p_sent:['d0'],p_gone:['d1'],p_retry:true}]);
  // An address outside the push services is never called, whatever the database says.
  rows=[{id:8,version:1,event:'plan',role:'client',ref:'',url:'#/training',devices:[{...device(),id:'x',endpoint:'https://evil.example/x'}]}];assert.equal((await (await call(h)).json()).failed,1);
 }finally{console.log=log;console.error=err;}
 assert.deepEqual(got.find(m=>m.lang==='en'),{title:'Train With Panda',body:'You have a new message.',lang:'en',tag:'message:t1',url:'#/messages?peer='+COACH});assert(got.some(m=>m.body==='لديك رسالة جديدة.'));
 assert.doesNotMatch(logs.join('\n'),/https?:|kkkk|sb_secret/);assert(!logs.join('\n').includes(priv));
 const guide=fs.readFileSync(path.join(root,'docs/DEPLOY.md'),'utf8');for(const t of Object.values(TEXT))assert(guide.includes(`"${t.en}" → \`${t.ar}\``),t.en);
 pass('panda-push answers only the scheduled call\'s key; messages are encrypted for the device (RFC 8291 test vector) and signed with this portal\'s key; the text is one of seven fixed lines in English or Arabic; logs hold no address or key; 404/410 deletes a device, 429/5xx is tried again');
}

function worker(root,pass){
 const code=fs.readFileSync(path.join(root,'src/pwa/sw.js'),'utf8');
 const make=(windows=[])=>{const on={},shown=[],opened=[],self={addEventListener:(k,f)=>{on[k]=f;},skipWaiting(){},registration:{showNotification:async(title,o)=>{shown.push({title,...o});}},clients:{claim(){},matchAll:async()=>windows,openWindow:async u=>{opened.push(u);}}};vm.runInNewContext(code,{self,encodeURIComponent});
  const fire=async(k,e)=>{let p;on[k]({...e,waitUntil:x=>{p=x;}});await p;};return {on,shown,opened,fire};};
 return (async()=>{
  let s=make();assert.deepEqual(Object.keys(s.on).sort(),['activate','install','notificationclick','push']);
  await s.fire('push',{data:{json:()=>({title:'Train With Panda',body:'x',lang:'ar',tag:'plan',url:'#/training'})}});assert.equal(s.shown[0].dir,'rtl');assert.equal(s.shown[0].tag,'plan');assert.equal(s.shown[0].data.url,'#/training');
  await s.fire('push',{data:null});assert.equal(s.shown.length,2,'always shows one');
  for(const url of ['https://evil.example/','//evil.example','#/x?next=https://evil','javascript:alert(1)']){await s.fire('push',{data:{json:()=>({url})}});assert.equal(s.shown.at(-1).data.url,'#/');}
  const tap=url=>({notification:{data:{url},close(){}}});await s.fire('notificationclick',tap('#/messages?peer='+A));assert.deepEqual(s.opened,['/?open='+encodeURIComponent('#/messages?peer='+A)]);
  const posts=[];let focused=0;s=make([{visibilityState:'visible',postMessage:m=>posts.push(m),focus:async()=>{focused++;}}]);await s.fire('notificationclick',tap('#/reviews'));assert.deepEqual({...posts[0]},{type:'panda-open',url:'#/reviews'});assert.equal(focused,1);assert.equal(s.opened.length,0);
  pass('The service worker handles install, activate, push and taps only: no fetch handler and no cache; it always shows something, and opens nothing but portal pages, in the open portal if there is one');
 })();
}
function build(root,pass){
 const m=JSON.parse(fs.readFileSync(path.join(root,'src/pwa/manifest.webmanifest'),'utf8'));assert.equal(m.display,'standalone');assert.equal(m.background_color,'#070b0c');
 for(const [f,size] of [...m.icons.map(i=>[path.basename(i.src),Number(i.sizes.split('x')[0])]),['apple-touch-icon.png',180],['badge-96.png',96]]){const b=fs.readFileSync(path.join(root,'src/pwa/icons',f));assert.equal(b.readUInt32BE(16),size,f);assert.equal(b.readUInt32BE(20),size,f);}
 assert(m.icons.some(i=>i.purpose==='maskable')&&m.icons.some(i=>i.sizes==='192x192')&&m.icons.some(i=>i.sizes==='512x512'));
 pass('The manifest has 192, 512 and maskable icons with the right sizes, plus an Apple touch icon');
}

// --- The portal page ----------------------------------------------------------------------------------------
async function ui({PGlite,bootstrap,migrations,root},html,pass){
 const db=await install(PGlite,bootstrap,migrations),run=queue();await db.exec(AUTH);await coachAccount(db);await login(db,COACH);await client(db,A,'client.a');
 const vapid=device().p256dh,withKey=html.replace(/window\.PANDA_CONFIG\s*=\s*\{[\s\S]*?\};/,()=>`window.PANDA_CONFIG = ${JSON.stringify({mode:'online',supabaseUrl:'https://test.supabase.co',publishableKey:'sb_publishable_test',authDomain:'accounts.panda.invalid',vapidPublicKey:vapid})};`);
 const PROJECT='https://test.supabase.co',STAY='panda:session:stay:v1',TAB='panda:session:v1';
 const token=(uid,sid,r='r1',ttl=3600)=>({access_token:'h.'+Buffer.from(JSON.stringify({iat:1,sub:uid,session_id:sid})).toString('base64url')+'.s',refresh_token:r,expires_in:ttl,expires_at:Math.floor(Date.now()/1000)+ttl,user:{id:uid}});
 const submit=(t,f)=>f.dispatchEvent(new t.w.Event('submit',{bubbles:true,cancelable:true})),$=(t,s)=>t.w.document.querySelector(s);
 // The browser parts jsdom lacks, and the calls the shared stand-in does not know.
 function open({url='https://panda.test/',page=withKey,uid=A,permission='default',answer='granted',agent,noPush=false,local,tab,alive=()=>true,sub=null,refresh}={}){
  const log=[],state={sub,refresh,registered:0,asked:0,sw:null};
  const t=signup.portal(page,url,w=>{
   if(local)w.localStorage.setItem(STAY,JSON.stringify(local));if(tab)w.sessionStorage.setItem(TAB,JSON.stringify({project:PROJECT,session:tab}));
   if(agent){Object.defineProperty(w.navigator,'userAgent',{value:agent});}
   const makeSub=()=>{const d=device();return {endpoint:d.endpoint,options:{},toJSON:()=>({keys:{p256dh:d.p256dh,auth:d.auth}}),unsubscribe:async()=>{state.sub=null;log.push('unsubscribed');return true;}};};state.make=makeSub;if(sub===true)state.sub=makeSub();
   if(!noPush){
    const reg={pushManager:{getSubscription:async()=>state.sub,subscribe:async o=>{assert.equal(o.userVisibleOnly,true);log.push('subscribed');return state.sub=makeSub();}}};
    Object.defineProperty(w.navigator,'serviceWorker',{value:{register:async(u,o)=>{assert.equal(u,'/sw.js');assert.equal(o.updateViaCache,'none');state.registered++;return reg;},ready:Promise.resolve(reg),getRegistration:async()=>state.sub||state.registered?reg:undefined,addEventListener:(k,f)=>{state.sw=f;}}});
    w.PushManager=class{};w.Notification={permission,requestPermission:async()=>{state.asked++;w.Notification.permission=answer;return answer;}};
   }
   wire(db,run,null,null)(w);const base=w.fetch;
   w.fetch=async(u,o={})=>{const p=new URL(u),reply=(status,data)=>({ok:status<300,status,text:async()=>data===undefined?'':JSON.stringify(data)});log.push((o.method||'GET')+' '+p.pathname+p.search);
    const claims=()=>JSON.parse(Buffer.from(o.headers.Authorization.split('.')[1],'base64url'));
    if(p.pathname==='/auth/v1/token')return p.search.includes('refresh_token')?state.refresh?state.refresh(JSON.parse(o.body)):reply(400,{msg:'gone'}):reply(200,token(uid,sessions[uid]));
    if(p.pathname==='/auth/v1/logout'){if(!alive('logout'))return reply(500,{msg:'down'});const c=claims(),all=p.searchParams.get('scope')==='global';await run(()=>db.query('delete from auth.sessions where '+(all?'user_id=$1':'id=$1'),[all?c.sub:c.session_id]));return reply(204);}
    if(p.pathname==='/auth/v1/user')return await alive('user',claims().session_id)?reply(200,{id:uid}):reply(403,{code:403,error_code:'session_not_found',msg:'Session from session_id claim in JWT does not exist'});
    if(p.pathname.startsWith('/rest/v1/rpc/panda_push_')){const b=JSON.parse(o.body),k=Object.keys(b),c=claims();try{return reply(200,await run(()=>me(db,c.sub,`panda_push_${p.pathname.split('_').pop()}(${k.map((x,i)=>x+'=>$'+(i+1)).join(',')})`,k.map(x=>b[x]),c.session_id)));}catch(e){return reply(400,{code:e.code,message:e.message});}}
    return base(u,o);};
  });
  return Object.assign(t,{log,state,local:()=>JSON.parse(t.w.localStorage.getItem(STAY)||'null'),tab:()=>t.w.sessionStorage.getItem(TAB)});
 }
 const using=async(t,task)=>{try{await task(t);assert.deepEqual(t.errors,[]);}finally{await tick(250);t.close();}};
 const signIn=async(t,remember)=>{await until(()=>$(t,'[data-auth-form="login"]'),'login form');const f=$(t,'[data-auth-form="login"]');const box=x=>f.querySelector(`[name="${x}"]`);assert.equal(box('remember').checked,false,'off by default');assert.match(f.textContent,/Don’t use this on a shared device/);box('username').value='client.a';box('password').value='x';box('remember').checked=remember;submit(t,f);await until(()=>t.w.PandaCloud.ready,'portal');};
 const settings=async t=>{t.w.location.hash='#/settings';await until(()=>$(t,'[data-auth-stay]'),'settings');};

 let kept;
 await using(open(),async t=>{await signIn(t,false);assert.equal(t.local(),null);assert(t.tab());});
 await using(open(),async t=>{await signIn(t,true);assert.equal(t.tab(),null);kept=t.local();assert.equal(kept.session.user.id,A);assert(Date.now()-kept.used<5000);
  await settings(t);assert.equal($(t,'[data-auth-stay]').checked,true);$(t,'[data-auth-stay]').click();assert.equal(t.local(),null);assert(t.tab());$(t,'[data-auth-stay]').click();assert(t.local());assert.equal(t.tab(),null);});
 await using(open({local:kept}),async t=>{await until(()=>t.w.PandaCloud.ready,'opened without signing in');assert(t.log.includes('GET /auth/v1/user'));});
 await using(open({local:{...kept,used:Date.now()-29*864e5}}),async t=>{await until(()=>t.w.PandaCloud.ready,'29 days');assert(Date.now()-t.local().used<10000,'using it starts the 30 days again');});
 await using(open({local:{...kept,used:Date.now()-30*864e5-1000}}),async t=>{await until(()=>$(t,'[data-auth-form="login"]'),'30 days');assert.equal(t.local(),null);assert(!t.log.some(x=>x.includes('/rest/')),'the old session is not used');});
 await using(open({local:{...kept,project:'https://other.supabase.co'}}),async t=>{await until(()=>$(t,'[data-auth-form="login"]'),'another project');});
 pass('"Stay signed in on this device" is off by default, warns about shared devices, survives closing the browser when ticked, can be switched in Settings, and ends after 30 days without use');

 // Ended on the server: signed out, paused or reset elsewhere. No connection is not an ending.
 await using(open({local:kept,alive:()=>false}),async t=>{await until(()=>/You have been signed out/.test($(t,'#main')?.textContent||''),'told so');assert.equal(t.local(),null);assert(!t.log.some(x=>x.includes('panda_records')));});
 await using(open({local:kept}),async t=>{await until(()=>t.w.PandaCloud.ready,'portal');
  t.w.localStorage.removeItem(STAY);t.w.dispatchEvent(new t.w.StorageEvent('storage',{key:STAY,newValue:null}));await until(()=>$(t,'[data-auth-form="login"]'),'another tab signed out');});
 await using(open({local:kept}),async t=>{await until(()=>t.w.PandaCloud.ready,'portal');
  const other={...kept,session:token(COACH,sessions[COACH])};t.w.localStorage.setItem(STAY,JSON.stringify(other));t.w.dispatchEvent(new t.w.StorageEvent('storage',{key:STAY}));
  await until(()=>$(t,'[data-auth-form="login"]'),'someone else signed in');assert.equal(t.local().session.user.id,COACH,'theirs is left alone');});
 {
  // Two tabs: this one holds an old refresh token, another already renewed.
  const old={...kept,session:token(A,sessions[A],'r1',5)};
  const t=open({local:old,refresh:body=>{assert.equal(body.refresh_token,'r1');return {ok:true,status:200,text:async()=>JSON.stringify(token(A,sessions[A],'r2'))};}});
  await using(t,async()=>{await until(()=>t.w.PandaCloud.ready,'renewed');assert.equal(t.local().session.refresh_token,'r2');assert.equal(t.log.filter(x=>x.includes('grant_type=refresh_token')).length,1);
   t.w.localStorage.setItem(STAY,JSON.stringify({...t.local(),session:token(A,sessions[A],'r9')}));await t.w.PandaCloud.checkAccess();assert.equal(t.local().session.refresh_token,'r9');});
 }
 pass('Tabs share one session and renew it once; a device whose session was ended elsewhere shows the sign-in form instead of the portal');

 // Two devices of one person. The phone stays signed in; the laptop is an ordinary tab. The stand-in ends real rows.
 {
  await run(()=>db.query('delete from auth.sessions where user_id=$1',[A]));await run(()=>db.query('delete from panda_private.push_subscriptions'));
  const live=sid=>run(()=>n(db,'auth.sessions where id=$1',[sid])),devices=()=>run(async()=>(await db.query('select session_id s from panda_private.push_subscriptions where user_id=$1',[A])).rows.map(x=>x.s));
  await run(()=>login(db,A));const phoneSid=sessions[A];await run(()=>login(db,A));const laptopSid=sessions[A];
  let down=false;const alive=(what,sid)=>what==='user'?live(sid):!down;
  const look=t=>{Object.defineProperty(t.w.document,'visibilityState',{value:'visible',configurable:true});t.w.document.dispatchEvent(new t.w.Event('visibilitychange'));};
  const turnOn=async t=>{await settings(t);$(t,'[data-push-action="on"]').click();await until(()=>$(t,'[data-push-event]'),'switches');};
  const phone=open({local:{...kept,session:token(A,phoneSid)},alive}),laptop=open({tab:token(A,laptopSid),alive});
  await using(phone,()=>using(laptop,async()=>{
   for(const t of [phone,laptop]){await until(()=>t.w.PandaCloud.ready,'portal');await turnOn(t);}
   assert.deepEqual((await devices()).sort(),[phoneSid,laptopSid].sort());

   // Sign out: this device only.
   $(phone,'[data-auth-action="sign-out"]').click();await until(()=>$(phone,'[data-auth-form="login"]'),'phone signed out');
   assert(phone.log.includes('POST /auth/v1/logout?scope=local'));assert(!phone.log.some(x=>x.includes('scope=global')));assert.equal(phone.local(),null);assert.equal(phone.state.sub,null);
   assert.equal(await live(phoneSid),0);assert.equal(await live(laptopSid),1);assert.deepEqual(await devices(),[laptopSid],'the laptop keeps its notifications');
   assert.equal(await run(async()=>(await one(db,'select panda_private.session_live($1) x',[laptopSid])).x),true);
   look(laptop);await until(()=>laptop.log.filter(x=>x==='GET /auth/v1/user').length>=2,'laptop asked');await tick(100);assert(laptop.w.PandaCloud.ready,'the laptop stays signed in');assert(laptop.state.sub);

   // The phone signs in again; then the laptop signs out of all devices.
   await run(()=>login(db,A));const again=sessions[A];await signIn(phone,true);await turnOn(phone);assert.deepEqual((await devices()).sort(),[again,laptopSid].sort());
   const all=()=>$(laptop,'[data-auth-action="sign-out-all"]'),nothing=async why=>{await tick(150);assert(laptop.w.PandaCloud.ready,why);assert.equal((await devices()).length,2,why);assert.equal(await live(again)+await live(laptopSid),2,why);};
   let asked='',yes=false;laptop.w.confirm=m=>{asked=m;return yes;};await settings(laptop);
   all().click();await nothing('not confirmed');assert.match(asked,/^Sign out of all devices\?/);assert(!laptop.log.some(x=>x.includes('logout')));
   yes=true;down=true;all().click();await until(()=>laptop.log.some(x=>x.includes('scope=global')),'tried');await nothing('the server could not be reached');assert.match(laptop.w.document.body.textContent,/Your devices could not be signed out/);
   down=false;await until(()=>!all().disabled,'button');all().click();await until(()=>$(laptop,'[data-auth-form="login"]'),'laptop signed out');
   assert.deepEqual(await devices(),[]);assert.equal(await run(()=>n(db,'auth.sessions where user_id=$1',[A])),0);assert.equal(laptop.state.sub,null);assert.equal(laptop.tab(),null);
   look(phone);await until(()=>$(phone,'[data-auth-form="login"]'),'the phone is signed out too');assert.equal(phone.local(),null);
  }));
  // An ordinary tab whose session was ended elsewhere closes as well.
  await using(open({tab:token(A,laptopSid),alive}),async t=>{await until(()=>/You have been signed out/.test($(t,'#main')?.textContent||''),'told so');assert.equal(t.tab(),null);});
  await run(()=>login(db,A));kept={...kept,session:token(A,sessions[A])};
 }
 pass('Two devices: "Sign out" ends the session and notifications on that device only; "Sign out of all devices" asks first, ends both on every device, and changes nothing when the server cannot be reached');

 // Notifications: nothing before the tap.
 await using(open({local:kept}),async t=>{
  await until(()=>t.w.PandaCloud.ready,'portal');await settings(t);await tick(100);assert.equal(t.state.asked,0);assert.equal(t.state.registered,0);
  $(t,'[data-push-action="on"]').click();assert.equal(t.state.asked,1,'asked within the tap');await until(()=>$(t,'[data-push-event]'),'switches');
  assert.deepEqual([...t.w.document.querySelectorAll('[data-push-event]')].map(x=>[x.dataset.pushEvent,x.checked]),[['message',true],['checkin',true],['plan',true]]);
  $(t,'[data-push-event="plan"]').click();await until(()=>!$(t,'[data-push-event="plan"]').checked&&!$(t,'[data-push-event="plan"]').disabled,'saved');
  assert.deepEqual((await run(()=>one(db,'select events e from panda_private.push_subscriptions'))).e,['message','checkin']);
  t.w.PandaExperience.set('language','ar');await tick(50);t.w.PandaPortal.render();const text=$(t,'[data-push-panel]').textContent.replace(/Panda|iPhone|iPad|iOS/g,'');assert.doesNotMatch(text,/[A-Za-z]{3}/,text);t.w.PandaExperience.set('language','en');t.w.PandaPortal.render();
  $(t,'[data-push-action="off"]').click();await until(()=>$(t,'[data-push-action="on"]'),'off');assert.equal(await run(()=>n(db,'panda_private.push_subscriptions')),0);assert.equal(t.state.sub,null);
 });
 await using(open({local:kept,answer:'denied'}),async t=>{await until(()=>t.w.PandaCloud.ready,'portal');await settings(t);$(t,'[data-push-action="on"]').click();await until(()=>/Notifications are blocked/.test($(t,'[data-push-panel]').textContent),'blocked');assert.equal(t.state.registered,0);});
 await using(open({local:kept,sub:true}),async t=>{await until(()=>t.log.includes('unsubscribed'),'a device removed on the server is switched off here too');});
 await using(open({local:kept,page:html}),async t=>{await until(()=>t.w.PandaCloud.ready,'portal');await settings(t);assert.equal($(t,'[data-push-panel]'),null,'no key in the build: no setting');});
 const IPHONE='Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1';
 await using(open({local:kept,agent:IPHONE,noPush:true}),async t=>{await until(()=>t.w.PandaCloud.ready,'portal');await settings(t);assert.match($(t,'[data-push-panel]').textContent,/Add to Home Screen/);assert.equal($(t,'[data-push-action]'),null);});
 await using(open({local:kept,noPush:true}),async t=>{await until(()=>t.w.PandaCloud.ready,'portal');await settings(t);assert.match($(t,'[data-push-panel]').textContent,/does not support/);assert.doesNotMatch($(t,'[data-push-panel]').textContent,/Home Screen/);});
 pass('Permission is asked only by the tap on "Turn on notifications"; each event has its own switch per device; the Home Screen steps show only on an iPhone or iPad that needs them; everything is in Arabic too; without a key in the build the setting is hidden');

 // Tapping a notification.
 await using(open({local:kept,url:'https://panda.test/?open='+encodeURIComponent('#/checkins')}),async t=>{await until(()=>t.w.PandaCloud.ready&&t.w.PandaPortal.getRoute()==='checkins','check-ins');assert.equal(t.w.location.search,'');
  t.state.sw({data:{type:'panda-open',url:'#/training'}});await until(()=>t.w.PandaPortal.getRoute()==='training','training');t.state.sw({data:{type:'panda-open',url:'https://evil.example/'}});await tick(50);assert.equal(t.w.PandaPortal.getRoute(),'training');});
 await using(open({url:'https://panda.test/?open='+encodeURIComponent('#/nutrition')}),async t=>{await signIn(t,false);await until(()=>t.w.PandaPortal.getRoute()==='nutrition','the page after signing in');});
 await using(open({url:'https://panda.test/?open=https://evil.example/'}),async t=>{await signIn(t,false);assert.equal(t.w.location.search,'');assert.equal(t.w.location.origin,'https://panda.test');});
 pass('A tapped notification opens its page: in the open portal, in a new window, and after signing in first; other addresses are ignored');
 await db.close();
}
module.exports={sql,ui};
