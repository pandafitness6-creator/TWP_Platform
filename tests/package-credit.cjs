// Another package: unused days become credit by the money paid (migration 051, panda-signup, 25-access.js). The database part
// sends real signed requests through the Edge Function's handler. Called from verify.cjs; each check reports through pass().
const assert=require('node:assert/strict');
const {helpers:{as,one,record}}=require('./client-intake.cjs');
const {helpers:{signup,fromBrowser,send,tokenOf}}=require('./website-signup.cjs');
const {browser:{portal,until,tick,clientPage}}=require('./access-expiry.cjs');
const {backend}=require('./intake-restore.cjs');
const {helpers:{shop,day}}=require('./access-renewals.cjs');
const M50='202612310050_access_renewals.sql',M51='202612310051_package_credit.sql',COACH='00000000-0000-4000-9000-000000000001';
const rpc=(db,f,...a)=>as(db,COACH,async()=>(await one(db,`select ${f}(${a.map((_,i)=>'$'+(i+1)).join(',')}) r`,a)).r).catch(e=>{e.message+=' · '+f+' '+a.join();throw e;});
const refused=(promise,code)=>assert.rejects(promise,e=>{assert.equal(e.code,code,e.message);return true;});
const S1={slug:'starter-1-month',amount:500},S3={slug:'starter-3-months',amount:1495},S12={slug:'starter-12-months',amount:4380},P1={slug:'pro-1-month',amount:900},E1={slug:'elite-1-month',amount:1500},E3={slug:'elite-3-months',amount:4050};
const NAMES={essential:'Starter',nutrition_only:'Pro',coaching:'Elite'};

// A portal with the switches of a test on. `later` is the clock: the same client some days later, without a line in the history.
async function rules(env,...on){
 const t=await shop(env),{db}=t;await t.switches(true,true);for(const name of on)await t.run(()=>one(db,'select panda_private.access_switch($1,true)',[name]));
 const later=async(uid,n)=>{await db.exec('alter table panda_records disable trigger panda_client_access_written');
  await db.query("update panda_records set data=data||jsonb_build_object('access_expires_on',((data->>'access_expires_on')::date-$2::int)::text,'start_date',((data->>'start_date')::date-$2::int)::text,'end_date',((data->>'end_date')::date-$2::int)::text) where kind='clients' and id=$1",[uid,n]);
  await db.exec('alter table panda_records enable trigger panda_client_access_written');
  await db.query("update panda_private.access_history set at=at-$2::int*interval '1 day',before=before-$2::int,after=after-$2::int,parts=case when jsonb_typeof(parts)='array' then (select coalesce(jsonb_agg(x||jsonb_build_object('from',(x->>'from')::date-$2::int,'to',(x->>'to')::date-$2::int) order by i),'[]') from jsonb_array_elements(parts) with ordinality e(x,i)) else parts end where client_id=$1",[uid,n]);};
 const pack=async uid=>NAMES[(await record(db,'clients',uid)).data.package_id];
 // The days that are left, today included, as [package, days, order].
 const left=async uid=>{const s=(await one(db,'select panda_private.access_state($1) s',[uid])).s;return s.parts.map(p=>[NAMES[p.pkg||s.pkg],Math.round((Date.parse(p.to)-Date.parse(p.from))/864e5)+1,p.ref||null]);};
 const row=ref=>one(db,'select state,reason,change from panda_private.access_orders where order_ref=$1',[ref]);
 return {...t,later,pack,left,row,tickNow:()=>t.run(async()=>(await one(db,'select panda_private.access_tick() n')).n)};
}

async function sql(env,pass){
 await Promise.all([examples(env,pass),order(env,pass),money(env,pass),coach(env,pass),database(env,pass)]);
}

