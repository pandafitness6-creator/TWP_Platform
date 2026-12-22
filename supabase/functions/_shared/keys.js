// Train With Panda · Supabase API keys for the Edge Functions (panda-accounts, panda-signup).
// Plain JavaScript so the same module runs in Deno and in the Node test suite.
//
// Supabase gives every Edge Function its project's keys. Current projects have publishable
// (sb_publishable_…) and secret (sb_secret_…) keys, provided as JSON dictionaries keyed by name in
// SUPABASE_PUBLISHABLE_KEYS and SUPABASE_SECRET_KEYS; the key named "default" is used. Older projects
// may only have the legacy JWT keys in SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY. The new keys
// are read first; the legacy names are the fallback. If neither gives a key, the caller reports
// not_configured.

function fromDictionary(value){
 if(!value)return '';
 try{const key=JSON.parse(value)?.default;return typeof key==='string'?key.trim():'';}catch{return '';}
}

// get(name) returns an environment value or undefined (Deno.env.get, or a lookup in a plain object).
export function supabaseKeys(get){
 return {
  secret:fromDictionary(get('SUPABASE_SECRET_KEYS'))||String(get('SUPABASE_SERVICE_ROLE_KEY')||'').trim(),
  publishable:fromDictionary(get('SUPABASE_PUBLISHABLE_KEYS'))||String(get('SUPABASE_ANON_KEY')||'').trim()
 };
}

// A legacy key is a JWT; a publishable or secret key is not.
export const isJwt=key=>/^eyJ[\w-]*\.[\w-]+\.[\w-]*$/.test(String(key||''));

// Headers for a call made with an API key alone, with no user session. A publishable or secret key goes
// only in the apikey header: it is not a JWT, so it does not belong in Authorization. A legacy JWT key
// (the fallback) is also sent as the bearer token, which is how those keys authenticate.
export function keyHeaders(key){
 return isJwt(key)?{apikey:key,Authorization:'Bearer '+key}:{apikey:key};
}
