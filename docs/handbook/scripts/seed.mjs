// Puts the handbook's demo people on dev: eight invented clients with plans, days, check-ins, messages, invoices and
// orders around the real date of today, so that the portal's own functions (colours, scores, reminders) work on them.
// Run: node docs/handbook/scripts/run.mjs seed.mjs     Remove: node docs/handbook/scripts/run.mjs clear.mjs
// It builds on the promo dataset (scripts/demo/data.mjs) but uses its own accounts, ids and marks, so the promo data stays.
import {randomBytes,randomUUID} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {devSettings,client,main,stop,linkSession,rpcAs,packagesMatch,addDays,weekday,AUTH_DOMAIN} from '../../../scripts/demo/guard.mjs';
import {PEOPLE,build} from '../../../scripts/demo/data.mjs';
import {sql,website,clear,day,TAG,BOOK} from './lib.mjs';

const say=m=>console.log('[handbook] '+m),today=day();
// Yesterday is everyone's check-in day, so this week's check-ins are in; on a Monday it is today.
const checkinDay=weekday(weekday(today)==='Monday'?today:addDays(today,-1));
// username, days of access left, how well the last days went (newest first; null: nothing logged)
const WHO={
 layla:{username:'layla.m',left:52,q:[.95,.9,1,.85,.95,.9,1]},
 chloe:{username:'chloe.b',left:48,q:[.7,.55,.8,.6,.7,.65,.6]},
 nikau:{username:'nikau.p',left:44,q:[null,null,null,null,.8,.9,.7],due:true},
 omar:{username:'omar.h',left:5,q:[.9,.95,.85,.9,.8,.95,.9]},
 mia:{username:'mia.t',left:71,q:[1,.95,.9,1,.9,.95,1]},
 liam:{username:'liam.o',left:9,q:[.35,.2,.5,.3,.4,.2,.45]},
 sophie:{username:'sophie.c',left:65,q:[1,.9,.95,.85,1,.9,.95]},
 hamad:{username:'hamad.k',left:58,q:[.8,.7,.8,.8,.7,.8,.8],paused:true}
};
const ENGLISH=[['Not the cleanest week: New Year in Muscat with the family. Back on track on Saturday.','Not the cleanest week: a family wedding in Muscat. Back on track on Saturday.'],['Back on the meal prep after the holidays. ','Back on the meal prep. '],['Two sessions, New Year in Muscat with family.','Two sessions, a family wedding in Muscat.'],['Getting back into routine after the New Year break.','Getting back into routine after the trip.'],['Walked every morning, even on holiday.','Walked every morning, even on the trip.'],['A 10 km PB in Christmas week is brilliant.','A 10 km PB is brilliant.'],['Busy Christmas week with family visiting.','Busy week with family visiting.'],['Back on site after the break, long days.','Back on site, long days.'],['School holidays helped.','A quiet week at school helped.']];

function data(coachId,uids,shared){
 for(const p of PEOPLE){
  const w=WHO[p.key];p.username=w.username;p.email=p.email.replace('.invalid','.com');p.access=addDays(today,w.left);
  if(p.package==='coaching')p.checkin=w.due?weekday(today):checkinDay;
  if(p.key==='hamad'){p.package='nutrition_only';delete p.arabic;delete p.program.name_ar;delete p.program.notes_ar;delete p.nutrition.name_ar;}
 }
 const out=build({today,coachId,uids,shared}),me=Object.fromEntries(PEOPLE.map(p=>[uids[p.key],p.key]));
 let text=JSON.stringify(out).replaceAll('"demo_seed":"twp-promo-v1"',`"hb_seed":"${TAG}"`).replaceAll('"demo_','"hb_');
 for(const [a,b] of ENGLISH)text=text.replaceAll(JSON.stringify(a).slice(1,-1),JSON.stringify(b).slice(1,-1));
 const d=JSON.parse(text);
 // A plan made for one person has no name in its title: it belongs to the client (migration 057). Liam's is still like an
 // older plan: his name in the title and not marked, so the portal offers "Mark as client plan".
 for(const p of d.plans){const k=p.id.split('_').at(-1);if(k!=='liam'){p.data.name=p.data.name.replace(/^[^·]+ · /,'');p.owner=uids[k];}}
 const arabic=/[\u0600-\u06ff]/;
 d.messages=d.messages.filter(m=>!arabic.test(m.body));
 const recipe=d.records.filter(r=>r.kind==='client_private'||r.owner_id);
 d.records=recipe.filter(r=>{
  const k=me[r.owner_id],x=r.data;
  // Today is logged live, in front of the camera; quiet days have no steps or water either.
  if(r.kind==='activity'){
   const back=Math.round((Date.parse(today)-Date.parse(x.date))/864e5);if(!back)return false;
   const q=WHO[k].q[(back-1)%7];if(q===null&&back<=7)return false;const p=PEOPLE.find(y=>y.key===k),f=q??.8;
   x.steps=Math.round(p.targets.steps_target*Math.min(1.12,f+.08)/10)*10;x.water=Math.round(Math.min(3,2.6*f+.2)*4)/4;
  }
  return true;
 });
 for(const r of d.clients){const k=me[r.id];if(WHO[k].paused)r.data.status='paused';}
 // The short check-in form (migration 048): a feeling, a note, and the weight from that day's measurement.
 for(const r of d.records)if(r.kind==='checkins'){
  const c=r.data,m=d.records.find(x=>x.kind==='measurements'&&x.owner_id===r.owner_id&&x.data.date===c.date);
  r.data={id:c.id,client_id:c.client_id,week:c.week,date:c.date,status:c.status,form:2,feeling:c.status==='submitted'?4:Math.min(5,Math.max(3,Math.round((c.energy+c.sleep_quality)/2))),note:[c.training,c.nutrition,c.wins,c.questions].filter(Boolean).join(' '),photos:[],coach_feedback:c.coach_feedback,reviewed_at:c.reviewed_at,...(m?{measurement_id:m.data.id}:{})};
 }
 return d;
}

