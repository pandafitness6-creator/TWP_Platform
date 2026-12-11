// Website mapping for the coach and the retired level-* products (migration 031): the coach-only
// read function, the deactivation, website orders after it, and the read-only lines on the Packages
// page. Called from verify.cjs; each check reports through pass().
const assert=require('node:assert/strict');
const {browser:{portal,until,tick}}=require('./access-expiry.cjs');
const {helpers:{as,one,plans,profile,coachAccount,install}}=require('./client-intake.cjs');
const {helpers:{queue,signupHandler,signed,order,send}}=require('./website-signup.cjs');
const {backend}=require('./intake-restore.cjs');
const MIGRATION='202612110031_signup_mapping.sql';
const COACH='00000000-0000-4000-9000-000000000001',CLIENT='00000000-0000-4000-9310-000000000001';
const LEVELS=['level-1-12-weeks','level-1-4-weeks','level-2-12-weeks','level-2-4-weeks','level-3-12-weeks','level-3-4-weeks'];
const rows=async db=>(await db.query('select slug,package_id,program_id,nutrition_id,cardio_id,checkin_day,access_days,active,updated_at from panda_signup_products order by slug')).rows;
const active=async db=>(await db.query('select slug from panda_signup_products where active order by slug')).rows.map(r=>r.slug);

