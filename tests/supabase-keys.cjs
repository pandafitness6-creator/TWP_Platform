// Supabase API keys in the Edge Functions (supabase/functions/_shared/keys.js): the new secret and
// publishable keys are read first (SUPABASE_SECRET_KEYS / SUPABASE_PUBLISHABLE_KEYS, JSON dictionaries),
// the legacy SUPABASE_SERVICE_ROLE_KEY / SUPABASE_ANON_KEY are the fallback, and with neither both
// functions answer not_configured. API keys alone go only in the apikey header; only a legacy JWT key is
// also sent as the bearer token. Called from verify.cjs; each check reports through pass().
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');

const URL_BASE='https://test.supabase.co';
const SECRET='sb_secret_test',PUBLISHABLE='sb_publishable_test';
const jwt=role=>'eyJhbGciOiJIUzI1NiJ9.'+Buffer.from(JSON.stringify({role})).toString('base64url')+'.signature';
const LEGACY_SERVICE=jwt('service_role'),LEGACY_ANON=jwt('anon');
const NEW_KEYS={SUPABASE_SECRET_KEYS:JSON.stringify({default:SECRET}),SUPABASE_PUBLISHABLE_KEYS:JSON.stringify({default:PUBLISHABLE})};
const LEGACY_KEYS={SUPABASE_SERVICE_ROLE_KEY:LEGACY_SERVICE,SUPABASE_ANON_KEY:LEGACY_ANON};
const userToken='h.'+Buffer.from(JSON.stringify({iat:1,sub:'00000000-0000-4000-9000-000000000001'})).toString('base64url')+'.s';

// panda-accounts reads Deno.env when it is imported, so each environment gets a fresh import.
let imports=0;
async function accounts(root,env){
 let handler=null;
 globalThis.Deno={env:{get:k=>env[k]},serve(h){handler=h;}};
 try{await import(pathToFileURL(path.join(root,'supabase/functions/panda-accounts/index.ts')).href+'?keys='+(++imports));}
 finally{delete globalThis.Deno;}
 assert(handler,'panda-accounts did not register a handler');
 return handler;
}
// Calls panda-accounts once as a signed-in user and records the headers of every request it makes. Auth
// /user answers; the first PostgREST read fails, which ends the call.
async function accountsCalls(handler){
 const calls=[],previous=globalThis.fetch,errors=console.error;
 globalThis.fetch=async(url,init={})=>{
  const p=new URL(url).pathname;calls.push({path:p,headers:init.headers});
  if(p==='/auth/v1/user')return new Response(JSON.stringify({id:'00000000-0000-4000-9000-000000000001',email:'x@accounts.panda.invalid'}),{status:200});
  return new Response(JSON.stringify({message:'stop here'}),{status:503});
 };
 console.error=()=>{};
 try{
  const res=await handler(new Request(URL_BASE+'/functions/v1/panda-accounts',{method:'POST',headers:{Authorization:'Bearer '+userToken,'content-type':'application/json'},body:JSON.stringify({action:'create_client'})}));
  return {status:res.status,body:await res.json(),calls};
 }finally{globalThis.fetch=previous;console.error=errors;}
}

