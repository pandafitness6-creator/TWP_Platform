// Clean install, then `npm run bootstrap:coach` (migration 029): the real scripts/bootstrap-coach.mjs runs
// against a stand-in for Supabase Auth and PostgREST that writes to PGlite as the service role. As on
// Supabase, service_role bypasses RLS and has no access to panda_private. Called from verify.cjs; each
// check reports through pass().
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {helpers:{one,definition,install}}=require('./client-intake.cjs');
const MIGRATION='202611290029_account_timezone_guard_definer.sql';
const GUARD='panda_private.guard_account_timezone()';
const URL_BASE='https://test.supabase.co',SECRET='sb_secret_test';
// A legacy service_role key is a JWT (only its shape matters here).
const LEGACY='eyJhbGciOiJIUzI1NiJ9.'+Buffer.from(JSON.stringify({role:'service_role'})).toString('base64url')+'.signature';

// --- Stand-in: exactly the calls bootstrap-coach.mjs makes ------------------------------------------
function backend(db){
 const json=(status,data)=>new Response(data===undefined?null:JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
 const asService=async task=>{await db.exec('set role service_role');try{return await task();}finally{await db.exec('reset role');}};
 return async(url,init={})=>{
  const u=new URL(url),p=u.pathname,method=init.method||'GET',body=init.body?JSON.parse(init.body):undefined,h=init.headers||{};
  // A secret key is accepted only in apikey (it is not a JWT); a legacy JWT key also as the bearer token.
  const secretKey=h.apikey===SECRET&&!('Authorization' in h),legacyKey=h.apikey===LEGACY&&h.Authorization==='Bearer '+LEGACY;
  if(!secretKey&&!legacyKey)return json(401,{message:'Invalid API key'});
  if(p==='/rest/v1/panda_accounts'&&method==='GET'){
   const role=/^eq\.(.+)$/.exec(u.searchParams.get('role')||'')?.[1];
   return json(200,await asService(async()=>(await db.query('select user_id from panda_accounts'+(role?' where role=$1':''),role?[role]:[])).rows));
  }
  if(p==='/rest/v1/panda_accounts'&&method==='POST'){
   const keys=Object.keys(body);
   try{await asService(()=>db.query(`insert into panda_accounts(${keys.join(',')}) values(${keys.map((_,i)=>'$'+(i+1)).join(',')})`,keys.map(k=>body[k])));return json(201);}
   catch(e){return json(e.code==='42501'?403:400,{code:e.code,message:e.message});}
  }
  if(p==='/auth/v1/admin/users'&&method==='POST'){const id=crypto.randomUUID();await db.query('insert into auth.users(id) values($1)',[id]);return json(200,{id,email:body.email});}
  const m=/^\/auth\/v1\/admin\/users\/([0-9a-f-]{36})$/.exec(p);
  if(m&&method==='DELETE'){await db.query('delete from auth.users where id=$1',[m[1]]);return json(200,{});}
  return json(404,{message:'Not in test backend: '+method+' '+p});
 };
}
let runs=0;
async function bootstrapCoach(root,db,username='coach.owner',keys={PANDA_SERVER_SECRET_KEY:SECRET}){
 const env={PANDA_PUBLIC_SUPABASE_URL:URL_BASE,PANDA_BOOTSTRAP_USERNAME:username,PANDA_BOOTSTRAP_PASSWORD:'initial-coach-password-1',...keys};
 const names=[...new Set([...Object.keys(env),'PANDA_SERVER_SECRET_KEY','PANDA_SERVER_SERVICE_ROLE_KEY'])];
 const saved=Object.fromEntries(names.map(k=>[k,process.env[k]])),fetch=globalThis.fetch,log=console.log,logs=[];
 for(const k of names)delete process.env[k];Object.assign(process.env,env);globalThis.fetch=backend(db);console.log=(...a)=>logs.push(a.join(' '));
 try{await import(pathToFileURL(path.join(root,'scripts/bootstrap-coach.mjs')).href+'?run='+(++runs));return {ok:true,logs};}
 catch(error){return {ok:false,error,logs};}
 finally{globalThis.fetch=fetch;console.log=log;for(const [k,v] of Object.entries(saved))if(v===undefined)delete process.env[k];else process.env[k]=v;}
}
const supabaseLike=db=>db.exec('alter role service_role bypassrls');
const guard=async db=>one(db,"select prosecdef definer,proconfig config from pg_proc where oid=$1::regprocedure",[GUARD]);
const counts=async db=>one(db,"select (select count(*)::int from panda_accounts where role='coach') coaches,(select count(*)::int from auth.users) users");
const serviceInsert=(db,id,extra)=>db.exec('set role service_role').then(async()=>{try{await db.query(`insert into panda_accounts(user_id,username,role,active,must_change_password,timezone,country_code) values($1,$2,'client',true,true,$3,$4)`,[id,'client.'+id.slice(-4),extra.tz??null,extra.country??null]);}finally{await db.exec('reset role');}});

async function sql({PGlite,bootstrap,migrations,root},pass){
 const text=migrations.find(([f])=>f===MIGRATION)?.[1];assert(text,'Migration 029 is missing');
 const before=migrations.filter(([f])=>f<MIGRATION),byPrefix=prefix=>migrations.find(([f])=>f.startsWith(prefix))[1];

 // 1. Preflight: without 022, or with a guard that is not 022's, 029 stops and changes nothing.
 {
  const db=await install(PGlite,bootstrap,before.filter(([f])=>f<'202611020022'));
  await assert.rejects(()=>db.exec(text),/Migration 022 \(client timezone\) is not installed; review migration 029/);await db.exec('rollback');await db.close();
  const db2=await install(PGlite,bootstrap,before);
  await db2.exec(`create or replace function panda_private.guard_account_timezone() returns trigger language plpgsql set search_path='' as $$ begin perform 1; return new; end $$`);
  const changed=await definition(db2,GUARD);
  await assert.rejects(()=>db2.exec(text),/guard_account_timezone\(\) is not the version migration 029 expects/);await db2.exec('rollback');
  assert.equal(await definition(db2,GUARD),changed);assert.equal((await guard(db2)).definer,false);await db2.close();
  pass('Migration 029 aborts before changing anything when 022 is missing or the account timezone guard is not 022’s');
 }

 // 2. The bug: on a clean install through 028, bootstrap:coach fails and leaves no account or login.
 {
  const db=await install(PGlite,bootstrap,before);await supabaseLike(db);
  const r=await bootstrapCoach(root,db);
  assert.equal(r.ok,false);assert.match(r.error.message,/permission denied for schema panda_private/);
  assert.deepEqual({...await counts(db)},{coaches:0,users:0});await db.close();
  pass('Before 029, bootstrap:coach on a clean install fails with "permission denied for schema panda_private" (and removes the Auth user it created)');
 }

 // 3. Clean install of every migration: bootstrap:coach works; panda_private stays closed to the service role.
 const db=await install(PGlite,bootstrap,migrations);await supabaseLike(db);
 assert.equal((await one(db,"select has_schema_privilege('service_role','panda_private','usage') u")).u,false);
 assert.equal((await one(db,"select has_schema_privilege('anon','panda_private','usage') u")).u,false);
 assert.deepEqual((await db.query("select p.oid::regprocedure::text f from pg_proc p where p.pronamespace='panda_private'::regnamespace and (has_function_privilege('service_role',p.oid,'execute') or has_function_privilege('anon',p.oid,'execute'))")).rows,[]);
 assert.deepEqual({...await guard(db)},{definer:true,config:['search_path=""']});
 assert.deepEqual((await db.query(`select p.oid::regprocedure::text f from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where (n.nspname='panda_private' or (n.nspname='public' and p.proname like 'panda\\_%')) and p.prosecdef and (p.proconfig is null or not ('search_path=""'=any(p.proconfig)))`)).rows,[]);
 const first=await bootstrapCoach(root,db);
 assert.equal(first.ok,true,first.error?.message);assert.match(first.logs.join('\n'),/Initial coach account created/);
 const coach=await one(db,"select username,role,active,must_change_password from panda_accounts where role='coach'");
 assert.deepEqual({...coach},{username:'coach.owner',role:'coach',active:true,must_change_password:true});
 const again=await bootstrapCoach(root,db,'second.coach');assert.equal(again.ok,false);assert.match(again.error.message,/A coach already exists/);
 assert.deepEqual({...await counts(db)},{coaches:1,users:1});
 pass('After a clean install of all migrations, bootstrap:coach creates the coach (must change password at first sign-in) and refuses a second one; the service role still has no USAGE on panda_private and can execute none of its functions, the guard is SECURITY DEFINER with search_path pinned to empty, and so is every SECURITY DEFINER panda function');

 // 3b. The key: the legacy name and a legacy JWT key still work; a publishable key is refused before any call.
 {
  const legacyDb=await install(PGlite,bootstrap,migrations);await supabaseLike(legacyDb);
  const legacy=await bootstrapCoach(root,legacyDb,'legacy.coach',{PANDA_SERVER_SERVICE_ROLE_KEY:LEGACY});
  assert.equal(legacy.ok,true,legacy.error?.message);assert.deepEqual({...await counts(legacyDb)},{coaches:1,users:1});await legacyDb.close();
  const emptyDb=await install(PGlite,bootstrap,migrations);await supabaseLike(emptyDb);
  const publishable=await bootstrapCoach(root,emptyDb,'wrong.key',{PANDA_SERVER_SECRET_KEY:'sb_publishable_test'});
  assert.equal(publishable.ok,false);assert.match(publishable.error.message,/holds the publishable key/);
  const missing=await bootstrapCoach(root,emptyDb,'no.key',{});
  assert.equal(missing.ok,false);assert.match(missing.error.message,/Missing project URL or secret key/);
  assert.deepEqual({...await counts(emptyDb)},{coaches:0,users:0});await emptyDb.close();
  pass('bootstrap:coach sends the secret key (PANDA_SERVER_SECRET_KEY) only as the apikey header; the old PANDA_SERVER_SERVICE_ROLE_KEY name with a legacy JWT key still works; a publishable or missing key is refused before any request');
 }

 // 4. The guard still validates every writer, the service role included.
 const ids=[1,2,3,4].map(n=>'00000000-0000-4000-9000-00000000e00'+n);
 for(const id of ids)await db.query('insert into auth.users(id) values($1)',[id]);
 await assert.rejects(()=>serviceInsert(db,ids[0],{tz:'Mars/Olympus_Mons'}),/Choose a valid IANA timezone/);
 await assert.rejects(()=>serviceInsert(db,ids[1],{country:'ae'}),/Choose a valid country/);
 await serviceInsert(db,ids[2],{tz:'Asia/Dubai',country:'AE'});
 await db.exec('set role service_role');
 try{await assert.rejects(()=>db.query("update panda_accounts set timezone='Not/AZone' where user_id=$1",[ids[2]]),/Choose a valid IANA timezone/);
  await db.query("update panda_accounts set timezone='Asia/Colombo',country_code='LK' where user_id=$1",[ids[2]]);}
 finally{await db.exec('reset role');}
 assert.deepEqual({...await one(db,'select timezone,country_code from panda_accounts where user_id=$1',[ids[2]])},{timezone:'Asia/Colombo',country_code:'LK'});
 pass('The account timezone guard still refuses an invalid timezone or country from the service role on insert and update, and accepts valid ones');

 // 5. Re-runs; and a 022 re-run (which drops SECURITY DEFINER) is put right by re-running 029.
 const fixed=await definition(db,GUARD);
 await db.exec(text);assert.equal(await definition(db,GUARD),fixed);
 await db.exec(byPrefix('202611020022'));assert.equal((await guard(db)).definer,false);
 await db.exec(text);assert.equal(await definition(db,GUARD),fixed);assert.deepEqual({...await guard(db)},{definer:true,config:['search_path=""']});
 pass('Migration 029 re-runs without changes, and re-running it after a re-run of 022 restores SECURITY DEFINER with the pinned search_path');
 await db.close();
}
module.exports={sql};