async function sql({PGlite,bootstrap,migrations,root},pass){
 const text=migrations.find(([f])=>f===MIGRATION)?.[1];assert(text,'Migration 031 is missing');
 const before=migrations.filter(([f])=>f<MIGRATION);

 // 1. Preflight: without the twelve products of 028 it stops and changes nothing.
 {
  const db=await install(PGlite,bootstrap,before.filter(([f])=>f<'202611290028'));const was=await rows(db);
  await assert.rejects(()=>db.exec(text),/Migration 028 \(the twelve website products\) is not installed; review migration 031/);await db.exec('rollback');
  assert.equal((await one(db,"select to_regprocedure('public.panda_signup_mapping()') f")).f,null);assert.deepEqual(await rows(db),was);await db.close();
  pass('Migration 031 aborts before changing anything when migration 028 is missing');
 }

 // 2. Fresh install: the twelve products active, the six level-* rows kept but inactive.
 const db=await install(PGlite,bootstrap,migrations),all=await rows(db);
 assert.equal(all.length,18);
 assert.deepEqual(await active(db),all.map(r=>r.slug).filter(s=>!s.startsWith('level-')));
 assert.equal((await active(db)).length,12);
 assert.deepEqual(all.filter(r=>!r.active).map(r=>r.slug),LEVELS);
 const settled=await rows(db);await db.exec(text);assert.deepEqual(await rows(db),settled);
 pass('Migration 031 deactivates the six level-* products (kept, not deleted) and leaves the twelve starter/pro/elite products active; a re-run changes nothing');

 // 3. Only the coach reads the mapping, through the function; the table stays closed.
 await coachAccount(db);
 await db.query('insert into auth.users(id) values($1)',[CLIENT]);
 await db.query('select panda_register_client($1,$2,$3)',[CLIENT,'client.map',JSON.stringify(profile(CLIENT,await plans(db,'coaching')))]);
 await db.query('update panda_accounts set must_change_password=false where user_id=$1',[CLIENT]);
 const mapped=await as(db,COACH,async()=>(await db.query('select * from panda_signup_mapping()')).rows);
 assert.deepEqual(mapped,all.map(r=>({slug:r.slug,package_id:r.package_id,active:r.active})).sort((a,b)=>a.package_id.localeCompare(b.package_id)||a.slug.localeCompare(b.slug)));
 await assert.rejects(()=>as(db,CLIENT,()=>db.query('select * from panda_signup_mapping()')),/Coach access required/);
 await assert.rejects(()=>as(db,COACH,()=>db.query('select * from panda_signup_products')),/permission denied/);
 await db.exec('set role anon');await assert.rejects(()=>db.query('select * from panda_signup_mapping()'),/permission denied/);await db.exec('reset role');
 await db.query('update panda_accounts set must_change_password=true where user_id=$1',[COACH]);
 await assert.rejects(()=>as(db,COACH,()=>db.query('select * from panda_signup_mapping()')),/Coach access required/);
 await db.query('update panda_accounts set must_change_password=false where user_id=$1',[COACH]);
 const fn=await one(db,"select prosecdef,proconfig from pg_proc where oid='public.panda_signup_mapping()'::regprocedure");
 assert.equal(fn.prosecdef,true);assert.deepEqual(fn.proconfig,['search_path=""']);
 pass('panda_signup_mapping() returns slug, package and active for every row to the coach only; a client, an anonymous caller and a coach who must still change their password are refused, and nobody signed in can read panda_signup_products directly');
 await db.close();

 // 4. Existing project: only rows still as 026 seeded them (and still active) are deactivated.
 {
  const up=await install(PGlite,bootstrap,before);
  await up.query("update panda_signup_products set package_id='coaching' where slug='level-2-4-weeks'");   // remapped by hand
  await up.query("update panda_signup_products set access_days=90 where slug='level-1-12-weeks'");       // changed by hand
  await up.query("update panda_signup_products set active=false where slug='level-3-4-weeks'");          // already retired
  await up.query("update panda_signup_products set program_id='plan_strength',checkin_day='Monday' where slug='level-3-12-weeks'"); // plans edited: still the same product
  const was=await rows(up);
  await up.exec(text);
  const now=Object.fromEntries((await rows(up)).map(r=>[r.slug,r])),old=Object.fromEntries(was.map(r=>[r.slug,r]));
  for(const slug of ['level-2-4-weeks','level-1-12-weeks','level-3-4-weeks'])assert.deepEqual(now[slug],old[slug],slug);
  for(const slug of ['level-1-4-weeks','level-2-12-weeks','level-3-12-weeks']){const {active:a,updated_at:u,...rest}=now[slug],{active:b,updated_at:v,...prev}=old[slug];assert.equal(a,false,slug);assert.equal(b,true,slug);assert.deepEqual(rest,prev,slug);assert(u>=v,slug);}
  assert.deepEqual(Object.values(now).filter(r=>!r.slug.startsWith('level-')),was.filter(r=>!r.slug.startsWith('level-')));
  const settledUp=await rows(up);await up.exec(text);assert.deepEqual(await rows(up),settledUp);
  await up.close();
  pass('On an existing project migration 031 deactivates only level-* rows still mapped as 026 seeded them (edited plans or check-in day do not count as a change); a remapped or changed row stays active, an inactive one is untouched, the twelve products are untouched, and a re-run changes nothing');
 }

 // 5. Website orders: a level-* slug is refused after 031, orders created before it still resolve.
 {
  const up=await install(PGlite,bootstrap,before),run=queue();await coachAccount(up);
  const {handle}=await signupHandler(root,up,run);
  const old=await send(handle,signed(order(61,{slug:'level-3-4-weeks'})));assert.equal(old.status,201,JSON.stringify(old.body));
  await up.exec(text);
  const late=await send(handle,signed(order(62,{slug:'level-3-12-weeks'})));assert.equal(late.status,422);assert.equal(late.body.code,'unknown_package');
  const replay=await send(handle,signed(order(61,{slug:'level-3-4-weeks'})));assert.equal(replay.body.code,'already_created');assert.equal(replay.body.setup_url,old.body.setup_url);
  assert.equal((await one(up,"select slug,package_id,access_days from panda_signups where order_ref='WEB-61'")).slug,'level-3-4-weeks');
  const fresh=await send(handle,signed(order(63,{slug:'elite-1-month'})));assert.equal(fresh.status,201);assert.equal(fresh.body.package_id,'coaching');
  await up.close();
  pass('After migration 031 a new order with a level-* slug is 422 unknown_package; an order created with one before it still replays with its setup link and keeps its signup row; starter/pro/elite orders are unaffected');
 }
}

// --- Browser: the coach's Packages page -------------------------------------------------------------
async function session(html,db,mapping){
 const t=portal(html),route=backend(db,[],COACH);await tick(150);
 t.w.fetch=async(url,options={})=>{const u=new URL(url),body=options.body?JSON.parse(options.body):undefined;
  const [status,data]=u.pathname==='/rest/v1/rpc/panda_signup_mapping'?await mapping():await route(u.pathname+u.search,body);
  return {ok:status<300,status,text:async()=>data===undefined?'':JSON.stringify(data)};};
 await until(()=>t.w.document.querySelector('[data-auth-form="login"]'),'login form');
 const f=t.w.document.querySelector('[data-auth-form="login"]');f.querySelector('[name="username"]').value='coach';f.querySelector('[name="password"]').value='correct-password';
 f.dispatchEvent(new t.w.Event('submit',{bubbles:true,cancelable:true}));
 await until(()=>t.w.PandaServices?.online,'coach signed in');
 return t;
}
const card=(w,name)=>[...w.document.querySelectorAll('#main .panel')].find(p=>p.querySelector('h2,h3')?.textContent.trim()===name);
const tiers=el=>[...el.querySelectorAll('[data-website-tier]')].map(x=>[...x.children].map(c=>c.textContent).join(' ').replace(/\s+/g,' ').trim());

