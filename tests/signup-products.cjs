// Website package mapping, final structure (migration 028): twelve starter/pro/elite slugs, the six
// level-* slugs kept active until the website has switched. Called from verify.cjs; each check reports
// through pass().
const assert=require('node:assert/strict');
const {helpers:{one,record,coachAccount,install}}=require('./client-intake.cjs');
const {helpers:{queue,signupHandler,signed,order,send,tokenOf,fromBrowser,zoneDay}}=require('./website-signup.cjs');
const MIGRATION='202611290028_signup_products_final.sql';
const TIERS=[['starter','essential'],['pro','nutrition_only'],['elite','coaching']],TERMS=[['1-month',30],['3-months',90],['6-months',180],['12-months',365]];
const LEVELS=['level-1-12-weeks','level-1-4-weeks','level-2-12-weeks','level-2-4-weeks','level-3-12-weeks','level-3-4-weeks'];

const rows=async db=>(await db.query('select slug,package_id,program_id,nutrition_id,cardio_id,checkin_day,access_days,active from panda_signup_products order by slug')).rows;
const expected=(plans={})=>TIERS.flatMap(([tier,package_id])=>TERMS.map(([term,access_days])=>({slug:tier+'-'+term,package_id,program_id:'plan_strength',nutrition_id:'nutrition_balanced',cardio_id:null,checkin_day:'Sunday',access_days,active:true,...plans[tier]})));
const bySlug=list=>Object.fromEntries(list.map(r=>[r.slug,r]));

