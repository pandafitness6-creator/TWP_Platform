// Promo demo scripts: shared dev-only guard and a small service-role client for the dev project.
// Run them only through the guard: npm run demo:seed:dev, demo:clear:dev, demo:capture:dev,
// packages:match-prod:dev (scripts/target.mjs passes the dev settings from .env.local).
// They refuse production twice: target.mjs stops for any target but dev, and this module stops if the
// project is the production project or the URL is not the project named in PANDA_DEMO_REF.
// No key, password or token is ever printed.
export const PROD_REF='lvqgcwqpgjmmbmlzpppa';
// Every account and record the seed writes carries this marker; demo:clear removes only what has it.
export const DEMO_TAG='twp-promo-v1';
export const DEMO_USER_PREFIX='demo-';
export const DEMO_ID_PREFIX='demo_';
export const AUTH_DOMAIN='accounts.panda.invalid';

class Stop extends Error{}
export const stop=message=>{throw new Stop(message);};
export const say=message=>console.log('[demo] '+message);
export async function main(fn){
 try{await fn();}
 catch(err){if(err instanceof Stop){console.error('[demo] STOPPED: '+err.message);process.exit(1);}console.error(err);process.exit(1);}
}

// The dev project's settings, as scripts/target.mjs passes them. Stops on anything that could be production.
export function devSettings(){
 const ref=String(process.env.PANDA_DEMO_REF||'').trim(),url=String(process.env.PANDA_DEMO_URL||'').trim();
 const key=String(process.env.PANDA_DEMO_SECRET_KEY||'').trim(),publicKey=String(process.env.PANDA_DEMO_PUBLIC_KEY||'').trim();
 const portal=String(process.env.PANDA_DEMO_PORTAL||'').trim().replace(/\/$/,'');
 if(!ref||!url)stop('Run this through the guard: npm run demo:seed:dev (or demo:clear:dev, demo:capture:dev, packages:match-prod:dev).');
 if(ref===PROD_REF||url.includes(PROD_REF)||portal.includes('trainwithpanda'))stop('This is the production project. The demo scripts never run on production. Nothing was done.');
 let host;try{host=new URL(url).hostname;}catch{stop('PANDA_DEMO_URL is not a URL.');}
 if(host!==ref+'.supabase.co')stop(`The URL (${host}) is not the dev project ${ref}. Nothing was done.`);
 if(!key)stop('.env.local needs PANDA_SERVER_SECRET_KEY (or PANDA_SERVER_SERVICE_ROLE_KEY) for the demo scripts.');
 if(key.startsWith('sb_publishable_'))stop('The secret key setting holds the publishable key.');
 return {ref,url,key,publicKey,portal};
}

// Service-role REST client. A legacy service_role JWT is also sent as the bearer token.
export function client(t){
 const auth=/^eyJ[\w-]*\.[\w-]+\.[\w-]*$/.test(t.key)?{apikey:t.key,Authorization:'Bearer '+t.key}:{apikey:t.key};
 async function request(path,{method='GET',body,headers={}}={}){
  const r=await fetch(t.url+path,{method,headers:{...auth,'Content-Type':'application/json',...headers},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(60000)});
  const text=await r.text();let data=null;try{data=text?JSON.parse(text):null;}catch{data=text;}
  if(!r.ok){const m=data?.message||data?.msg||data?.error_description||data?.error||text||('HTTP '+r.status);throw Error(`${method} ${path.split('?')[0]}: ${m}`);}
  return data;
 }
 const rest=(path,opts)=>request('/rest/v1/'+path,opts);
 async function all(path){const out=[];for(let offset=0;;offset+=1000){const sep=path.includes('?')?'&':'?';const rows=await rest(`${path}${sep}limit=1000&offset=${offset}`);out.push(...rows);if(rows.length<1000)return out;}}
 async function insert(table,rows,chunk=100){for(let i=0;i<rows.length;i+=chunk)await rest(table,{method:'POST',body:rows.slice(i,i+chunk),headers:{Prefer:'return=minimal'}});}
 async function authUsers(){const out=[];for(let page=1;;page++){const r=await request(`/auth/v1/admin/users?page=${page}&per_page=500`);const users=r.users||[];out.push(...users);if(users.length<500)return out;}}
 return {request,rest,all,insert,authUsers};
}

