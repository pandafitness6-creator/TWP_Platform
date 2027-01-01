
window.PANDA_TIMEZONES=/*@data src/data/panda-timezones.json*/null;
/* Panda cloud adapter. Only publishable credentials belong in this file.
   Auth: Supabase password endpoints. Data: RLS + atomic revision-checked RPC.
   No customer records or passwords are written to localStorage, except a plan the coach typed and has not saved yet
   (25-client-plans.js; removed when it is saved or discarded, and at sign-out). The session itself goes there only when the
   person ticks "Stay signed in on this device" (off by default); otherwise it lives in this tab. */
(function () {
'use strict';
const configKey='panda:connection:v1', sessionKey='panda:session:v1';
let config={...window.PANDA_CONFIG}, session=null, account=null, accountRows=[], revisions=new Map(), dayRows=new Map(), busy=false, refreshPromise=null;
let mode=config.mode==='demo'?'demo':'online', connected=false, status='signed-out';
let access=null, blocked=null, accessTimer=null, endTimer=null, accessCheck=null, dismissed='';
const arrays=['clients','packages','foods','programs','nutrition_plans','checkins','measurements','activity','photos','articles','invoices','recipes','recipe_assignments','supplement_templates','supplement_references','client_intake'];
const settings=['brand','strategy','roadmap','swaps','measurement_defs','exercise_edits'];
const clone=structuredClone, equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b), key=(k,id)=>k+'/'+id;
try {const saved=JSON.parse(localStorage.getItem(configKey)||'null');if(saved&&!config.supabaseUrl)config={...config,...saved};}catch{}
try {const saved=JSON.parse(sessionStorage.getItem(sessionKey)||'null');if(saved?.project===config.supabaseUrl)session=saved.session;}catch{}
// "Stay signed in on this device": the session is kept in localStorage with the time the portal was last used, and
// dropped after 30 days without use (the server ends such sessions too, migration 039). Every tab shares it.
const stayKey='panda:session:stay:v1',STAY_LIMIT=30*864e5;let stay=false,lastUsed=0;
function storedStay(){
 try{const s=JSON.parse(localStorage.getItem(stayKey)||'null');if(!s?.session||s.project!==config.supabaseUrl)return null;
  if(!(Date.now()-s.used<STAY_LIMIT)){localStorage.removeItem(stayKey);return null;}return s;}catch{return null;}
}
if(!session){const s=storedStay();if(s){session=s.session;lastUsed=s.used;stay=true;}}
// A saved session might still be valid: until start() has asked the server, the page shows a loading
// state, never the sign-in form.
if(mode==='online'&&session&&configured())status='restoring';
// Every save moves `epoch` on. A snapshot read while a save was running is older than the screen and is
// thrown away, so it can never replace saved data or pair the screen with stale revisions.
let epoch=0, saving=null;
// One-time links from an email: password setup (#setup=<token>, website signup, migration 026) and "Forgot
// password" (#reset=<token>, migration 037). The token is kept for this tab only and removed from the address
// bar at once, so it is not left in history or bookmarks. A new link replaces an earlier one of either kind.
const setupKey='panda:setup:v1',resetKey='panda:reset:v1';let setupToken=null,resetToken=null;
try {
 const m=/^#(setup|reset)=([A-Za-z0-9_-]{43})$/.exec(location.hash||'');
 if(m){sessionStorage.removeItem(m[1]==='setup'?resetKey:setupKey);if(m[1]==='setup')setupToken=m[2];else resetToken=m[2];sessionStorage.setItem(m[1]==='setup'?setupKey:resetKey,m[2]);history.replaceState(null,'',location.pathname+location.search+'#/');}
 else{setupToken=sessionStorage.getItem(setupKey);resetToken=sessionStorage.getItem(resetKey);}
}catch{}
// A reset ends every session, so one still open in this tab (perhaps another person's) is dropped first.
if(resetToken){session=null;stay=false;if(status==='restoring')status='signed-out';try{sessionStorage.removeItem(sessionKey);}catch{}}
function configured(){return !!config.supabaseUrl&&!!config.publishableKey;}
function publicConfig(input){
 const url=new URL(String(input.supabaseUrl).trim());
 if(url.protocol!=='https:'||!/^[-a-z0-9]+\.supabase\.co$/.test(url.hostname)||url.username||url.password||url.pathname!=='/'||url.search||url.hash)throw Error('Use your HTTPS Supabase project URL.');
 const token=String(input.publishableKey).trim();
 if(token.startsWith('sb_secret_'))throw Error('Use the publishable key. A secret key must never be entered here.');
 if(!token.startsWith('sb_publishable_')){try{if(JSON.parse(atob(token.split('.')[1])).role!=='anon')throw Error();}catch{throw Error('Use a publishable key or the legacy anon key.');}}
 return {supabaseUrl:url.origin,publishableKey:token,authDomain:'accounts.panda.invalid',mode:'online'};
}
function saveSession(value){
 session=value;
 if(stay)try{if(value)localStorage.setItem(stayKey,JSON.stringify({project:config.supabaseUrl,session:value,used:lastUsed}));else localStorage.removeItem(stayKey);}catch{stay=false;}
 try{if(value&&!stay)sessionStorage.setItem(sessionKey,JSON.stringify({project:config.supabaseUrl,session:value}));else sessionStorage.removeItem(sessionKey);}catch{/* This tab still works when sessionStorage is unavailable. */}
 if(!value)stay=false;
}
// A new sign-in. One person per browser: an earlier "stay signed in" ends here.
function newSession(s,remember=false){
 try{localStorage.removeItem(stayKey);}catch{}
 stay=!!remember;lastUsed=Date.now();saveSession({...s,expires_at:s.expires_at||Math.floor(Date.now()/1000)+s.expires_in});
}
// Switching it on or off while signed in (Settings).
function setStay(on){if(!session)throw Error('Please sign in.');const s=session;if(!on)try{localStorage.removeItem(stayKey);}catch{}stay=!!on;lastUsed=Date.now();saveSession(s);if(stay!==!!on)throw Error('This browser does not allow staying signed in.');}
// The portal was used: opened, brought back into view, tapped or typed in. Never brings back a session another tab ended.
function touch(){if(!stay||Date.now()-lastUsed<60000)return;const s=storedStay();if(!s)return;lastUsed=Date.now();try{localStorage.setItem(stayKey,JSON.stringify({...s,used:lastUsed}));}catch{}}
// Another tab may have renewed the shared session, signed out, or signed in as someone else. False: it ended.
function shared(){
 if(!stay)return true;const s=storedStay();
 if(s&&s.session.user?.id===session?.user?.id){session=s.session;lastUsed=s.used;return true;}
 if(s)stay=false;   // someone else's now: leave it alone
 closeSession();return false;
}
// Everything of this session leaves the screen and this browser. The server side is up to the caller.
function closeSession(){clearInterval(accessTimer);accessTimer=null;clearTimeout(endTimer);endTimer=null;saveSession(null);account=null;accountRows=[];access=null;connected=false;revisions.clear();dayRows.clear();PandaServices.clearCloud();signal('signed-out');}
// Signed out of all devices, paused or reset elsewhere: the access token would still open the portal for up to an hour,
// so the portal asks Supabase Auth whether its session still exists. No answer is not an ending.
async function stillSignedIn(){
 if(!session)return true;
 try{await validSession();await raw('/auth/v1/user');}catch(err){if(!session)return false;if(err.status===401||err.status===403){closeSession();return false;}}
 return true;
}
let askedAt=0;
document.addEventListener?.('visibilitychange',()=>{if(document.visibilityState!=='visible'||!session||!connected||!shared())return;touch();if(Date.now()-askedAt>30000){askedAt=Date.now();stillSignedIn();}});
for(const type of ['pointerdown','keydown'])document.addEventListener?.(type,touch,{capture:true,passive:true});
window.addEventListener?.('storage',event=>{if(event.key===stayKey&&stay)shared();});
setInterval(()=>{if(session&&connected&&document.visibilityState!=='hidden')stillSignedIn();},300000);
function signal(value){status=value;window.dispatchEvent?.(new CustomEvent('panda:cloud-status',{detail:value}));}
async function raw(path,options={},auth=true){
 if(!configured())throw Error('Connect your Supabase project first.');
 const token=auth?session?.access_token:config.publishableKey;
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),20000);
 try{
  const res=await fetch(config.supabaseUrl+path,{method:options.method||'GET',headers:{apikey:config.publishableKey,...(auth?{Authorization:'Bearer '+token}:{}),'Content-Type':'application/json',...options.headers},...(options.body===undefined?{}:{body:JSON.stringify(options.body)}),cache:'no-store',...(options.keepalive?{keepalive:true}:{}),signal:controller.signal});
  const text=await res.text();let data;try{data=text?JSON.parse(text):null;}catch{throw Error('The server returned an unreadable response.');}
  if(!res.ok){const err=Error(data?.error_description||data?.msg||data?.message||data?.error||'The request failed.');err.status=res.status;err.code=data?.code;throw err;}
  return data;
 }catch(err){if(err.name==='AbortError')throw Object.assign(Error('The connection timed out. Your form is still here; try again.'),{offline:true});if(err instanceof TypeError)throw Object.assign(Error('No connection. Reconnect before saving; your form is still here.'),{offline:true});throw err;}finally{clearTimeout(timer);}
}
async function validSession(){
 if(!session||!shared())throw Error('Please sign in.');
 if(session.expires_at*1000>Date.now()+45000)return;
 if(!refreshPromise)refreshPromise=(async()=>{try{
  // Tabs that share the session renew it one at a time: a refresh token works once.
  await (stay&&navigator.locks?navigator.locks.request('panda-session',renew):renew());
 }finally{refreshPromise=null;}})();
 await refreshPromise;
}
async function renew(){
 if(!shared())throw Error('Please sign in.');
 if(session.expires_at*1000>Date.now()+45000)return;
 const used=session.refresh_token;
 try{const s=await raw('/auth/v1/token?grant_type=refresh_token',{method:'POST',body:{refresh_token:used}},false);if(!shared())throw Error('Please sign in.');saveSession({...s,expires_at:s.expires_at||Math.floor(Date.now()/1000)+s.expires_in});}
 catch(err){
  if(err.status!==400&&err.status!==401)throw err;
  // Another tab renewed it in the meantime (a browser without locks): use that one.
  if(stay&&shared()&&session.refresh_token!==used)return;
  if(session){saveSession(null);connected=false;signal('signed-out');}throw err;
 }
}
async function api(path,options){await validSession();return raw(path,options,true);}
// Supabase Storage (migration 033), as the signed-in user: the storage rules decide. json is sent as JSON,
// blob as the file itself (never overwriting: x-upsert false). Storage reports rule failures as HTTP 400
// with the real status in statusCode, so both are read.
function storageMessage(code,data){
 if(code==='403'||code==='401')return 'You do not have permission to store or open this image.';
 if(code==='413')return 'This photo is still larger than 1 MB after resizing. Choose a smaller photo.';
 if(code==='415')return 'Only JPEG and WebP images can be stored.';
 if(code==='409')return 'An image with this name already exists. Try again.';
 return data?.message||data?.error||'The image could not be stored.';
}
async function storage(method,path,{json,blob}={}){
 if(mode==='demo'||!connected)throw Error('Photos are available in your coaching portal.');
 if(blob)notViewing();
 await validSession();
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),blob?60000:20000);
 const headers={apikey:config.publishableKey,Authorization:'Bearer '+session.access_token,...(json!==undefined?{'Content-Type':'application/json'}:{}),...(blob?{'Content-Type':blob.type||'image/jpeg','x-upsert':'false','cache-control':'max-age=31536000'}:{})};
 try{
  const res=await fetch(config.supabaseUrl+'/storage/v1'+path,{method,headers,...(json!==undefined?{body:JSON.stringify(json)}:blob?{body:blob}:{}),cache:'no-store',signal:controller.signal});
  const text=await res.text();let data=null;try{data=text?JSON.parse(text):null;}catch{}
  if(!res.ok){const code=String(data?.statusCode||res.status),err=Error(storageMessage(code,data));err.status=Number(code)||res.status;throw err;}
  return data;
 }catch(err){if(err.name==='AbortError')throw Object.assign(Error('The upload timed out. Check your connection and try again.'),{offline:true});if(err instanceof TypeError)throw Object.assign(Error('No connection. Reconnect and try again.'),{offline:true});throw err;}finally{clearTimeout(timer);}
}
// The first page alone; when it is full, the next ones side by side, so many clients do not mean many waits in a row.
async function list(table,filter=''){
 const page=offset=>api('/rest/v1/'+table+'?select=*'+filter+'&order='+(table==='panda_records'?'kind.asc,id.asc':table==='panda_events'?'id.desc':'created_at.asc')+'&limit=500&offset='+offset);
 const all=await page(0);if(table==='panda_events')return all;
 for(let offset=500,last=all.length,wave=2;last===500;offset+=wave*500,wave=4){
  const pages=await Promise.all(Array.from({length:wave},(_,i)=>page(offset+i*500)));for(const rows of pages)all.push(...rows);last=pages.at(-1).length;
  if(all.length>60000)throw Error('The portal contains too many records for this view.');
 }
 return all;
}
// The daily activity of every client is by far the most rows, and the coach's pages do not show it: the scores come from
// the database (25-overview.js). The coach's browser holds it only for the client whose portal is being previewed.
const previewed=()=>{const p=connected&&PandaServices.online?PandaServices.preferences():null;return p?.role==='client'?p.client_id:'';};
// "View as client" only shows: every way this browser saves something for a client stops here while it is open, whatever
// button led to it. The view itself is logged first (migration 049); without the log it does not open.
const viewing=()=>account?.role==='coach'&&!!previewed();
const VIEW_ONLY='You are only viewing. Go back to the coach pages to make a change.';
const notViewing=()=>{if(viewing())throw Error(VIEW_ONLY);};
const activityFilter=id=>'&kind=eq.activity'+(id==='all'?'':'&owner_id=eq.'+encodeURIComponent(id));
async function records(){
 if(account.role!=='coach')return list('panda_records');
 const who=previewed(),[rest,activity]=await Promise.all([list('panda_records','&kind=neq.activity'),who?list('panda_records',activityFilter(who)):[]]);
 return rest.concat(activity);
}
// Before a preview opens (one client), and before a backup is made or restored ('all').
async function openActivity(id){
 if(account?.role!=='coach'||!connected)return;
 for(const r of await list('panda_records',activityFilter(id))){revisions.set(key('activity',r.id),r.revision);PandaServices.merge('activity',r.data);}
 epoch++;
}
function username(value){const v=String(value||'').trim().toLowerCase();if(!/^[a-z0-9][a-z0-9._-]{2,31}$/.test(v))throw Error('Enter the username from your coach (3–32 characters).');return v;}
// Access expiry. RLS (panda_private.ready) enforces it; this code only explains it.
// access_expires_on is the client's LAST day of access. Access ends at 00:00 the next day in the
// client's timezone: the account's IANA zone from the server, else the coach's default, else
// Asia/Colombo. Dates are worked out with Intl in that zone, never in the browser's own zone.
const warningKey='panda:access-warning:v1',DEFAULT_TZ='Asia/Colombo';
const accessMessages={expired:'Your access has expired. If you have already paid, please contact the support team.',paused:'Your account is temporarily paused. Please contact the support team.',archived:'Your account has been archived and is no longer active. Please contact the support team to restore access.',inactive:'Your account is not active. Please contact the support team.'};
const arabic=()=>window.PandaExperience?.get().language==='ar';
const ymd=(y,m,d)=>new Date(Date.UTC(y,m-1,d)).toISOString().slice(0,10);
const wallFormats=new Map();
function wall(tz,at){let f=wallFormats.get(tz);if(!f){f=new Intl.DateTimeFormat('en-US',{timeZone:tz,hourCycle:'h23',year:'numeric',month:'numeric',day:'numeric',hour:'numeric',minute:'numeric',second:'numeric'});wallFormats.set(tz,f);}const p={};for(const x of f.formatToParts(at))p[x.type]=Number(x.value);return p;}
const offsetMinutes=(tz,at)=>{const p=wall(tz,at);return Math.round((Date.UTC(p.year,p.month-1,p.day,p.hour,p.minute,p.second)-Math.floor(at/1000)*1000)/60000);};
function validZone(tz){if(typeof tz!=='string'||!/^(UTC|[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+)+)$/.test(tz))return false;try{new Intl.DateTimeFormat('en',{timeZone:tz});return true;}catch{return false;}}
const zoneOf=tz=>validZone(tz)?tz:DEFAULT_TZ;
const defaultZone=brand=>zoneOf(brand?.default_timezone);
function localDay(tz,at=Date.now()){const p=wall(zoneOf(tz),at);return ymd(p.year,p.month,p.day);}
const addDays=(date,n)=>{const [y,m,d]=date.split('-').map(Number);return ymd(y,m,d+n);};
// The instant of 00:00 local on the day after `date`; the offset is re-read at that instant for DST.
function endsAt(date,tz){tz=zoneOf(tz);const [y,m,d]=date.split('-').map(Number),midnight=Date.UTC(y,m-1,d+1);let t=midnight-offsetMinutes(tz,midnight)*60000;t=midnight-offsetMinutes(tz,t)*60000;return t;}
const daysUntil=(date,tz,at=Date.now())=>date?Math.round((Date.parse(date+'T00:00:00Z')-Date.parse(localDay(tz,at)+'T00:00:00Z'))/864e5):null;
function addMonths(date,months){const [y,m,d]=date.split('-').map(Number),last=new Date(Date.UTC(y,m+months,0)).getUTCDate();return new Date(Date.UTC(y,m-1+months,Math.min(d,last))).toISOString().slice(0,10);}
const warningLevel=days=>typeof days!=='number'||days<0?0:days<=1?1:days<=3?3:days<=7?7:0;
// Labels: "Sri Lanka, Colombo (UTC+5:30)", "United States, Chicago (UTC-6/-5)".
const cityName=tz=>tz==='UTC'?'UTC':tz.split('/').slice(1).join(' / ').replace(/_/g,' ');
function offsetLabel(tz,year=new Date().getUTCFullYear()){const f=m=>(m<0?'-':'+')+Math.floor(Math.abs(m)/60)+(Math.abs(m)%60?':'+String(Math.abs(m)%60).padStart(2,'0'):''),a=offsetMinutes(tz,Date.UTC(year,0,15)),b=offsetMinutes(tz,Date.UTC(year,6,15)),lo=Math.min(a,b),hi=Math.max(a,b);return 'UTC'+f(lo)+(lo===hi?'':'/'+f(hi));}
function countryName(code,ar=arabic()){try{return new Intl.DisplayNames([ar?'ar':'en'],{type:'region'}).of(code)||code;}catch{return code;}}
const zoneLabel=(tz,country)=>(country?countryName(country)+', ':'')+cityName(tz)+' ('+offsetLabel(tz)+')';
function countries(){const data=window.PANDA_TIMEZONES||{},ar=arabic();return Object.keys(data).map(code=>({code,name:countryName(code,ar),zones:data[code]})).sort((a,b)=>a.name.localeCompare(b.name,ar?'ar':'en'));}
function zoneName(tz){try{return new Intl.DateTimeFormat('ar',{timeZone:tz,timeZoneName:'longGeneric'}).formatToParts(Date.now()).find(x=>x.type==='timeZoneName')?.value||tz;}catch{return tz;}}
function warningText(days,ar=arabic()){
 if(ar)return days<=0?'تنتهي صلاحية وصولك اليوم.':'تنتهي صلاحية وصولك خلال '+(days===1?'يوم واحد':days===2?'يومين':days+' أيام')+'.';
 return days<=0?'Your access expires today.':'Your access expires in '+days+(days===1?' day.':' days.');
}
// "Your access ends at the end of 3 November (Dubai time)." The year is added when it is not this year.
function endText(date,tz,who='client',ar=arabic()){
 tz=zoneOf(tz);const [y,m,d]=date.split('-').map(Number),day=new Intl.DateTimeFormat(ar?'ar':'en-GB',{timeZone:'UTC',day:'numeric',month:'long',...(String(y)===localDay(tz).slice(0,4)?{}:{year:'numeric'})}).format(Date.UTC(y,m-1,d,12));
 if(ar)return (who==='client'?'ينتهي وصولك':'ينتهي وصول العميل')+' في نهاية '+day+' ('+zoneName(tz)+').';
 return (who==='client'?'Your access ends':'The client’s access ends')+' at the end of '+day+' ('+cityName(tz)+' time).';
}
const paidText=(ar=arabic())=>ar?'إذا كنت قد دفعت بالفعل، يرجى التواصل مع فريق الدعم.':'If you have already paid, please contact the support team.';
// Website slug -> package rows for the coach's Packages page (migration 031). Read-only; null in the demo.
// Before 031 the RPC does not exist (404 / PGRST202): the error says so, and the page reports it.
async function signupMapping(){if(mode==='demo'||!connected)return null;try{return await api('/rest/v1/rpc/panda_signup_mapping',{method:'POST',body:{}});}catch(err){if(err.status===404||err.code==='PGRST202')err.message='The database does not have the website mapping yet (migration 031).';throw err;}}
async function accessStatus(){
 // Until migration 021 is applied the RPC does not exist; keep the earlier behaviour then.
 try{return await api('/rest/v1/rpc/panda_access_status',{method:'POST',body:{}});}catch(err){if(err.status===404||err.code==='PGRST202')return null;throw err;}
}
function accessState(){
 if(!account)return 'inactive';
 if(access?.state&&access.state!=='ok')return accessMessages[access.state]?access.state:'inactive';
 if(!account.active)return 'inactive';
 // Before migration 022 the status has no zone; fall back to the same rule with the default zone.
 return account.access_expires_on&&Date.now()>=endsAt(account.access_expires_on,access?.timezone||account.timezone)?'expired':'ok';
}
async function block(state){
 blocked={state,message:accessMessages[state],support:access?.support||null};
 // The server already refuses this session; ending it here stops silent retries.
 try{if(session)await raw('/auth/v1/logout?scope=local',{method:'POST'});}catch{}
 closeSession();
}
async function loadAccount(){
 // Asked together: each answer costs a phone a round trip before anything can be shown.
 const [rows,status]=await Promise.all([api('/rest/v1/panda_accounts?user_id=eq.'+encodeURIComponent(session.user.id)+'&select=*'),accessStatus()]);
 account=rows[0]||null;access=account?status:null;
 const state=accessState();if(state!=='ok'){await block(state);throw Error(blocked.message);}
 return account;
}
// A signed-in client is re-checked every few minutes and when the tab returns, so a
// session that outlives its last day is closed with an explanation instead of failing saves.
function checkAccess(){
 if(!connected||account?.role!=='client')return Promise.resolve();
 if(!accessCheck)accessCheck=(async()=>{try{const next=await accessStatus();if(next&&connected){access=next;const state=accessState();if(state!=='ok')await block(state);else scheduleEnd();}}catch{/* Offline is not proof of expiry; RLS still refuses an expired session. */}finally{accessCheck=null;}})();
 return accessCheck;
}
document.addEventListener?.('visibilitychange',()=>{if(document.visibilityState==='visible')checkAccess();});
// The client's own zone (migration 047). A client without one gets this device's zone the first time the portal opens;
// after that a device in another place only asks (zoneQuestion). Everything else reads the zone from the server.
// Names as in panda-timezones.json: browsers use older names for some zones (Asia/Calcutta), and UTC hides a place.
function deviceZone(){
 let tz='';try{tz=new Intl.DateTimeFormat().resolvedOptions().timeZone;}catch{}
 if(!validZone(tz))return '';
 const known=[...new Set(Object.values(window.PANDA_TIMEZONES||{}).flat())];if(known.includes(tz))return tz;
 const canonical=x=>{try{return new Intl.DateTimeFormat('en',{timeZone:x}).resolvedOptions().timeZone;}catch{return '';}},own=canonical(tz);
 return known.find(x=>canonical(x)===own)||'';
}
async function sendZone(zone,answer){
 const who=account.user_id,r=await api('/rest/v1/rpc/panda_device_timezone',{method:'POST',body:{p_zone:zone,p_answer:answer}});
 if(account?.user_id===who)account={...account,device_timezone:r.device_timezone,device_timezone_at:r.device_timezone_at};
 return r;
}
// Asked before the records are read, so that the first Home already has the right day. Without migration 047 the account
// has no such column, and nothing is asked. A failure waits for the next time.
async function firstZone(){
 if(account.role!=='client'||account.device_timezone===undefined||(account.device_timezone&&account.timezone))return;
 const zone=deviceZone();if(!zone)return;
 try{if((await sendZone(zone,null)).changed)await loadAccount();}catch(err){if(blocked)throw err;}
}
const ZONE_AGAIN=30*864e5;
// Another clock than the portal's: {from,to}. An answer counts for that place, for 30 days.
function zoneQuestion(at=Date.now()){
 if(!connected||account?.role!=='client'||!account.device_timezone)return null;
 const from=zoneOf(accessZone()),to=deviceZone();
 if(!to||to===from||offsetMinutes(to,at)===offsetMinutes(from,at))return null;
 if(account.device_timezone===to&&at-Date.parse(account.device_timezone_at)<ZONE_AGAIN)return null;
 return {from,to};
}
async function answerZone(answer){const q=zoneQuestion();if(!q||!['use','keep'].includes(answer))return;await sendZone(q.to,answer);if(answer==='use')await snapshot();}
// The zone always comes from the server (panda_access_status), never from this browser.
const accessZone=()=>access?.timezone||account?.timezone;
const warningId=()=>account&&access?.expires_on?account.user_id+'|'+access.expires_on+'|'+warningLevel(daysUntil(access.expires_on,accessZone())):'';
function accessWarning(){
 if(!connected||account?.role!=='client'||!access?.expires_on)return null;
 const tz=zoneOf(accessZone()),days=daysUntil(access.expires_on,tz),level=warningLevel(days);if(!level)return null;
 let hidden=dismissed===warningId();try{hidden=hidden||sessionStorage.getItem(warningKey)===warningId();}catch{}
 return {days,level,expires_on:access.expires_on,timezone:tz,text:warningText(days),detail:endText(access.expires_on,tz)+' '+paidText(),dismissed:hidden};
}
// Re-check at the exact end of access (00:00 next day in the client's zone) if that is today.
function scheduleEnd(){clearTimeout(endTimer);endTimer=null;if(account?.role!=='client'||!access?.expires_on)return;const ms=endsAt(access.expires_on,accessZone())-Date.now();if(ms>0&&ms<864e5)endTimer=setTimeout(checkAccess,ms+2000);}
// Dismissed for this browser session only. Signing in again shows it again.
function dismissWarning(){dismissed=warningId();try{sessionStorage.setItem(warningKey,dismissed);}catch{}}
function resetWarning(){dismissed='';try{sessionStorage.removeItem(warningKey);}catch{}}
function blankProfile(){return {id:'',name:account?.username||'Coach',email:'',location:'',age:30,sex:'Not specified',height:170,weight:70,goal_weight:70,goal:'',occupation:'',activity_level:'',preferences:'',allergies:'',limitations:'',package_id:'coaching',program_id:'',nutrition_id:'',status:'onboarding',start_date:PandaSeed.day(),end_date:PandaSeed.day(84),checkin_day:'Sunday',training_days:3,steps_target:8000,sleep_target:8,cardio_minutes:0,cardio_days:0,coach_notes:'',supplements:[],favorites:[],read_articles:[],onboarding:{profile:false,guidelines:false,plans:false}};}
/* Built-in plans carry sentences for the coach in their notes ("Coach template: review suitability…", "Adjust servings,
   targets and timing before publishing."). The record a client can read holds the note without them; the whole note is in
   plan_history (a plan) or client_private (a client's supplements), which only the coach can read. The database does the
   same for every save (migration 054): panda_private.client_text() has these patterns too, change both together. */
