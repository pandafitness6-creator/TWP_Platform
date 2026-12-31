// Health log (migrations 040 and 041, 25-health.js): the on/off switch, the consent wordings, the three tables and who may read them, every change through its
// function, what counts as worse, the coach's side, the notification, and the pages. Called from verify.cjs.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {pathToFileURL}=require('node:url');
const {helpers:{as,one,install,coachAccount,profile,plans,filled,save,record}}=require('./client-intake.cjs');
const {browser:{portal,until,tick,clientPage}}=require('./access-expiry.cjs');
const {backend}=require('./intake-restore.cjs');
const M40='202612290040_health_log.sql',M41='202612290041_health_log_switch.sql',M42='202612290042_health_consent_approved.sql';
const COACH='00000000-0000-4000-9000-000000000001',A='00000000-0000-4000-9000-0000000000a1',B='00000000-0000-4000-9000-0000000000a2',C='00000000-0000-4000-9000-0000000000a3';
const n=async(db,q,a)=>(await one(db,'select count(*)::int n from '+q,a)).n;
const uuid=()=>crypto.randomUUID();
const entry=(o={})=>({type:'pain',area:'knee',side:'left',started_on:'2026-11-02',effect:'harder',note:'Hurts on stairs',...o});
const call=(db,uid,fn,...args)=>as(db,uid,async()=>(await one(db,`select ${fn}(${args.map((_,i)=>'$'+(i+1)).join(',')}) r`,args.map(x=>x&&typeof x==='object'?JSON.stringify(x):x))).r);
const refused=(promise,code,words)=>assert.rejects(promise,e=>{assert.equal(e.code,code,e.message);if(words)assert.match(e.message,words);return true;});
async function client(db,id,username,pkg='coaching',status='active'){await db.query('insert into auth.users(id) values($1)',[id]);await db.query('select panda_register_client($1,$2,$3)',[id,username,JSON.stringify(profile(id,await plans(db,pkg),{name:'Name '+username.slice(-1).toUpperCase(),status}))]);await db.query('update panda_accounts set must_change_password=false where user_id=$1',[id]);}
// The switch, as npm run health:on:dev / health:off:<env> set it.
const turn=(db,on,draftOk=on)=>one(db,'select panda_private.health_log_switch($1,$2) r',[on,draftOk]);
const wordings=async db=>(await one(db,'select panda_private.health_consent_current() c')).c;
const TABLES=['panda_health_issues','panda_health_history','panda_health_notes'];