async function sql({PGlite,bootstrap,migrations,root},pass){
 const text=migrations.find(([f])=>f===MIGRATION)?.[1];assert(text,'Migration 028 is missing');
 const before=migrations.filter(([f])=>f<MIGRATION),upTo030=migrations.filter(([f])=>f<'202612110031');

 // 1. Preflight: without 026 it stops and changes nothing.
 {
  const db=await install(PGlite,bootstrap,before.filter(([f])=>f<'202611160026'));
  await assert.rejects(()=>db.exec(text),/Migration 026 \(website signup\) is not installed; review migration 028/);await db.exec('rollback');
  assert.equal((await one(db,"select to_regclass('public.panda_signup_products') t")).t,null);await db.close();
  pass('Migration 028 aborts before changing anything when migration 026 is missing');
 }

 // 2. Fresh install: twelve new rows with 026's defaults, the six level rows untouched and still active.
 const old=await install(PGlite,bootstrap,before),levels=await rows(old);await old.close();
 assert.deepEqual(levels.map(r=>r.slug),[...LEVELS].sort());
 const db=await install(PGlite,bootstrap,upTo030),all=await rows(db),map=bySlug(all);  // as 028 leaves them, before 031
 assert.equal(all.length,18);assert.equal(all.filter(r=>r.active).length,18);
 for(const want of expected())assert.deepEqual(map[want.slug],want,want.slug);
 assert.deepEqual(all.filter(r=>r.slug.startsWith('level-')),levels);
 for(const slug of Object.keys(map))assert.equal((await one(db,'select panda_private.signup_product_problem(x) p from panda_signup_products x where slug=$1',[slug])).p,null,slug);
 await db.exec(text);assert.deepEqual(await rows(db),all);
 pass('Migration 028 adds the twelve starter/pro/elite products (essential, nutrition_only, coaching × 30/90/180/365 days, plan_strength, nutrition_balanced, Sunday, all usable); the six level-* rows are unchanged and stay active (18 active rows); a re-run changes nothing');

 // 3. A mapping the coach changed carries over to that tier; a re-run keeps edits to the new rows.
 {
  const up=await install(PGlite,bootstrap,before);
  const prog=(await one(up,"select id from panda_records where kind='programs' and data->>'status'='published' and coalesce(data->>'plan_type','')<>'cardio' and id<>'plan_strength' order by id limit 1")).id;
  const cardio=(await one(up,"select id from panda_records where kind='programs' and data->>'status'='published' and data->>'plan_type'='cardio' order by id limit 1")).id;
  await up.query("update panda_signup_products set program_id=$1,cardio_id=$2,checkin_day='Monday' where slug='level-3-12-weeks'",[prog,cardio]);
  await up.query("update panda_signup_products set checkin_day='Friday' where slug='level-2-4-weeks'");  // the 12-week row wins
  await up.exec(text);
  const got=await rows(up),want=expected({elite:{program_id:prog,cardio_id:cardio,checkin_day:'Monday'}});
  for(const w of want)assert.deepEqual(bySlug(got)[w.slug],w,w.slug);
  await up.query("update panda_signup_products set access_days=100,active=false where slug='elite-3-months'");
  await up.exec(text);
  assert.deepEqual({...bySlug(await rows(up))['elite-3-months']},{...bySlug(want)['elite-3-months'],access_days:100,active:false});
  await up.close();
  pass('On an existing install each tier copies the default plans, cardio plan and check-in day from its level-* 12-week row (so the coach’s changes carry over); a re-run never overwrites the coach’s edits to the new rows');
 }

 // 4. End to end: new slugs create clients with their package and period; old slugs still work.
 const run=queue();await coachAccount(db);
 const {handle}=await signupHandler(root,db,run);
 for(const [n,slug,pkg,days] of [[41,'elite-1-month','coaching',30],[42,'pro-12-months','nutrition_only',365],[43,'starter-3-months','essential',90],[44,'level-3-4-weeks','coaching',28]]){
  const made=await send(handle,signed(order(n,{slug})));
  assert.equal(made.status,201,slug+' '+JSON.stringify(made.body));assert.equal(made.body.package_id,pkg);
  const done=await send(handle,fromBrowser({action:'complete_setup',token:tokenOf(made.body.setup_url),password:'client-password-'+n}));
  assert.equal(done.status,200,JSON.stringify(done.body));assert.equal(done.body.access_expires_on,zoneDay('Asia/Colombo',days-1),slug);
  const c=(await record(db,'clients',(await one(db,'select user_id from panda_signups where order_ref=$1',['WEB-'+n])).user_id)).data;
  assert.equal(c.package_id,pkg);assert.equal(c.end_date,zoneDay('Asia/Colombo',days-1));
 }
 pass('Website orders with the new slugs create clients on their package whose access runs 30, 90 or 365 days from setup; an order with an old level-* slug still succeeds');

 // 5. After the documented deactivation: old slugs are refused, created orders still resolve.
 const queued=await send(handle,signed(order(45,{slug:'level-1-12-weeks'})));assert.equal(queued.status,201);
 await db.query("update public.panda_signup_products set active=false,updated_at=now() where slug like 'level-%'");
 assert.equal((await rows(db)).filter(r=>r.active).length,12);
 const late=await send(handle,signed(order(46,{slug:'level-1-12-weeks'})));assert.equal(late.status,422);assert.equal(late.body.code,'unknown_package');
 const replay=await send(handle,signed(order(45,{slug:'level-1-12-weeks'})));assert.equal(replay.body.code,'already_created');assert.equal(replay.body.setup_url,queued.body.setup_url);
 const resent=await send(handle,signed({action:'resend_setup',order_ref:'WEB-45'}));assert.equal(resent.status,201);
 const finished=await send(handle,fromBrowser({action:'complete_setup',token:tokenOf(resent.body.setup_url),password:'client-password-45'}));
 assert.equal(finished.status,200);assert.equal(finished.body.access_expires_on,zoneDay('Asia/Colombo',83));
 pass('After the documented deactivation of the level-* rows (12 active, 6 inactive), a new order with an old slug is 422 unknown_package, while an order created before it still replays, gets a new link and starts its 84-day period');
 await db.close();
}
module.exports={sql};