const COACH_TEXT=[/(?:Coach template|نموذج للمدرب|قالب للمدرب)[^.\n]*(?:[.\n]|$)\s*/gi,/(?:Review experience[^.\n]*before publishing|راجع الخبرة[^.\n]*قبل النشر)(?:[.\n]|$)\s*/gi,
 // Nutrition plans.
 /(?:Template portions(?:(?!require individual review)[^\n])*require individual review|تحتاج حصص القالب(?:(?!مراجعة فردية)[^\n])*مراجعة فردية)(?:[.\n]|$)\s*/gi,/(?:Targets initially match Menu 1|تطابق الأهداف القائمة الأولى)[^.\n]*(?:[.\n]|$)\s*/gi,/(?:Adjust servings[^.\n]*before publishing|عدّل الحصص[^.\n]*قبل النشر)(?:[.\n]|$)\s*/gi,
 // Supplement plans.
 /(?:Adult coaching template|قالب تدريب للبالغين)(?:[.\n]|$)\s*/gi,/(?:Review diet[^.\n]*before assigning|راجع الطعام[^.\n]*قبل التخصيص)(?:[.\n]|$)\s*/gi,/(?:Remove anything not needed|احذف ما لا يلزم)[^.\n]*(?:[.\n]|$)\s*/gi];