// Migration 041: the switch and the consent wordings.
async function switchSql({PGlite,bootstrap,migrations},db,m40,{events,defs},pass){
 const text=migrations.find(([f])=>f===M41)?.[1];assert(text,'Migration 041 is missing');
 {const bare=await install(PGlite,bootstrap,migrations.filter(([f])=>f<M40));await assert.rejects(()=>bare.exec(text),/review migration 041/);await bare.exec('rollback');assert.equal((await one(bare,"select to_regclass('panda_private.health_settings') t")).t,null);await bare.close();}
 // As dev was: in use under 040, with a consent that has no version yet.
 const old={wording:(await one(db,"select panda_private.health_consent_wording('en') w")).w,language:'en',given_at:'2026-12-29T00:00:00+00:00'};await db.query('update panda_accounts set health_consent=$2 where user_id=$1',[B,JSON.stringify(old)]);
 await db.query("update panda_private.push_subscriptions set events='{message,update}' where user_id=$1",[COACH]);await db.query("insert into panda_private.push_queue(user_id,event,due_at) values($1,'update',now())",[COACH]);
 await db.exec(text);
 const on=async()=>(await one(db,'select panda_private.health_on() o')).o,status=async uid=>(await as(db,uid,()=>one(db,'select panda_access_status() s'))).s;
 assert.equal(await on(),false,'off in every database until it is switched on');assert.deepEqual(await events(COACH),['message']);assert.equal(await n(db,"panda_private.push_queue where event='update'"),0);
 assert.deepEqual((await one(db,'select health_consent c from panda_accounts where user_id=$1',[B])).c,{...old,version:1},'only the number is added');
 // Off: every function refuses, for the client and the coach; the tables take nothing, whoever writes, and read as empty.
 const w=await wordings(db),agreed={language:'en',version:1,wording:w.en},key=uuid();assert.equal(w.draft,true);
 await turn(db,true);await call(db,B,'panda_health_report',key,B,entry(),null);await call(db,COACH,'panda_health_note',key,0,'Kept');await turn(db,false);
 const OFF=/The health log is switched off\./,state=async()=>JSON.stringify([...await Promise.all(TABLES.map(async t=>(await db.query('select * from '+t+' t order by t::text')).rows)),(await db.query('select health_consent from panda_accounts order by user_id')).rows]),was=await state();
 for(const [uid,fn,...args] of [[A,'panda_health_report',uuid(),A,entry(),agreed],[B,'panda_health_report',uuid(),B,entry(),null],[B,'panda_health_report',key,B,entry(),null],[COACH,'panda_health_report',uuid(),B,entry(),null],
  [B,'panda_health_update',key,1,entry({effect:'all'}),null],[B,'panda_health_resolve',key,1,'2026-12-01'],[B,'panda_health_mistake',key,1],[B,'panda_health_log',B],
  [COACH,'panda_health_seen',key,1],[COACH,'panda_health_note',key,1,'x'],[COACH,'panda_health_log',B],[COACH,'panda_health_board']])await refused(call(db,uid,fn,...args),'PHOFF',OFF);
 await assert.rejects(()=>db.query("update panda_health_issues set note='x'"),OFF);await assert.rejects(()=>db.query('insert into panda_health_notes(issue_id,client_id) values($1,$2)',[key,B]),OFF);
 for(const uid of [B,COACH])for(const t of TABLES)assert.equal((await as(db,uid,()=>db.query('select 1 from '+t))).rows.length,0,t);
 assert.equal(await state(),was,'nothing saved, nothing lost, no consent recorded');assert.equal(await n(db,"panda_private.push_queue where event='update'"),0);
 for(const uid of [A,COACH])assert.equal((await status(uid)).health_log,false);
 assert.deepEqual((await one(db,"select panda_private.push_events('coach') e")).e,['message','checkin','intake','access']);
 // On: only with approved wording, unless the draft is allowed (dev).
 await assert.rejects(()=>turn(db,true,false),/version 1\) is still a draft/);assert.equal(await on(),false);
 assert.deepEqual((await turn(db,true)).r,{health_log:'on',consent_version:1,consent_is_draft:true});assert.deepEqual(await events(COACH),['message','update']);assert.deepEqual(await events(A),['message','checkin','plan']);
 for(const uid of [A,COACH])assert.equal((await status(uid)).health_log,true);assert.equal((await call(db,B,'panda_health_log',B)).issues.length,1,'what was there is back');
 // Neither re-running 041, nor 040 and then 041, touches the switch, the devices or the entries.
 await db.query("update panda_private.push_subscriptions set events='{message}' where user_id=$1",[COACH]);const d=await defs();
 for(const again of [[text],[m40,text]]){for(const x of again)await db.exec(x);assert.equal(await defs(),d);assert.equal(await on(),true);assert.deepEqual(await events(COACH),['message']);}
 await turn(db,false);await db.exec(m40);await db.exec(text);assert.equal(await on(),false);assert.deepEqual(await events(COACH),['message']);assert.equal(await state(),was);
 const free=(await db.query("select p.proname f from pg_proc p where p.pronamespace='panda_private'::regnamespace and p.proname like 'health%' and has_function_privilege('authenticated',p.oid,'execute') order by 1")).rows.map(x=>x.f);assert.deepEqual(free,['health_agreed','health_consent_current','health_on','health_require_on']);
 assert.equal((await db.query("select 1 from pg_proc p where p.proname like '%health%' and has_function_privilege('anon',p.oid,'execute')")).rows.length,0);
 for(const t of ['health_settings','health_consents'])for(const role of ['anon','authenticated','service_role'])for(const p of ['select','insert','update','delete'])assert(!(await one(db,'select has_table_privilege($1,$2,$3) p',[role,'panda_private.'+t,p])).p);
 pass('The health log is off in every database until it is switched on; while off every function refuses the client and the coach, nothing can be written, the tables read as empty, the alert does not exist and earlier entries are kept; it cannot be switched on with draft wording unless that is allowed');

 // Wordings: a new version is a new row; what a client accepted stays word for word.
 {
  const v=await install(PGlite,bootstrap,migrations.filter(([f])=>f<=M41));await coachAccount(v);await client(v,A,'client.a');await client(v,B,'client.b');await turn(v,true);
  const first=await wordings(v);assert.deepEqual((await call(v,A,'panda_health_log',A)).consent_ask,first);
  await call(v,A,'panda_health_report',uuid(),A,entry(),{language:'ar',version:1,wording:first.ar});const given=async uid=>(await one(v,'select health_consent c from panda_accounts where user_id=$1',[uid])).c,a1=await given(A);
  // As a later migration does it.
  await v.exec("insert into panda_private.health_consents(version,en,ar,draft) values(2,'Approved words','نص معتمد',false) on conflict (version) do nothing");
  assert.deepEqual((await call(v,B,'panda_health_log',B)).consent_ask,{version:2,en:'Approved words',ar:'نص معتمد',draft:false});
  await refused(call(v,B,'panda_health_report',uuid(),B,entry(),{language:'en',version:1,wording:first.en}),'22023',/has changed/);await refused(call(v,B,'panda_health_report',uuid(),B,entry(),{language:'en',version:2,wording:first.en}),'22023',/has changed/);
  await call(v,B,'panda_health_report',uuid(),B,entry(),{language:'en',version:2,wording:'Approved words'});const b2=await given(B);assert.deepEqual([b2.version,b2.wording,b2.language],[2,'Approved words','en']);
  await call(v,A,'panda_health_report',uuid(),A,entry({area:'hip'}),null);assert.deepEqual(await given(A),a1,'not asked again; the words, language and date are untouched');assert.equal(a1.wording,first.ar);assert(!('consent_ask' in await call(v,A,'panda_health_log',A)));
  for(const q of ["update panda_private.health_consents set en='x' where version=1",'delete from panda_private.health_consents','truncate panda_private.health_consents'])await assert.rejects(()=>v.exec(q),/never changed or removed/);
  await turn(v,false);assert.deepEqual((await turn(v,true,false)).r,{health_log:'on',consent_version:2,consent_is_draft:false},'approved wording: no exception needed');await v.close();
 }
 pass('Consent wordings have versions: a new migration adds the approved text, new clients are asked with it, and a client who agreed before keeps the exact words, language and date; no version can be changed or removed');
 // Migration 042: the same words, approved, and nothing else.
 {
  const text=migrations.find(([f])=>f===M42)?.[1];assert(text,'Migration 042 is missing');
  const bare=await install(PGlite,bootstrap,migrations.filter(([f])=>f<M41));await assert.rejects(()=>bare.exec(text),/review migration 042/);await bare.exec('rollback');await bare.close();
  const v=await install(PGlite,bootstrap,migrations.filter(([f])=>f<=M41));await coachAccount(v);await client(v,A,'client.a');await turn(v,true);const first=await wordings(v);await call(v,A,'panda_health_report',uuid(),A,entry(),{language:'en',version:1,wording:first.en});
  const rows=async()=>(await v.query('select user_id,health_consent from panda_accounts order by user_id')).rows,was=await rows();await turn(v,false);
  for(let i=0;i<2;i++){await v.exec(text);assert.deepEqual(await wordings(v),{...first,version:2,draft:false});assert.equal((await one(v,'select count(*)::int n from panda_private.health_consents')).n,2);assert.deepEqual(await rows(),was);assert.equal((await one(v,'select panda_private.health_on() o')).o,false,'does not switch it on');}
  assert.equal((await turn(v,true,false)).r.consent_is_draft,false);await v.close();
 }
 pass('Migration 042 adds the current wording, word for word, as the approved version 2; earlier consents and the switch stay as they are');
 // The rest of the checks: on, and a fresh start.
 await turn(db,true);await db.exec('delete from panda_health_issues;delete from panda_private.push_queue;update panda_accounts set health_consent=null');
}
async function sql({PGlite,bootstrap,migrations,root},pass){
 const text=migrations.find(([f])=>f===M40)?.[1];assert(text,'Migration 040 is missing');
 {
  const bare=await install(PGlite,bootstrap,migrations.filter(([f])=>f<'202612270039'));
  await assert.rejects(()=>bare.exec(text),/review migration 040/);await bare.exec('rollback');assert.equal((await one(bare,"select to_regclass('public.panda_health_issues') t")).t,null);await bare.close();
 }
 // Over a running portal: a coach's device that is already switched on.
 const db=await install(PGlite,bootstrap,migrations.filter(([f])=>f<M40));
 await coachAccount(db);await client(db,A,'client.a');await client(db,B,'client.b');
 const device=async(uid,events)=>db.query("insert into panda_private.push_subscriptions(user_id,session_id,endpoint,p256dh,auth,events) values($1,$2,$3,$4,$5,$6)",[uid,uuid(),'https://fcm.googleapis.com/fcm/send/'+uuid(),'a'.repeat(87),'b'.repeat(22),events]);
 await device(COACH,['message','access']);await device(A,['message','checkin','plan']);
 await db.exec(text);
 const events=async uid=>(await one(db,'select events e from panda_private.push_subscriptions where user_id=$1',[uid])).e;
 assert.deepEqual(await events(COACH),['message','access','update']);assert.deepEqual(await events(A),['message','checkin','plan']);
 // Re-running changes nothing: not the patched functions, and not a switch the coach turned off since.
 const defs=async()=>(await one(db,"select string_agg(pg_get_functiondef(p.oid),'' order by p.oid) d from pg_proc p join pg_namespace s on s.oid=p.pronamespace where p.proname ~ 'health|push_target|push_done|push_events'")).d;
 const before=await defs();await db.query("update panda_private.push_subscriptions set events='{message}' where user_id=$1",[COACH]);await db.exec(text);
 assert.equal(await defs(),before);assert.deepEqual(await events(COACH),['message']);await db.query("update panda_private.push_subscriptions set events='{message,update}' where user_id=$1",[COACH]);
 assert.equal(before.split('-- Panda health log (040).').length,3);
 for(const t of TABLES){
  assert((await one(db,'select relrowsecurity r from pg_class where oid=$1::regclass',['public.'+t])).r);
  for(const role of ['anon','authenticated'])for(const p of ['insert','update','delete','truncate'])assert(!(await one(db,'select has_table_privilege($1,$2,$3) p',[role,'public.'+t,p])).p,role+' '+p+' '+t);
  assert(!(await one(db,'select has_table_privilege($1,$2,$3) p',['anon','public.'+t,'select'])).p);
 }
 const open=(await db.query("select p.proname,p.pronamespace::regnamespace::text s from pg_proc p where p.proname like '%health%' and has_function_privilege('anon',p.oid,'execute')")).rows;assert.deepEqual(open,[]);
 const mine=(await db.query("select p.proname from pg_proc p where p.pronamespace='panda_private'::regnamespace and p.proname like 'health%' and has_function_privilege('authenticated',p.oid,'execute')")).rows;assert.deepEqual(mine,[]);
 pass('Migration 040 stops without 039, installs over a running portal, re-runs without changes; its three tables have RLS and no API role can write to them');

 // 041 over 040: off, and nothing of it left on the coach's device. Then on for the rest of these checks.
 await switchSql({PGlite,bootstrap,migrations},db,text,{events,defs},pass);
 await db.query("update panda_private.push_subscriptions set events='{message,update}' where user_id=$1",[COACH]);

 // Consent, once, before the first report.
 const words=await wordings(db),consent={language:'ar',version:1,wording:words.ar};
 const id=uuid(),report=(uid,who,e=entry(),c=consent,key=uuid())=>call(db,uid,'panda_health_report',key,who,e,c);
 await refused(report(A,A,entry(),null),'22023',/consent statement first/);await refused(report(A,A,entry(),{language:'en',version:1,wording:'Something else'}),'22023',/has changed/);await refused(report(A,A,entry(),{language:'fr',version:1,wording:null}),'22023');await refused(report(A,A,entry(),{language:'en',wording:words.en}),'22023',/has changed/);
 assert.equal(await n(db,'panda_health_issues'),0);
 let x=await report(A,A,entry({note:'  Hurts on stairs\r\nand hills \n'}),consent,id);
 assert.equal(x.version,1);assert.equal(x.note,'Hurts on stairs\nand hills');assert.equal(x.added_by,'client');assert.equal(x.status,'current');
 let c=(await one(db,'select health_consent c from panda_accounts where user_id=$1',[A])).c;assert.equal(c.wording,words.ar);assert.equal(c.language,'ar');assert.equal(c.version,1);assert(Math.abs(Date.now()-Date.parse(c.given_at))<60000);
 await call(db,A,'panda_health_report',uuid(),A,entry({area:'hip'}),{language:'en',version:1,wording:words.en});assert.deepEqual((await one(db,'select health_consent c from panda_accounts where user_id=$1',[A])).c,c,'asked once: a later one does not replace it');
 assert.equal((await report(A,A,entry(),null,id)).id,id,'the same report sent twice');assert.equal(await n(db,'panda_health_issues'),2);assert.equal(await n(db,'panda_health_history'),2);
 pass('The first report needs the consent: the exact wording shown, its language and the date are saved once; the same report sent twice is added once');

 // Values.
 const bad=[{type:'x'},{area:'toe'},{side:'up'},{effect:'worse'},{note:'n'.repeat(2001)},{note:7},{started_on:'2026-02-30'},{started_on:'yesterday'},{started_on:'2999-01-01'},{started_on:'1800-01-01'},{status:'resolved'}];
 for(const o of bad)await refused(report(A,A,entry(o)),'22023');
 for(const e of [null,[],{type:'pain'}])await refused(report(A,A,e),'22023');
 assert.equal((await report(A,A,entry({note:'é'.repeat(2000),area:'ankle_foot'}))).note.length,2000);
 // People: a client touches only their own log, and cannot tell a missing entry from another client's.
 await refused(report(B,A),'42501');await refused(report(B,B,entry(),{language:'en',version:1,wording:words.en},id),'22023',/could not be added/);await refused(report(COACH,COACH,entry(),null),'42501');
 for(const [fn,...args] of [['panda_health_update',id,1,entry({effect:'all'}),consent],['panda_health_resolve',id,1,'2026-12-01'],['panda_health_return',id,1,entry(),consent],['panda_health_mistake',id,1]]){
  await refused(call(db,B,fn,...args),'42501',/not available/);await refused(call(db,B,fn,uuid(),...args.slice(1)),'42501',/not available/);await refused(call(db,COACH,fn,...args),'42501',/Only the client/);
 }
 await refused(call(db,A,'panda_health_seen',id,1),'42501');await refused(call(db,A,'panda_health_note',id,0,'x'),'42501');await refused(call(db,A,'panda_health_board'),'42501');
 await assert.rejects(()=>as(db,A,()=>db.query("update panda_health_issues set note='x'")),/permission denied/);await assert.rejects(()=>as(db,A,()=>db.query('delete from panda_health_history')),/permission denied/);
 pass('Only listed answers, real dates that are not in the future and notes of up to 2,000 characters are saved; a client changes only their own entries, nobody writes to the tables directly, and the coach cannot change what a client wrote');

 // Versions and history.
 x=await call(db,A,'panda_health_update',id,1,entry({effect:'harder',note:'Better on flat ground'}),null);assert.equal(x.version,2);
 await refused(call(db,A,'panda_health_update',id,1,entry({note:'from an old screen'}),null),'40001');
 assert.equal((await call(db,A,'panda_health_update',id,2,entry({effect:'harder',note:'Better on flat ground'}),null)).version,2,'nothing changed: no new version');
 await refused(call(db,A,'panda_health_resolve',id,2,'2026-10-01'),'22023',/between the start date and today/);await refused(call(db,A,'panda_health_resolve',id,2,'2999-01-01'),'22023');await refused(call(db,A,'panda_health_return',id,2,entry(),null),'22023');
 x=await call(db,A,'panda_health_resolve',id,2,'2026-12-01');assert.equal(x.status,'resolved');assert.equal(x.resolved_on,'2026-12-01');await refused(call(db,A,'panda_health_update',id,3,entry(),null),'22023');
 x=await call(db,A,'panda_health_return',id,3,entry({effect:'some'}),null);assert.equal(x.status,'current');assert.equal(x.resolved_on,null);assert.equal(x.id,id);
 x=await call(db,A,'panda_health_mistake',id,4);assert.equal(x.status,'mistake');for(const fn of ['panda_health_mistake'])await refused(call(db,A,fn,id,5),'22023');
 const log=await call(db,A,'panda_health_log',A),steps=log.history.filter(h=>h.issue_id===id);
 assert.deepEqual(steps.map(h=>[h.version,h.change,h.status]),[[5,'mistake','mistake'],[4,'returned','current'],[3,'resolved','resolved'],[2,'updated','current'],[1,'reported','current']]);
 assert.equal(steps.at(-1).note,'Hurts on stairs\nand hills');assert.equal(steps[2].resolved_on,'2026-12-01');assert.deepEqual(log.consent,c);
 pass('Update, resolve with a date, "It\'s back" on the same entry and "Entered by mistake" each add a version; the history keeps a copy of every one; a change from an old screen is refused');

 // Worse is decided by the database. The coach's side stays the coach's.
 await db.exec('delete from panda_private.push_queue;delete from panda_health_notes');
 const why=async i=>(await one(db,'select attention a from panda_health_notes where issue_id=$1',[i]))?.a??null;
 let v=await report(A,A,entry({area:'shoulder',effect:'none'}));assert.equal(await why(v.id),'new');
 const step=async(o,expected,label)=>{v=await call(db,A,'panda_health_update',v.id,v.version,entry({area:'shoulder',effect:v.effect,side:v.side,note:v.note,...o}),null);assert.equal(await why(v.id),expected,label);};
 await step({effect:'some'},'new','still not seen: it stays new');
 await refused(call(db,COACH,'panda_health_seen',v.id,1),'40001');await call(db,COACH,'panda_health_seen',v.id,v.version);assert.equal(await why(v.id),null);
 await step({note:'More words'},null,'a new note');await step({effect:'harder'},null,'better');await step({effect:'some'},'worse','affects training more');await call(db,COACH,'panda_health_seen',v.id,v.version);
 await step({side:'both'},'worse','one side became both');await call(db,COACH,'panda_health_seen',v.id,v.version);await step({side:'right'},null,'both became one side');
 v=await call(db,A,'panda_health_resolve',v.id,v.version,'2026-12-20');assert.equal(await why(v.id),null);v=await call(db,A,'panda_health_return',v.id,v.version,entry({area:'shoulder',effect:'none'}),null);assert.equal(await why(v.id),'returned');
 v=await call(db,A,'panda_health_mistake',v.id,v.version);assert.equal(await why(v.id),'returned','waits until it is seen, whatever happened since');
 // What a client can read is the same before and after "Mark as seen" and a private note.
 const reads=async()=>JSON.stringify([await call(db,A,'panda_health_log',A),await as(db,A,async()=>{const out=[];for(const t of TABLES)out.push((await db.query('select * from '+t+' t order by t::text')).rows);out.push((await db.query('select * from panda_accounts')).rows,(await db.query('select * from panda_events order by id')).rows);return out;})]);
 const seenBefore=await reads();await call(db,COACH,'panda_health_seen',v.id,v.version);
 assert.deepEqual(await call(db,COACH,'panda_health_note',v.id,0,' PRIVATE-WORDS '),{note:'PRIVATE-WORDS',note_version:1});await refused(call(db,COACH,'panda_health_note',v.id,0,'x'),'40001');await refused(call(db,COACH,'panda_health_note',v.id,1,'n'.repeat(2001)),'22023');
 assert.equal(await reads(),seenBefore);assert.doesNotMatch(seenBefore,/PRIVATE-WORDS|attention|seen_/);assert(!('notes' in JSON.parse(seenBefore)[0]));
 pass('New, worse (training affected more, or one side became both) and returned entries wait on the coach\'s list until that version is marked as seen; nothing a client can read changes when the coach marks an entry or writes a note');

 // Two clients. The functions refuse rather than answer "nothing".
 const other=uuid();await report(B,B,entry({note:'BEN-ONLY'}),{language:'en',version:1,wording:words.en},other);
 for(const t of TABLES.slice(0,2)){assert((await as(db,A,()=>db.query('select client_id from '+t))).rows.every(r=>r.client_id===A));assert.equal((await as(db,A,()=>db.query('select 1 from '+t+' where client_id=$1',[B]))).rows.length,0);}
 assert.equal((await as(db,A,()=>db.query('select * from panda_health_notes'))).rows.length,0);assert((await as(db,COACH,()=>db.query('select * from panda_health_notes'))).rows.length>1);
 await refused(call(db,A,'panda_health_log',B),'42501');await refused(call(db,COACH,'panda_health_log',uuid()),'42501');await refused(call(db,COACH,'panda_health_log',COACH),'42501');
 await db.query("update panda_accounts set access_expires_on='2026-01-01' where user_id=$1",[B]);assert.equal((await as(db,B,()=>db.query('select * from panda_health_issues'))).rows.length,0);await refused(call(db,B,'panda_health_log',B),'42501');await refused(call(db,B,'panda_health_resolve',other,1,'2026-12-01'),'42501');await db.query('update panda_accounts set access_expires_on=null where user_id=$1',[B]);
 // The coach adds one for a client: visible to the client, marked, and nothing for the coach to look at.
 const by=await call(db,COACH,'panda_health_report',uuid(),B,entry({area:'neck',side:'none'}),null);assert.equal(by.added_by,'coach');assert.equal(await why(by.id),null);
 assert.equal((await call(db,B,'panda_health_log',B)).issues.find(i=>i.id===by.id).added_by,'coach');assert.equal((await call(db,B,'panda_health_update',by.id,1,entry({area:'neck',side:'none',effect:'all'}),null)).changed_by,'client');assert.equal(await why(by.id),'worse');
 assert.equal((await call(db,COACH,'panda_health_mistake',by.id,2)).changed_by,'coach');
 // Only for a client whose consent is recorded: in the health log (client B, above) or with a submitted intake.
 await client(db,C,'client.c','coaching','onboarding');const forC=()=>call(db,COACH,'panda_health_report',uuid(),C,entry(),null),mayAdd=async()=>(await call(db,COACH,'panda_health_log',C)).may_add;
 const NO=/You can’t add a problem yet\. This client has not given consent/,intake=async status=>save(db,C,[{kind:'client_intake',id:C,data:filled(C,status),revision:(await record(db,'client_intake',C))?.revision||0}]);
 await refused(forC(),'42501',NO);assert.equal(await mayAdd(),false);await intake('draft');await refused(forC(),'42501',NO);assert.equal(await mayAdd(),false,'ticked, not sent');
 await intake('submitted');assert.equal(await mayAdd(),true);assert.equal((await forC()).added_by,'coach');
 assert.equal((await one(db,'select health_consent c from panda_accounts where user_id=$1',[C])).c,null,'the health log still asks the client once');await refused(report(C,C,entry(),null),'22023',/consent statement first/);
 assert(!('may_add' in await call(db,C,'panda_health_log',C)));
 // An intake from before 032 has no recorded consent.
 await db.exec("alter table panda_records disable trigger user");await db.query("update panda_records set data=jsonb_set(data,'{consent}','{\"health_data\":true}') where kind='client_intake' and owner_id=$1",[C]);await db.exec("alter table panda_records enable trigger user");await refused(forC(),'42501',NO);
 pass('The coach can add an entry only for a client whose consent is recorded, in a submitted intake or in the health log; otherwise the database refuses with the reason');
 const board=await call(db,COACH,'panda_health_board');assert(board.some(i=>i.id===other&&i.attention==='new'));assert(board.every(i=>i.status==='current'||i.attention));assert(board.every(i=>!('note' in i)));
 pass('One client cannot read another\'s entries, history or any private note, by table or by function; without access the log is refused, not empty; the coach adds an entry marked as theirs, visible to the client, and may only change entries they added');

 // One notification for several reports.
 const due=()=>db.exec("update panda_private.push_queue set due_at=now()-interval '1 second',claimed_at=null"),take=async()=>(await one(db,'select panda_push_take(50) r')).r,done=(q,sent=q.devices.map(d=>d.id),retry=false)=>db.query("select panda_push_done($1,$2,$3,'{}',$4)",[q.id,q.version,sent,retry]);
 const seeAll=async()=>{for(const i of (await call(db,COACH,'panda_health_board')).filter(i=>i.attention))await call(db,COACH,'panda_health_seen',i.id,(await one(db,'select version v from panda_health_issues where id=$1',[i.id])).v);};
 await seeAll();await db.exec('delete from panda_private.push_queue');
 for(let i=0;i<3;i++)await report(i%2?A:B,i%2?A:B,entry({note:'Torn ligament'}));
 assert.equal(await n(db,'panda_private.push_queue'),1);await due();let rows=await take();assert.equal(rows.length,1);assert.deepEqual([rows[0].event,rows[0].role,rows[0].url,rows[0].ref],['update','coach','#/coach','']);assert.doesNotMatch(JSON.stringify(rows),/health|Torn|knee|Name/i);
 await report(A,A,entry({area:'elbow'}));await done(rows[0]);await due();assert.deepEqual(await take(),[],'reported while the first was being sent');
 await report(A,A,entry({area:'chest'}));await due();assert.deepEqual(await take(),[]);assert.equal(await n(db,'panda_private.push_queue'),0);
 await db.exec("update panda_health_notes set alerted_at=now()-interval '61 minutes' where attention is not null");await report(A,A,entry({area:'head'}));await due();rows=await take();assert.equal(rows.length,1,'an hour later');await done(rows[0]);
 await seeAll();await report(A,A,entry({area:'thigh'}));await due();rows=await take();assert.equal(rows.length,1,'after the coach has looked');await done(rows[0],[],true);await due();rows=await take();assert.equal(rows.length,1,'a failed device is tried again');await done(rows[0]);
 await seeAll();await report(A,A,entry({area:'arm'}));await seeAll();await due();assert.deepEqual(await take(),[],'seen before it was sent');
 await db.exec('alter table panda_private.push_queue rename to push_queue_away');await report(A,A,entry({area:'abdomen'}));await db.exec('alter table panda_private.push_queue_away rename to push_queue');
 const {TEXT}=await import(pathToFileURL(path.join(root,'supabase/functions/panda-push/handler.js')).href);assert.equal(TEXT['coach.update'].en,'A client update needs your attention.');
 pass('Several reports in a row give one notification, "A client update needs your attention.", until the coach has looked or an hour has passed; it never mentions health; a report is saved even if the notification fails');

 // Delete client and all data.
 assert((await one(db,"select count(*)::int n from panda_events where label ~* 'health|injur'")).n===0,'nothing in the activity list');
 const keep=await n(db,'panda_health_issues where client_id=$1',[B]);assert(keep>0);
 await as(db,COACH,()=>db.query('select panda_delete_client($1,$2)',[A,'Name A']));
 for(const t of TABLES)assert.equal(await n(db,t+' where client_id=$1',[A]),0);assert.equal(await n(db,'panda_health_issues where client_id=$1',[B]),keep);
 await db.close();
 pass('"Delete client and all data" removes the client\'s problems, history, private notes and consent, and nobody else\'s');
}

