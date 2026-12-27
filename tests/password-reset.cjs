// Forgot password, recovery email, coach reset and the daily counts (migrations 037 and 038, the panda-signup
// actions request_reset, check_reset, complete_reset and coach_summary, and scripts/reset-coach.mjs). Runs the
// real handler on PGlite through the stand-in of website-signup.cjs. No email exists here: the website sends it.
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {browser:{until,tick}}=require('./access-expiry.cjs');
const {helpers:{as,one,install,coachAccount,profile,plans}}=require('./client-intake.cjs');
const signup=require('./website-signup.cjs');
const {reactivateLevels,queue,signupHandler,signed,order,send,fromBrowser,accountRow,sha256,tokenOf,wire,SECRET}=signup.helpers;
const M37='202612270037_password_reset.sql',M38='202612270038_coach_summary.sql';
const COACH='00000000-0000-4000-9000-000000000001',HAND='00000000-0000-4000-9000-0000000000a1',OTHER='00000000-0000-4000-9000-0000000000a2';
const PORTAL='https://panda.test',NEW='a-brand-new-password-1';
const resetTokenOf=url=>{assert.match(url,/^https:\/\/panda\.test\/#reset=[A-Za-z0-9_-]{43}$/);return url.split('#reset=')[1];};
const ask=(handle,email)=>send(handle,signed({action:'request_reset',email}));
const check=(handle,token)=>send(handle,fromBrowser({action:'check_reset',token}));
const complete=(handle,token,password=NEW)=>send(handle,fromBrowser({action:'complete_reset',token,password}));
// Everything a reset must leave alone: the account but its two password columns, and every record of the client.
const untouched=async(db,id)=>JSON.stringify([await one(db,"select to_jsonb(a)-'must_change_password'-'session_cutoff' a from panda_accounts a where user_id=$1",[id]),
 (await db.query('select kind,id,data,revision,updated_at from panda_records where owner_id=$1 or id=$2 order by kind,id',[id,id])).rows,await one(db,'select to_jsonb(s) s from panda_signups s where user_id=$1',[id])]);
async function handClient(db,sb,id,username,password='start-password-1'){
 await db.query('insert into auth.users(id) values($1)',[id]);sb?.users.set(id,{email:username+'@accounts.panda.invalid',password});
 await db.query('select panda_register_client($1,$2,$3)',[id,username,JSON.stringify(profile(id,await plans(db,'coaching'),{name:username,status:'active'}))]);
 await db.query('update panda_accounts set must_change_password=false where user_id=$1',[id]);
}
const setRecovery=(db,id,email,who=COACH)=>as(db,who,()=>one(db,'select panda_set_recovery_email($1,$2) r',[id,email])).then(x=>x.r);
const clearLimits=db=>db.exec('delete from panda_reset_requests');

async function sql({PGlite,bootstrap,migrations,root},pass){
 const text=f=>migrations.find(([n])=>n===f)[1];
 // 1. Upgrade from 036: clients who already finished setup get their order email; others do not.
 {
  const db=await install(PGlite,bootstrap,migrations.filter(([f])=>f<M37));await reactivateLevels(db);await coachAccount(db);
  const run=queue(),{handle}=await signupHandler(root,db,run);
  const done=await send(handle,signed(order(1))),open=await send(handle,signed(order(2)));
  assert.equal((await send(handle,fromBrowser({action:'complete_setup',token:tokenOf(done.body.setup_url),password:NEW}))).status,200);
  await db.exec(text(M37));await db.exec(text(M38));
  const rows=async()=>(await db.query('select user_id,email_norm,source from panda_recovery_emails')).rows;
  const id=(await accountRow(db,done.body.username)).user_id;
  assert.deepEqual(await rows(),[{user_id:id,email_norm:'buyer.1@example.com',source:'order'}]);
  await setRecovery(db,id,'moved@example.com');await db.exec(text(M37));await db.exec(text(M38));
  assert.deepEqual(await rows(),[{user_id:id,email_norm:'moved@example.com',source:'coach'}]);
  // Finishing setup after 037 stores the address too.
  await send(handle,fromBrowser({action:'complete_setup',token:tokenOf(open.body.setup_url),password:NEW}));
  assert.equal((await rows()).find(r=>r.user_id!==id).email_norm,'buyer.2@example.com');await db.close();
  pass('Migration 037 gives clients who finished website setup their order email as recovery email (also when they finish later), re-runs without replacing an address the coach set');
 }

 const db=await install(PGlite,bootstrap,migrations);await reactivateLevels(db);await coachAccount(db);
 const run=queue(),{handle,sb,logs}=await signupHandler(root,db,run);
 // 2. Closed to everyone but the service role; the two coach RPCs refuse clients.
 for(const role of ['anon','authenticated']){await db.exec('set role '+role);try{
  for(const t of ['panda_recovery_emails','panda_reset_tokens','panda_reset_requests'])await assert.rejects(()=>db.query('select * from '+t),/permission denied/);
  for(const q of ["panda_reset_check('x')","panda_reset_consume('x')","panda_reset_finish('x')","panda_coach_summary()","panda_reset_begin('a@b.co',gen_random_uuid(),'x','y',1)"])await assert.rejects(()=>db.query('select '+q),/permission denied/);
 }finally{await db.exec('reset role');}}
 await handClient(db,sb,HAND,'hand.client');await handClient(db,sb,OTHER,'other.client');
 await assert.rejects(()=>setRecovery(db,HAND,'me@example.com',HAND),/Coach access required/);
 await assert.rejects(()=>as(db,HAND,()=>db.query('select panda_recovery_email($1)',[HAND])),/Coach access required/);
 await assert.rejects(()=>setRecovery(db,COACH,'coach@example.com'),/Choose an existing client/);
 for(const bad of ['nope','a@b','a b@example.com','a@example.com,b@example.com'])await assert.rejects(()=>setRecovery(db,HAND,bad),/Enter a valid email address/);
 assert.equal((await setRecovery(db,HAND,'  Hand@Example.com ')).email,'hand@example.com');
 await assert.rejects(()=>setRecovery(db,OTHER,'HAND@example.com'),/Another client already uses this recovery email/);
 const events=(await db.query("select label from panda_events where owner_id=$1",[HAND])).rows.map(x=>x.label).join('|');
 assert.match(events,/Changed recovery email/);assert.doesNotMatch(events,/@/);
 pass('Only the coach reads or changes a recovery email (valid, lower-cased, one client per address, never for the coach account); the activity log has no address; reset tables and functions are closed to anon and signed-in users');

 // 3. A full reset. Client added by hand, then a website client with a running access period.
 const made=await send(handle,signed(order(3))),webId=(await accountRow(db,made.body.username)).user_id;
 await send(handle,fromBrowser({action:'complete_setup',token:tokenOf(made.body.setup_url),password:'first-password-1'}));
 for(const [id,email] of [[HAND,' HAND@example.com'],[webId,'buyer.3@example.com']]){
  const before=await untouched(db,id),oldCutoff=(await one(db,'select session_cutoff c from panda_accounts where user_id=$1',[id])).c;
  const r=await ask(handle,email);assert.equal(r.status,200);assert.equal(r.body.kind,'reset');
  const token=resetTokenOf(r.body.reset_url),row=await one(db,'select * from panda_reset_tokens where user_id=$1',[id]);
  assert.equal(row.token_hash,sha256(token));assert(!JSON.stringify(row).includes(token));
  assert(Math.abs(Date.parse(r.body.reset_expires_at)-Date.now()-36e5)<60000,'60 minutes');
  for(let i=0;i<2;i++){const c=await check(handle,token);assert.equal(c.status,200);assert.equal(c.body.username,r.body.username);}
  const second=resetTokenOf((await ask(handle,email)).body.reset_url);assert.notEqual(second,token);assert.equal((await check(handle,token)).status,200);
  assert.equal((await complete(handle,token,'short')).body.code,'weak_password');
  const ok=await complete(handle,token);assert.equal(ok.body.code,'reset_complete');assert.equal(ok.body.session.user.id,id);
  assert.equal(sb.users.get(id).password,NEW);assert.equal(await untouched(db,id),before);
  const a=await one(db,'select must_change_password m,session_cutoff c,extract(epoch from now()-session_cutoff)<5 fresh from panda_accounts where user_id=$1',[id]);
  assert.equal(a.m,false);assert(a.fresh&&a.c>=oldCutoff);
  assert.equal((await complete(handle,token,'another-password-1')).body.code,'reset_used');assert.equal((await check(handle,second)).body.code,'reset_invalid');
  assert.equal(sb.users.get(id).password,NEW);
 }
 assert.doesNotMatch(logs.join('\n'),/@|#reset|a-brand-new/);
 pass('A reset sets the password and session cutoff and changes nothing else (package, access dates, intake, signup and every record stay identical), for a client added by hand and a website client; the link lasts 60 minutes, works once, is stored only as a hash, and using it ends the other links');

 // 4. Old access tokens stop working (panda_private.ready compares iat with the cutoff).
 {
  await clearLimits(db);const iat=Math.floor(Date.now()/1000)-30;
  const sees=async t=>{await db.exec('begin');try{await db.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claim.iat',$2,true),set_config('request.jwt.claims',$3,true)",[HAND,String(t),JSON.stringify({sub:HAND,iat:t})]);return (await one(db,'select session_cutoff<=to_timestamp($1) ok from panda_accounts where user_id=$2',[t,HAND])).ok;}finally{await db.exec('rollback');}};
  await db.query("update panda_accounts set session_cutoff=now()-interval '1 hour' where user_id=$1",[HAND]);assert.equal(await sees(iat),true);
  await complete(handle,resetTokenOf((await ask(handle,'hand@example.com')).body.reset_url));assert.equal(await sees(iat),false);assert.equal(await sees(Math.floor(Date.now()/1000)),true);
  pass('Access tokens issued before the reset fall before the session cutoff; the one from the sign-in after it does not');
 }

 // 5. Client states.
 await clearLimits(db);
 assert.equal((await ask(handle,'nobody@example.com')).body.kind,'none');assert.equal((await ask(handle,'not-an-email')).status,400);
 {
  // Expired: the reset works and access stays expired.
  await db.query("update panda_accounts set access_expires_on=current_date-5 where user_id=$1",[HAND]);
  const before=await untouched(db,HAND);const r=await ask(handle,'hand@example.com');assert.equal(r.body.kind,'reset');
  assert.equal((await complete(handle,resetTokenOf(r.body.reset_url))).status,200);assert.equal(await untouched(db,HAND),before);
  await db.query('update panda_accounts set access_expires_on=null where user_id=$1',[HAND]);
  // Paused or archived: no link, and an open link stops working.
  const open=resetTokenOf((await ask(handle,'hand@example.com')).body.reset_url);
  await db.query('update panda_accounts set active=false where user_id=$1',[HAND]);
  assert.notEqual((await check(handle,open)).status,200);assert.notEqual((await complete(handle,open)).status,200);
  const paused=await ask(handle,'hand@example.com');assert.deepEqual([paused.body.kind,paused.body.reset_url,paused.body.username],['inactive',undefined,undefined]);
  await db.query('update panda_accounts set active=true where user_id=$1',[HAND]);
  assert.equal((await check(handle,open)).body.code,'reset_invalid','reactivating does not bring the link back');
  // Never finished setup: the live setup link again, or a new one; the access period starts at setup as usual.
  const s=await send(handle,signed(order(4))),id=(await accountRow(db,s.body.username)).user_id;
  const again=await ask(handle,'buyer.4@example.com');assert.equal(again.body.kind,'setup');assert.equal(again.body.setup_url,s.body.setup_url);
  await db.query("update panda_setup_tokens set expires_at=now()-interval '1 minute' where user_id=$1",[id]);
  const fresh=await ask(handle,'buyer.4@example.com');assert.notEqual(fresh.body.setup_url,s.body.setup_url);
  assert.equal((await one(db,'select access_started_at a from panda_signups where user_id=$1',[id])).a,null);
  assert.equal((await send(handle,fromBrowser({action:'complete_setup',token:tokenOf(fresh.body.setup_url),password:NEW}))).status,200);
  assert.notEqual((await one(db,'select access_started_at a from panda_signups where user_id=$1',[id])).a,null);
  pass('Expired clients can reset and stay expired; paused clients get no link and their open link dies for good; clients who never finished setup get their setup link (the live one, else a new one), which starts access as before; an unknown address gets nothing');
 }

 // 6. Links end when the coach resets the password or changes the address, and when they expire.
 {
  const link=async()=>{await clearLimits(db);return resetTokenOf((await ask(handle,'hand@example.com')).body.reset_url);};
  let t=await link();await db.query('update panda_accounts set must_change_password=true,session_cutoff=now() where user_id=$1',[HAND]);assert.equal((await check(handle,t)).body.code,'reset_invalid');
  t=await link();await setRecovery(db,HAND,'new@example.com');assert.equal((await check(handle,t)).body.code,'reset_invalid');assert.equal((await ask(handle,'hand@example.com')).body.kind,'none');
  await setRecovery(db,HAND,'hand@example.com');t=await link();await db.query("update panda_reset_tokens set expires_at=now()-interval '1 second' where token_hash=$1",[sha256(t)]);
  assert.equal((await check(handle,t)).body.code,'reset_expired');assert.equal((await complete(handle,t)).body.code,'reset_expired');
  t=await link();assert.equal((await setRecovery(db,HAND,'')).email,null);assert.equal((await check(handle,t)).body.code,'reset_invalid');await setRecovery(db,HAND,'hand@example.com');
  assert.equal((await check(handle,'x'.repeat(43))).body.code,'reset_invalid');assert.equal((await check(handle,'bad')).body.code,'reset_invalid');
  // A setup token is not a reset token, and the other way round.
  t=await link();assert.equal((await send(handle,fromBrowser({action:'check_setup',token:t}))).body.code,'token_invalid');
  pass('A coach password reset, a changed or removed recovery email and the 60 minutes each end open reset links; setup and reset tokens are not interchangeable');

  // 7. Failures: the link survives an outage or a leaked password; a second submission meanwhile is refused.
  sb.state.down=(m,p)=>m==='PUT'&&p.startsWith('/auth/v1/admin/users/');assert.equal((await complete(handle,t)).status,503);sb.state.down=null;
  sb.state.respond=(m,p)=>m==='PUT'&&p.startsWith('/auth/v1/admin/users/')?[422,{error_code:'weak_password',msg:'pwned',weak_password:{reasons:['pwned']}}]:null;
  assert.equal((await complete(handle,t)).body.code,'password_breached');sb.state.respond=null;
  await db.query('update panda_reset_tokens set consumed_at=now() where token_hash=$1',[sha256(t)]);assert.equal((await complete(handle,t)).body.code,'reset_busy');
  await db.query("update panda_reset_tokens set consumed_at=now()-interval '2 minutes' where token_hash=$1",[sha256(t)]);assert.equal((await complete(handle,t)).status,200);
  pass('An outage or a leaked password leaves the link usable; a second submission while one is being saved is refused, and a lost one can be repeated after a minute');
 }

 // 8. Limits, and who may call.
 await clearLimits(db);const kinds=[];for(let i=0;i<4;i++)kinds.push((await ask(handle,'hand@example.com')).body.kind);
 assert.deepEqual(kinds,['reset','reset','reset','none']);
 for(let i=0;i<30;i++)await ask(handle,`unknown${i}@example.com`);
 assert.equal((await ask(handle,'buyer.3@example.com')).body.kind,'reset','unknown addresses do not use up the hourly limit');
 {const {handle:small}=await signupHandler(root,db,run,{env:{PANDA_RESET_MAX_PER_HOUR:'4'}});assert.equal((await ask(small,'buyer.4@example.com')).body.kind,'none');}
 for(const action of ['request_reset','coach_summary'])assert.notEqual((await send(handle,fromBrowser({action,email:'hand@example.com'}))).status,200);
 assert.notEqual((await send(handle,signed({action:'complete_reset',token:'x'.repeat(43),password:NEW}))).body.code,'reset_complete');
 assert.equal((await send(handle,signed({action:'request_reset',email:'hand@example.com'},{key:Buffer.alloc(32)}))).status,401);
 pass('At most 3 reset emails per client and PANDA_RESET_MAX_PER_HOUR (default 20) in all per hour; unknown addresses do not count; only the signed website may ask for a reset or the counts');

 // 9. The coach is never found; deleting a client removes their address and links.
 await db.query("insert into panda_recovery_emails(user_id,email_norm,source) values($1,'coach@example.com','coach')",[COACH]);assert.equal((await ask(handle,'coach@example.com')).body.kind,'none');
 await db.query('delete from panda_recovery_emails where user_id=$1',[COACH]);
 await as(db,COACH,()=>db.query('select panda_delete_client($1,$2)',[OTHER,'other.client']));await setRecovery(db,HAND,'hand@example.com');
 await as(db,COACH,()=>db.query('select panda_delete_client($1,$2)',[HAND,'hand.client']));
 for(const t of ['panda_recovery_emails','panda_reset_tokens','panda_reset_requests'])assert.equal((await one(db,`select count(*)::int n from ${t} where user_id=$1`,[HAND])).n,0);
 pass('The coach account cannot be reset by email; "Delete client and all data" also removes the recovery email, links and request log');

 // 10. The daily counts.
 {
  const summary=async()=>{const r=await send(handle,signed({action:'coach_summary'}));assert.equal(r.status,200);assert.equal(r.body.portal_url,PORTAL);assert.deepEqual(Object.keys(r.body.counts).sort(),['new_intakes','unread_messages','unreviewed_checkins']);return r.body.counts;};
  assert.deepEqual(await summary(),{new_intakes:0,unread_messages:0,unreviewed_checkins:0});
  // Rows written directly, with the validation triggers off: only the counting is tested here.
  await db.exec("set session_replication_role=replica");
  const thread=(await one(db,"insert into panda_chat_threads(coach_id,client_id) values($1,$2) returning id",[COACH,webId])).id,ids=[];
  for(const [who,n] of [[webId,1],[COACH,2],[webId,3]])ids.push((await one(db,"insert into panda_chat_messages(thread_id,sender_id,body,request_id) values($1,$2,$3,gen_random_uuid()) returning id",[thread,who,'m'+n])).id);
  for(const [id,status] of [['c1','submitted'],['c2','reviewed'],['c3','submitted']])await db.query("insert into panda_records(kind,id,owner_id,data) values('checkins',$1,$2,$3)",[id,webId,JSON.stringify({id,client_id:webId,status})]);
  await db.query("delete from panda_records where kind='client_intake'");
  await db.query("insert into panda_records(kind,id,owner_id,data) values('client_intake',$1::text,$1::uuid,$2)",[webId,JSON.stringify({id:webId,status:'submitted'})]);
  assert.deepEqual(await summary(),{new_intakes:1,unread_messages:2,unreviewed_checkins:2});
  await db.query("insert into panda_chat_reads(thread_id,user_id,through_id) values($1,$2,$3)",[thread,COACH,ids[0]]);
  await db.query("update panda_records set data=data||'{\"status\":\"active\"}' where kind='clients' and id=$1",[webId]);
  assert.deepEqual(await summary(),{new_intakes:0,unread_messages:1,unreviewed_checkins:2});
  await db.exec("set session_replication_role=origin");
  pass('coach_summary returns three numbers and the portal address only: unread client messages, submitted check-ins, and submitted intakes of clients still onboarding');
 }
 await db.close();
 await coachReset({PGlite,bootstrap,migrations,root},pass);
}

// scripts/reset-coach.mjs against a stand-in for Auth and PostgREST on PGlite.
async function coachReset({PGlite,bootstrap,migrations,root},pass){
 const db=await install(PGlite,bootstrap,migrations);await db.exec('alter role service_role bypassrls');
 let password='old',fail=false;const calls=[];
 const json=(status,data)=>new Response(JSON.stringify(data),{status});
 const fetchStub=async(url,init={})=>{
  const u=new URL(url),method=init.method||'GET',body=init.body?JSON.parse(init.body):null;calls.push(method+' '+u.pathname);
  assert.equal(init.headers.apikey,SECRET);assert(!('Authorization' in init.headers));
  if(u.pathname==='/rest/v1/panda_accounts'&&method==='GET')return json(200,(await db.query("select user_id,username,active from panda_accounts where role='coach'")).rows);
  if(u.pathname==='/rest/v1/panda_accounts'&&method==='PATCH'){assert.equal(u.searchParams.get('user_id'),'eq.'+COACH);assert.deepEqual(Object.keys(body).sort(),['must_change_password','session_cutoff']);
   await db.exec('set role service_role');try{return json(200,(await db.query('update panda_accounts set must_change_password=$1,session_cutoff=$2 where user_id=$3 returning user_id',[body.must_change_password,body.session_cutoff,COACH])).rows);}finally{await db.exec('reset role');}}
  if(u.pathname==='/auth/v1/admin/users/'+COACH&&method==='PUT'){if(fail)return json(503,{msg:'down'});password=body.password;return json(200,{});}
  return json(404,{message:'unexpected '+method+' '+u.pathname});
 };
 let n=0;const go=async()=>{const saved={...process.env},f=globalThis.fetch,log=console.log,out=[];delete process.env.PANDA_SERVER_SERVICE_ROLE_KEY;Object.assign(process.env,{PANDA_PUBLIC_SUPABASE_URL:'https://test.supabase.co',PANDA_SERVER_SECRET_KEY:SECRET});globalThis.fetch=fetchStub;console.log=(...a)=>out.push(a.join(' '));
  try{await import(pathToFileURL(path.join(root,'scripts/reset-coach.mjs')).href+'?run='+(++n));return {out:out.join('\n')};}catch(error){return {error,out:out.join('\n')};}finally{globalThis.fetch=f;console.log=log;for(const k of ['PANDA_PUBLIC_SUPABASE_URL','PANDA_SERVER_SECRET_KEY'])if(k in saved)process.env[k]=saved[k];else delete process.env[k];}};
 assert.match((await go()).error.message,/no coach account yet/);
 await coachAccount(db);await db.query("update panda_accounts set must_change_password=false,session_cutoff='2020-01-01' where user_id=$1",[COACH]);
 const r=await go();assert(!r.error,r.error?.message);const shown=/Temporary password:\s+(\S+)/.exec(r.out)[1];assert.equal(shown,password);assert(password.length>=12&&password.length<=128);assert.equal(r.out.split(password).length,2);
 const a=await one(db,"select must_change_password m,session_cutoff>now()-interval '1 minute' c from panda_accounts where user_id=$1",[COACH]);assert.deepEqual({...a},{m:true,c:true});
 fail=true;const before=password,bad=await go();assert.match(bad.error.message,/The password was NOT changed/);assert.equal(password,before);assert.doesNotMatch(bad.out,/Temporary password/);
 await db.close();
 pass('coach:reset gives the one coach a random temporary password, printed once, requires a new one at sign-in and ends their sessions; without a coach, or if Supabase refuses, it says so and shows no password');
}

async function ui({PGlite,bootstrap,migrations,root},html,pass){
 const db=await install(PGlite,bootstrap,migrations),run=queue();await reactivateLevels(db);await coachAccount(db);
 const {handle,sb}=await signupHandler(root,db,run);await handClient(db,sb,HAND,'hand.client');
 const click=(t,sel)=>t.w.document.querySelector(sel).click();
 const submit=(t,f)=>f.dispatchEvent(new t.w.Event('submit',{bubbles:true,cancelable:true}));
 const withUrl=html.replace(/window\.PANDA_CONFIG\s*=\s*\{[\s\S]*?\};/,()=>`window.PANDA_CONFIG = {"mode":"online","supabaseUrl":"https://test.supabase.co","publishableKey":"sb_publishable_test","authDomain":"accounts.panda.invalid","passwordResetUrl":"https://site.test/forgot-password"};`);
 assert.notEqual(withUrl,html);
 // The sign-in link exists only when the build was given an address.
 for(const [page,want] of [[html,null],[withUrl,'https://site.test/forgot-password']]){
  const t=signup.portal(page,PORTAL+'/',wire(db,run,handle,COACH));
  try{await until(()=>t.w.document.querySelector('[data-auth-form="login"]'),'login form');assert.equal(t.w.document.querySelector('[data-forgot-password]')?.href??null,want);assert.deepEqual(t.errors,[]);}finally{await tick(200);t.close();}
 }
 pass('"Forgot password?" appears on the sign-in page only when the build has the website address');

 // The coach sets the recovery email in Client access; the contact email is only suggested.
 {
  const t=signup.portal(html,PORTAL+'/',wire(db,run,handle,COACH));
  try{
   await until(()=>t.w.document.querySelector('[data-auth-form="login"]'),'login form');const f=t.w.document.querySelector('[data-auth-form="login"]');
   f.querySelector('[name="username"]').value='coach';f.querySelector('[name="password"]').value='correct-password';submit(t,f);
   await until(()=>t.w.PandaServices.online&&t.w.PandaServices.get()?.clients?.some(c=>c.id===HAND),'coach portal');
   const contact=t.w.PandaServices.get().clients.find(c=>c.id===HAND).email;
   t.w.PandaAccountUI.access(HAND);const form=()=>t.w.document.querySelector('[data-auth-form="recovery"]');
   await until(()=>form()&&!form().querySelector('[type="submit"]').disabled,'recovery form');
   assert.equal(form().querySelector('[name="recovery_email"]').value,(contact||'').toLowerCase());assert.match(form().querySelector('[data-recovery-status]').textContent,contact?/Not saved yet/:/No recovery email/);
   assert.equal((await one(db,'select count(*)::int n from panda_recovery_emails')).n,0);
   form().querySelector('[name="recovery_email"]').value='Hand@Example.com';submit(t,form());
   await until(()=>/Set by you/.test(form().querySelector('[data-recovery-status]').textContent),'saved');
   assert.equal((await one(db,'select email_norm e from panda_recovery_emails where user_id=$1',[HAND])).e,'hand@example.com');assert.deepEqual(t.errors,[]);
  }finally{await tick(300);t.close();}
  pass('The coach sets the recovery email in the Client access window; the profile’s contact email is only suggested and nothing is stored until the coach saves');
 }

 // The reset link in the client's browser, in a tab where someone was still signed in.
 {
  const token=resetTokenOf((await ask(handle,'hand@example.com')).body.reset_url);
  const t=signup.portal(withUrl,PORTAL+'/#reset='+token,w=>{w.sessionStorage.setItem('panda:session:v1',JSON.stringify({project:'https://test.supabase.co',session:signup.helpers.session(COACH)}));wire(db,run,handle,null)(w);});
  try{
   assert.equal(t.w.location.hash,'#/');assert.equal(t.w.sessionStorage.getItem('panda:session:v1'),null);
   const form=()=>t.w.document.querySelector('[data-auth-form="reset-password"]');await until(()=>form()&&!form().hidden,'reset form');
   assert.equal(form().querySelector('[name="setup_username"]').value,'hand.client');
   form().querySelector('[name="password"]').value=NEW;form().querySelector('[name="confirm"]').value=NEW;submit(t,form());
   await until(()=>t.w.PandaCloud.ready,'client portal');assert.equal(t.w.PandaCloud.account.username,'hand.client');assert.equal(t.w.sessionStorage.getItem('panda:reset:v1'),null);assert.deepEqual(t.errors,[]);
  }finally{await tick(300);t.close();}
  const t2=signup.portal(withUrl,PORTAL+'/#reset='+token,wire(db,run,handle,null));
  try{
   await until(()=>/already been used/.test(t2.w.document.querySelector('[data-setup-status]')?.textContent||''),'used link');
   assert(form2(t2).hidden);assert.equal(t2.w.document.querySelector('[data-reset-again]').hidden,false);
   click(t2,'[data-auth-action="cancel-reset"]');await until(()=>t2.w.document.querySelector('[data-auth-form="login"]'),'login form');
  }finally{await tick(200);t2.close();}
  pass('A reset link drops a session still open in the tab, leaves the address bar, shows the username, saves the password and opens the portal; a used link says so and offers a new one');
 }
 // Expired client: the password is saved, then the usual notice.
 {
  await db.exec('delete from panda_reset_requests');await db.query('update panda_accounts set access_expires_on=current_date-5 where user_id=$1',[HAND]);
  const token=resetTokenOf((await ask(handle,'hand@example.com')).body.reset_url),t=signup.portal(html,PORTAL+'/#reset='+token,wire(db,run,handle,null));
  try{
   await until(()=>form2(t)&&!form2(t).hidden,'reset form');form2(t).querySelector('[name="password"]').value=NEW+'2';form2(t).querySelector('[name="confirm"]').value=NEW+'2';submit(t,form2(t));
   await until(()=>t.w.document.querySelector('[data-access-blocked="expired"]'),'expired notice');assert.equal(sb.users.get(HAND).password,NEW+'2');assert(!t.w.PandaCloud.ready);assert.deepEqual(t.errors,[]);
  }finally{await tick(300);t.close();}
  pass('An expired client can reset the password and is then shown that access has expired');
 }
 await tick(100);await db.close();
}
const form2=t=>t.w.document.querySelector('[data-auth-form="reset-password"]');
module.exports={sql,ui};