const clientText=text=>COACH_TEXT.reduce((t,part)=>t.replace(part,''),text||'').trim();
const PLAN_NOTES=['notes','notes_ar'],SUPPLEMENT_NOTES=['supplement_plan_notes','supplement_plan_notes_ar'];
// Takes the coach's sentences out of `data` and gives back the whole notes that had any.
function keepForCoach(data,fields){const kept={};for(const k of fields)if(typeof data[k]==='string'){const part=clientText(data[k]);if(part!==data[k].trim()){kept[k]=data[k];data[k]=part;}}return kept;}
// The other way round, for the coach. A client's part that was changed on its own since then (an older portal) counts.
const words=text=>(text||'').replace(/\s+/g,' ').trim();
function wholeNotes(row,kept,fields){for(const k of fields)if(typeof kept[k]==='string'&&typeof row[k]==='string'&&words(clientText(kept[k]))===words(row[k]))row[k]=kept[k];}
function assemble(records,events=[]){
 // Start with a structural scaffold, not sample customers or personal history.
 const s=PandaSeed.create();for(const name of arrays)s[name]=[];s.drafts={};s.recipe_images={};s.exercise_edits={};s.audit=[];
 s.strategy=s.strategy.map(([title])=>[title,'']);s.roadmap=s.roadmap.map(p=>({...p,text:''}));s.swaps=[];
 const revs=new Map(),notes=[],histories=[],planNotes=[];
 for(const rec of records){revs.set(key(rec.kind,rec.id),rec.revision);if(arrays.includes(rec.kind))s[rec.kind].push(clone(rec.data));else if(rec.kind==='settings'&&settings.includes(rec.id))s[rec.id]=clone(rec.data);else if(rec.kind==='recipe_images')s.recipe_images[rec.id]=rec.data.image;else if(rec.kind==='drafts')s.drafts[rec.id]=clone(rec.data);else if(['client_private','checkin_private','supplements'].includes(rec.kind))notes.push(rec);else if(rec.kind==='plan_history')(rec.id.startsWith('notes:')?planNotes:histories).push(rec);}
 for(const c of s.clients){c.coach_notes='';c.supplements=[];}
 for(const c of s.checkins)c.coach_private='';
 for(const x of notes){const row=s[x.kind==='checkin_private'?'checkins':'clients'].find(c=>c.id===x.id);if(row){if(x.kind==='supplements')row.supplements=x.data.items;else row[x.kind==='checkin_private'?'coach_private':'coach_notes']=x.data[x.kind==='checkin_private'?'coach_private':'coach_notes']||'';if(x.kind==='client_private')wholeNotes(row,x.data,SUPPLEMENT_NOTES);}}
 for(const x of planNotes){const [,type,...id]=x.id.split(':'),row=s[type]?.find(p=>p.id===id.join(':'));if(row)wholeNotes(row,x.data,PLAN_NOTES);}
 for(const h of histories){const row=s[h.data.type]?.find(p=>p.id===h.data.plan_id);if(row)row.versions=h.data.versions;}
 // Restricted or unpublished plans are represented by content-free placeholders.
 for(const c of s.clients){for(const [type,field] of [['programs','program_id'],['nutrition_plans','nutrition_id'],['programs','cardio_id']])if(c[field]&&!s[type].some(p=>p.id===c[field]))s[type].push({id:c[field],name:'Plan being prepared',status:'draft',version:0,versions:[],notes:'',weeks:1,sessions:[],variants:[],targets:{calories:0,protein:0,carbs:0,fat:0,fiber:0,water:0},_restricted:true});}
 const previous=window.PandaServices?.online?PandaServices.get().preferences:null;
 const selected=account.role==='client'?account.user_id:(s.clients.some(c=>c.id===previous?.client_id)?previous.client_id:s.clients[0]?.id||'');
 s.preferences={role:account.role==='coach'?(previous?.role||'coach'):'client',client_id:selected,reduced_motion:previous?.reduced_motion??(localStorage.getItem('panda:reduced-motion')==='true')};
 s.audit=events.map(x=>({id:String(x.id),label:x.label,at:x.at,role:x.actor_id===account.user_id?account.role:'coach'})).slice(0,150);
 // The revisions go with this data and only replace the live ones when this data does (see snapshot).
 return {state:s,revs};
}
// The data, for telling whether a refresh brought anything new. Left out: the activity list (this browser adds
// its own entry at each save; the server writes one with every record change, so a change of records shows
// anyway), the preferences (this browser's) and created_at (when this browser built its copy).
function comparable(s){return JSON.stringify({...s,created_at:null,audit:null,preferences:null});}
function flatten(s){
 const out=new Map(),put=(kind,id,data)=>out.set(key(kind,id),{kind,id,data:clone(data)});
 for(const type of arrays)for(const row of s[type]||[]){
  if(row._restricted)continue;const data=clone(row);
  if(type==='clients'){
   if(account.role==='coach')put('client_private',row.id,{id:row.id,coach_notes:data.coach_notes||'',...keepForCoach(data,SUPPLEMENT_NOTES)});delete data.coach_notes;
   if(account.role==='coach'||revisions.has(key('supplements',row.id)))put('supplements',row.id,{id:row.id,items:data.supplements});delete data.supplements;
  }
  if(type==='checkins'){if(account.role==='coach')put('checkin_private',row.id,{id:row.id,client_id:row.client_id,coach_private:data.coach_private||''});delete data.coach_private;}
  if(['programs','nutrition_plans'].includes(type)){if(account.role==='coach'){const id=type+':'+row.id,kept=keepForCoach(data,PLAN_NOTES);put('plan_history',id,{id,type,plan_id:row.id,versions:data.versions||[]});if(Object.keys(kept).length)put('plan_history','notes:'+id,{id:'notes:'+id,...kept});}data.versions=[];}
  put(type,row.id,data);
 }
 for(const name of settings)if(account.role==='coach'||revisions.has(key('settings',name)))put('settings',name,s[name]);
 for(const [id,data]of Object.entries(s.drafts))put('drafts',id,data);for(const [id,image]of Object.entries(s.recipe_images))put('recipe_images',id,{id,image});
 return out;
}
// Reads everything. Nothing is put on screen here: snapshot() applies at once, sync() lets the page choose.
async function read(){
 for(let attempt=0;;attempt++){
  // Never read while a save is on its way: wait for it, then read what it saved.
  if(saving)await saving.catch(()=>{});
  const at=epoch,shown=previewed(),accessBefore=JSON.stringify(access);
  await loadAccount();if(account.must_change_password)return {password:true};
  await firstZone();
  // The day on Home is asked for beside the data, not after it, and nothing waits for it.
  if(account.role==='client')window.PandaToday?.refresh();
  const [rows,events,accounts]=await Promise.all([records(),list('panda_events'),list('panda_accounts')]);
  // A save started while this was loading: these rows may predate it. Read again rather than keep them.
  if(saving||at!==epoch||shown!==previewed()){if(attempt<3)continue;throw Error('Your latest change is still saving. Refresh again in a moment.');}
  const {state,revs}=assemble(rows,events),live=connected&&PandaServices.online?PandaServices.get():null;
  const changed=!live||comparable(PandaRecipes.migrate(clone(state)))!==comparable(live)||!equal(accounts,accountRows)||JSON.stringify(access)!==accessBefore;
  return {at,state,revs,accounts,changed};
 }
}
// Data and revisions are replaced together, never one without the other. Unchanged data keeps the screen's
// copy; its fresh revisions describe the same data, so they still apply.
function apply(next){
 // Steps or water saved on Home after these rows were read: the newer copy stays.
 for(const [id,r] of dayRows)if((next.revs.get(id)||0)<r.revision){next.revs.set(id,r.revision);const rows=next.state.activity,i=rows.findIndex(x=>x.id===r.data.id);if(i<0)rows.push(clone(r.data));else rows[i]=clone(r.data);}else dayRows.delete(id);
 if(next.changed)PandaServices.bindCloud(next.state,{commit,restore});revisions=next.revs;accountRows=next.accounts;
 connected=true;if(account.role==='client'&&!accessTimer)accessTimer=setInterval(checkAccess,300000);scheduleEnd();signal('ready');return next.state;
}
function passwordRequired(){connected=false;PandaServices.clearCloud();signal('password-required');return null;}
async function snapshot(){const next=await read();return next.password?passwordRequired():apply(next);}
// Background refresh. Returns whether the screen would change and apply(), which puts the data in place only
// if no save has started or finished since it was read; otherwise it returns false and changes nothing.
async function sync(){
 let next;try{next=await read();}catch(err){if(connected)signal('stale');throw err;}
 if(next.password){passwordRequired();return {changed:true,apply:()=>true};}
 return {changed:next.changed,apply(){if(busy||saving||epoch!==next.at||!connected)return false;apply(next);return true;}};
}
// Files this save stopped using (a deleted photo, a replaced or removed image) are deleted straight away,
// once the database confirms no record uses them any more (migration 035). Best effort: the scheduled
// sweep removes whatever this misses. A client deletes only in their own photo folder; the storage rules
// decide either way.
function cleanMedia(before,changes){
 const M=window.PandaMedia;if(!M)return;const gone=new Set();
 for(const c of changes){const old=before.get(key(c.kind,c.id));if(!old)continue;const now=M.paths(c.data);for(const p of M.paths(old.data))if(!now.has(p))gone.add(p);}
 const mine=[...gone].filter(p=>account.role==='coach'||(M.bucketOf(p)==='progress-photos'&&p.startsWith(account.user_id+'/'))).slice(0,200);
 if(!mine.length)return;
 cleaning=api('/rest/v1/rpc/panda_media_unused',{method:'POST',body:{p_paths:mine}}).then(unused=>unused?.length?M.remove(unused):null).catch(()=>{});
}
let cleaning=Promise.resolve();
async function commit(before,after,label){
 if(busy)throw Error('A save is already in progress. Please wait.');
 if(!connected)throw Error('Sign in again before saving.');
 if(account.role==='client'&&(after.preferences.role!=='client'||after.preferences.client_id!==account.user_id))throw Error('This account can only open its own client portal.');
 const a=flatten(before),b=flatten(after),changes=[];
 for(const [id,rec]of b)if(!a.has(id)||!equal(a.get(id).data,rec.data))changes.push({...rec,revision:revisions.get(id)||0});
 for(const [id,rec]of a)if(!b.has(id))changes.push({...rec,data:null,revision:revisions.get(id)||0});
 // A preview opens: load that client's activity. Only now, when the changes are known: rows that arrive are put in the
 // state `before` points to, and would otherwise look like rows this save deletes.
 if(account.role==='coach'&&before.preferences.role==='client'&&changes.length)throw Error(VIEW_ONLY);
 if(account.role==='coach'&&after.preferences.role==='client'&&after.preferences.client_id!==previewed()){await api('/rest/v1/rpc/panda_view_open',{method:'POST',body:{p_client:after.preferences.client_id}});await openActivity(after.preferences.client_id);if(busy)throw Error('A save is already in progress. Please wait.');}
 if(before.preferences.reduced_motion!==after.preferences.reduced_motion)try{localStorage.setItem('panda:reduced-motion',String(after.preferences.reduced_motion));}catch{}
 if(!changes.length)return;
 // client_intake after clients: at submission the intake trigger copies the profile into submitted_profile,
 // so a batch that edits both must save the profile first.
 const order=['foods','packages','programs','nutrition_plans','supplement_templates','articles','settings','plan_history','clients','client_intake'];changes.sort((x,y)=>(order.includes(x.kind)?order.indexOf(x.kind):99)-(order.includes(y.kind)?order.indexOf(y.kind):99));
 busy=true;epoch++;signal('saving');
 const request=api('/rest/v1/rpc/panda_save',{method:'POST',body:{changes,label:label.slice(0,160)}});saving=request;
 try{
  const result=await request;
  for(const r of result)if(r.revision)revisions.set(key(r.kind,r.id),r.revision);else revisions.delete(key(r.kind,r.id));
  signal('saved');
  cleanMedia(a,changes);
  // The server also changes things this save did not send: a client's status sets their sign-in
  // access, and the intake trigger fills in its own fields. Those screens need the server's copy.
  if(changes.some(c=>c.kind==='clients'||c.kind==='client_intake'))window.dispatchEvent?.(new CustomEvent('panda:cloud-stale'));
 }catch(err){signal('error');if(err.code==='42501')checkAccess();if(err.code==='40001')throw Object.assign(Error('Someone updated this record. Keep this form open, copy any unsaved text, then refresh the portal and retry.'),{code:err.code});throw err;}finally{busy=false;saving=null;epoch++;}
}
async function restore(before,after){if(account.role!=='coach')throw Error('Ask your coach to restore a backup.');if(!equal(before.clients.map(x=>x.id).sort(),after.clients.map(x=>x.id).sort()))throw Error('This backup must contain the same customer accounts. Restore data only; accounts are managed separately.');
 // Intakes are never restored: they belong to the clients. The database refuses to delete them and
 // (migration 025) refuses any coach change but a reopen, so restoring them would fail the whole restore.
 after=clone(after);after.client_intake=clone(before.client_intake||[]);
 // The daily activity is not in this browser: read it first, so the backup's rows are compared with what is stored.
 await openActivity('all');before={...before,activity:PandaServices.get().activity};
 await commit(before,after,'Restored portal data');return after;}
