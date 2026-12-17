// Migration 032: the intake consent is recorded (statement wording, language and time, set by the
// server on submission). Intakes submitted before 032 keep no record and show "Consent not
// recorded". Called from verify.cjs; each check reports through pass().
const assert=require('node:assert/strict');
const {browser:{portal,until,tick}}=require('./access-expiry.cjs');
const {helpers:{one,record,save,definition,plans,profile,coachAccount,install,blank,filled}}=require('./client-intake.cjs');
const {backend}=require('./intake-restore.cjs');
const MIGRATION='202612170032_intake_consent_record.sql',MARKER='-- Panda intake consent record (032).';
const id=n=>'00000000-0000-4000-9600-'+String(n).padStart(12,'0');
const ids={coach:'00000000-0000-4000-9000-000000000001',amy:id(1),bo:id(2),cy:id(3),di:id(4),ed:id(5),gia:id(6),hal:id(7),ivo:id(8),jon:id(9)};
const LABEL='Updated intake questionnaire';
const PATCHED=['panda_private.validate_client_intake(jsonb,boolean)','panda_private.guard_client_intake()','panda_private.check_coach_intake(jsonb,jsonb)','panda_private.intake_is_blank(jsonb)'];
const copy=x=>JSON.parse(JSON.stringify(x));
const longDate=v=>new Date(v).toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric'});

async function register(db,uid,p,status='onboarding'){
 await db.query('insert into auth.users(id) values($1)',[uid]);
 await db.query('select panda_register_client($1,$2,$3)',[uid,'client.'+uid.slice(-2),JSON.stringify(profile(uid,p,{status,name:'Client '+uid.slice(-1)}))]);
 await db.query('update panda_accounts set must_change_password=false where user_id=$1',[uid]);
}
const intake=async(db,uid)=>(await record(db,'client_intake',uid))?.data;
const write=async(db,actor,uid,data)=>{const r=await record(db,'client_intake',uid);return save(db,actor,[{kind:'client_intake',id:uid,data,revision:r?r.revision:0}],LABEL);};
const wording=async(db,lang)=>(await one(db,'select panda_private.intake_consent_wording($1) w',[lang])).w;
const defs=async db=>{const out={};for(const f of PATCHED)out[f]=await definition(db,f);return out;};
// What a portal loaded before 032 sent: the consent group had only health_data.
const legacy=(uid,status='submitted')=>({...filled(uid,status),consent:{health_data:true}});

