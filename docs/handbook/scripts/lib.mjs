// Shared by the handbook scripts: the people in the pictures, SQL on dev, and signed website requests.
// Everything here runs on dev only: run.mjs and devSettings() stop for anything else.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {parseEnv} from 'node:util';
import {stop} from '../../../scripts/demo/guard.mjs';
import {PEOPLE} from '../../../scripts/demo/data.mjs';

export const HERE=path.dirname(fileURLToPath(import.meta.url)),BOOK=path.resolve(HERE,'..'),ROOT=path.resolve(HERE,'../../..');
export const SHOTS=path.join(BOOK,'shots');
export const WEBSITE=process.env.HANDBOOK_WEBSITE||path.join(ROOT,'..','coach-website');
export const TAG='twp-handbook-v1';
// Buyers that the capture itself makes, on the website or with "Add client". All invented, all on example.com.
export const BUYERS=['yusuf.rahman@example.com','noor.saleh@example.com','sara.nasser@example.com','daniel.reed@example.com'];
// What the capture makes in the coach's libraries, by its exact name; clear.mjs removes these records.
export const MADE={plan:'Hotel week · Two days',nutrition:'Travel week menu',template:'Travel basics',reference:'Electrolyte tablets',exercise:'Towel row',recipe:'Overnight coffee oats',food:'Dates · Khalas',article:'Training while you travel',package:'Travel month',invoice:'TWP-2027-101'};
// The coach's calendar day (Dubai).
export const day=(n=0)=>new Date(Date.now()+4*36e5+n*864e5).toISOString().slice(0,10);

export function sql(t,query){
 const cli=path.join(ROOT,'node_modules/supabase/dist/supabase.js');
 const r=spawnSync(process.execPath,[cli,'db','query','--linked','--project-ref',t.ref,query],{cwd:ROOT,encoding:'utf8',timeout:120000});
 const out=String(r.stdout||''),at=out.indexOf('{');
 if(r.status!==0||at<0)stop('SQL on dev failed: '+(String(r.stderr||'')+'\n'+out+'\n'+(r.error||'')).split('\n').filter(l=>l.trim()&&!/new version|recommend|Initialising login/i.test(l)).slice(-6).join(' ').slice(0,500));
 return JSON.parse(out.slice(at)).rows||[];
}

// A request as the website's server sends it (HMAC). The key comes from the website's own .env and is never printed.
export async function website(t,body){
 const env=parseEnv(fs.readFileSync(path.join(WEBSITE,'.env'),'utf8')),url=String(env.PANDA_SIGNUP_URL||'');
 if(new URL(url).host!==t.ref+'.supabase.co')stop('The website is not connected to the dev portal.');
 const text=JSON.stringify(body),ts=Math.floor(Date.now()/1000),nonce=crypto.randomUUID(),hash=crypto.createHash('sha256').update(text).digest('hex');
 const sig=crypto.createHmac('sha256',Buffer.from(env.PANDA_SIGNUP_KEY,'base64')).update(`v1\n${ts}\n${nonce}\nPOST\n/panda-signup\n${hash}`).digest('hex');
 const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json','X-Panda-Key-Id':env.PANDA_SIGNUP_KEY_ID,'X-Panda-Timestamp':String(ts),'X-Panda-Nonce':nonce,'X-Panda-Signature':'v1='+sig},body:text});
 return {status:r.status,data:await r.json().catch(()=>null)};
}