async function accountCommand(action,body){return api('/functions/v1/panda-accounts',{method:'POST',body:{action,...body}});}
async function signIn(login,password,remember=false){
 if(!configured())throw Error('The portal has not been connected yet.');publicConfig(config);blocked=null;resetWarning();
 const s=await raw('/auth/v1/token?grant_type=password',{method:'POST',body:{email:username(login)+'@'+config.authDomain,password}},false);
 newSession(s,remember);mode='online';await snapshot();
}
// Signing out ends this device's session and its notifications; the person's other devices are not touched.
async function signOut(){if(busy)throw Error('Wait for the current save to finish.');
 await window.PandaToday?.settle(4000);
 // Offline, this browser still signs out; the server ends the session when its token expires.
 try{if(session){await window.PandaPush?.detach();
  await api('/auth/v1/logout?scope=local',{method:'POST'}).catch(err=>{if(session&&!err.offline&&!(err.status>=500))throw err;});}}finally{resetWarning();closeSession();}}
// A lost phone or a shared device: every session of the account and every notification device. Unlike signOut it must
// reach the server: if it cannot, nothing is ended and the person is told, so nobody believes a lost phone is out.
async function signOutEverywhere(){if(busy)throw Error('Wait for the current save to finish.');
 try{await api('/auth/v1/logout?scope=global',{method:'POST'});}
 catch(err){if(!session)throw err;if(err.status===401||err.status===403){closeSession();throw Error('You have been signed out. Please sign in again.');}
  throw Error('Your devices could not be signed out. Check your connection and try again.');}
 // The sessions are gone, so nothing more is sent; this also removes the devices.
 try{await Promise.all([raw('/rest/v1/rpc/panda_push_off',{method:'POST',body:{}}).catch(()=>{}),window.PandaPush?.detach(false)]);}finally{resetWarning();closeSession();}}