// The three examples that the owner approved, in AED.
async function examples(env,pass){
 const t=await rules(env,'credit'),{db}=t;
 const a=await t.client('A-1','a@example.com',S3);await t.later(a,30);assert.deepEqual(await t.left(a),[['Starter',60,'A-1']]);
 const up=await t.buy('A-2','a@example.com',E1);
 assert.deepEqual([up.status,up.body.code,up.body.days,up.body.access_expires_on,up.body.setup_completed],[200,'renewed',30,day(49),true]);
 assert.deepEqual(up.body.change,{how:'now',credit:996.67,currency:'AED',credit_days:20,unused:60,starts_on:day(0)});
 assert.deepEqual([await t.pack(a),await t.expires(a),await t.left(a)],['Elite',day(49),[['Elite',20,'A-1'],['Elite',30,'A-2']]]);
 // The same order four times more, at once: nothing is added or changed.
 const state=JSON.stringify([await t.left(a),(await t.history(a)).lines]);for(const r of await Promise.all(Array.from({length:4},()=>t.buy('A-2','a@example.com',E1))))assert.deepEqual({...r.body,request_id:0},{...up.body,request_id:0});assert.equal(JSON.stringify([await t.left(a),(await t.history(a)).lines]),state);
 const b=await t.client('B-1','b@example.com',S12);assert.equal((await t.left(b))[0][1],365);const full=await t.buy('B-2','b@example.com',E1);assert.deepEqual([full.body.change.credit,full.body.change.credit_days,await t.pack(b),await t.expires(b)],[4380,88,'Elite',day(117)]);
 pass('Package credit, examples 1 and 2: 60 of 90 Starter days (1,495 AED) become 20 days and give 50 days of Elite; a 12-month Starter bought the same day becomes 88 days and gives 118; the same order sent again changes nothing');

 // The third: the dearer days first. Both ways.
 const c=await t.client('C-1','c@example.com',E3);await t.later(c,50);const down=await t.buy('C-2','c@example.com',S3);
 assert.deepEqual(down.body.change,{how:'after',starts_on:day(40)});assert.deepEqual([down.body.access_expires_on,await t.pack(c),await t.left(c)],[day(129),'Elite',[['Elite',40,'C-1'],['Starter',90,'C-2']]]);
 let h=await t.history(c);assert.deepEqual(h.next,{package:'essential',from:day(40)});
 const q=await rpc(db,'panda_access_quote',null,c,null);assert.deepEqual([q.now.credit,q.now.credit_days,q.now.end],[1800,109,day(198)]);
 await refused(rpc(db,'panda_access_switch',c,null,h.last-1),'PT409');h=await rpc(db,'panda_access_switch',c,null,h.last);
 assert.deepEqual([h.expires_on,h.next,await t.pack(c),await t.left(c)],[day(198),null,'Starter',[['Starter',109,'C-1'],['Starter',90,'C-2']]]);assert.deepEqual([h.lines[0].kind,h.lines[0].days,h.lines[0].by,h.lines[0].change.credit],['switch',69,'coach',1800]);
 await refused(rpc(db,'panda_access_switch',c,null,h.last),'PT409');
 h=await rpc(db,'panda_access_undo',c,h.undo);assert.deepEqual([h.expires_on,h.next,await t.pack(c),await t.left(c)],[day(129),{package:'essential',from:day(40)},'Elite',[['Elite',40,'C-1'],['Starter',90,'C-2']]]);
 pass('Example 3: a cheaper package waits for the 40 Elite days and then gives 90 Starter days; with "Switch now" the 40 days (1,800 AED) become 109 and give 199; that can be undone, and a second click is refused');

 // The day it begins: by itself, once, and with no other change.
 assert.equal(await t.tickNow(),0);await t.later(c,39);assert.equal(await t.tickNow(),0,'the last Elite day');assert.equal(await t.pack(c),'Elite');await t.later(c,1);
 assert.equal(await t.tickNow(),1);assert.equal(await t.tickNow(),0);assert.deepEqual([await t.pack(c),await t.expires(c),await t.left(c)],['Starter',day(89),[['Starter',90,'C-2']]]);h=await t.history(c);assert.deepEqual([h.lines[0].kind,h.lines[0].days,h.lines[0].by,h.next,h.undo],['package',0,null,null,null]);
 // From then on the coach can choose another package in the profile, and it stays.
 await t.set(c,{package_id:'nutrition_only'});assert.equal(await t.tickNow(),0);assert.equal(await t.pack(c),'Pro');
 pass('A cheaper package begins by itself on the day after the last dearer day, once, with one line in the history; the coach can still choose another one');
 await db.close();
}

