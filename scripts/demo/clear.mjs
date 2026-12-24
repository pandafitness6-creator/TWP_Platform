// Removes the promo demo data from dev, and nothing else. Run: npm run demo:clear:dev (the seed runs it first).
// What counts as demo data:
//  - Auth users whose email is demo-…@accounts.panda.invalid AND whose app_metadata.twp_demo is the demo tag.
//    Deleting them removes, through the database's cascades, their panda_accounts row, every record they own
//    (profile, check-ins, measurements, activity, invoices, intake…), their events and their chat thread.
//  - Shared plan copies whose id starts with demo_ AND whose data.demo_seed is the demo tag, once no
//    non-demo client uses them.
// Anything else, including the dev project's own test clients and the coach, is never touched.
import {pathToFileURL} from 'node:url';
import {devSettings,client,main,say,stop,DEMO_TAG,DEMO_USER_PREFIX,DEMO_ID_PREFIX,AUTH_DOMAIN,PLAN_EVENT_LABEL} from './guard.mjs';

const isDemoEmail=e=>{e=String(e||'').toLowerCase();return e.startsWith(DEMO_USER_PREFIX)&&e.endsWith('@'+AUTH_DOMAIN);};
const list=ids=>ids.map(id=>encodeURIComponent(`"${id}"`)).join(',');

export async function clearDemo(api,{log=say}={}){
 const tagged=(await api.authUsers()).filter(u=>u.app_metadata?.twp_demo===DEMO_TAG);
 const odd=tagged.filter(u=>!isDemoEmail(u.email));
 if(odd.length)stop(`${odd.length} account(s) carry the demo marker without a demo email. Nothing was removed; check them by hand.`);
 if(tagged.length){
  const accounts=await api.rest(`panda_accounts?select=user_id,username,role&user_id=in.(${list(tagged.map(u=>u.id))})`);
  const notClient=accounts.filter(a=>a.role!=='client'||!a.username.startsWith(DEMO_USER_PREFIX));
  if(notClient.length)stop(`${notClient.length} demo-marked login(s) are not demo clients. Nothing was removed.`);
 }
 for(const u of tagged)await api.request('/auth/v1/admin/users/'+u.id,{method:'DELETE'});
 if(tagged.length)log(`Removed ${tagged.length} demo client account(s) and everything they own.`);

 const plans=(await api.all(`panda_records?select=kind,id,owner_id,tag:data->>demo_seed&kind=in.(programs,nutrition_plans)&id=like.${DEMO_ID_PREFIX}*`)).filter(r=>r.tag===DEMO_TAG&&r.owner_id===null);
 if(plans.length){
  const ids=plans.map(p=>p.id),users=new Set(ids);
  const clients=await api.all('panda_records?select=id,program:data->>program_id,nutrition:data->>nutrition_id,cardio:data->>cardio_id&kind=eq.clients');
  const using=clients.filter(c=>users.has(c.program)||users.has(c.nutrition)||users.has(c.cardio));
  if(using.length)stop(`${using.length} non-demo client(s) use a demo plan copy. The plans were kept; reassign those clients first.`);
  for(const kind of ['programs','nutrition_plans']){const k=plans.filter(p=>p.kind===kind).map(p=>p.id);if(k.length)await api.rest(`panda_records?kind=eq.${kind}&id=in.(${list(k)})`,{method:'DELETE'});}
  log(`Removed ${plans.length} demo plan copies.`);
 }
 // The history lines panda_save wrote when the seed saved the plan copies (they have no owner to cascade from).
 await api.rest(`panda_events?owner_id=is.null&label=eq.${encodeURIComponent(PLAN_EVENT_LABEL)}`,{method:'DELETE'});

 const left=await api.rest(`panda_records?select=kind,id&data->>demo_seed=eq.${DEMO_TAG}&limit=5`);
 if(left.length)stop(`Demo records are still present (${left.map(r=>r.kind+'/'+r.id).join(', ')}).`);
 const strays=await api.rest(`panda_accounts?select=username&username=like.${DEMO_USER_PREFIX}*`);
 if(strays.length)log(`Note: ${strays.length} account(s) named demo-… have no demo marker and were left alone: ${strays.map(a=>a.username).join(', ')}.`);
 if(!tagged.length&&!plans.length)log('No demo data was present.');
 return {accounts:tagged.length,plans:plans.length};
}

if(import.meta.url===pathToFileURL(process.argv[1]).href)main(async()=>{
 const t=devSettings();
 say(`Removing the promo demo data from dev (${t.ref}).`);
 await clearDemo(client(t));
 say('Done. Dev holds no promo demo data.');
});