async function changePassword(current,password){
 if(password.length<12||password.length>128)throw Error('Use 12–128 characters for your password.');if(password===current)throw Error('Choose a different password.');
 const r=await accountCommand('change_password',{current_password:current,password});saveSession({...r.session,expires_at:r.session.expires_at||Math.floor(Date.now()/1000)+r.session.expires_in});await snapshot();
}
async function createClient(profile,login,password){const check=PandaServices.get();check.clients.push(clone(profile));if(!check.preferences.client_id)check.preferences.client_id=profile.id;PandaServices.validate(check);const result=await accountCommand('create_client',{profile,username:username(login),password});try{await snapshot();}catch(err){result.refresh_error=err.message;}return result;}
async function resetPassword(user_id,password){return accountCommand('reset_password',{user_id,password});}
// Delete client and all data (migration 035): the database checks the typed name and removes the account
// in one step, then this browser deletes the client's photo files (the sweep removes any it cannot).
async function deleteClient(user_id,name){
 if(account?.role!=='coach')throw Error('Coach access required.');if(busy)throw Error('Wait for the current save to finish.');
 const result=await api('/rest/v1/rpc/panda_delete_client',{method:'POST',body:{p_user:user_id,p_name:name}});
 const files=Array.isArray(result?.files)?result.files:[];result.files_left=0;
 try{await window.PandaMedia.drop('progress-photos',files);}catch{result.files_left=files.length;}
 try{await snapshot();}catch(err){result.refresh_error=err.message;}
 return result;
}
// Delete a plan (migration 057): clients are those the coach was shown. If others use the plan by now, nothing is deleted.
async function deletePlan(kind,id,clients){
 if(account?.role!=='coach')throw Error('Coach access required.');notViewing();if(busy)throw Error('Wait for the current save to finish.');
 const r=await api('/rest/v1/rpc/panda_delete_plan',{method:'POST',body:{p_kind:kind,p_id:id,p_clients:clients}});await snapshot();return r;
}
// Setup link: check_setup only reads; complete_setup consumes the token, sets the password and signs in.
async function linkCommand(token,action,body={}){if(!configured())throw Error('The portal has not been connected yet.');if(!token)throw Error('This setup link is no longer available. Open the link from your email again.');return raw('/functions/v1/panda-signup',{method:'POST',body:{action,token,...body}},false);}
const setupCommand=(action,body)=>linkCommand(setupToken,action,body);
async function checkSetup(){return setupCommand('check_setup');}
async function completeSetup(password){
 if(password.length<12||password.length>128)throw Error('Use 12–128 characters for your password.');
 const r=await setupCommand('complete_setup',{password});clearSetup();
 if(r.session){newSession(r.session);mode='online';blocked=null;resetWarning();await snapshot();}
 return r;
}
function clearSetup(){setupToken=null;try{sessionStorage.removeItem(setupKey);}catch{}}
// Reset link: the same two steps. The password is saved once complete_reset answers; an expired client is then
// shown the usual "access has expired" notice, because a reset never changes access.
async function checkReset(){return linkCommand(resetToken,'check_reset');}
async function completeReset(password){
 if(password.length<12||password.length>128)throw Error('Use 12–128 characters for your password.');
 const r=await linkCommand(resetToken,'complete_reset',{password});clearReset();blocked=null;resetWarning();try{localStorage.removeItem(stayKey);}catch{}
 if(r.session){newSession(r.session);mode='online';try{await start();}catch{/* start() has set the screen */}}
 return r;
}
function clearReset(){resetToken=null;try{sessionStorage.removeItem(resetKey);}catch{}}
// The address "Forgot password" emails go to (migration 037). Coach only; the database checks it again.
async function recoveryEmail(user_id){return api('/rest/v1/rpc/panda_recovery_email',{method:'POST',body:{p_user:user_id}});}
async function setRecoveryEmail(user_id,email){return api('/rest/v1/rpc/panda_set_recovery_email',{method:'POST',body:{p_user:user_id,p_email:email}});}
async function start(){if(mode==='demo')return;if(!configured()){signal('setup');return;}if(!session){signal('signed-out');return;}
 signal('restoring');touch();
 try{if(!await stillSignedIn())throw Error('You have been signed out. Please sign in again.');await snapshot();}catch(err){connected=false;
  // Only the server refusing the session (or the account's access) ends it. Anything else (no connection,
  // a timeout, a server error) leaves the session as it was: "Can't reach your account", not the sign-in form.
  if(session&&!blocked&&err.status!==401&&err.status!==403){signal('offline');return;}
  signal('signed-out');throw err;}}
