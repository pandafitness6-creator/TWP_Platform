// What a signed-in client can get from the server. The coach's private notes on a client and on a check-in review
// are kept in records of their own (client_private, checkin_private); the read rule panda_private.readable() gives
// a client none of them, and panda_save() refuses to put such notes in a record the client can read.
// sql() asks the database directly as two clients. ui() signs in to the assembled portal as the coach, who writes
// the notes, and then as each client, and searches everything that client's browser received.
// Called from verify.cjs; each check reports through pass().
const assert=require('node:assert/strict');
const {browser:{portal,until,tick}}=require('./access-expiry.cjs');
const {helpers:{as,one,save,plans,profile,coachAccount,install,filled}}=require('./client-intake.cjs');
const {backend}=require('./intake-restore.cjs');
const id=n=>'00000000-0000-4000-9700-'+String(n).padStart(12,'0');
const ids={coach:'00000000-0000-4000-9000-000000000001',ada:id(1),bo:id(2)};
const PACKAGE={ada:'coaching',bo:'essential'};
const WEEK={ada:'2026-01-04',bo:'2026-01-04'};
// One recognisable text per private place. None of them may reach a client.
const SECRET={adaNote:'ZQ-PRIVATE-NOTE-ADA doubts her commitment',boNote:'ZQ-PRIVATE-NOTE-BO paid late twice',adaReview:'ZQ-PRIVATE-REVIEW-ADA watch the knee',boReview:'ZQ-PRIVATE-REVIEW-BO sounded tired',history:'ZQ-PRIVATE-OLD-PLAN',invoice:'ZQ-PRIVATE-INVOICE',template:'ZQ-PRIVATE-TEMPLATE'};
const OPEN={ada:'ZQ-FOR-ADA well done this week',bo:'ZQ-FOR-BO good start'};
const COACH_ONLY=['client_private','checkin_private','plan_history','invoices','supplement_templates','supplement_references'];
// Every kind of record a client may receive. A new kind has to be added here on purpose.
const OWN=['clients','checkins','client_intake','measurements','activity','photos','drafts','supplements','recipe_assignments'];
const SHARED=['packages','programs','nutrition_plans','foods','recipes','recipe_images','articles','settings','exercises'];
const leaks=text=>Object.entries(SECRET).filter(([,v])=>text.includes(v)).map(([k])=>k);
const checkin=(uid,week,extra={})=>({id:'week-'+uid.slice(-2),client_id:uid,week,date:week,status:'reviewed',reviewed_at:week,weight:70,adherence:80,sleep_hours:8,training_days:3,energy:3,sleep_quality:3,hunger:3,digestion:3,stress:3,training:'',nutrition:'',wins:'',challenges:'',questions:'',coach_feedback:'',...extra});

async function people(db){
 await coachAccount(db);
 for(const k of ['ada','bo']){
  await db.query('insert into auth.users(id) values($1)',[ids[k]]);
  await db.query('select panda_register_client($1,$2,$3)',[ids[k],'client.'+k,JSON.stringify(profile(ids[k],await plans(db,PACKAGE[k]),{name:k==='ada'?'Ada Client':'Bo Client',status:'active',coach_notes:SECRET[k+'Note']}))]);
  await db.query('update panda_accounts set must_change_password=false where user_id=$1',[ids[k]]);
 }
}
// Everything a session can read, and what it gets when it asks for each coach-only kind by name.
const readAll=(db,uid)=>as(db,uid,async()=>{
 const records=(await db.query('select kind,id,owner_id,data from panda_records order by kind,id')).rows,asked={};
 for(const k of COACH_ONLY)asked[k]=(await db.query('select * from panda_records where kind=$1',[k])).rows.length;
 const other={};
 for(const t of ['panda_accounts','panda_events','panda_chat_threads','panda_chat_messages','panda_chat_reads'])other[t]=(await db.query('select * from '+t)).rows;
 other.status=(await one(db,'select panda_access_status() s')).s;
 return {records,asked,other};
});
const refused=async(db,uid,sql,args,want)=>{const before=JSON.stringify((await db.query('select kind,id,data,revision from panda_records order by kind,id')).rows);
 await assert.rejects(()=>as(db,uid,()=>db.query(sql,args)),want,sql);
 assert.equal(JSON.stringify((await db.query('select kind,id,data,revision from panda_records order by kind,id')).rows),before,'changed by: '+sql);};