async function ui({PGlite,bootstrap,migrations},html,pass){
 const db=await install(PGlite,bootstrap,migrations);await coachAccount(db);
 // A package nothing on the website maps to.
 await db.query(`insert into panda_records(kind,id,data) values('packages','studio_only','{"id":"studio_only","name":"Studio Only","weeks":4,"price":null,"currency":"AED","features":["library"]}'::jsonb)`);
 // One level-3 row still active, to show a tier with a mix of active and inactive slugs.
 await db.query("update panda_signup_products set active=true where slug='level-3-12-weeks'");
 let calls=0;
 const t=await session(html,db,async()=>{calls++;return [200,await as(db,COACH,async()=>(await db.query('select * from panda_signup_mapping()')).rows)];});
 const {w}=t;
 try{
  w.location.hash='#/packages';
  await until(()=>card(w,'Elite')?.querySelector('[data-website-tier]'),'mapping on the Packages page');
  const elite=card(w,'Elite'),starter=card(w,'Starter'),pro=card(w,'Pro'),studio=card(w,'Studio Only');
  assert.deepEqual(tiers(elite),['Website tier: Elite elite-1-month, elite-3-months, elite-6-months, elite-12-months','Website tier: Level 3 level-3-4-weeks (inactive), level-3-12-weeks']);
  assert.deepEqual(tiers(starter),['Website tier: Starter starter-1-month, starter-3-months, starter-6-months, starter-12-months','Website tier: Level 1 · inactive level-1-4-weeks, level-1-12-weeks']);
  assert.deepEqual(tiers(pro),['Website tier: Pro pro-1-month, pro-3-months, pro-6-months, pro-12-months','Website tier: Level 2 · inactive level-2-4-weeks, level-2-12-weeks']);
  assert.deepEqual(tiers(studio),['Not sold on the website']);
  for(const c of [elite,studio]){
   const block=c.querySelector('.website-mapping');
   assert(/READ-ONLY/.test(block.textContent));
   assert(block.textContent.includes('This comes from the website. Renaming this package does not change what buyers get — it only changes what clients see.'));
   assert.equal(block.querySelectorAll('input,select,textarea,button').length,0,'the mapping has no controls');
  }
  assert(elite.querySelector('[data-action="package-edit"]'),'package stays editable');
  assert.equal(calls,1);
  pass('Packages page: under each package a read-only line per website tier, derived from the slug without its duration (Elite, Level 3), slugs listed shortest first, inactive slugs and tiers marked; "Not sold on the website" when nothing maps to it; the note about renaming; no controls, and the package itself stays editable');

  // The mapping follows a rename: it is keyed by package id, not by name.
  await w.PandaServices.entity('packages',{...w.PandaServices.get().packages.find(p=>p.id==='coaching'),name:'Elite Coaching'});w.PandaPortal.render();
  await until(()=>card(w,'Elite Coaching'),'renamed card');
  assert.deepEqual(tiers(card(w,'Elite Coaching'))[0],'Website tier: Elite elite-1-month, elite-3-months, elite-6-months, elite-12-months');
  pass('Renaming a package in the portal keeps its website mapping line (the mapping is read by package id)');
 }finally{await tick(300);t.close();}

 // Before migration 031 (no function) the page says so instead of failing.
 const t2=await session(html,db,async()=>[404,{code:'PGRST202',message:'Could not find the function public.panda_signup_mapping'}]);
 try{
  t2.w.location.hash='#/packages';
  await until(()=>/could not be loaded/.test(card(t2.w,'Studio Only')?.textContent||''),'mapping error');
  assert(/migration 031/.test(card(t2.w,'Studio Only').textContent));
  assert(card(t2.w,'Studio Only').querySelector('[data-action="package-edit"]'));
  pass('Without migration 031 the Packages page reports that the website mapping could not be loaded (naming migration 031) and the packages stay editable');
 }finally{await tick(300);t2.close();await db.close();}
}
module.exports={sql,ui};