async function order(env,pass){
 const t=await rules(env,'credit'),{db}=t;
 // Off: the coach, as before. Nothing changes.
 await t.run(()=>one(db,"select panda_private.access_switch('credit',false)"));
 const off=await t.client('O-1','off@example.com',S3);assert.equal((await t.buy('O-2','off@example.com',E1)).body.code,'order_waiting');assert.deepEqual([(await t.row('O-2')).reason,await t.expires(off),await t.pack(off)],['other_package',day(89),'Starter']);
 await refused(rpc(db,'panda_access_order','O-2','add',off,'now',null),'22023');assert.deepEqual(Object.keys(await rpc(db,'panda_access_quote','O-2',off,null)).sort(),['days','package','pick','step','to']);
 await rpc(db,'panda_access_order','O-2','add',off);assert.deepEqual([await t.expires(off),await t.pack(off)],[day(119),'Starter'],'only days');
 await t.run(()=>one(db,"select panda_private.access_switch('credit',true)"));
 pass('With the switch off an order for another package waits for the coach as before, and "add" gives only the days');

 // Dearer first, whatever is bought when. The same package goes to its own days.
 const a=await t.client('A-1','a@example.com',E1);await t.buy('A-2','a@example.com',S1);await t.buy('A-3','a@example.com',P1);assert.deepEqual(await t.left(a),[['Elite',30,'A-1'],['Pro',30,'A-3'],['Starter',30,'A-2']]);
 await t.buy('A-4','a@example.com',E1);await t.buy('A-5','a@example.com',S1);await t.buy('A-6','a@example.com',P1);
 assert.deepEqual(await t.left(a),[['Elite',30,'A-1'],['Elite',30,'A-4'],['Pro',30,'A-3'],['Pro',30,'A-6'],['Starter',30,'A-2'],['Starter',30,'A-5']]);assert.equal(await t.expires(a),day(179));
 // "Switch now" goes to the next package only; the one after it still waits.
 let h=await t.history(a);h=await rpc(db,'panda_access_switch',a,null,h.last);assert.deepEqual([await t.pack(a),(await t.left(a)).map(x=>x[0]).join(),h.next.package],['Pro','Pro,Pro,Pro,Pro,Starter,Starter','essential']);
 // The next package and the one after it begin on their days, also when nobody looked for a while.
 await t.later(a,Math.round((Date.parse(h.next.from)-Date.parse(day(0)))/864e5)+3);assert.equal(await t.tickNow(),1);assert.deepEqual([await t.pack(a),(await t.left(a))[0]],['Starter',['Starter',27,'A-2']]);
 pass('Several packages: the dearer days always come first, the same package joins its own days, and each begins on its day');

 // Expired: the new package starts today, no credit. Paused: stays paused. Before the first password: with it.
 const old=await t.client('E-1','old@example.com',S3);await t.later(old,120);const r=await t.buy('E-2','old@example.com',E1);assert.deepEqual([r.body.change.how,r.body.change.credit_days,await t.pack(old),await t.expires(old)],['now',0,'Elite',day(29)]);
 const back=await t.client('E-3','back@example.com',E1);await t.later(back,40);await t.buy('E-4','back@example.com',S1);assert.deepEqual([await t.pack(back),await t.left(back)],['Starter',[['Starter',30,'E-4']]]);
 const still=await t.client('P-1','paused@example.com',S3);await t.set(still,{status:'paused'});const p=await t.buy('P-2','paused@example.com',E1);assert.deepEqual([p.body.paused,p.body.change.credit_days,(await record(db,'clients',still)).data.status,await t.pack(still)],[true,30,'paused','Elite']);
 const first=await t.buy('Q-1','quick@example.com',S12),second=await t.buy('Q-2','quick@example.com',E1),uid=(await signup(db,'Q-1')).user_id;
 assert.deepEqual([second.body.code,second.body.access_expires_on,second.body.setup_completed,second.body.change],['renewed',null,false,{how:'now'}]);assert.equal(await t.pack(uid),'Starter');
 const third=await t.buy('Q-3','quick@example.com',S1);assert.deepEqual(third.body.change,{how:'after'});await t.start(first.body.setup_url);
 assert.deepEqual([await t.pack(uid),await t.left(uid),await t.expires(uid)],['Elite',[['Elite',88,'Q-1'],['Elite',30,'Q-2'],['Starter',30,'Q-3']],day(147)]);
 pass('After the end of the access another package starts today; a paused client stays paused; orders before the first password follow the same rules when the client begins');

 // The client sees what comes next, and only that.
 const status=await as(db,uid,async()=>(await one(db,'select panda_access_status() s')).s);assert.deepEqual(status.next_package,{name:'Starter',from:day(118)});assert(!/credit|AED|Q-3/.test(JSON.stringify(status)));
 for(const f of ["panda_access_quote(null,$1,null)","panda_access_switch($1,null,0)","panda_access_history($1)"])await refused(as(db,uid,()=>one(db,'select '+f,[uid])),'42501');
 for(const line of t.logs)assert(!/@example|Sam|setup=/.test(line),line);
 pass('A client sees the next package and its first day on their own page; the credit and the coach\'s functions are closed to them');
 await db.close();
}