async function sql({PGlite,bootstrap,migrations},pass){
 const db=await install(PGlite,bootstrap,migrations);await people(db);
 for(const k of ['ada','bo']){
  const c=checkin(ids[k],WEEK[k],{coach_feedback:OPEN[k]});
  await save(db,ids.coach,[{kind:'checkins',id:c.id,data:c,revision:0},{kind:'checkin_private',id:c.id,data:{id:c.id,client_id:ids[k],coach_private:SECRET[k+'Review']},revision:0}]);
  await db.query("insert into panda_records(kind,id,owner_id,data) values('invoices',$1,$2,$3)",['inv-'+k,ids[k],JSON.stringify({id:'inv-'+k,client_id:ids[k],notes:SECRET.invoice})]);
 }
 const plan=(await plans(db,'coaching')).prog;
 await db.query("insert into panda_records(kind,id,owner_id,data) values('plan_history',$1,null,$2) on conflict(kind,id) do update set data=excluded.data",['programs:'+plan,JSON.stringify({id:'programs:'+plan,type:'programs',plan_id:plan,versions:[{version:1,snapshot:{...(await one(db,"select data from panda_records where kind='programs' and id=$1",[plan])).data,notes:SECRET.history}}]})]);
 await db.query("update panda_records set data=jsonb_set(data,'{notes}',to_jsonb($1::text)) where kind='supplement_templates'",[SECRET.template]);

 // The coach reads all of it, so the texts are really there.
 const coach=await readAll(db,ids.coach);assert.deepEqual(leaks(JSON.stringify(coach)).sort(),Object.keys(SECRET).sort());
 for(const k of COACH_ONLY)if(k!=='supplement_references')assert(coach.asked[k]>0,'nothing stored as '+k);
 const check=(k,got)=>{
  const text=JSON.stringify(got);assert.deepEqual(leaks(text),[],k+' received private text');
  for(const c of COACH_ONLY)assert.equal(got.asked[c],0,k+' can read '+c);
  for(const r of got.records){
   assert(OWN.includes(r.kind)||SHARED.includes(r.kind),`${k} receives a record kind that is not on the list: ${r.kind}`);
   assert.equal(r.owner_id,OWN.includes(r.kind)?ids[k]:null,`${k} receives ${r.kind} ${r.id} of someone else`);
   for(const f of ['coach_notes','coach_private'])assert(!Object.hasOwn(r.data,f),`${k} receives ${f} in ${r.kind}`);
  }
  const peer=k==='ada'?'bo':'ada';for(const x of [ids[peer],'client.'+peer,OPEN[peer]])assert(!text.includes(x),`${k} receives ${x}`);
  assert.equal(got.other.panda_accounts.length,1);
 };
 for(const k of ['ada','bo'])check(k,await readAll(db,ids[k]));
 // The reply meant for the client does arrive, where the package has check-ins.
 assert(JSON.stringify((await readAll(db,ids.ada)).records).includes(OPEN.ada));
 pass('A signed-in client (Elite and Starter) reads none of the coach\'s private notes on clients or check-in reviews, plan history, invoices or supplement templates, asked for all at once or by name, and nothing of another client; the coach reads all of it and the client still gets the coach\'s reply');

 // Not by writing either.
 const row=k=>one(db,"select data,revision::int revision from panda_records where kind='clients' and id=$1",[ids[k]]),mine=await row('ada'),priv=await one(db,"select revision::int revision from panda_records where kind='client_private' and id=$1",[ids.ada]);
 const saveSql='select panda_save($1::jsonb)',change=(kind,rid,data,revision)=>[JSON.stringify([{kind,id:rid,data,revision}])];
 await refused(db,ids.ada,saveSql,change('client_private',ids.ada,{id:ids.ada,coach_notes:'x'},priv.revision),/Coach access required/);
 await refused(db,ids.ada,saveSql,change('checkin_private','week-01',{id:'week-01',client_id:ids.ada,coach_private:'x'},1),/Coach access required/);
 await refused(db,ids.ada,saveSql,change('checkin_private','new-one',{id:'new-one',client_id:ids.ada,coach_private:'x'},0),/Coach access required/);
 await refused(db,ids.ada,saveSql,change('client_private',ids.ada,null,priv.revision),/Coach access required/);
 // The coach's overview and client page (045): not even about themselves, and the tables behind it are closed.
 for(const k of ['ada','bo']){await refused(db,ids[k],'select panda_overview()',[],/Coach access required/);for(const f of ['panda_client_scores','panda_client_plans'])await refused(db,ids[k],`select ${f}($1)`,[ids[k]],/Coach access required/);
  for(const x of ['overview_settings','quiet_notices','plan_assignments'])await refused(db,ids[k],'select * from panda_private.'+x,[],/permission denied/);}
 for(const q of ["update panda_records set kind='activity' where kind='client_private'","delete from panda_records where kind='client_private'","insert into panda_records(kind,id,owner_id,data) values('client_private','x',null,'{}')"])await refused(db,ids.ada,q,[],/permission denied/);
 // And not by the coach's portal putting a private note in the wrong record.
 await refused(db,ids.coach,saveSql,change('clients',ids.ada,{...mine.data,coach_notes:SECRET.adaNote},mine.revision),/Private notes must be stored separately/);
 await refused(db,ids.coach,saveSql,change('checkins','week-01',{...checkin(ids.ada,WEEK.ada),coach_private:SECRET.adaReview},1),/Private feedback must be stored separately/);
 pass('A client cannot change, move or delete the private records, and the server refuses a private note inside a record the client can read, even from the coach');

 // The check finds a leak: with the rule's coach-only line taken out, the same search fails.
 const def=(await one(db,"select pg_get_functiondef('panda_private.readable(text,text,uuid,jsonb)'::regprocedure) d")).d,line=/if k in \('client_private','checkin_private','invoices','plan_history'[^)]*\) then return false; end if;/;
 assert(line.test(def),'the coach-only line of readable()');
 await db.exec(def.replace(line,'').replace("return k='clients';","return true;"));
 const open=await readAll(db,ids.ada);assert(leaks(JSON.stringify(open)).includes('adaNote')&&leaks(JSON.stringify(open)).includes('adaReview'));assert.throws(()=>check('ada',open),/private text/);
 await db.exec(def);check('ada',await readAll(db,ids.ada));
 await db.close();
 pass('The privacy check itself works: with the coach-only line taken out of the read rule it finds the private notes, and with the rule back it finds none');
}