// --- The pages: the assembled portal, signed in, against the real database ---------------------------------------------
// Off (as production starts): no menu entry, page, check-in question, warning, attention item, alert switch or request.
// Then on, and off again under an open page.
async function offPages({db,open,text,windows,n},pass){
 const HEALTH=/health log|السجل الصحي/i,quiet=(t,where)=>{assert.doesNotMatch(t.w.document.body.textContent.replace(/<script[\s\S]*?<\/script>/g,''),HEALTH,where);for(const s of ['a[href="#/health"]','[data-action^="health-"]','[data-action="checkin-health"]','[data-health-warning]','[data-health-root]','.health-question'])assert(!t.$(s),where+': '+s);assert(!t.asked.some(p=>p.includes('panda_health')),where+' asks');};
 // The page source holds the code as text: only what is drawn counts.
 const strip=t=>t.all('body script,body style,body template').forEach(x=>x.remove());
 const b=await open(B,'client.b');windows.push(b);strip(b);quiet(b,'Home');
 await b.go('#/messages',()=>b.$('#main .tab-rows a[href="#/checkins"]'));quiet(b,'the Coach tab');await b.go('#/dashboard',()=>b.$('#main .today-page'));quiet(b,'Home, seen again');b.$('.profile-button').click();await tick();assert(b.$('#modal .menu-rows'));quiet(b,'the menu');b.$('#modal [data-action="close"]').click();await tick(300);
 await b.go('#/checkins',()=>b.$('[data-form="checkin"]'));quiet(b,'the check-in');
 b.w.location.hash='#/health';await until(()=>b.w.location.hash==='#/dashboard','sent Home');await tick(50);quiet(b,'the old address');
 const t=await open(COACH,'coach',['message','update']);windows.push(t);strip(t);quiet(t,'Overview');
 t.$('.notification-btn').click();await tick();quiet(t,'the attention list');t.$('#modal [data-action="close"]').click();await tick(300);
 await t.go('#/clients',()=>t.$(`[data-client-row="${B}"]`));quiet(t,'the client list');await clientPage(t.w,B);quiet(t,'the page of a client');t.$('#main [data-action="client-plans"]').click();await tick();quiet(t,'the plans of a client');t.$('#main [data-action="client-edit"]').click();await tick();quiet(t,'client settings');t.$('#modal [data-action="close"]').click();await tick(300);
 const S=t.w.PandaServices,cl=S.get().clients.find(c=>c.id===B),edit=async(type,id)=>{await t.go(type==='programs'?'#/plans':'#/meal-plans',()=>t.$('#main h1'));const x=t.w.document.createElement('button');Object.assign(x.dataset,{action:'plan-edit',id,type});t.$('#main').append(x);x.click();await until(()=>t.$('[data-form="editor"]'),'editor');};
 for(const [type,id] of [['programs',cl.program_id],['nutrition_plans',cl.nutrition_id]]){await edit(type,id);quiet(t,'the '+type+' editor');t.$('[data-action="editor-cancel"]').click();await tick(50);}
 const alerts=async()=>{await t.go('#/settings',()=>t.$('[data-push-event]'));return t.all('[data-push-event]').map(x=>x.dataset.pushEvent);};
 assert.deepEqual(await alerts(),['message','checkin','intake','access','quiet']);assert.doesNotMatch(text(t,'#main'),/Client updates/);quiet(t,'Settings');
 await assert.rejects(()=>t.w.PandaCloud.healthRPC('board'),/switched off/);await assert.rejects(()=>b.w.PandaCloud.healthRPC('report',{p_id:uuid(),p_client:B,p_entry:entry(),p_consent:null}),/switched off/);assert.equal(await n(db,'panda_health_issues'),0);
 pass('Switched off, the portal shows nothing of the health log to the client or the coach (menu, page, check-in, attention list, client list, client settings, editors, alert setting), makes no request for it, and the database refuses a report');

 // On: both follow at their next refresh, without signing in again.
 await turn(db,true);for(const x of [b,t]){await x.w.PandaCloud.refresh();x.w.PandaPortal.render();}
 await b.go('#/messages',()=>b.$('#main .tab-rows a[href^="#/health"]'));await t.go('#/dashboard',()=>true);assert.deepEqual(await alerts(),['message','checkin','intake','access','quiet','update']);
 await b.go('#/checkins',()=>b.$('.health-question'));await b.go('#/health',()=>/No current problems/.test(text(b,'#main')));
 b.$('[data-action="health-new"]').click();await tick();await turn(db,false);
 const f=b.$('[data-form="health-entry"]');b.fill(f,{type:'pain',area:'knee',side:'left',effect:'some',started_on:'2026-12-01',consent:true});b.send(f);
 await until(()=>b.w.location.hash==='#/dashboard'&&!b.$('#main a[href="#/health"]'),'the page leaves');assert(!b.$('#modal').open);assert.equal(await n(db,'panda_health_issues'),0);
 for(const x of [b,t])assert.deepEqual(x.errors||[],[]);
 await turn(db,true);
 pass('Switching it on or off reaches open pages without a new sign-in or deploy; a report sent just after it was switched off is refused and the page goes away');
}
async function ui({PGlite,bootstrap,migrations,root},html,pass){
 const db=await install(PGlite,bootstrap,migrations);await coachAccount(db);await client(db,A,'client.a','essential');await client(db,B,'client.b');
 // Both clients share the training plan; A's package has neither check-ins nor nutrition.
 const now=await wordings(db),words=now.en,consent={language:'en',version:now.version,wording:words};
 const saves=[];
 // push: the page of a device that has notifications on (Settings shows its switches).
 async function open(uid,login,push){
  const t=portal(push?html.replace(/window\.PANDA_CONFIG\s*=\s*\{[\s\S]*?\};/,()=>`window.PANDA_CONFIG = ${JSON.stringify({mode:'online',supabaseUrl:'https://test.supabase.co',publishableKey:'sb_publishable_test',authDomain:'accounts.panda.invalid',vapidPublicKey:'B'+'A'.repeat(86)})};`):html),route=backend(db,saves,uid),received=[],asked=[],state={fail:null,hold:null};await tick(150);
  t.w.confirm=()=>true;
  if(push){const reg={pushManager:{getSubscription:async()=>({endpoint:'https://fcm.googleapis.com/x',options:{},toJSON:()=>({keys:{}}),unsubscribe:async()=>true})}};Object.defineProperty(t.w.navigator,'serviceWorker',{value:{getRegistration:async()=>reg,addEventListener(){}},configurable:true});t.w.PushManager=class{};t.w.Notification={permission:'granted'};}
  t.w.fetch=async(url,o={})=>{const u=new URL(url),body=o.body?JSON.parse(o.body):undefined;asked.push(u.pathname);if(state.hold&&state.hold.test(u.pathname))await new Promise(r=>{state.release=r;});if(state.fail&&state.fail.test(u.pathname))throw new t.w.TypeError('offline');const [status,data]=push&&/panda_push_sync$/.test(u.pathname)?[200,{events:push}]:await route(u.pathname+u.search,body);const text=data===undefined?'':JSON.stringify(data);received.push(text);return {ok:status<300,status,text:async()=>text};};
  const $=s=>t.w.document.querySelector(s),all=s=>[...t.w.document.querySelectorAll(s)];
  await until(()=>$('[data-auth-form="login"]'),'login form');const f=$('[data-auth-form="login"]');f.querySelector('[name="username"]').value=login;f.querySelector('[name="password"]').value='x';f.dispatchEvent(new t.w.Event('submit',{bubbles:true,cancelable:true}));
  await until(()=>t.w.PandaServices.online&&t.w.PandaServices.get()?.clients?.length,'signed in '+login);await tick(80);
  const go=async(hash,ready)=>{t.w.location.hash=hash;await until(ready,hash);await tick(30);};
  const send=f=>f.dispatchEvent(new t.w.Event('submit',{bubbles:true,cancelable:true}));
  const fill=(f,o)=>{for(const [k,v] of Object.entries(o)){const first=f.querySelector(`[name="${k}"]`),el=first?.type==='radio'?f.querySelector(`[name="${k}"][value="${v}"]`):first;assert(el,k);if(el.type==='checkbox')el.checked=v;else if(el.type==='radio')el.checked=true;else el.value=v;el.dispatchEvent(new t.w.Event('input',{bubbles:true}));}};
  return Object.assign(t,{$,all,go,send,fill,received,asked,state});
 }
 const text=(t,s)=>t.$(s)?.textContent.replace(/\s+/g,' ')||'';
 const SAFETY='This is not medical advice, and your coach may not see it right away. In an emergency, call your local emergency number or get medical help now.';
 const windows=[];
 try{
  await offPages({db,open,text,windows,n},pass);
  // A client on the smallest package.
  const a=await open(A,'client.a');windows.push(a);
  assert(!a.asked.some(p=>p.includes('panda_health')),'Home asks for nothing');
  await a.go('#/library',()=>/Exercise/.test(text(a,'#main h1')));assert(!a.asked.some(p=>p.includes('panda_health')),'nor does the library');
  await a.go('#/messages',()=>a.$('#main .tab-rows a[href^="#/health"]'));assert(!a.asked.some(p=>p.includes('panda_health')),'nor does the Coach tab');
  a.state.fail=/panda_health_log/;await a.go('#/health',()=>a.$('.health-failed'));
  assert(text(a,'#main').includes(SAFETY));assert.match(text(a,'#main'),/could not be loaded. This does not mean it is empty/);assert.doesNotMatch(text(a,'#main'),/No current problems/);assert(!a.$('[data-action="health-new"]'));
  a.state.fail=null;a.state.hold=/panda_health_log/;a.$('[data-action="health-retry"]').click();await until(()=>a.state.release,'asked again');assert.doesNotMatch(text(a,'#main'),/No current problems/);a.state.hold=null;a.state.release();
  await until(()=>/No current problems in the health log/.test(text(a,'#main')),'loaded');
  pass('Health page: in every package, loaded only when opened (Home and the exercise library ask for nothing), with the safety text; when the log cannot load it says so and never shows "no problems"');

  a.$('[data-action="health-new"]').click();await tick();let f=a.$('[data-form="health-entry"]');assert(text(a,'#modal').includes(SAFETY));assert(text(a,'#modal').includes(words),'the statement the database saves');assert.equal(/DRAFT · for legal review/.test(text(a,'#modal')),now.draft);
  assert(f.querySelector('[name="consent"]').required);assert.equal(f.querySelector('[name="note"]').maxLength,2000);
  a.fill(f,{type:'pain',area:'knee',side:'left',effect:'some',started_on:'2026-12-01',note:'Sharp <b>pain</b>\nwhen squatting',consent:true});
  // The answer is lost on the way: the form stays, and the second try does not add it twice.
  const fetch=a.w.fetch;let lost=true;a.w.fetch=async(u,o)=>{const r=await fetch(u,o);if(lost&&/health_report/.test(u)){lost=false;throw new a.w.TypeError('lost');}return r;};
  a.send(f);await until(()=>f.querySelector('.form-error').textContent,'error');assert.equal(f.querySelector('[name="note"]').value,'Sharp <b>pain</b>\nwhen squatting');a.send(f);
  await until(()=>a.$('[data-health-issue]')&&!a.$('#modal').open,'saved');assert.equal(await n(db,'panda_health_issues'),1);
  let row=await one(db,'select * from panda_health_issues');assert.equal(row.note,'Sharp <b>pain</b>\nwhen squatting');assert(!a.$('.health-note b'),'shown as text');
  const c=(await one(db,'select health_consent c from panda_accounts where user_id=$1',[A])).c;assert.equal(c.wording,words);assert.equal(c.language,'en');
  assert.doesNotMatch(text(a,'#main'),/seen|Private note/i);
  a.$('[data-action="health-update"]').click();await tick();f=a.$('[data-form="health-entry"]');assert(!f.querySelector('[name="consent"]'),'asked once');assert.equal(f.querySelector('[name="effect"]:checked').value,'some');a.fill(f,{effect:'harder'});a.send(f);await until(()=>!a.$('#modal').open&&/Some exercises are harder/.test(text(a,'.health-card .health-tags')),'updated');
  a.$('[data-action="health-resolve"]').click();await tick();f=a.$('[data-form="health-resolve"]');a.fill(f,{resolved_on:'2026-12-20'});a.send(f);await until(()=>a.$('[data-action="health-return"]'),'resolved');assert.match(text(a,'.health-card'),/Resolved on 20 Dec 2026/);
  a.$('[data-action="health-return"]').click();await tick();f=a.$('[data-form="health-entry"]');a.fill(f,{effect:'all'});a.send(f);await until(()=>a.$('[data-action="health-resolve"]'),'back');
  a.$('[data-action="health-new"]').click();await tick();f=a.$('[data-form="health-entry"]');a.fill(f,{type:'illness',area:'whole_body',side:'none',effect:'none',started_on:'2026-12-02'});a.send(f);await until(()=>a.all('[data-health-issue]').length===2&&!a.$('#modal').open,'second');
  a.all('[data-health-issue]').find(x=>/Whole body/.test(x.textContent)).querySelector('[data-action="health-mistake"]').click();await until(()=>a.$('.health-mistakes'),'off the list');assert(!a.$('.health-section [data-health-issue] h3')?.textContent.includes('Whole body'));assert.match(text(a,'.health-mistakes'),/Whole body/);
  assert.equal(a.all('.health-card')[0].querySelectorAll('.health-history li').length,4);
  pass('A client reports with one consent (approved wording, no DRAFT mark), a lost answer does not add the report twice; Update, Mark as resolved with a date, "It\'s back" on the same entry, and "Entered by mistake" off the list but in the history');

  // The weekly check-in, in a package that has it.
  const b=await open(B,'client.b');windows.push(b);
  await b.go('#/checkins',()=>b.$('[data-form="checkin"]'));assert.match(text(b,'.health-question'),/Anything changed with your health\?/);
  b.fill(b.$('[data-form="checkin"]'),{note:'Half written',weight:'71'});b.state.fail=/panda_save/;b.$('[data-action="checkin-health"]').click();await until(()=>b.w.location.hash==='#/health'&&/No current problems/.test(text(b,'#main')),'health page');
  // Not saved: what was written is kept on this device, is back on the page, and is saved once the connection works again.
  assert.equal(JSON.parse(b.w.localStorage.getItem('panda:checkin:v1')).values.note,'Half written');assert.equal(await one(db,"select 1 from panda_records where kind='drafts' and owner_id=$1",[B]),undefined);
  await b.go('#/checkins',()=>b.$('[name="note"]')?.value==='Half written');b.state.fail=null;b.$('[data-action="checkin-health"]').click();await until(()=>b.w.location.hash==='#/health'&&!b.w.localStorage.getItem('panda:checkin:v1'),'saved');
  const draft=(await one(db,"select data d from panda_records where kind='drafts' and owner_id=$1",[B])).d;assert.equal(draft.note,'Half written');
  await b.go('#/checkins',()=>b.$('[name="note"]')?.value==='Half written');
  await call(db,B,'panda_health_report',uuid(),B,entry({area:'shoulder',side:'both',note:'BEN-ONLY'}),consent);
  pass('The weekly check-in asks "Anything changed with your health?" and saves the draft before opening the health log; a draft that cannot be saved stays on the device, is back on the page and is saved later');

  // The coach.
  const t=await open(COACH,'coach');windows.push(t);await until(()=>/New health report · Name A/.test(t.w.PandaAttention.derive(t.w.PandaServices.get(),'2026-12-29').items.map(i=>i.title).join()),'attention');
  await until(()=>/New health report/.test(text(t,`#main [data-client-row="${B}"]`)),'the Overview follows');t.$('.notification-btn').click();await tick();assert.match(text(t,'#modal'),/New health report · Name B/);assert.match(text(t,'#modal'),/Knee, Left · Pain · Can’t train/);
  t.$(`#modal [data-action="health-open"][data-id="${A}"]`).click();await until(()=>t.$('#modal [data-health-attention]'),'log');
  assert.match(text(t,'#modal'),/Consent given on/);assert(!t.$('#modal [data-action="health-update"]'),'the client\'s own words are not the coach\'s to change');
  const cards=()=>t.all('#modal .health-card'),knee=()=>cards().find(x=>/Knee/.test(x.querySelector('h3').textContent));
  const note=knee().querySelector('[data-form="health-note"]');t.fill(note,{note:'PRIVATE: ask about surgery'});
  // Marking as seen leaves a note that is being written alone.
  knee().querySelector('[data-action="health-seen"]').click();await until(()=>!knee().querySelector('[data-health-attention]'),'seen');assert.equal(note.querySelector('textarea').value,'PRIVATE: ask about surgery');
  t.send(note);await until(()=>/Private note saved/.test(text(t,'#toast')),'note saved');assert.equal((await one(db,'select note from panda_health_notes where issue_id=$1',[row.id])).note,'PRIVATE: ask about surgery');
  t.fill(note,{note:'PRIVATE: second'});t.send(note);await tick(100);assert.equal((await one(db,'select note from panda_health_notes where issue_id=$1',[row.id])).note,'PRIVATE: second');
  t.$('#modal [data-action="health-new"]').click();await tick();f=t.$('[data-form="health-entry"]');assert(!f.querySelector('[name="consent"]'));t.fill(f,{type:'limitation',area:'hip',side:'right',effect:'harder',started_on:'2026-12-03'});t.send(f);await until(()=>/Hip/.test(text(t,'#modal .health-section')),'added');assert(cards().find(x=>/Hip/.test(x.textContent)).querySelector('[data-action="health-update"]'));
  t.$('#modal [data-action="close"]').click();await tick(300);
  pass('The coach sees reports first on the attention list, opens the log with history and consent, marks a version as seen without losing a note being written, keeps a private note, and adds an entry');

  await db.query("update panda_accounts set health_consent=null where user_id=$1",[B]);t.$('.notification-btn').click();await tick();t.$(`#modal [data-action="health-open"][data-id="${B}"]`).click();
  await until(()=>t.$('#modal [data-health-no-consent]'),'the reason');assert.match(text(t,'#modal [data-health-no-consent]'),/can’t add a problem yet.*has not given consent/);assert(!t.$('#modal [data-action="health-new"]'));t.$('#modal [data-action="close"]').click();await tick(300);
  pass('For a client who has not given consent the coach sees a short reason instead of "Add a problem"');

  // Warnings: a shared plan lists every client concerned, and saving still works.
  const S=t.w.PandaServices,plan=S.get().clients.find(c=>c.id===A).program_id;assert.equal(S.get().clients.find(c=>c.id===B).program_id,plan);
  const edit=async(type,id,extra='')=>{await t.go(type==='programs'?'#/plans':'#/meal-plans',()=>t.$('#main h1'));const x=t.w.document.createElement('button');Object.assign(x.dataset,{action:'plan-edit',id,type});t.$('#main').append(x);x.click();await until(()=>t.$('[data-form="editor"]'),'editor');};
  await edit('programs',plan);await until(()=>t.all('.health-warning li').length===2,'both clients');assert.match(text(t,'.health-warning'),/Name A.*Hip, Right.*Name B.*Shoulder, Both sides/);
  const field=t.$('[data-form="editor"] [data-path="notes"]');t.fill(t.$('[data-form="editor"]'),{});field.value='Lighter this week';field.dispatchEvent(new t.w.Event('input',{bubbles:true}));t.$('[data-action="editor-save"]').click();await until(()=>S.get().programs.find(p=>p.id===plan).notes==='Lighter this week','saved with the warning there');
  await edit('nutrition_plans',S.get().clients.find(c=>c.id===B).nutrition_id);await until(()=>t.$('.health-warning'),'nutrition');
  const cardio=S.get().programs.find(p=>p.plan_type==='cardio'&&p.status==='published');await S.commit(s=>{s.clients.find(c=>c.id===B).cardio_id=cardio.id;},'x');await edit('programs',cardio.id);await until(()=>t.all('.health-warning li').length===1,'cardio');assert.match(text(t,'.health-warning'),/Name B/);
  await clientPage(t.w,A);assert.match(text(t,'.client-status [data-health-warning]'),/Knee, Left · Can’t train/);
  const other=S.get().programs.find(p=>p.plan_type!=='cardio'&&p.status==='published'&&p.id!==plan),form=()=>t.$('#modal [data-form="client-plans"]');t.$('#main [data-action="client-plans"]').click();await until(form,'the plans dialog');assert.match(text(t,'#modal .health-warning'),/Knee, Left/);form().querySelector('[name="program_id"]').value=other.id;form().dispatchEvent(new t.w.Event('submit',{bubbles:true,cancelable:true}));await until(()=>/Assignment saved. This client has current health problems/.test(text(t,'#toast')),'assigned with a warning');assert.equal(S.get().clients.find(c=>c.id===A).program_id,other.id);
  t.$('#main [data-action="client-edit"]').click();await tick();assert.match(text(t,'#modal .health-warning'),/Knee, Left/);t.$('#modal [data-action="close"]').click();await tick(300);
  // The overview cannot load: said everywhere, and saving still works.
  t.state.fail=/panda_health/;await t.w.PandaHealth.loadBoard(true);assert.match(text(t,'.client-status [data-health-warning]'),/could not be loaded/);
  assert.match(t.w.PandaAttention.derive(S.get(),'2026-12-29').items[0].title,/Health log could not be loaded/);await edit('programs',plan);await until(()=>t.$('[data-health-warning] .notice.danger'),'warning says so');assert.match(text(t,'[data-health-warning]'),/could not be loaded.*may have health problems/);
  t.$('[data-form="editor"] [data-path="notes"]').value='Still saves';t.$('[data-form="editor"] [data-path="notes"]').dispatchEvent(new t.w.Event('input',{bubbles:true}));t.$('[data-action="editor-save"]').click();await until(()=>S.get().programs.find(p=>p.id===plan).notes==='Still saves','saved');
  t.state.fail=null;await t.w.PandaHealth.loadBoard(true);
  pass('Training, cardio and nutrition editors, the client list and the client\'s settings warn with every affected client of a shared plan; when the health log cannot load they say so; saving is never blocked');

  // The client gets none of the coach's side, and none of it is kept in either browser or exported.
  a.w.location.hash='#/dashboard';await tick(100);a.w.Date.now=(real=>()=>real()+60000)(a.w.Date.now.bind(a.w.Date));await a.go('#/health',()=>a.all('[data-health-issue]').length===3);
  assert.match(text(a,'#main'),/Added by coach/);const got=a.received.join('\n');for(const x of ['PRIVATE','BEN-ONLY','"attention"','note_version','alerted_at','seen_at','seen_version',B])assert(!got.includes(x),'the client received '+x);
  assert.doesNotMatch(text(a,'#main'),/PRIVATE|\bseen\b/i);
  for(const x of [a,t]){const kept=JSON.stringify([{...x.w.localStorage},{...x.w.sessionStorage},x.w.PandaServices.get()]);assert.doesNotMatch(kept,/Sharp <b>pain|PRIVATE: |BEN-ONLY/);}
  // Coach looking at the client's page: nothing to press, and signing out clears it.
  await t.w.PandaServices.commit(s=>{s.preferences.role='client';s.preferences.client_id=A;},'x');t.w.PandaPortal.resetView(false);await t.go('#/health',()=>t.$('#main [data-health-issue]'));assert(!t.$('#main [data-action^="health-"]'));assert.doesNotMatch(text(t,'#main'),/PRIVATE/);
  // Arabic: no English of ours left, the client's words untouched.
  a.w.PandaExperience.set('language','ar');
  await until(()=>a.w.PandaExperience.get().language==='ar','Arabic');a.w.PandaPortal.render();await tick(50);const AR=a.w.PandaHealth.AR;assert(text(a,'#main').includes(AR[SAFETY]));
  const own=[...a.$('#main [data-health-root]').cloneNode(true).querySelectorAll('.health-note')].map(x=>x.textContent);assert(own.includes('Sharp <b>pain</b>\nwhen squatting'));
  const copy=a.$('#main [data-health-root]').cloneNode(true);copy.querySelectorAll('.health-note,[lang="en"]').forEach(x=>x.remove());assert.doesNotMatch(copy.textContent,/[A-Za-z]{2,}/,'English left: '+(copy.textContent.match(/[A-Za-z][A-Za-z ]+/)||[''])[0]);
  const guide=fs.readFileSync(path.join(root,'docs/DEPLOY.md'),'utf8');for(const [en,ar] of [...Object.entries(AR),...(now.draft?[[now.en,now.ar]]:[])])assert(guide.includes(`"${en}" → \`${ar}\``),'Not on the DRAFT list in DEPLOY.md: '+en);
  assert.equal(now.draft,false);assert(guide.includes('Approved by the business owner, 29 December 2026. Legal review still open.'));assert(guide.includes('> '+now.en)&&guide.includes('> '+now.ar),'the guide shows the current wording');
  // Signing out empties the page's memory of it.
  await a.w.PandaCloud.signOut();await until(()=>a.$('[data-auth-form="login"]'),'signed out');assert(!a.w.document.body.innerHTML.includes('Sharp &lt;b'));
  for(const x of windows)assert.deepEqual(x.errors||[],[]);
  pass('A client\'s browser receives no private note, no seen state and nothing of another client; nothing is kept in the browser or the export; the page is in Arabic (DRAFT, every string listed in DEPLOY.md)');
 }finally{await tick(250);for(const x of windows)x.close?.();await db.close();}
}
module.exports={sql,ui,helpers:{entry}};
