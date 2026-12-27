// Gives the coach a temporary password when they have lost theirs. Run it through the guard, never directly:
//   npm run coach:reset:dev   or   npm run coach:reset:prod
// It needs the project's secret key in PANDA_SERVER_SECRET_KEY (like bootstrap-coach.mjs); remove the key from
// the env file afterwards. The temporary password is printed once, here only. The coach must choose their own at
// the next sign-in, and every device they are signed in on is signed out. Clients and data are not touched.
import {randomInt} from 'node:crypto';
const base=(process.env.PANDA_PUBLIC_SUPABASE_URL||'').replace(/\/$/,'');
const secret=(process.env.PANDA_SERVER_SECRET_KEY||process.env.PANDA_SERVER_SERVICE_ROLE_KEY||'').trim();
if(!base||!secret)throw Error('Missing project URL or secret key. Set PANDA_PUBLIC_SUPABASE_URL and PANDA_SERVER_SECRET_KEY.');
if(secret.startsWith('sb_publishable_'))throw Error('PANDA_SERVER_SECRET_KEY holds the publishable key. Use the project\'s secret key (sb_secret_…).');
const auth=/^eyJ[\w-]*\.[\w-]+\.[\w-]*$/.test(secret)?{apikey:secret,Authorization:'Bearer '+secret}:{apikey:secret};
async function request(path,method='GET',body){
 const r=await fetch(base+path,{method,headers:{...auth,'Content-Type':'application/json',...(method==='PATCH'?{Prefer:'return=representation'}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const text=await r.text();let data=null;try{data=text?JSON.parse(text):null;}catch{}
 if(!r.ok)throw Error(data?.message||data?.msg||'The request failed (HTTP '+r.status+').');return data;
}
const coaches=await request('/rest/v1/panda_accounts?role=eq.coach&select=user_id,username,active');
if(coaches.length!==1)throw Error(coaches.length?'More than one coach account exists. Nothing was changed.':'There is no coach account yet. Use bootstrap:coach. Nothing was changed.');
const [coach]=coaches;
if(!coach.active)throw Error('The coach account is not active. Nothing was changed.');
const chars='ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
const password=Array.from({length:4},()=>Array.from({length:5},()=>chars[randomInt(chars.length)]).join('')).join('-');
// The account is locked to "must choose a new password" first: if the next step fails, the old password still
// signs in, but only to choose a new one. Supabase Auth ends every session when the password is set.
const locked=await request('/rest/v1/panda_accounts?user_id=eq.'+coach.user_id+'&role=eq.coach','PATCH',{must_change_password:true,session_cutoff:new Date().toISOString()});
if(locked?.length!==1)throw Error('The coach account could not be updated. The password was not changed.');
try{await request('/auth/v1/admin/users/'+coach.user_id,'PUT',{password});}
catch(err){throw Error('The password was NOT changed ('+err.message+'). The coach\'s current password still works, but asks for a new one at sign-in. Run the command again.');}
console.log('\n  Coach username:      '+coach.username+'\n  Temporary password:  '+password+'\n\nShown once. Give it to the coach directly, not by email or chat. They choose their own password at the next sign-in, and all their devices are signed out. Now remove PANDA_SERVER_SECRET_KEY from the env file and clear this terminal.');