// The shared records that dev had before the first run.
function baseline(t){const file=path.join(BOOK,'.work/baseline.json');if(!fs.existsSync(file)){fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,JSON.stringify(sql(t,"select string_agg(kind||'/'||id,'\n') k from public.panda_records where owner_id is null and id not like 'hb\\_%'")[0].k.split('\n')));}return new Set(JSON.parse(fs.readFileSync(file,'utf8')));}
// Removes every account, plan and order of the handbook from dev. Nothing else is touched.
export async function clear(t,api,say){
 const users=await api.authUsers(),mine=new Set(users.filter(u=>u.app_metadata?.twp_handbook===TAG).map(u=>u.id));
 const list=[...BUYERS,...PEOPLE.map(p=>p.email.replace('.invalid','.com'))].map(m=>`'${m}'`).join(',');
 for(const r of await api.all('panda_records?select=owner_id,data&kind=eq.clients'))if(BUYERS.includes(String(r.data.email||'').toLowerCase()))mine.add(r.owner_id);
 for(const r of await api.rest('panda_signups?select=user_id,email_norm'))if(BUYERS.includes(r.email_norm)&&r.user_id)mine.add(r.user_id);
 const ids=[...mine];
 await Promise.all(ids.map(id=>api.request('/auth/v1/admin/users/'+id,{method:'DELETE'}).catch(e=>say('Could not delete one account: '+e.message))));
 if(ids.length)sql(t,`with x as (delete from public.panda_records where owner_id in (${ids.map(i=>`'${i}'`).join(',')}) returning 1) select count(*) n from x`);
 await api.rest(`panda_records?data->>hb_seed=eq.${TAG}`,{method:'DELETE'});
 await api.rest(`panda_records?id=like.hb_*`,{method:'DELETE'});
 // The libraries: what the capture made by name, and the foods that the portal copies out of a recipe into a plan.
 // Anything else that is new since the first run is only reported: it may be somebody's work.
 const base=baseline(t),names=new Set(Object.values(MADE)),rows=(await api.all('panda_records?select=id,kind,data&owner_id=is.null')).filter(r=>!base.has(r.kind+'/'+r.id)&&r.kind!=='settings'),drop=rows.filter(r=>[r.data?.name,r.data?.title,r.data?.number].some(x=>names.has(String(x||'').replace(/ (copy|· copy)$/i,'')))||r.id.startsWith('recipe_food_')),gone=new Set(drop.map(r=>r.id));
 for(const r of rows)if(r.kind==='plan_history'&&[...gone].some(id=>r.id.endsWith(':'+id)))drop.push(r);
 for(const r of drop)await api.rest(`panda_records?kind=eq.${r.kind}&id=eq.${encodeURIComponent(r.id)}`,{method:'DELETE'});
 // Deleting a plan writes one more line of its history, and a recipe leaves the record of its picture.
 for(const r of drop)if(['programs','nutrition_plans'].includes(r.kind))drop.push(...await api.rest(`panda_records?kind=eq.plan_history&id=eq.${encodeURIComponent(r.kind+':'+r.id)}`,{method:'DELETE',headers:{Prefer:'return=representation'}})||[]);
 const pics=new Set(drop.filter(r=>r.kind==='recipes').flatMap(r=>JSON.stringify(r.data).match(/upload_[0-9a-f-]{36}/g)||[]));
 for(const p of pics)drop.push(...await api.rest(`panda_records?kind=eq.recipe_images&id=eq.${encodeURIComponent('recipe-image:'+p)}`,{method:'DELETE',headers:{Prefer:'return=representation'}})||[]);
 // Their picture files: those named in the deleted records, and the photos of the deleted accounts.
 const files=new Set(drop.flatMap(r=>JSON.stringify(r.data||{}).match(/(recipes|exercises|articles)\/[0-9a-f-]{36}\.jpg/g)||[])),q=l=>[...l].map(x=>`'${x}'`).join(',')||"''";
 const old=sql(t,`select bucket_id b,name n from storage.objects where (bucket_id='coach-media' and replace(name,'.thumb.jpg','.jpg') in (${q(files)})) or (bucket_id='progress-photos' and split_part(name,'/',1) in (${q(ids)}))`);
 for(const b of ['coach-media','progress-photos']){const prefixes=old.filter(o=>o.b===b).map(o=>o.n);if(prefixes.length)await api.request('/storage/v1/object/'+b,{method:'DELETE',body:{prefixes}});}
 for(const r of rows)if(!drop.some(d=>d.kind===r.kind&&d.id===r.id))say(`New in the library and left alone: ${r.kind} ${r.id} ${r.data?.name||''}`);
 // Own exercises and hidden ones are kept in one settings record.
 const edits=(await api.rest('panda_records?select=data&kind=eq.settings&id=eq.exercise_edits'))[0]?.data||{},mineOnly=Object.entries(edits).filter(([,x])=>names.has(x.name)||Object.keys(x).every(k=>['exercise_id','hidden'].includes(k))).map(([k])=>k);
 if(mineOnly.length)sql(t,`update public.panda_records set data=data${mineOnly.map(k=>`-'${k.replace(/[^\w-]/g,'')}'`).join('')} where kind='settings' and id='exercise_edits' returning id`);
 // Order numbers stay after a client is deleted; the ones of the handbook's own people go too.
 const refs=`select order_ref from public.panda_signups where email_norm in (${list}) union select order_ref from panda_private.access_orders where email_norm in (${list})`;
 const n=sql(t,`with refs as (${refs}),f as (delete from panda_private.order_refunds where order_ref in (select order_ref from refs) returning 1),o as (delete from panda_private.access_orders where order_ref in (select order_ref from refs) returning 1),s as (delete from public.panda_signups where order_ref in (select order_ref from refs) returning 1) select (select count(*) from f) refunds,(select count(*) from o) orders,(select count(*) from s) signups`)[0];
 return {accounts:ids.length,...n};
}