async function sql({PGlite,bootstrap,migrations},pass){
 const text=migrations.find(([f])=>f===MIGRATION)?.[1];assert(text,'Migration 032 is missing');
 const byPrefix=prefix=>migrations.find(([f])=>f.startsWith(prefix))[1];
 const before=migrations.filter(([f])=>f<MIGRATION);

 // 1. Preflight: without 025, or with 025's patch undone by a 023 re-run, 032 stops and changes nothing.
 {
  const db=await install(PGlite,bootstrap,migrations.filter(([f])=>f<'202611150025'));
  const was=await definition(db,'panda_private.validate_client_intake(jsonb,boolean)');
  await assert.rejects(()=>db.exec(text),/Migration 025 \(coach intake rule\) is not installed; review migration 032/);await db.exec('rollback');
  assert.equal(await definition(db,'panda_private.validate_client_intake(jsonb,boolean)'),was);
  assert.equal((await one(db,"select to_regprocedure('panda_private.intake_consent_wording(text)') f")).f,null);await db.close();
  const db2=await install(PGlite,bootstrap,before);await db2.exec(byPrefix('202611130023'));
  await assert.rejects(()=>db2.exec(text),/guard_client_intake\(\) lacks the 025 patch/);await db2.exec('rollback');
  assert(!(await definition(db2,'panda_private.validate_client_intake(jsonb,boolean)')).includes(MARKER));await db2.close();
  pass('Migration 032 aborts before changing anything when 025 is missing or its patch was undone by a 023 re-run');
 }

 // 2. Upgrade: an intake submitted before 032 is not rewritten and gets no consent record.
 const db=await install(PGlite,bootstrap,before);
 try{
 await coachAccount(db);const full=await plans(db,'coaching');
 for(const uid of [ids.amy,ids.bo,ids.cy,ids.di])await register(db,uid,full);await register(db,ids.ed,full,'active');
 await write(db,ids.amy,ids.amy,legacy(ids.amy));
 const old=await record(db,'client_intake',ids.amy);assert.deepEqual(old.data.consent,{health_data:true});
 const oldDefs=await defs(db);
 await db.exec(text);
 assert.deepEqual(await record(db,'client_intake',ids.amy),old);
 const fresh=await defs(db);
 for(const f of PATCHED){assert.equal(fresh[f].split(MARKER).length,2,f);assert.notEqual(fresh[f],oldDefs[f],f);}
 const guard=fresh['panda_private.guard_client_intake()'];
 for(const keep of ['-- Panda client intake: coach may change the status only (025).','-- Panda website signup: measurements are required to submit the intake (026).',"perform panda_private.validate_client_intake(new.data,next_status='submitted');"])assert(guard.includes(keep),'guard lost '+keep);
 assert(guard.indexOf(MARKER)>guard.indexOf(`new.data:=new.data-'submitted_at'-'submitted_profile'-'health_flag';`));
 for(const role of ['anon','authenticated'])for(const f of ['panda_private.intake_consent_wording(text)','panda_private.intake_consent_record(jsonb,jsonb,boolean)','panda_private.check_coach_consent(jsonb,jsonb)'])
  assert.equal((await one(db,'select has_function_privilege($1,$2,$3) ok',[role,f,'execute'])).ok,false,role+' '+f);
 // Re-runs: 032 alone changes nothing; after 023 (or 025) is re-run, 025 → 026 → 032 restores every function.
 await db.exec(text);assert.deepEqual(await defs(db),fresh);
 await db.exec(byPrefix('202611150025'));assert(!(await definition(db,'panda_private.check_coach_intake(jsonb,jsonb)')).includes(MARKER));
 await db.exec(text);assert.deepEqual(await defs(db),fresh);
 for(const prefix of ['202611130023','202611150025','202611160026','202612170032'])await db.exec(byPrefix(prefix));
 assert.deepEqual(await defs(db),fresh);assert.deepEqual(await record(db,'client_intake',ids.amy),old);
 pass('Migration 032 patches validate_client_intake, guard_client_intake, check_coach_intake and intake_is_blank once each (023, 025 and 026 rules kept), rewrites no intake, re-runs without changes, and survives a 023 → 025 → 026 → 032 re-run');

 // 3. Submitting records the statement in the client's language and the submission time; whatever
 //    the caller sends for the wording or the time is discarded.
 const en=await wording(db,'en'),ar=await wording(db,'ar');
 assert.equal(en,'I consent to Train With Panda storing my health information and progress photos, and using them to plan and adjust my coaching.');
 assert(ar&&/[؀-ۿ]/.test(ar));assert.equal(await wording(db,'fr'),null);assert.equal(await wording(db,null),null);
 const forged={wording:'I agree to anything',given_at:'2020-01-01T00:00:00Z'};
 const draft=filled(ids.bo,'draft');Object.assign(draft.consent,forged);await write(db,ids.bo,ids.bo,draft);
 let x=await intake(db,ids.bo);assert.deepEqual(x.consent,{health_data:true,language:'en',wording:null,given_at:null});
 const sub=filled(ids.bo);Object.assign(sub.consent,forged);await write(db,ids.bo,ids.bo,sub);
 x=await intake(db,ids.bo);assert.equal(x.consent.wording,en);assert.equal(x.consent.language,'en');assert.equal(x.consent.given_at,x.submitted_at);assert(x.submitted_at);
 const arabic=filled(ids.cy);arabic.consent.language='ar';await write(db,ids.cy,ids.cy,arabic);
 x=await intake(db,ids.cy);assert.equal(x.consent.wording,ar);assert.equal(x.consent.language,'ar');assert.equal(x.consent.given_at,x.submitted_at);
 pass('Submitting records the exact statement for the client\'s language (en or ar) and the submission time; a draft records neither; wording or a date sent by the client is discarded');

 // 4. A page loaded before 032 (no language) cannot submit: it showed the old statement.
 await assert.rejects(()=>write(db,ids.di,ids.di,legacy(ids.di)),/The consent statement has changed\. Reload the page, read it and tick it again before you submit\./);
 const other=filled(ids.di);other.consent.language='fr';await assert.rejects(()=>write(db,ids.di,ids.di,other),/consent statement has changed/);
 assert.equal(await intake(db,ids.di),undefined);
 await write(db,ids.di,ids.di,legacy(ids.di,'draft'));x=await intake(db,ids.di);
 assert.deepEqual(x.consent,{health_data:true,language:null,wording:null,given_at:null});assert.equal(x.status,'draft');
 // Without consent, the existing message still applies.
 const none=filled(ids.di);none.consent={health_data:null,language:null,wording:null,given_at:null};await assert.rejects(()=>write(db,ids.di,ids.di,none),/Agree to the health information consent before submitting/);
 const bad=filled(ids.di,'draft');bad.consent.language='de';await assert.rejects(()=>write(db,ids.di,ids.di,bad),/Invalid consent language/);
 pass('A submission without a known language (a page loaded before 032) is refused and nothing is stored; such a page can still save drafts; no tick still gives the existing message');

 // 5. The coach: reopening keeps the recorded consent; the record cannot be forged or changed.
 const bo=await record(db,'client_intake',ids.bo);
 for(const [edit,message] of [
  [c=>{c.wording='Edited';},/The coach cannot change the consent wording the client agreed to\./],
  [c=>{c.wording=null;},/cannot change the consent wording/],
  [c=>{c.given_at='2020-01-01T00:00:00Z';},/The coach cannot change the consent date\./],
  [c=>{c.language='ar';},/The coach cannot change intake answers \(health information consent\)/],
  [c=>{c.health_data=false;},/cannot change intake answers \(health information consent\)/]]){
  const d=copy(bo.data);d.status='reopened';edit(d.consent);await assert.rejects(()=>write(db,ids.coach,ids.bo,d),message);
 }
 assert.deepEqual(await record(db,'client_intake',ids.bo),bo);
 const omitted=copy(bo.data);omitted.status='reopened';delete omitted.consent.wording;delete omitted.consent.given_at;await write(db,ids.coach,ids.bo,omitted);
 x=await intake(db,ids.bo);assert.equal(x.status,'reopened');assert.deepEqual(x.consent,bo.data.consent);
 // The client's drafts keep the last recorded consent; resubmitting records it again.
 const again=filled(ids.bo,'draft');again.consent={health_data:null,language:null,wording:null,given_at:null};await write(db,ids.bo,ids.bo,again);
 x=await intake(db,ids.bo);assert.equal(x.status,'reopened');assert.equal(x.consent.given_at,bo.data.consent.given_at);assert.equal(x.consent.wording,en);
 await write(db,ids.bo,ids.bo,filled(ids.bo));x=await intake(db,ids.bo);
 assert.equal(x.status,'submitted');assert.equal(x.consent.given_at,x.submitted_at);assert.equal(x.consent.wording,en);
 // New intakes opened by the coach: the empty skeleton in either shape; never a consent record.
 await assert.rejects(()=>write(db,ids.coach,ids.ed,{...blank(ids.ed),status:'reopened',consent:{health_data:null,language:null,wording:null,given_at:'2020-01-01T00:00:00Z'}}),/The coach cannot change the consent date\./);
 await assert.rejects(()=>write(db,ids.coach,ids.ed,{...blank(ids.ed),status:'reopened',consent:{health_data:null,language:'en',wording:null,given_at:null}}),/The coach cannot fill in intake answers/);
 await write(db,ids.coach,ids.ed,{...blank(ids.ed),status:'reopened'});
 assert.deepEqual((await intake(db,ids.ed)).consent,{health_data:null,language:null,wording:null,given_at:null});
 pass('The coach can reopen an intake (the recorded consent is kept, also when the fields are left out) but cannot change the consent wording, date, language or tick, and can open an empty intake in either skeleton; the client\'s drafts keep the last record and a resubmission records it again');

 // 6. An intake submitted before 032: reopening adds no record; resubmitting records the new consent.
 const amy=copy(old.data);amy.status='reopened';await write(db,ids.coach,ids.amy,amy);
 x=await intake(db,ids.amy);assert.equal(x.status,'reopened');assert.deepEqual(x.consent,{health_data:true,language:null,wording:null,given_at:null});assert.equal(x.submitted_at,old.data.submitted_at);
 await write(db,ids.amy,ids.amy,filled(ids.amy));x=await intake(db,ids.amy);
 assert.equal(x.consent.wording,en);assert.equal(x.consent.given_at,x.submitted_at);assert.notEqual(x.submitted_at,old.data.submitted_at);
 pass('An intake submitted before 032 keeps no consent date or wording when the coach reopens it, and gets a full consent record when the client resubmits');
 }finally{await db.close();}
}