async function run({root},pass){
 const {supabaseKeys,keyHeaders,isJwt}=await import(pathToFileURL(path.join(root,'supabase/functions/_shared/keys.js')).href);
 const from=env=>supabaseKeys(k=>env[k]);

 // 1. Which key is used.
 assert.deepEqual(from({...NEW_KEYS,...LEGACY_KEYS}),{secret:SECRET,publishable:PUBLISHABLE});
 assert.deepEqual(from(LEGACY_KEYS),{secret:LEGACY_SERVICE,publishable:LEGACY_ANON});
 assert.deepEqual(from({SUPABASE_SECRET_KEYS:'not json',SUPABASE_PUBLISHABLE_KEYS:'{"other":"x"}',...LEGACY_KEYS}),{secret:LEGACY_SERVICE,publishable:LEGACY_ANON});
 assert.deepEqual(from({SUPABASE_SECRET_KEYS:JSON.stringify({default:SECRET}),SUPABASE_ANON_KEY:LEGACY_ANON}),{secret:SECRET,publishable:LEGACY_ANON});
 assert.deepEqual(from({}),{secret:'',publishable:''});
 assert.deepEqual(keyHeaders(SECRET),{apikey:SECRET});assert.deepEqual(keyHeaders(PUBLISHABLE),{apikey:PUBLISHABLE});
 assert.deepEqual(keyHeaders(LEGACY_SERVICE),{apikey:LEGACY_SERVICE,Authorization:'Bearer '+LEGACY_SERVICE});
 assert.equal(isJwt(SECRET),false);assert.equal(isJwt(LEGACY_ANON),true);
 pass('Edge Function keys: the "default" entry of SUPABASE_SECRET_KEYS / SUPABASE_PUBLISHABLE_KEYS is used first, the legacy SUPABASE_SERVICE_ROLE_KEY / SUPABASE_ANON_KEY when a new key is missing or unreadable; a new-style key is sent only as apikey, a legacy JWT key also as the bearer');

 // 2. panda-accounts.
 {
  const none=await accountsCalls(await accounts(root,{SUPABASE_URL:URL_BASE}));
  assert.deepEqual({status:none.status,body:none.body,calls:none.calls.length},{status:503,body:{error:'The account service is not configured.',code:'not_configured'},calls:0});
  const noUrl=await accountsCalls(await accounts(root,{...NEW_KEYS}));
  assert.equal(noUrl.status,503);assert.equal(noUrl.body.code,'not_configured');

  const current=await accountsCalls(await accounts(root,{SUPABASE_URL:URL_BASE,...NEW_KEYS,...LEGACY_KEYS}));
  assert.deepEqual(current.calls.map(c=>c.path),['/auth/v1/user','/rest/v1/panda_accounts']);
  assert.deepEqual(current.calls[0].headers,{apikey:PUBLISHABLE,Authorization:'Bearer '+userToken,'Content-Type':'application/json'});
  assert.deepEqual(current.calls[1].headers,{apikey:SECRET,'Content-Type':'application/json'});

  const legacy=await accountsCalls(await accounts(root,{SUPABASE_URL:URL_BASE,...LEGACY_KEYS}));
  assert.deepEqual(legacy.calls[0].headers,{apikey:LEGACY_ANON,Authorization:'Bearer '+userToken,'Content-Type':'application/json'});
  assert.deepEqual(legacy.calls[1].headers,{apikey:LEGACY_SERVICE,Authorization:'Bearer '+LEGACY_SERVICE,'Content-Type':'application/json'});
  pass('panda-accounts answers 503 not_configured without a project URL or keys, and makes no request; it uses the new keys first (secret only as apikey, the caller\'s token as bearer with the publishable key) and falls back to the legacy keys');
 }

 // 3. panda-signup.
 {
  const {createHandler}=await import(pathToFileURL(path.join(root,'supabase/functions/panda-signup/handler.js')).href);
  const base={SUPABASE_URL:URL_BASE,PANDA_ALLOWED_ORIGINS:'https://panda.test',PANDA_PORTAL_URL:'https://panda.test',
   PANDA_SIGNUP_HMAC_KEYS:'k1:'+Buffer.alloc(32,1).toString('base64'),PANDA_SETUP_TOKEN_KEY:Buffer.alloc(32,2).toString('base64')};
  const check=async env=>{
   const calls=[],logs=[];
   const handle=createHandler({env,log:(...a)=>logs.push(a.join(' ')),fetch:async(url,init={})=>{calls.push({path:new URL(url).pathname,headers:init.headers});return new Response(JSON.stringify({code:'token_invalid'}),{status:200});}});
   const res=await handle(new Request(URL_BASE+'/functions/v1/panda-signup',{method:'POST',headers:{'content-type':'application/json',origin:'https://panda.test'},body:JSON.stringify({action:'check_setup',token:'a'.repeat(43)})}));
   return {status:res.status,body:await res.json(),calls,logs};
  };
  const none=await check(base);
  assert.equal(none.status,503);assert.equal(none.body.code,'not_configured');assert.equal(none.calls.length,0);
  assert.match(none.logs.join('\n'),/SUPABASE_SECRET_KEYS or SUPABASE_SERVICE_ROLE_KEY/);
  const current=await check({...base,...NEW_KEYS,...LEGACY_KEYS});
  assert.equal(current.body.code,'token_invalid');assert.deepEqual(current.calls.map(c=>c.headers),[{apikey:SECRET,'Content-Type':'application/json'}]);
  const legacy=await check({...base,...LEGACY_KEYS});
  assert.equal(legacy.body.code,'token_invalid');assert.deepEqual(legacy.calls.map(c=>c.headers),[{apikey:LEGACY_SERVICE,Authorization:'Bearer '+LEGACY_SERVICE,'Content-Type':'application/json'}]);
  pass('panda-signup answers 503 not_configured without keys and logs which ones are missing; it uses the new secret key only as apikey and falls back to the legacy keys');
 }
}
module.exports={run};