main(async()=>{
 const t=devSettings(),api=client(t);
 say(`Seeding the handbook people on dev (${t.ref}), today = ${today}.`);
 if(!packagesMatch(await api.all('panda_records?select=id,data&kind=eq.packages')))stop('The dev packages differ from production.');
 const coach=(await api.rest('panda_accounts?select=user_id,username&role=eq.coach&active=eq.true')).find(c=>c.username==='panda-coach');if(!coach)stop('No dev coach.');
 await clear(t,api,say);
 const names=Object.values(WHO).map(w=>w.username),taken=await api.rest(`panda_accounts?select=username&username=in.(${names.join(',')})`);if(taken.length)stop('These usernames are taken by others: '+taken.map(x=>x.username));
 const byId=rows=>new Map(rows.map(r=>[r.id,r.data])),kind=async k=>byId(await api.all('panda_records?select=id,data&kind=eq.'+k));
 const shared={programs:await kind('programs'),nutrition_plans:await kind('nutrition_plans'),recipes:await kind('recipes'),templates:await kind('supplement_templates'),articleIds:new Set((await kind('articles')).keys()),catalogueIds:new Set((await api.rest('panda_records?select=data&kind=eq.settings&id=eq.catalogue_ids'))[0]?.data||[])};
 const uids={};
 await Promise.all(PEOPLE.map(async p=>{const u=await api.request('/auth/v1/admin/users',{method:'POST',body:{email:`${WHO[p.key].username}@${AUTH_DOMAIN}`,password:randomBytes(24).toString('base64url')+'aA1!',email_confirm:true,app_metadata:{twp_handbook:TAG}}});uids[p.key]=u.id;}));
 await api.insert('panda_accounts',PEOPLE.map(p=>({user_id:uids[p.key],username:WHO[p.key].username,role:'client',active:!WHO[p.key].paused,must_change_password:false,timezone:p.tz,country_code:p.country})));
 const d=data(coach.user_id,uids,shared),session=await linkSession(t,api,'panda-coach');
 await rpcAs(t,session,'panda_save',{changes:d.plans.map(p=>({kind:p.kind,id:p.id,data:p.data,revision:0})),label:'Handbook demo: saved plan copies'});
 await api.insert('panda_records',d.records.filter(r=>r.kind==='client_private'));
 await api.insert('panda_records',d.clients);
 const own=d.plans.filter(p=>p.owner),rev=new Map((await api.rest(`panda_records?select=id,kind,revision,data&id=in.(${own.map(p=>p.id).join(',')})`)).map(r=>[r.kind+r.id,r]));
 await rpcAs(t,session,'panda_save',{changes:own.map(p=>{const r=rev.get(p.kind+p.id);return {kind:p.kind,id:p.id,data:{...r.data,client_id:p.owner},revision:r.revision};}),label:'Handbook demo: whose plan'});
 const order=['supplements','client_intake','measurements','checkins','checkin_private','activity','recipe_assignments','invoices'];
 await api.insert('panda_records',d.records.filter(r=>r.kind!=='client_private').sort((a,b)=>order.indexOf(a.kind)-order.indexOf(b.kind)),200);
 await api.insert('panda_chat_threads',d.threads);
 const sent=d.messages.map(m=>({thread_id:m.thread,sender_id:m.sender_id,request_id:randomUUID(),body:m.body,created_at:m.created_at<new Date().toISOString()?m.created_at:new Date(Date.now()-6e5).toISOString()}));
 const saved=await api.rest('panda_chat_messages?select=id,request_id',{method:'POST',body:sent,headers:{Prefer:'return=representation'}}),idOf=new Map(saved.map(r=>[r.request_id,r.id])),reads=[];
 for(const th of d.threads){
  const msgs=d.messages.map((m,i)=>({...m,id:idOf.get(sent[i].request_id)})).filter(m=>m.thread===th.id);if(!msgs.length)continue;
  const last=msgs.at(-1),unread=[uids.layla,uids.chloe].includes(th.client_id)&&last.who==='client';
  reads.push({thread_id:th.id,user_id:th.client_id,through_id:last.id},{thread_id:th.id,user_id:th.coach_id,through_id:unread?msgs.at(-2).id:last.id});
 }
 await api.insert('panda_chat_reads',reads);await api.insert('panda_events',d.events);
 say(`Wrote ${d.clients.length} clients, ${d.plans.length} plans, ${d.records.length} records and ${sent.length} messages.`);

 // The days of the last four weeks, scored by the database's own function.
 const rows=Object.entries(WHO).flatMap(([k,w])=>Array.from({length:27},(_,i)=>{const q=i<7?w.q[i]:w.q[i%7]??.8;return q===null?null:`('${uids[k]}'::uuid,${i+1},${q})`;}).filter(Boolean)).join(',');
 const n=sql(t,`with v(id,back,q) as (values ${rows}),d as (select v.*,(select a.timezone from public.panda_accounts a where a.user_id=v.id) tz from v),p as (select d.id,d.q,d.back,(now() at time zone d.tz)::date-d.back as on_day from d),x as (select p.*,panda_private.day_plan(p.id,p.on_day) plan from p),
 y as (select x.*,coalesce((select jsonb_object_agg(s.v->>'k',true) from jsonb_array_elements(x.plan->'supplements') with ordinality s(v,o) where s.o<=ceil(jsonb_array_length(x.plan->'supplements')*x.q)),'{}') sup,
  coalesce((select jsonb_object_agg(m.v,case when m.o<=round(jsonb_array_length(x.plan->'meals')*x.q) then case when (m.o+x.back)%5=0 then 'swapped' else 'followed' end else 'missed' end) from jsonb_array_elements_text(x.plan->'meals') with ordinality m(v,o)),'{}') meals,
  (x.plan ? 'workout' and x.q>=.6) done,
  (select r.data from public.panda_records r where r.kind='activity' and r.owner_id=x.id and r.data->>'date'=x.on_day::text limit 1) a from x),
 i as (insert into public.panda_days(client_id,day,supplements,meals,workout,plan,score) select y.id,y.on_day,y.sup,y.meals,y.done,y.plan,panda_private.day_score(y.plan,false,y.sup,y.meals,y.done,(y.a->>'steps')::numeric,(y.a->>'water')::numeric) from y on conflict (client_id,day) do update set supplements=excluded.supplements,meals=excluded.meals,workout=excluded.workout,plan=excluded.plan,score=excluded.score returning 1),
 a as (update public.panda_accounts c set created_at=now()-interval '80 days' where c.user_id in (select id from v) returning 1),
 g as (update panda_private.plan_assignments z set from_at=now()-interval '63 days' where z.client_id in (select id from v) returning 1)
 select (select count(*) from i) days,(select count(*) from a) accounts,(select count(*) from g) plans`)[0];
 say(`Days: ${n.days}, accounts dated back: ${n.accounts}, plan history lines: ${n.plans}.`);
 // The first day that counts for the colours, moved back here and put back by clear.mjs.
 const keep=path.join(BOOK,'.dev-state.json');
 if(!fs.existsSync(keep))fs.writeFileSync(keep,JSON.stringify({counts_from:sql(t,'select counts_from::text d from panda_private.overview_settings')[0].d}));
 sql(t,"update panda_private.overview_settings set counts_from=current_date-60 where id=1 returning counts_from::text");

 await Promise.all(PEOPLE.map(p=>rpcAs(t,session,'panda_set_recovery_email',{p_user:uids[p.key],p_email:p.email})));
 // A problem reported by Layla, with the consent that the health log asks for.
 const as=await linkSession(t,api,WHO.layla.username),log=await rpcAs(t,as,'panda_health_log',{p_client:uids.layla});
 await rpcAs(t,as,'panda_health_report',{p_id:randomUUID(),p_client:uids.layla,p_entry:{type:'pain',area:'lower_back',side:'none',started_on:addDays(today,-2),effect:'harder',note:'Tight after a long flight. Deadlifts feel uncomfortable, everything else is fine.'},p_consent:{version:log.consent_ask?.version,wording:log.consent_ask?.en,language:'en'}});
 say('Done.');
});