async function ui({PGlite,bootstrap,migrations},html,pass){
 const db=await install(PGlite,bootstrap,migrations);
 await coachAccount(db);const full=await plans(db,'coaching');
 for(const uid of [ids.gia,ids.hal,ids.ivo,ids.jon])await register(db,uid,full);
 // gia and hal have answered everything but consent; ivo submitted before 032; jon has a blank draft.
 for(const uid of [ids.gia,ids.hal])await write(db,uid,uid,{...filled(uid,'draft'),consent:{health_data:null,language:null,wording:null,given_at:null}});
 await write(db,ids.ivo,ids.ivo,filled(ids.ivo));await write(db,ids.jon,ids.jon,blank(ids.jon));
 // A record stored before 032: triggers off, so the stored consent is exactly the old shape.
 await db.exec(`set session_replication_role=replica;update panda_records set data=jsonb_set(data,'{consent}','{"health_data":true}') where kind='client_intake' and id='${ids.ivo}';set session_replication_role=origin;`);
 assert.deepEqual((await intake(db,ids.ivo)).consent,{health_data:true});
 const en=await wording(db,'en'),ar=await wording(db,'ar');
 const windows=[];
 const session=async(uid,login)=>{
  const t=portal(html),saves=[],route=backend(db,saves,uid);await tick(150);windows.push(t);
  t.w.fetch=async(url,options={})=>{const u=new URL(url),body=options.body?JSON.parse(options.body):undefined;const [status,data]=await route(u.pathname+u.search,body);return {ok:status<300,status,text:async()=>data===undefined?'':JSON.stringify(data)};};
  await until(()=>t.w.document.querySelector('[data-auth-form="login"]'),'login form');
  const f=t.w.document.querySelector('[data-auth-form="login"]');f.querySelector('[name="username"]').value=login;f.querySelector('[name="password"]').value='correct-password';
  f.dispatchEvent(new t.w.Event('submit',{bubbles:true,cancelable:true}));
  const d=t.w.document;
  return Object.assign(t,{d,$:s=>d.querySelector(s),form:()=>d.querySelector('[data-form="intake"]'),
   consent:()=>d.querySelector('[data-form="intake"] [name="consent"]'),
   tickConsent(){const n=this.consent();n.checked=true;for(const type of ['input','change'])n.dispatchEvent(new t.w.Event(type,{bubbles:true}));},
   modal:()=>d.querySelector('#modal').open?d.querySelector('#modal-content'):null});
 };
 try{
 // 1. The page and the database hold the same statement; the Arabic one is the dictionary's.
 let t=await session(ids.gia,'client.'+ids.gia.slice(-2));
 const I=t.w.PandaIntake;
 assert.equal(I.CONSENT.en,en);assert.equal(I.CONSENT.ar,ar);
 assert.equal(t.w.PandaI18n.dictionary[I.CONSENT.en],I.CONSENT.ar);assert.equal(t.w.PandaI18n.dictionary[I.CONSENT_NOTE.en],I.CONSENT_NOTE.ar);
 assert.equal(I.CONSENT_NOTE.en,'To ask for your data to be removed, contact your coach.');
 pass('The portal shows the same consent statement the database records, in English and Arabic (the Arabic is the dictionary translation the page displays)');

 // 2. The last step: the statement, the note below it in small muted text, unticked; submit records it.
 await until(()=>t.form()&&Number(t.form().dataset.step)===5,'gia at the last step');
 const box=t.consent();assert.equal(box.checked,false);assert.equal(box.closest('label').textContent.trim(),en);
 const note=box.closest('fieldset').querySelector('.intake-consent-note');assert(note.classList.contains('caption'));assert.equal(note.textContent.trim(),'To ask for your data to be removed, contact your coach.');
 assert.doesNotMatch(t.$('#main').textContent,/I agree that my coach may store|at any time/);
 t.$('[data-action="intake-submit"]').click();await until(()=>t.form()?.querySelector('.form-error')?.textContent,'consent required');
 assert.match(t.form().querySelector('.form-error').textContent,/Health information consent \(step 6\)/);assert.equal((await intake(db,ids.gia)).status,'draft');
 t.tickConsent();t.$('[data-action="intake-submit"]').click();await until(()=>t.$('.intake-locked'),'gia submitted');
 let x=await intake(db,ids.gia);assert.equal(x.status,'submitted');assert.deepEqual(x.consent,{health_data:true,language:'en',wording:en,given_at:x.submitted_at});
 assert.deepEqual(t.errors,[]);t.close();
 pass('The last step shows the consent statement with the removal note below it in small muted text; submit is blocked until it is ticked, then the exact wording and time are stored');

 // 3. In Arabic the client sees the Arabic statement, and that is what is recorded.
 t=await session(ids.hal,'client.'+ids.hal.slice(-2));
 await until(()=>t.form()&&Number(t.form().dataset.step)===5,'hal at the last step');
 t.w.PandaExperience.set('language','ar');await until(()=>t.consent()?.closest('label').textContent.trim()===ar,'Arabic statement');
 assert.equal(t.consent().closest('fieldset').querySelector('.intake-consent-note').textContent.trim(),I.CONSENT_NOTE.ar);
 t.tickConsent();t.$('[data-action="intake-submit"]').click();await until(()=>t.$('.intake-locked'),'hal submitted');
 x=await intake(db,ids.hal);assert.deepEqual(x.consent,{health_data:true,language:'ar',wording:ar,given_at:x.submitted_at});
 assert.deepEqual(t.errors,[]);t.close();
 pass('A client using the portal in Arabic sees the Arabic statement and note, and the Arabic wording is what is recorded');

 // 4. The coach's view: date and wording; "Consent not recorded" with the note; not given yet.
 t=await session(ids.coach,'coach');
 await until(()=>t.w.PandaServices.online&&t.w.PandaServices.get()?.client_intake?.length===4,'coach state');
 const view=async uid=>{t.w.location.hash='#/clients';await until(()=>t.$(`[data-client-row="${uid}"] [data-action="client-intake"]`),'clients page');
  t.$('#modal [data-action="close"]')?.click();
  t.$(`[data-client-row="${uid}"] [data-action="client-intake"]`).click();await until(()=>t.modal()?.textContent.includes('Client '+uid.slice(-1))&&t.modal().querySelector('[data-intake-consent]'),'intake modal');
  return t.modal();};
 let m=await view(ids.gia);const given=m.querySelector('[data-intake-consent]');
 const gia=await intake(db,ids.gia);
 assert.equal(given.dataset.intakeConsent,'given');assert.equal(given.querySelector('strong').textContent,'Consent given on '+longDate(gia.consent.given_at));
 assert.match(longDate(gia.consent.given_at),/^\d{1,2} [A-Z][a-z]+ \d{4}$/);
 assert.equal(given.querySelector('blockquote').textContent,en);
 assert.deepEqual([...m.querySelectorAll('.intake-summary h3')].map(h=>h.textContent).at(-1),'Consent');
 assert.doesNotMatch(m.querySelector('.intake-summary:nth-last-child(2)')?.textContent||'',/Health information consent/);
 m=await view(ids.hal);const q=m.querySelector('[data-intake-consent="given"] blockquote');assert.equal(q.textContent,ar);assert.equal(q.getAttribute('lang'),'ar');assert.equal(q.getAttribute('dir'),'rtl');
 m=await view(ids.ivo);const legacyView=m.querySelector('[data-intake-consent]');
 assert.equal(legacyView.dataset.intakeConsent,'not-recorded');
 assert.equal(legacyView.textContent.trim(),'Consent not recorded. At submission the client ticked an earlier statement covering health information only. No wording or date was saved.');
 assert.doesNotMatch(legacyView.textContent,/\d{4}/);
 m=await view(ids.jon);assert.equal(m.querySelector('[data-intake-consent]').dataset.intakeConsent,'pending');assert.match(m.textContent,/Consent not given yet\./);
 // In Arabic the stored English wording is still shown as stored, not translated.
 t.w.PandaExperience.set('language','ar');m=await view(ids.gia);await tick(80);
 assert.equal(m.querySelector('[data-intake-consent="given"] blockquote').textContent,en);
 t.w.PandaExperience.set('language','en');
 assert.deepEqual(t.errors,[]);
 pass('The coach sees "Consent given on <date>" with the exact wording (shown as stored, also in Arabic mode), "Consent not recorded" with the note for an intake submitted before 032, and "not given yet" for a draft');

 // 5. The coach reopens the old intake: the client must tick the new statement, which is then recorded.
 m=await view(ids.ivo);m.querySelector('[data-action="client-intake-reopen"]').click();await until(()=>t.modal()?.querySelector('[data-intake-coach="reopened"]'),'ivo reopened');
 assert.equal(t.modal().querySelector('[data-intake-consent]').dataset.intakeConsent,'not-recorded');
 t.close();
 t=await session(ids.ivo,'client.'+ids.ivo.slice(-2));
 t.w.location.hash='#/intake';await until(()=>t.form(),'ivo form');
 t.$('[data-action="intake-step"][data-step="5"]').click();await until(()=>t.form()&&Number(t.form().dataset.step)===5&&t.consent(),'ivo last step');
 assert.equal(t.consent().checked,false);
 t.tickConsent();t.$('[data-action="intake-submit"]').click();await until(()=>t.$('.intake-locked'),'ivo resubmitted');
 x=await intake(db,ids.ivo);assert.deepEqual(x.consent,{health_data:true,language:'en',wording:en,given_at:x.submitted_at});
 assert.deepEqual(t.errors,[]);
 pass('After the coach reopens an intake submitted before 032, the consent box starts unticked; the client ticks the new statement and resubmitting records it');
 }finally{for(const w of windows)w.close();await db.close();}
}
module.exports={sql,ui};