function configure(values){config={...config,...publicConfig(values)};blocked=null;localStorage.setItem(configKey,JSON.stringify(config));saveSession(null);mode='online';signal('signed-out');}
function demo(){mode='demo';blocked=null;connected=false;PandaServices.clearCloud();signal('demo');}
function generatePassword(){const chars='ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#';const bytes=crypto.getRandomValues(new Uint32Array(20));return [...bytes].map(x=>chars[x%chars.length]).join('');}
// This device's notification switches (migration 039, 23-push.js).
async function pushCall(name,args){if(!connected||!['save','sync','off'].includes(name))throw Error('Sign in again before saving.');return api('/rest/v1/rpc/panda_push_'+name,{method:'POST',body:args});}
function sessionId(){try{return JSON.parse(atob(session.access_token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))).session_id||'';}catch{return '';}}
// The caller cannot choose an API route or impersonate the authenticated sender.
const chatCommands=new Set(['contacts','open','inbox','history','send','mark_read']);
async function chatRPC(command,args={}){if(!connected||!chatCommands.has(command))throw Error('Sign in before opening messages.');return api('/rest/v1/rpc/panda_chat_'+command,{method:'POST',body:args});}
function watchChat(onChange,onStatus){
 let stopped=false,socket=null,retry=null,heartbeat=null,joinTimer=null,ref=0,join='',topic='',pendingHeartbeat=null,attempt=0;
 const report=value=>{if(!stopped)onStatus?.(value);};
 function cleanup(){clearTimeout(joinTimer);clearInterval(heartbeat);pendingHeartbeat=null;if(socket){const old=socket;socket=null;old.onopen=old.onmessage=old.onclose=old.onerror=null;old.close();}}
 function send(event,payload={},channel=topic){if(socket?.readyState===1){const id=String(++ref);socket.send(JSON.stringify({topic:channel,event,payload,ref:id,join_ref:channel===topic?join:null}));return id;}}
 function reconnect(){cleanup();if(stopped)return;report('reconnecting');clearTimeout(retry);retry=setTimeout(connect,Math.min(30000,1000*2**Math.min(attempt++,5)));}
 async function connect(){
  if(stopped)return;
  try{await validSession();if(stopped||!connected)return;const actor=session.user.id;topic='realtime:panda-private-chat-'+actor;
   const ws=new WebSocket(config.supabaseUrl.replace(/^https:/,'wss:')+'/realtime/v1/websocket?apikey='+encodeURIComponent(config.publishableKey)+'&vsn=1.0.0');socket=ws;report('connecting');
   ws.onopen=()=>{if(stopped||socket!==ws)return;join=String(++ref);ws.send(JSON.stringify({topic,event:'phx_join',payload:{config:{broadcast:{ack:false,self:false},presence:{enabled:false},postgres_changes:[{event:'INSERT',schema:'public',table:'panda_chat_messages'}],private:false},access_token:session.access_token},ref:join,join_ref:join}));joinTimer=setTimeout(reconnect,12000);};
   ws.onmessage=event=>{if(stopped||socket!==ws)return;let message;try{message=JSON.parse(event.data);}catch{return;}
    if(message.event==='phx_reply'&&message.ref===pendingHeartbeat)pendingHeartbeat=null;
    if(message.event==='phx_reply'&&message.ref===join){clearTimeout(joinTimer);if(message.payload?.status!=='ok'){reconnect();return;}attempt=0;report('live');onChange?.();clearInterval(heartbeat);heartbeat=setInterval(async()=>{if(stopped||socket!==ws)return;if(pendingHeartbeat){reconnect();return;}try{await validSession();if(stopped||socket!==ws)return;send('access_token',{access_token:session.access_token});pendingHeartbeat=send('heartbeat',{},'phoenix');}catch{reconnect();}},25000);}
    if(message.topic===topic&&message.event==='postgres_changes')onChange?.();
    if(message.event==='phx_error'||message.event==='phx_close'||(message.event==='system'&&message.payload?.status==='error'))reconnect();
   };ws.onerror=reconnect;ws.onclose=reconnect;
  }catch{reconnect();}
 }
 connect();return ()=>{stopped=true;clearTimeout(retry);cleanup();};
}