async function money(env,pass){
 const t=await rules(env,'credit'),{db}=t;
 // A refunded change of package takes its own days; the credit days stay. The old order refunded takes the rest.
 const a=await t.client('A-1','a@example.com',S3);await t.later(a,30);await t.buy('A-2','a@example.com',E1);let r=await t.refund('A-2',1500,{total:1500});assert.deepEqual([r.body.code,r.body.days_removed,await t.expires(a),await t.pack(a)],['refund_applied',30,day(19),'Elite']);
 r=await t.refund('A-1',1495,{total:1495});assert.deepEqual([r.body.code,await t.expires(a)],['refund_applied',day(0)]);
 // A cheaper package that waits, refunded: only its days. The dearer one refunded: the cheaper begins tomorrow.
 const b=await t.client('B-1','b@example.com',E1);await t.buy('B-2','b@example.com',S1);await t.refund('B-2',500,{total:500});assert.deepEqual(await t.left(b),[['Elite',30,'B-1']]);
 await t.buy('B-3','b@example.com',S1);await t.refund('B-1');assert.deepEqual([await t.left(b),await t.expires(b)],[[['Elite',1,'B-1'],['Starter',30,'B-3']],day(30)]);await t.later(b,1);await t.tickNow();assert.deepEqual([await t.pack(b),(await t.left(b))[0][1]],['Starter',30]);
 pass('A full refund of a change of package takes only the days of that order, and the credit days stay; a refund of the older order takes those');

 // Money given back earlier is no credit: 1,495 less 500 for the 60 days that are left of 90, half of them unused.
 const c=await t.client('C-1','c@example.com',S3);await t.refund('C-1',498.33,{total:1495});assert.equal((await t.buy('C-0','c@example.com',E1)).body.code,'order_waiting','a refund that is not decided');assert.equal((await t.row('C-0')).reason,'refund_open');await rpc(db,'panda_access_order','C-0','close',null);
 const wait=(await t.waiting()).refunds[0];assert.equal(wait.suggested,30);await rpc(db,'panda_access_refund',wait.id,30);await t.later(c,30);assert.deepEqual(await t.left(c),[['Starter',30,'C-1']]);
 r=await t.buy('C-2','c@example.com',E1);assert.deepEqual([r.body.change.credit,r.body.change.credit_days],[498.33,10]);
 // And a partial refund after the change: the suggestion counts in the new days.
 await t.refund('C-1',996.66,{total:1495});const next=(await t.waiting()).refunds[0];assert.deepEqual([next.unused,next.suggested<=next.unused],[9,true]);
 pass('Money that went back is no credit; an undecided refund goes to the coach first; days that a refund took are not counted twice');

 // No price, another currency, an order without a price: the coach.
 const cases={free:['free_days',async uid=>rpc(db,'panda_access_days',uid,10,(await t.history(uid)).last),{}],usd:['currency',async()=>{},{currency:'USD',amount:410}],nothing:['no_amount',async()=>{},{amount:0}]};
 for(const [key,[why,act,extra]] of Object.entries(cases)){const uid=await t.client('W-'+key,key+'@example.com',S3);await act(uid);const was=await t.left(uid);
  r=await t.buy('X-'+key,key+'@example.com',{...E1,...extra});assert.deepEqual([r.status,r.body.code,Object.hasOwn(r.body,'change')],[202,'order_waiting',false]);assert.deepEqual([(await t.row('X-'+key)).reason,await t.left(uid)],[why,was],key);}
 // The first order was free: also the coach. The same package never asks.
 const gift=await t.client('G-1','gift@example.com',{...S3,amount:0});await t.buy('G-2','gift@example.com',E1);assert.equal((await t.row('G-2')).reason,'free_days');assert.equal((await t.buy('G-3','gift@example.com',S1)).body.code,'renewed');
 pass('Days without a price, another currency or a new order without a price wait for the coach; the same package never does');
 await db.close();
}

