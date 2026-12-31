// Seeds the promo demo data on dev: eight fictional clients for the existing coach, with plans, check-ins,
// measurements, activity, recipes, supplements, invoices, intakes, chat and history around DEMO_TODAY
// (default 2027-01-14). Run: npm run demo:seed:dev. It first removes any earlier demo data (clear.mjs),
// so it can be run again at any time. Remove everything with npm run demo:clear:dev.
// Records are written with the service role straight into the tables, not through panda_save: panda_save
// refuses dated records later than the server's real date, and the demo dates run ahead of it. The
// database's own triggers still check every record.
import {randomBytes,randomUUID} from 'node:crypto';
import {devSettings,client,main,say,stop,demoToday,packagesMatch,linkSession,rpcAs,DEMO_TAG,AUTH_DOMAIN,PLAN_EVENT_LABEL} from './guard.mjs';
import {clearDemo} from './clear.mjs';
import {PEOPLE,build} from './data.mjs';

main(async()=>{
 const t=devSettings(),api=client(t),today=demoToday();
 say(`Seeding the promo demo data on dev (${t.ref}), with "today" = ${today}.`);

 // Preflight: dev packages match production, and the dev coach exists.
 const packages=await api.all('panda_records?select=id,data&kind=eq.packages');
 if(!packagesMatch(packages))stop('The dev packages differ from production. Run npm run packages:match-prod:dev first.');
 const coaches=await api.rest('panda_accounts?select=user_id,username,active&role=eq.coach');
 const coach=coaches.find(c=>c.username==='panda-coach'&&c.active);
 if(!coach)stop('The dev coach account panda-coach was not found.');
 if(coaches.length>1)say(`Note: dev has ${coaches.length} coach accounts; chat shows coach usernames when there is more than one.`);
 const taken=await api.rest(`panda_accounts?select=username&username=in.(${PEOPLE.map(p=>p.username).join(',')})`);

 await clearDemo(api);
 const still=await api.rest(`panda_accounts?select=username&username=in.(${PEOPLE.map(p=>p.username).join(',')})`);
 if(still.length)stop(`These usernames belong to accounts that are not demo data: ${still.map(a=>a.username).join(', ')}.`);
 if(taken.length)say(`Replaced the earlier demo accounts (${taken.length}).`);

 // Shared content the demo builds on.
 const byId=rows=>new Map(rows.map(r=>[r.id,r.data]));
 const shared={
  programs:byId(await api.all('panda_records?select=id,data&kind=eq.programs')),
  nutrition_plans:byId(await api.all('panda_records?select=id,data&kind=eq.nutrition_plans')),
  recipes:byId(await api.all('panda_records?select=id,data&kind=eq.recipes')),
  templates:byId(await api.all('panda_records?select=id,data&kind=eq.supplement_templates')),
  articleIds:new Set((await api.all('panda_records?select=id&kind=eq.articles')).map(r=>r.id)),
  catalogueIds:new Set((await api.rest('panda_records?select=data&kind=eq.settings&id=eq.catalogue_ids'))[0]?.data||[])
 };
 for(const p of PEOPLE)for(const [spec,map] of [[p.program,shared.programs],[p.nutrition,shared.nutrition_plans]]){const id=spec.shared||spec.from;if(!map.get(id))stop(`Plan ${id} is missing on dev.`);if(spec.shared&&map.get(id).status!=='published')stop(`Plan ${id} is not published on dev.`);}

 // Logins: random passwords nobody keeps. The capture signs in with one-time links instead.
 const uids={};
 for(const p of PEOPLE){
  const u=await api.request('/auth/v1/admin/users',{method:'POST',body:{email:`${p.username}@${AUTH_DOMAIN}`,password:randomBytes(24).toString('base64url')+'aA1!',email_confirm:true,app_metadata:{twp_demo:DEMO_TAG}}});
  uids[p.key]=u.id||u.user?.id;if(!uids[p.key])stop('A demo login could not be created.');
 }
 await api.insert('panda_accounts',PEOPLE.map(p=>({user_id:uids[p.key],username:p.username,role:'client',active:true,must_change_password:false,timezone:p.tz,country_code:p.country})));
 say(`Created ${PEOPLE.length} demo client logins.`);

 const data=build({today,coachId:coach.user_id,uids,shared});
 // Plan copies go through panda_save as the coach: the plan checks run as the signed-in coach, as in the portal.
 const coachSession=await linkSession(t,api,'panda-coach');
 await rpcAs(t,coachSession,'panda_save',{changes:data.plans.map(p=>({kind:p.kind,id:p.id,data:p.data,revision:0})),label:PLAN_EVENT_LABEL});
 // The private notes first: with the client's record, the database adds the coach's part of a supplement plan to them (migration 054).
 await api.insert('panda_records',data.records.filter(r=>r.kind==='client_private'));
 await api.insert('panda_records',data.clients);
 const order=['client_private','supplements','client_intake','measurements','checkins','checkin_private','activity','recipe_assignments','invoices'];
 const records=data.records.sort((a,b)=>order.indexOf(a.kind)-order.indexOf(b.kind));
 if(records.some(r=>!order.includes(r.kind)))stop('Unexpected record kind in the demo data.');
 await api.insert('panda_records',records.filter(r=>r.kind!=='client_private'),200);
 const counts=Object.fromEntries(order.map(k=>[k,records.filter(r=>r.kind===k).length]));
 say(`Wrote ${data.plans.length} plan copies, ${data.clients.length} client profiles and ${records.length} records: ${Object.entries(counts).map(([k,n])=>k+' '+n).join(', ')}.`);

 // Chat: threads, messages in order, and how far each side has read.
 await api.insert('panda_chat_threads',data.threads);
 const sent=data.messages.map(m=>({thread_id:m.thread,sender_id:m.sender_id,request_id:randomUUID(),body:m.body,created_at:m.created_at}));
 const saved=await api.rest('panda_chat_messages?select=id,request_id',{method:'POST',body:sent,headers:{Prefer:'return=representation'}});
 const idOf=new Map(saved.map(r=>[r.request_id,r.id]));
 const unreadForCoach=new Set(['layla','chloe']),reads=[];
 for(const th of data.threads){
  const p=PEOPLE.find(x=>uids[x.key]===th.client_id),msgs=data.messages.map((m,i)=>({...m,id:idOf.get(sent[i].request_id)})).filter(m=>m.thread===th.id);
  if(!msgs.length)continue;
  const last=msgs.at(-1),coachThrough=unreadForCoach.has(p.key)&&last.who==='client'?msgs.at(-2).id:last.id;
  reads.push({thread_id:th.id,user_id:th.client_id,through_id:last.id,updated_at:last.created_at});
  reads.push({thread_id:th.id,user_id:th.coach_id,through_id:coachThrough,updated_at:last.created_at});
 }
 await api.insert('panda_chat_reads',reads);
 say(`Wrote ${data.threads.length} chat threads with ${sent.length} messages.`);

 data.events.sort((a,b)=>a.at.localeCompare(b.at));
 await api.insert('panda_events',data.events);
 say(`Wrote ${data.events.length} history events.`);

 // Read back: what each demo client owns.
 const owned=await api.all(`panda_records?select=kind,owner_id&owner_id=in.(${Object.values(uids).join(',')})`);
 const per=PEOPLE.map(p=>`${p.username} ${owned.filter(r=>r.owner_id===uids[p.key]).length}`).join(', ');
 say(`Records per demo client: ${per}.`);
 say('Done. Remove it all with npm run demo:clear:dev.');
});