// A session for a dev login without its password: a one-time sign-in link made with the service key and
// redeemed at once. The password is not read or changed. Returns the GoTrue session (access and refresh token).
export async function linkSession(t,api,username){
 const link=await api.request('/auth/v1/admin/generate_link',{method:'POST',body:{type:'magiclink',email:`${username}@${AUTH_DOMAIN}`}});
 const token_hash=link.hashed_token||link.properties?.hashed_token;
 if(!token_hash)stop(`No sign-in link was made for ${username}.`);
 const r=await fetch(t.url+'/auth/v1/verify',{method:'POST',headers:{apikey:t.publicKey,'Content-Type':'application/json'},body:JSON.stringify({type:'magiclink',token_hash}),signal:AbortSignal.timeout(30000)});
 const s=await r.json().catch(()=>null);
 if(!r.ok||!s?.access_token)stop(`The sign-in link for ${username} was refused (${s?.msg||s?.error_description||r.status}).`);
 return s;
}
// Calls a portal RPC as a signed-in user, as the portal itself would.
export async function rpcAs(t,session,fn,body){
 const r=await fetch(`${t.url}/rest/v1/rpc/${fn}`,{method:'POST',headers:{apikey:t.publicKey,Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(60000)});
 const text=await r.text();let data=null;try{data=text?JSON.parse(text):null;}catch{data=text;}
 if(!r.ok)throw Error(`${fn}: ${data?.message||text||r.status}`);
 return data;
}
// The event label panda_save stores when the seed saves the demo plan copies (these events have no owner).
export const PLAN_EVENT_LABEL='Promo demo: saved plan copies';

// Deterministic random numbers, so every run seeds the same data.
export function random(seed){let a=0;for(const ch of String(seed))a=(a*31+ch.charCodeAt(0))>>>0;return ()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}

// Calendar helpers on YYYY-MM-DD strings (UTC, no time-of-day).
export const addDays=(d,n)=>{const x=new Date(d+'T12:00:00Z');x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10);};
export const weekday=d=>['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][new Date(d+'T12:00:00Z').getUTCDay()];
export const monday=d=>{const x=new Date(d+'T12:00:00Z');x.setUTCDate(x.getUTCDate()-(x.getUTCDay()+6)%7);return x.toISOString().slice(0,10);};
export const daysBetween=(a,b)=>Math.round((Date.parse(b+'T12:00:00Z')-Date.parse(a+'T12:00:00Z'))/864e5);
// An instant: a local wall-clock time on a date in an IANA zone, as an ISO string.
export function at(date,time,tz){
 const [y,m,d]=date.split('-').map(Number),[hh,mm]=time.split(':').map(Number);
 const guess=Date.UTC(y,m-1,d,hh,mm);
 const off=t=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:tz,hourCycle:'h23',year:'numeric',month:'numeric',day:'numeric',hour:'numeric',minute:'numeric'}).formatToParts(t).map(x=>[x.type,Number(x.value)]));return Date.UTC(p.year,p.month-1,p.day,p.hour,p.minute)-t;};
 let t=guess-off(guess);t=guess-off(t);return new Date(t).toISOString();
}
// The packages as production has them (migration 030 on a new project). Dev must match before seeding.
export const PRODUCTION_PACKAGES={
 essential:{name:'Starter',features:['library','training','progress','activity','education']},
 nutrition_only:{name:'Pro',features:['library','training','nutrition','supplements','progress','activity','education']},
 coaching:{name:'Elite',features:['library','training','nutrition','supplements','progress','checkins','activity','education','roadmap']}
};
export const sameSet=(a,b)=>Array.isArray(a)&&a.length===b.length&&a.every(x=>b.includes(x));
export const packagesMatch=rows=>Object.entries(PRODUCTION_PACKAGES).every(([id,p])=>{const r=rows.find(x=>x.id===id);return r&&r.data.name===p.name&&sameSet(r.data.features,p.features);});

export const DEMO_TODAY_DEFAULT='2027-01-14';
export function demoToday(){
 const d=String(process.env.DEMO_TODAY||DEMO_TODAY_DEFAULT).trim();
 if(!/^\d{4}-\d{2}-\d{2}$/.test(d)||new Date(d+'T12:00:00Z').toISOString().slice(0,10)!==d)stop('DEMO_TODAY must be a date such as 2027-01-14.');
 return d;
}