async function coach(env,pass){
 const t=await rules(env,'credit'),{db}=t;
 // Added by hand: the coach types what was paid, and sees the result first.
 const hand='00000000-0000-4000-9000-0000000000aa';await db.query('insert into auth.users(id) values($1)',[hand]);const model=(await record(db,'clients',await t.client('M-1','model@example.com',S3))).data;
 await one(db,'select panda_register_client($1,$2,$3)',[hand,'hand',{...model,id:hand,name:'Hand Added',email:'',access_expires_on:day(39),supplements:[]}]);await as(db,COACH,()=>one(db,'select panda_set_recovery_email($1,$2)',[hand,'hand@example.com']));
 assert.equal((await t.buy('H-1','hand@example.com',E1)).body.code,'order_waiting');let q=await rpc(db,'panda_access_quote','H-1',hand,null);
 assert.deepEqual([q.step,q.pick,q.now.why,q.now.credit,q.after.starts_on,q.after.end,q.days.end],['up','now','free_days',0,day(40),day(69),day(69)]);q=await rpc(db,'panda_access_quote','H-1',hand,600);assert.deepEqual([q.now.credit_days,q.now.end],[12,day(41)]);
 await refused(rpc(db,'panda_access_order','H-1','add',hand,'now',null),'22023');for(const bad of [-1,1e8])await refused(rpc(db,'panda_access_order','H-1','add',hand,'now',bad),'22023');await refused(rpc(db,'panda_access_order','H-1','add',hand,'after',5),'22023');await refused(rpc(db,'panda_access_order','H-1','add',hand,'x',null),'22023');assert.equal((await t.row('H-1')).state,'waiting');
 await rpc(db,'panda_access_order','H-1','add',hand,'now',600);assert.deepEqual([await t.pack(hand),await t.left(hand)],['Elite',[['Elite',12,null],['Elite',30,'H-1']]]);await refused(rpc(db,'panda_access_order','H-1','add',hand,'now',600),'PT409');
 // The website asks again and hears what the coach decided.
 assert.deepEqual((await t.buy('H-1','hand@example.com',E1)).body.change,{how:'now',credit:600,currency:'AED',credit_days:12,unused:40,starts_on:day(0)});
 // Undone: the package goes back too, and the order can be given again in another way.
 let h=await rpc(db,'panda_access_undo',hand,(await t.history(hand)).undo);assert.deepEqual([await t.pack(hand),h.expires_on,(await t.row('H-1')).reason],['Starter',day(39),'undone']);await rpc(db,'panda_access_order','H-1','add',hand,'after',null);assert.deepEqual([await t.pack(hand),(await t.history(hand)).next],['Starter',{package:'coaching',from:day(40)}]);
 // Less than the days are worth, and nothing at all.
 const a=await t.client('L-1','less@example.com',S3);await t.buy('L-2','less@example.com',E1);h=await rpc(db,'panda_access_undo',a,(await t.history(a)).undo);await rpc(db,'panda_access_order','L-2','add',a,'now',100);assert.deepEqual(await t.left(a),[['Elite',2,'L-1'],['Elite',30,'L-2']]);
 h=await rpc(db,'panda_access_undo',a,(await t.history(a)).undo);await rpc(db,'panda_access_order','L-2','add',a,'now',0);assert.deepEqual(await t.left(a),[['Elite',30,'L-2']]);
 pass('The coach types what a hand-added client paid, sees the new last day before saving, can give less credit or none, and can undo it; the package goes back too');

 // An order moved to a client with another package.
 const x=await t.client('V-1','wrong@example.com',E1),y=await t.client('V-2','right@example.com',S3);await t.later(y,30);
 await rpc(db,'panda_access_move','V-1',x,y,'now',null);assert.deepEqual([await t.expires(x),await t.pack(y),await t.left(y)],[day(0),'Elite',[['Elite',20,'V-2'],['Elite',30,'V-1']]]);
 // No end date: the new package can only start now.
 const f=await t.client('N-1','noend@example.com',S3);await t.set(f,{access_expires_on:''});await t.buy('N-2','noend@example.com',E1);assert.equal((await t.row('N-2')).reason,'no_end_date');q=await rpc(db,'panda_access_quote','N-2',f,null);assert.deepEqual([q.after.why,q.now.end],['no_end_date',day(29)]);await rpc(db,'panda_access_order','N-2','add',f,'now',null);assert.deepEqual([await t.pack(f),await t.expires(f)],['Elite',day(29)]);
 // A package without a dearer or cheaper side.
 await one(db,"update panda_records set data=data||'{\"features\":[\"library\",\"messages\"]}' where kind='packages' and id='essential'");const z=await t.client('Z-1','other@example.com',P1);await t.buy('Z-2','other@example.com',S1);assert.equal((await t.row('Z-2')).reason,'other_package');assert.equal((await rpc(db,'panda_access_quote','Z-2',z,null)).pick,'now');
 pass('An order can be moved to a client with another package, with credit; no end date and packages that cannot be compared are the coach\'s decision');
 await db.close();
}

