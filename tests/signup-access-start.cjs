// Website clients' access period starts on every route to a working password (migration 027).
// The real panda-signup handler and the real panda-accounts Edge Function (index.ts, run by Node's type
// stripping with a Deno stand-in) talk to a stand-in for Supabase Auth and PostgREST backed by PGlite
// with all migrations. Called from verify.cjs; each check reports through pass().
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {helpers:{as,one,record,definition,plans,profile,coachAccount,install}}=require('./client-intake.cjs');
const {helpers:{SECRET,PUBLISHABLE,reactivateLevels,queue,session,signupHandler,signed,order,send,tokenOf,fromBrowser,zoneDay}}=require('./website-signup.cjs');
const MIGRATION='202611290027_signup_access_on_password.sql';
const COACH='00000000-0000-4000-9000-000000000001';
const DOMAIN='accounts.panda.invalid';
const TRIGGER='panda_signup_access_on_password';

// --- panda-accounts against the stand-in ------------------------------------------------------------
// Adds what panda-accounts needs to the panda-signup stand-in: Auth /user, PostgREST reads and PATCHes of
// panda_accounts as the service role (which bypasses RLS on Supabase), and panda_access_status as the caller.
function accountsBackend(db,run,sb){
 const json=(status,data)=>new Response(data===undefined?null:JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
 const subject=h=>{try{return JSON.parse(Buffer.from(String(h.Authorization||'').split('.')[1],'base64').toString()).sub;}catch{return null;}};
 const service=task=>run(async()=>{await db.exec('set role service_role');try{return await task();}finally{await db.exec('reset role');}});
 return async function fetch(url,init={}){
  const u=new URL(url),p=u.pathname,method=init.method||'GET',body=init.body?JSON.parse(init.body):undefined,h=init.headers||{};
  // As in website-signup.cjs: the secret key only in apikey, never as a bearer token.
  const serviceKey=h.apikey===SECRET&&!('Authorization' in h);
  if(p==='/auth/v1/user'){
   const id=subject(h),user=sb.users.get(id);if(h.apikey!==PUBLISHABLE||!user)return json(401,{msg:'Invalid JWT'});
   if(method==='GET')return json(200,{id,email:user.email});
   if(method==='PUT'){user.password=body.password;return json(200,{id,email:user.email});}
  }
  if(p==='/auth/v1/logout')return json(204);
  if(p==='/rest/v1/rpc/panda_access_status'&&!serviceKey){const id=subject(h);return json(200,await run(()=>as(db,id,async()=>(await one(db,'select panda_access_status() s')).s)));}
  if(p==='/rest/v1/panda_accounts'){
   if(!serviceKey)return json(401,{message:'Invalid API key'});
   const filter=/^eq\.(.+)$/.exec(u.searchParams.get('user_id')||u.searchParams.get('username')||''),column=u.searchParams.has('user_id')?'user_id':'username';
   if(method==='GET')return json(200,await service(async()=>(await db.query(`select user_id,username,role,active,must_change_password,session_cutoff,to_char(access_expires_on,'YYYY-MM-DD') access_expires_on from panda_accounts${filter?` where ${column}=$1`:''}`,filter?[filter[1]]:[])).rows));
   if(method==='PATCH'){
    // Only the columns sent are written, as PostgREST does: the trigger fires on UPDATE OF those columns.
    const keys=Object.keys(body);assert(keys.length&&keys.every(k=>['must_change_password','session_cutoff'].includes(k)),'unexpected PATCH '+keys);
    await service(()=>db.query(`update panda_accounts set ${keys.map((k,i)=>`${k}=$${i+2}`).join(',')} where user_id=$1`,[filter[1],...keys.map(k=>body[k])]));
    return json(204);
   }
  }
  // Auth picks the id when the caller does not (panda-accounts create_client).
  if(p==='/auth/v1/admin/users'&&method==='POST'&&!body.id)return sb.fetch(url,{...init,body:JSON.stringify({...body,id:require('node:crypto').randomUUID()})});
  return sb.fetch(url,init);
 };
}
async function accountsFunction(root,fetchImpl){
 globalThis.Deno={env:{get:k=>({SUPABASE_URL:'https://test.supabase.co',SUPABASE_SECRET_KEYS:JSON.stringify({default:SECRET}),SUPABASE_PUBLISHABLE_KEYS:JSON.stringify({default:PUBLISHABLE}),PANDA_AUTH_DOMAIN:DOMAIN})[k]},serve(h){handler=h;}};
 let handler=null;
 await import(pathToFileURL(path.join(root,'supabase/functions/panda-accounts/index.ts')).href+'?test='+Date.now());
 delete globalThis.Deno;assert(handler,'panda-accounts did not register a handler');
 // index.ts uses the global fetch; swap it in for each call only.
 return async(caller,body)=>{
  const previous=globalThis.fetch;globalThis.fetch=fetchImpl;
  try{const res=await handler(new Request('https://test.supabase.co/functions/v1/panda-accounts',{method:'POST',headers:{Authorization:'Bearer '+session(caller).access_token,'content-type':'application/json'},body:JSON.stringify(body)}));return {status:res.status,body:await res.json()};}
  finally{globalThis.fetch=previous;}
 };
}

// What decides a client's access period, in one comparable snapshot.
async function clock(db,uid){
 const a=await one(db,"select must_change_password mcp,to_char(access_expires_on,'YYYY-MM-DD') expires from panda_accounts where user_id=$1",[uid]);
 const c=(await record(db,'clients',uid)).data,s=await one(db,'select state,access_started_at,last_error_code from panda_signups where user_id=$1',[uid]);
 return {mcp:a.mcp,expires:a.expires,profile_expires:c.access_expires_on??null,start:c.start_date,end:c.end_date,state:s?.state??null,started:s?.access_started_at?.toISOString()??null,error:s?.last_error_code??null};
}

async function sql({PGlite,bootstrap,migrations,root},pass){
 const text=migrations.find(([f])=>f===MIGRATION)?.[1];assert(text,'Migration 027 is missing');
 const before27=migrations.filter(([f])=>f<MIGRATION),byPrefix=prefix=>migrations.find(([f])=>f.startsWith(prefix))[1];
 const fn=db=>one(db,"select to_regprocedure('panda_private.start_signup_access(uuid,boolean)') f");

 // 1. Preflight: without 026, or with 026's patch undone by a 023 re-run, 027 stops and changes nothing.
 {
  const db=await install(PGlite,bootstrap,before27.filter(([f])=>f<'202611160026'));
  await assert.rejects(()=>db.exec(text),/Migration 026 \(website signup\) is not installed; review migration 027/);await db.exec('rollback');
  assert.equal((await fn(db)).f,null);await db.close();
  const db2=await install(PGlite,bootstrap,before27);await db2.exec(byPrefix('202611130023'));
  await assert.rejects(()=>db2.exec(text),/guard_client_intake\(\) lacks the 026 patch/);await db2.exec('rollback');
  assert.equal((await fn(db2)).f,null);
  assert.equal((await one(db2,"select count(*)::int n from pg_trigger where tgname=$1",[TRIGGER])).n,0);await db2.close();
  pass('Migration 027 aborts before changing anything when 026 is missing or its patch was undone by a 023 re-run');
 }

 // 2. Nothing existing is replaced; re-runs change nothing.
 const watched=['public.panda_setup_finish(text)','public.panda_extend_access(uuid,integer)','public.panda_register_client(uuid,text,jsonb)','public.panda_save(jsonb,text)',
  'panda_private.validate_profile(jsonb)','panda_private.guard_client_intake()','panda_private.sync_client_access()','panda_private.ready()'];
 const defs=async(db,list)=>{const out={};for(const f of list)out[f]=await definition(db,f);return out;};
 const old=await install(PGlite,bootstrap,before27),oldDefs=await defs(old,watched);await old.close();
 // Compared at 027 itself: later migrations (032) patch guard_client_intake() on purpose.
 const at27=await install(PGlite,bootstrap,migrations.filter(([f])=>f<=MIGRATION));assert.deepEqual(await defs(at27,watched),oldDefs);await at27.close();
 const db=await install(PGlite,bootstrap,migrations);await reactivateLevels(db);
 const fullDefs=await defs(db,watched);
 const ours=['panda_private.start_signup_access(uuid,boolean)','panda_private.signup_access_on_password()'],ourDefs=await defs(db,ours);
 const triggers=async()=>(await db.query("select pg_get_triggerdef(oid) d from pg_trigger where tgrelid='public.panda_accounts'::regclass and not tgisinternal and tgname=$1",[TRIGGER])).rows.map(r=>r.d);
 const trig=await triggers();assert.equal(trig.length,1);assert.match(trig[0],/AFTER UPDATE OF must_change_password, session_cutoff ON public\.panda_accounts FOR EACH ROW WHEN/);
 for(const role of ['anon','authenticated','service_role'])for(const f of ours)assert.equal((await one(db,'select has_function_privilege($1,$2,$3) ok',[role,f,'execute'])).ok,false,role+' '+f);
 await db.exec(text);
 for(const prefix of ['202611130023','202611150025','202611160026','202611290027','202612170032','202612310046','202701010056'])await db.exec(byPrefix(prefix));
 assert.deepEqual(await defs(db,watched),fullDefs);assert.deepEqual(await defs(db,ours),ourDefs);assert.deepEqual(await triggers(),trig);
 pass('Migration 027 re-creates or patches no existing function (setup_finish, extend_access, register_client, panda_save, the 026 patches and ready() are byte-identical), adds a trigger nobody can call directly, and re-runs, including a 023 → 025 → 026 → 027 re-run, without changes');

 // 3. The Edge Functions.
 await db.exec('alter role service_role bypassrls');
 const run=queue();await coachAccount(db);
 const {handle,sb}=await signupHandler(root,db,run);sb.users.set(COACH,{email:'coach@'+DOMAIN,password:'coach-password-1'});
 const accounts=await accountsFunction(root,accountsBackend(db,run,sb));
 const today=zoneDay('Asia/Colombo'),day28=zoneDay('Asia/Colombo',27);
 const website=async n=>{const r=await send(handle,signed(order(n)));assert.equal(r.status,201,JSON.stringify(r.body));const uid=(await one(db,'select user_id from panda_accounts where username=$1',[r.body.username])).user_id;return {uid,username:r.body.username,token:tokenOf(r.body.setup_url),ref:'WEB-'+n};};
 const reset=async(uid,password)=>{const r=await accounts(COACH,{action:'reset_password',user_id:uid,password});assert.equal(r.status,200,JSON.stringify(r.body));assert.equal(sb.users.get(uid).password,password);};
 const change=async(uid,current,password)=>{const r=await accounts(uid,{action:'change_password',current_password:current,password});assert.equal(r.status,200,JSON.stringify(r.body));assert.equal(sb.users.get(uid).password,password);};
 const ready=uid=>run(()=>as(db,uid,async()=>(await one(db,'select panda_private.ready() ok')).ok));
 const withoutTrigger=async task=>{await run(()=>db.exec(`alter table panda_accounts disable trigger ${TRIGGER}`));try{await task();}finally{await run(()=>db.exec(`alter table panda_accounts enable trigger ${TRIGGER}`));}};

 // Coach reset starts the clock; the client's own password afterwards neither extends nor restarts it.
 const a=await website(31);
 assert.deepEqual(await clock(db,a.uid),{mcp:true,expires:null,profile_expires:null,start:today,end:day28,state:'created',started:null,error:null});
 await reset(a.uid,'coach-issued-password-1');
 const afterReset=await clock(db,a.uid);
 assert.deepEqual({...afterReset,started:!!afterReset.started},{mcp:true,expires:day28,profile_expires:day28,start:today,end:day28,state:'created',started:true,error:null});
 assert.equal((await send(handle,fromBrowser({action:'check_setup',token:a.token}))).body.code,'ok','the emailed link still works until the client chooses a password');
 await change(a.uid,'coach-issued-password-1','client-own-password-1');
 assert.deepEqual(await clock(db,a.uid),{...afterReset,mcp:false,state:'completed'});assert.equal(await ready(a.uid),true);
 const resend=await send(handle,signed({action:'resend_setup',order_ref:a.ref}));assert.equal(resend.status,409);assert.equal(resend.body.code,'setup_completed');
 assert.equal((await send(handle,fromBrowser({action:'check_setup',token:a.token}))).body.code,'token_used');
 pass('A coach "new start password" (panda-accounts reset_password) on a website client starts its 28-day access period that day in the client’s timezone; the client’s own password change then keeps the same dates and marks the signup completed, so resend_setup and the old link are refused');

 // The client's own password change starts it when nothing started it before (a reset made before 027).
 const b=await website(32);
 await withoutTrigger(()=>reset(b.uid,'coach-issued-password-2'));
 assert.equal((await clock(db,b.uid)).expires,null);
 await change(b.uid,'coach-issued-password-2','client-own-password-2');
 const bAfter=await clock(db,b.uid);
 assert.deepEqual({...bAfter,started:!!bAfter.started},{mcp:false,expires:day28,profile_expires:day28,start:today,end:day28,state:'completed',started:true,error:null});
 pass('A website client’s own password change (panda-accounts change_password) starts the access period when it has not started yet, and marks the signup completed');

 // An already-started clock is never extended or restarted, by any route.
 const c=await website(33);
 const done=await send(handle,fromBrowser({action:'complete_setup',token:c.token,password:'client-own-password-3'}));assert.equal(done.status,200,JSON.stringify(done.body));
 const cStart=await clock(db,c.uid);assert.equal(cStart.expires,day28);assert.equal(cStart.state,'completed');
 await reset(c.uid,'coach-issued-password-3');assert.deepEqual(await clock(db,c.uid),{...cStart,mcp:true});
 await change(c.uid,'coach-issued-password-3','client-own-password-4');assert.deepEqual(await clock(db,c.uid),cStart);
 await reset(c.uid,'coach-issued-password-4');await change(c.uid,'coach-issued-password-4','client-own-password-5');assert.deepEqual(await clock(db,c.uid),cStart);
 // A renewal the coach made by hand is kept as it is.
 const renewed=zoneDay('Asia/Colombo',90);
 await db.query("update panda_records set data=data||jsonb_build_object('access_expires_on',$2::text) where kind='clients' and id=$1",[c.uid,renewed]);
 await reset(c.uid,'coach-issued-password-5');await change(c.uid,'coach-issued-password-5','client-own-password-6');
 assert.deepEqual(await clock(db,c.uid),{...cStart,expires:renewed,profile_expires:renewed});
 // Coach reset first, then the emailed link: panda_setup_finish skips the period that already started.
 const d=await website(34);
 await reset(d.uid,'coach-issued-password-6');const dStart=await clock(db,d.uid);assert.equal(dStart.expires,day28);
 const viaLink=await send(handle,fromBrowser({action:'complete_setup',token:d.token,password:'client-own-password-7'}));
 assert.equal(viaLink.status,200,JSON.stringify(viaLink.body));assert.equal(viaLink.body.access_expires_on,day28);
 assert.deepEqual(await clock(db,d.uid),{...dStart,mcp:false,state:'completed'});
 pass('A period that has started is never extended or restarted: coach resets and password changes after complete_setup keep the dates (and a later manual renewal), and complete_setup after a coach reset keeps the reset’s dates');

 // Coach-created clients (no website signup) are unaffected.
 const p=await plans(db,'coaching');
 // The coach's short form leaves age, height, weight and goal weight empty; a value out of range is still refused.
 const short={...profile('pending',p),age:null,height:null,weight:null,goal_weight:null,goal:'',access_expires_on:undefined},quick=await accounts(COACH,{action:'create_client',username:'coach.short',password:'coach-start-password-1',profile:short});
 assert.equal(quick.status,200,JSON.stringify(quick.body));assert.deepEqual((({age,height,weight,goal_weight,status})=>[age,height,weight,goal_weight,status])((await record(db,'clients',quick.body.user_id)).data),[null,null,null,null,'onboarding']);
 for(const bad of [{age:12},{height:20},{weight:'70'},{goal_weight:undefined}]){const r=await accounts(COACH,{action:'create_client',username:'coach.bad',password:'coach-start-password-1',profile:{...short,...bad}});assert.equal(r.status,400);assert.match(r.body.error,/age, height and weight/);}
 pass('A coach can add a client without age, height, weight and goal weight (the intake asks for them); a wrong value is still refused');
 const created=await accounts(COACH,{action:'create_client',username:'coach.made',password:'coach-start-password-1',profile:{...profile('pending',p),access_expires_on:undefined}});
 assert.equal(created.status,200,JSON.stringify(created.body));const e=created.body.user_id;
 const eRecord=async()=>JSON.stringify(await record(db,'clients',e)),eBefore=await eRecord();
 await change(e,'coach-start-password-1','client-own-password-8');await reset(e,'coach-issued-password-7');await change(e,'coach-issued-password-7','client-own-password-9');
 assert.equal(await eRecord(),eBefore);assert.equal((await clock(db,e)).expires,null);assert.equal((await clock(db,e)).state,null);
 await db.query("update panda_records set data=data||jsonb_build_object('access_expires_on',$2::text) where kind='clients' and id=$1",[e,renewed]);const eDated=await eRecord();
 await reset(e,'coach-issued-password-8');await change(e,'coach-issued-password-8','client-own-password-10');
 assert.equal(await eRecord(),eDated);assert.equal((await clock(db,e)).expires,renewed);
 pass('A coach-created client (no website signup) is unaffected: its first password change, coach resets and later changes leave its profile and expiry (empty or set) exactly as they were');

 // A failure to start never blocks the password change; it is recorded and the next password event retries.
 const f=await website(35);
 await db.query('update panda_signups set access_days=null where user_id=$1',[f.uid]);
 await reset(f.uid,'coach-issued-password-9');
 const fFailed=await clock(db,f.uid);assert.equal(fFailed.mcp,true);assert.equal(fFailed.expires,null);assert.equal(fFailed.started,null);assert.match(fFailed.error,/^access_start: Access can be extended by 1 to 3660 days/);
 await db.query('update panda_signups set access_days=28 where user_id=$1',[f.uid]);
 await change(f.uid,'coach-issued-password-9','client-own-password-11');
 const fFixed=await clock(db,f.uid);assert.equal(fFixed.expires,day28);assert.equal(fFixed.error,null);assert.equal(fFixed.state,'completed');
 pass('If the access period cannot start, the coach reset still succeeds and the reason is recorded on the signup (last_error_code); the next password event starts it');

 // A paused website client: a coach reset does not start the clock (the password does not work yet).
 const g=await website(36);
 await db.query("update panda_accounts set active=false where user_id=$1",[g.uid]);
 await reset(g.uid,'coach-issued-password-10');assert.equal((await clock(db,g.uid)).started,null);
 await db.query("update panda_accounts set active=true where user_id=$1",[g.uid]);
 await change(g.uid,'coach-issued-password-10','client-own-password-12');assert.equal((await clock(db,g.uid)).expires,day28);
 pass('A coach reset on an inactive (paused) website client does not start the period; it starts when the reactivated client chooses a password');

 // 4. Repair: clients who already chose a password before 027 get a period; a coach's date is kept.
 const h1=await website(37),h2=await website(38),h3=await website(39),setByCoach=zoneDay('Asia/Colombo',45);
 await withoutTrigger(async()=>{
  await reset(h1.uid,'coach-issued-password-11');await change(h1.uid,'coach-issued-password-11','client-own-password-13');
  await reset(h2.uid,'coach-issued-password-12');await change(h2.uid,'coach-issued-password-12','client-own-password-14');
  await reset(h3.uid,'coach-issued-password-13');
 });
 await db.query("update panda_records set data=data||jsonb_build_object('access_expires_on',$2::text) where kind='clients' and id=$1",[h2.uid,setByCoach]);
 assert.equal((await clock(db,h1.uid)).expires,null);
 await db.exec(text);
 const r1=await clock(db,h1.uid),r2=await clock(db,h2.uid),r3=await clock(db,h3.uid);
 assert.deepEqual({...r1,started:!!r1.started},{mcp:false,expires:day28,profile_expires:day28,start:today,end:day28,state:'completed',started:true,error:null});
 assert.equal(r2.expires,setByCoach);assert(r2.started);assert.equal(r2.state,'completed');
 assert.equal(r3.started,null);assert.equal(r3.state,'created');assert.equal(r3.mcp,true);
 const everyone=async()=>JSON.stringify((await db.query("select r.id,r.data,r.revision,s.state,s.access_started_at from panda_records r left join panda_signups s on s.user_id::text=r.id where r.kind='clients' order by r.id")).rows);
 const settled=await everyone();await db.exec(text);assert.equal(await everyone(),settled);
 await change(h3.uid,'coach-issued-password-13','client-own-password-15');assert.equal((await clock(db,h3.uid)).expires,day28);
 pass('Migration 027 repairs website clients who already chose a password without a period (started today, or a date the coach set by hand is kept); clients still on a start password start when they choose one; a re-run repairs nothing twice');

 await db.close();
}
module.exports={sql};
