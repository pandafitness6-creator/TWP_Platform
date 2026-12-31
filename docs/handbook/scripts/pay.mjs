// Refunds in Stripe's test mode, as the coach makes them in the Stripe Dashboard, and the emails about access.
import path from 'node:path';
import fs from 'node:fs';
import {parseEnv} from 'node:util';
import {createRequire} from 'node:module';
import {DIR,artisan} from './site.mjs';
import {sql,BUYERS,TAG,WEBSITE} from './lib.mjs';
const need=createRequire(import.meta.url);
function db(q,...a){const {DatabaseSync}=need('node:sqlite'),d=new DatabaseSync(path.join(DIR,'site.sqlite'),{readOnly:true});try{return d.prepare(q).all(...a);}finally{d.close();}}
export const order=ref=>db('select id,reference,total,currency,status,gateway_transaction_id tx from orders where reference=?',ref)[0];
// amount in whole units of the currency; none: everything that is left.
export async function refund(ref,amount){
 const o=order(ref),key=parseEnv(fs.readFileSync(path.join(WEBSITE,'.env'),'utf8')).STRIPE_SECRET||'';if(!/^sk_test_/.test(key))throw Error('Not in test mode.');
 const r=await fetch('https://api.stripe.com/v1/refunds',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({payment_intent:o.tx,...(amount?{amount:String(amount*100)}:{})})}),d=await r.json();
 if(!r.ok)throw Error('Stripe did not refund: '+d.error?.message);return d.status;
}
// Asks the portal who is due for an email. The portal gives each notice out once, so the ones of dev's own test
// accounts are given back afterwards; their emails only reached the mail catcher.
export function notices(stage){
 artisan(['portal:notices']);
 return sql(stage.t,`with x as (delete from panda_private.access_notices n where not exists (select 1 from auth.users u where u.id=n.client_id and u.raw_app_meta_data->>'twp_handbook'='${TAG}') and not exists (select 1 from public.panda_signups s where s.user_id=n.client_id and s.email_norm in (${BUYERS.map(b=>`'${b}'`).join(',')})) returning 1) select count(*) n from x`)[0].n;
}
// Emails go out between 9:00 and 21:00 in the client's own time: moves the clock of one client to a zone where it is noon.
export async function atNoon(stage,user,task){
 const h=new Date().getUTCHours(),off=((12-h+36)%24)-12,zone=`Etc/GMT${off===0?'':off>0?'-'+off:'+'+(-off)}`;
 const row=sql(stage.t,`select user_id,timezone tz from public.panda_accounts where username='${user}'`)[0];
 const set=z=>sql(stage.t,`update public.panda_accounts set timezone=${z?`'${z}'`:'null'} where user_id='${row.user_id}' returning 1`);
 set(zone);try{return await task();}finally{set(row.tz);}
}