async function database(env,pass){
 const t=await rules(env),{db}=t,text=f=>env.migrations.find(([n])=>n===f)[1],after=env.migrations.map(([n])=>n).filter(n=>n>M50);
 assert.deepEqual((await one(db,"select credit from panda_private.access_switches")).credit,false);
 await t.switches(false,true);await assert.rejects(()=>one(db,"select panda_private.access_switch('credit',true)"),/Switch renewals on first/);await t.switches(true,true);for(const bad of ['id','updated_at','x; drop'])await assert.rejects(()=>one(db,"select panda_private.access_switch($1,true)",[bad]),/Unknown switch/);
 const fns=(await db.query("select p.oid::regprocedure::text f,n.nspname ns from pg_proc p join pg_namespace n on n.oid=p.pronamespace where p.proname in ('panda_access_quote','panda_access_switch','panda_access_order','panda_access_move','panda_order_begin','access_plan','access_state','access_tick','order_give','order_begin','access_set','switch_plan','access_clock','next_package')")).rows;assert(fns.length>=16);
 for(const {f,ns} of fns)for(const role of ['anon','authenticated','service_role'])assert.equal((await one(db,"select has_function_privilege($1,$2,'execute') p",[role,f])).p,role===(ns==='public'?/panda_order_begin/.test(f)?'service_role':'authenticated':''),role+' '+f);
 // Clients from before 051: the days are worked out from their history, and a client without one is counted as unpaid.
 const a=await t.client('A-1','a@example.com',S3);await t.buy('A-2','a@example.com',S1);await rpc(db,'panda_access_days',a,5,(await t.history(a)).last);await t.buy('A-3','a@example.com',S1);await t.refund('A-2',500,{total:500});let h=await t.history(a);h=await rpc(db,'panda_access_date',a,day(100),h.last);h=await rpc(db,'panda_access_undo',a,h.undo);
 const b=await t.client('B-1','b@example.com',E1);await t.set(b,{access_expires_on:''});await t.set(b,{access_expires_on:day(9)});
 const c=await t.client('C-1','c@example.com',E1);
 const parts=async()=>JSON.stringify((await db.query('select id,parts from panda_private.access_history order by id')).rows),was=await parts();assert.deepEqual(await t.left(a),[['Starter',90,'A-1'],['Starter',5,null],['Starter',30,'A-3']]);assert.deepEqual(await t.left(b),[['Elite',10,null]]);
 await db.query('update panda_private.access_history set parts=null');await db.exec(text(M51));assert.equal(await parts(),was,'worked out again, the same');for(const f of after)await db.exec(text(f));assert.equal(await parts(),was,'a second run changes nothing');
 // The first line of a period from before 050 has no dates.
 await db.query('update panda_private.access_history set parts=null,before=null,after=null where client_id=$1',[c]);await db.exec(text(M51));for(const f of after)await db.exec(text(f));assert.deepEqual(await t.left(c),[['Elite',30,'C-1']]);
 // 050 run again takes its functions back; 051 after it repairs that.
 await db.exec(text(M50));for(const f of after)await db.exec(text(f));await one(db,"select panda_private.access_switch('credit',true)");assert.equal((await t.buy('C-2','c@example.com',S1)).body.change.how,'after');assert.equal((await db.query("select pg_get_functiondef('public.panda_access_status()'::regprocedure) d")).rows[0].d.split('(051)').length,2);
 pass('Migration 051: the switch is off and needs renewals, no API role can call the new functions, older histories get the same result as new ones, and re-runs change nothing');
 await db.close();
}