// The assembled portal signed in as `uid`; `received` keeps every answer the browser got.
async function signIn(html,db,uid,login){
 const t=portal(html),saves=[],received=[],route=backend(db,saves,uid);await tick(150);
 t.w.fetch=async(url,options={})=>{const u=new URL(url),body=options.body?JSON.parse(options.body):undefined;const [status,data]=await route(u.pathname+u.search,body);const text=data===undefined?'':JSON.stringify(data);received.push(text);return {ok:status<300,status,text:async()=>text};};
 await until(()=>t.w.document.querySelector('[data-auth-form="login"]'),'login form');
 const f=t.w.document.querySelector('[data-auth-form="login"]');f.querySelector('[name="username"]').value=login;f.querySelector('[name="password"]').value='correct-password';
 f.dispatchEvent(new t.w.Event('submit',{bubbles:true,cancelable:true}));
 await until(()=>t.w.PandaServices.online&&t.w.PandaServices.get()?.clients?.length,'signed in '+login);
 return Object.assign(t,{saves,received,S:t.w.PandaServices});
}
async function ui({PGlite,bootstrap,migrations},html,pass){
 const db=await install(PGlite,bootstrap,migrations),open=[];await people(db);
 for(const k of ['ada','bo']){const c=checkin(ids[k],WEEK[k],{status:'submitted',reviewed_at:''});await save(db,ids.coach,[{kind:'checkins',id:c.id,data:c,revision:0}]);
  await db.query("update panda_records set data=jsonb_set(data,'{coach_notes}','\"\"') where kind='client_private' and id=$1",[ids[k]]);}
 await save(db,ids.ada,[{kind:'client_intake',id:ids.ada,data:filled(ids.ada),revision:0}],'Updated intake questionnaire').catch(()=>{});
 try{
  // The coach writes the notes in the portal.
  const coach=await signIn(html,db,ids.coach,'coach');open.push(coach);
  await coach.S.commit(s=>{for(const k of ['ada','bo']){s.clients.find(c=>c.id===ids[k]).coach_notes=SECRET[k+'Note'];const r=s.checkins.find(c=>c.client_id===ids[k]);Object.assign(r,{status:'reviewed',reviewed_at:WEEK[k],coach_private:SECRET[k+'Review'],coach_feedback:OPEN[k]});}},'Reviewed check-ins');
  const where=(await db.query("select kind,id from panda_records where data::text like '%ZQ-PRIVATE%' order by kind,id")).rows.map(r=>r.kind);
  assert.deepEqual(where,['checkin_private','checkin_private','client_private','client_private']);
  // Each client signs in and visits the pages where such notes could show.
  for(const k of ['ada','bo']){
   const t=await signIn(html,db,ids[k],'client.'+k);open.push(t);
   for(const r of ['profile','progress','checkins','messages','client?id='+ids[k],'coach'])if(k==='ada'||r!=='checkins'){t.w.location.hash='#/'+r;await tick(60);}
   assert(t.received.length>=3);const all=t.received.join('\n')+JSON.stringify(t.S.get())+t.S.export()+t.w.document.documentElement.outerHTML.replace(/<script[\s\S]*?<\/script>/g,'')+Object.values(t.w.localStorage).join('\n');
   assert.deepEqual(leaks(all),[],k);assert(!/"(client|checkin)_private"/.test(t.received.join('\n')),k+' received a private record');
   const me=t.S.get();assert.deepEqual(me.clients.map(c=>[c.id,c.coach_notes]),[[ids[k],'']]);for(const r of me.checkins)assert.equal(r.coach_private,'');
   assert.equal(all.includes(OPEN[k]),k==='ada');assert(!all.includes(OPEN[k==='ada'?'bo':'ada']));
   assert.deepEqual(t.errors,[]);
  }
 }finally{await tick(60);for(const t of open)t.close();await db.close();}
 pass('Signed in to the portal as a client, nothing the browser receives, keeps, shows or exports contains the private notes the coach wrote in their portal: they are stored only as client_private and checkin_private, and the client\'s copy of both fields is empty');
}
module.exports={sql,ui,helpers:{people,readAll,refused,signIn,ids}};