// The health log (migrations 040 and 041, 25-health.js). Read apart from the portal's data and never kept in this browser.
// Its on/off switch is in the database and arrives with the account status. Switched off while this page was open: the
// server says so (PHOFF), and the page follows.
const healthOn=()=>connected&&access?.health_log===true;
const healthCommands=new Set(['log','board','report','update','resolve','return','mistake','seen','note']);
async function healthRPC(command,args={}){
 if(!connected||!healthCommands.has(command))throw Error('Sign in before opening the health log.');
 if(!['log','board'].includes(command))notViewing();
 try{return await api('/rest/v1/rpc/panda_health_'+command,{method:'POST',body:args});}
 catch(err){if(err.code==='PHOFF'&&access){access={...access,health_log:false};window.dispatchEvent(new CustomEvent('panda:health'));}throw err;}
}
// The Today card (migration 043, 25-today.js): one read and one save. A save also changes the day's activity record on
// the server; its new copy and revision replace this browser's, so the Activity and Nutrition pages stay in step.
async function todayRPC(command,args){
 if(!session||!account||account.must_change_password||!['load','save'].includes(command))throw Error('Please sign in.');
 if(command==='save')notViewing();
 const who=account.user_id;
 if(command==='load')return api('/rest/v1/rpc/panda_today',{method:'POST',body:args});
 const answer=await api('/rest/v1/rpc/panda_today_save',{method:'POST',body:args,keepalive:true});
 if(account?.user_id===who)for(const r of answer.activity||[]){const id=key('activity',r.id);dayRows.set(id,r);if(connected){revisions.set(id,r.revision);PandaServices.merge('activity',r.data);}}
 return answer;
}
// Reminders (migration 044, 25-reminders.js): the client's own settings. Without changes: only read.
async function remindersRPC(changes){
 if(!session||!account||account.must_change_password)throw Error('Please sign in.');
 return changes?api('/rest/v1/rpc/panda_reminders_save',{method:'POST',body:{p_changes:changes}}):api('/rest/v1/rpc/panda_reminders',{method:'POST',body:{}});
}
// The numbers of a check-in (migration 048, 25-checkin.js): the 7 days up to `day`, and the 7 before. Read only.
async function checkinWeek(client,day){
 if(!connected)throw Error('Please sign in.');
 return api('/rest/v1/rpc/panda_checkin_week',{method:'POST',body:{p_client:client,p_day:day}});
}
// The coach's overview and client pages (migration 045, 25-overview.js and 25-client.js). Read only.
async function overviewRPC(command,args={}){
 if(!connected||account?.role!=='coach'||!['overview','client_scores','client_plans','client_views'].includes(command))throw Error('Coach access required.');
 return api('/rest/v1/rpc/panda_'+command,{method:'POST',body:args});
}
// Orders, refunds, credit and the history of a client's access (migrations 050 and 051, 25-access.js). The coach only.
const accessCommands=new Set(['history','waiting','order','refund','days','date','undo','move','quote','switch']);
async function accessRPC(command,args={}){
 if(!connected||account?.role!=='coach'||!accessCommands.has(command))throw Error('Coach access required.');
 if(!['history','waiting'].includes(command))notViewing();
 return api('/rest/v1/rpc/panda_access_'+command,{method:'POST',body:args});
}
window.PandaCloud={clientText,get viewing(){return viewing();},accessRPC,chatRPC,todayRPC,remindersRPC,checkinWeek,overviewRPC,openActivity,healthRPC,get healthOn(){return healthOn();},pushCall,setStay,get stay(){return stay;},get sessionId(){return sessionId();},watchChat,storage,configured,configure,publicConfig,start,signIn,signOut,signOutEverywhere,changePassword,createClient,resetPassword,deleteClient,deletePlan,get cleaning(){return cleaning;},checkSetup,completeSetup,clearSetup,get setupToken(){return setupToken;},checkReset,completeReset,clearReset,get resetToken(){return resetToken;},recoveryEmail,setRecoveryEmail,refresh:snapshot,sync,signupMapping,demo,blankProfile,generatePassword,checkAccess,accessWarning,dismissWarning,zoneQuestion,answerZone,
 expiry:{DEFAULT_TZ,defaultZone,validZone,localDay,addDays,endsAt,daysUntil,addMonths,warningLevel,warningText,endText,paidText,offsetLabel,cityName,countryName,zoneLabel,zoneName,countries,messages:accessMessages},get access(){return access?clone(access):null},get blocked(){return blocked?clone(blocked):null},
 get mode(){return mode},get ready(){return connected},get account(){return account?clone(account):null},get accounts(){return clone(accountRows)},get status(){return status},get busy(){return busy},get settings(){return {supabaseUrl:config.supabaseUrl,publishableKey:config.publishableKey,authDomain:config.authDomain,passwordResetUrl:config.passwordResetUrl||'',vapidPublicKey:config.vapidPublicKey||''}}};
})();