// What a coach finds: an order for a hand-added kind of client (free days), one for a client without an end date, and a client with a
// cheaper package that waits. Also used by the browser check.
async function room(env){
 const t=await rules(env,'credit'),{db}=t,ids={};
 ids.mia=await t.client('TWP-2026-MIA001','mia@example.com',{...S3,name:'Mia Stone'});await t.later(ids.mia,30);await rpc(db,'panda_access_days',ids.mia,7,(await t.history(ids.mia)).last);await t.buy('TWP-2026-MIA002','mia@example.com',{...E1,name:'Mia Stone'});
 ids.leo=await t.client('TWP-2026-LEO001','leo@example.com',{...E3,name:'Leo Hart'});await t.later(ids.leo,50);await t.buy('TWP-2026-LEO002','leo@example.com',{...S3,name:'Leo Hart'});
 return {...t,ids};
}
async function ui(env,html,pass){await Promise.all([page(env,html,pass),inBrowser(env,html,pass)]);}
async function page(env,html,pass){
 const r=await room(env),{db,ids}=r,route=backend(db,[],COACH),t=portal(html);await tick(150);const w=t.w,$=q=>w.document.querySelector(q),asked=[];
 try{
 w.fetch=async(url,o={})=>{const u=new URL(url);asked.push(u.pathname);const [status,data]=await r.run(()=>route(u.pathname+u.search,o.body&&typeof o.body==='string'?JSON.parse(o.body):undefined));return {ok:status<300,status,text:async()=>data===undefined?'':JSON.stringify(data)};};
 await until(()=>$('[data-auth-form="login"]'),'login form');const f=$('[data-auth-form="login"]');f.querySelector('[name="username"]').value='coach';f.querySelector('[name="password"]').value='correct-password';f.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
 const V=w.PandaServices;await until(()=>V.online&&$('#mobile-nav a'),'signed in');w.confirm=()=>true;
 const text=q=>($(q)?.textContent||'').replace(/\s+/g,' '),submit=()=>$('#modal form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true})),put=(q,v)=>{const x=$(q);if(x.type==='radio')x.checked=true;else x.value=v;x.dispatchEvent(new w.Event('change',{bubbles:true}));},shown=d=>w.PandaUI.date(d);
 w.location.hash='#/coach';await until(()=>$('[data-access="order"]'),'the card');assert.match(text('[data-access-waiting]'),/Mia Stone.*Elite.*30 days.*no recorded payment/);
 $('[data-access="order"]').click();await until(()=>$('#modal [name="how"]'),'the choices');
 assert.equal($('#modal [name="how"]:checked').value,'now');assert.match(text('#modal [data-access-outcome]'),/Starter → Elite/);assert.match(text('#modal [data-access-result]'),/no recorded payment.*67 days/);assert.equal($('#modal [name="credit"]').value,'996.67');
 put('#modal [name="credit"]','1100');await until(()=>/1,100 AED/.test(text('#modal [data-access-result]')),'counted again');assert.match(text('#modal [data-access-result]'),/Days for the credit ?22 days/);assert(text('#modal [data-access-result]').includes(shown(day(51))));
 // After the days that are left: no amount is asked for. Back again: it is.
 put('#modal [name="how"][value="after"]');assert($('#modal [data-access-how="now"]').hidden&&$('#modal [name="credit"]').disabled);put('#modal [value="close"]');assert($('#modal [data-access-add]').hidden);put('#modal [value="add"]');put('#modal [name="how"][value="now"]');assert(!$('#modal [name="credit"]').disabled);
 submit();submit();await until(()=>!$('#modal').open,'saved');assert.deepEqual([await r.pack(ids.mia),await r.left(ids.mia)],['Elite',[['Elite',20,'TWP-2026-MIA001'],['Elite',2,null],['Elite',30,'TWP-2026-MIA002']]]);await until(()=>!$('[data-access-waiting]'),'the card is gone');assert.equal(V.get().clients.find(c=>c.id===ids.mia).package_id,'coaching','this browser has the new package');
 pass('An order for another package: the coach sees the credit, the days and the new last day before saving, types what was paid for days without a price, or chooses to start later or only to add days');

 await clientPage(w,ids.leo);const h=()=>text('[data-client-section="history"]');await until(()=>$('[data-access-next]'),'the next package');assert.match(h(),/Next package: Starter.*First day/);assert.match(h(),/Elite → Starter · First day/);
 $('[data-access="switch"]').click();await until(()=>$('#modal [data-form="access-switch"]'),'switch');assert.match(text('#modal'),/Elite → Starter.*40 days.*1,800 AED.*109 days/);assert.equal($('#modal [name="credit"]').value,'1800');
 submit();submit();await until(()=>!$('#modal').open);await until(()=>/Switched to the next package/.test(h()),'in the history');assert.match(h(),/Elite → Starter · credit 1,800 AED = 109 days/);assert.deepEqual([await r.pack(ids.leo),await r.expires(ids.leo)],['Starter',day(198)]);assert(!$('[data-access-next]'));
 $('[data-access="undo"]').click();await until(()=>$('[data-access-next]'),'undone');assert.equal(await r.pack(ids.leo),'Elite');
 w.PandaExperience.set('language','ar');await tick(60);await clientPage(w,ids.leo);await until(()=>/الباقة التالية/.test(h()),'Arabic');w.PandaExperience.set('language','en');await tick(40);
 pass('A client\'s page shows the package that comes next and its first day; "Switch now" shows the credit first, counts once and can be undone');
 }finally{t.close?.();w.close?.();await db.close();}
}
async function inBrowser(env,html,pass){
 const {stage}=require('./layout.cjs'),{helpers:{small}}=require('./phone.cjs');let r;
 const s=await stage(env,html,{data:async()=>{r=await room(env);return r.db;}});assert(s,'This check needs Google Chrome or Microsoft Edge.');
 const shots=process.env.PANDA_TEST_SHOTS,shot=(p,name)=>shots&&p.shot(require('node:path').join(shots,'credit-'+name+'.png'));
 try{
  for(const [language,width,height,mobile] of [['en',390,844,true],['ar',360,780,true],['en',1280,900,false]]){
   const label=language+' '+width,p=await s.open(language,{user:COACH,start:'#/coach',ready:"!!document.querySelector('[data-access=\"order\"]')",width,height,mobile});
   const fits=async(q,where)=>{if(mobile)assert.deepEqual(await p.eval(`(${small})('${q}')`),[],label+' '+where);assert.equal(await p.eval('document.documentElement.scrollWidth<=document.documentElement.clientWidth+1'),true,label+' '+where+' is not wider');};
   await p.eval("document.querySelector('[data-access=\"order\"]').click()");await p.until("!!document.querySelector('#modal [name=\"how\"]')",'choices');await fits('#modal','choices');await p.eval("document.querySelector('#modal [name=\"how\"]').closest('fieldset').scrollIntoView();new Promise(r=>setTimeout(r,250))");await shot(p,'order-'+label.replace(' ','-'));await p.eval('PandaUI.close();new Promise(r=>setTimeout(r,250))');
   await p.eval(`location.hash='#/client?id=${r.ids.leo}&part=access'`);await p.until("!!document.querySelector('[data-access-next]')",'next');await fits('[data-client-section="history"]','history');await p.eval("document.querySelector('[data-client-section=\"history\"]').scrollIntoView();new Promise(r=>setTimeout(r,shotWait))".replace('shotWait',shots?'900':'0'));await shot(p,'history-'+label.replace(' ','-'));
   await p.eval("document.querySelector('[data-access=\"switch\"]').click()");await p.until("!!document.querySelector('#modal [data-form=\"access-switch\"]')",'switch');await fits('#modal','switch');await shot(p,'switch-'+label.replace(' ','-'));
   await p.close?.();
  }
  // The client: what comes next, on the profile only.
  const p=await s.open('en',{user:r.ids.leo,start:'#/profile',ready:"!!document.querySelector('[data-profile-package]')",width:390,height:844,mobile:true});assert.match(await p.eval("document.querySelector('[data-profile-package]').innerText"),/Next package\s+Starter\s+Starts on/i);await p.eval("document.querySelector('[data-profile-package]').scrollIntoView({block:'center'})");await shot(p,'client-en-390');await p.close?.();
  pass('In a real browser, on a phone and a laptop, in English and Arabic: the package choices, the history and "Switch now" fit the screen; the client sees the next package on the profile');
 }finally{await s.close();}
}
module.exports={sql,ui,helpers:{rules,rpc,S1,S3,S12,P1,E1,E3}};
