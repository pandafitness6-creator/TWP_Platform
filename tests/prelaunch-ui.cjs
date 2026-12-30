// Pre-launch fixes: seven portal fixes (coach-only notes, ingredient rows, singular/plural, profile text, and
// what a package without check-ins or nutrition sees), the DRAFT Arabic list, and migration 036 (four read
// policies and five foreign key indexes from the Supabase performance advisor). Round 2: coach wording in
// nutrition and supplement notes, check-in lines, the contact card, double arrows and Arabic meal details.
// Called from verify.cjs; each check reports through pass().
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {browser:{until,tick}}=require('./access-expiry.cjs');
const {portal:demo,ALL,DEFAULTS}=require('./package-defaults.cjs');
const {portal:setupPage}=require('./website-signup.cjs');
const {helpers:{as,one,install}}=require('./client-intake.cjs');
const MIGRATION='202612260036_advisor_tidy_up.sql';
const id=n=>'00000000-0000-4000-9600-'+String(n).padStart(12,'0');
const ids={coach:id(1),a:id(2),b:id(3)};
const POLICIES={account_read:'panda_accounts',event_read:'panda_events',chat_thread_read:'panda_chat_threads',chat_reads_read:'panda_chat_reads'};
const INDEXES={panda_chat_reads_user:'user_id',panda_chat_threads_client:'client_id',panda_events_actor:'actor_id',panda_events_owner:'owner_id',panda_setup_tokens_order:'order_ref'};

// The two advisor checks, as queries: auth functions called once per row, and foreign keys without an index
// that starts with their columns (a partial index counts, as in the advisor).
const perRow=async db=>(await db.query(`select c.relname||'.'||p.polname n from pg_policy p join pg_class c on c.oid=p.polrelid join pg_namespace s on s.oid=c.relnamespace
 where s.nspname='public' and regexp_replace(coalesce(pg_get_expr(p.polqual,p.polrelid),'')||' '||coalesce(pg_get_expr(p.polwithcheck,p.polrelid),''),'select auth\\.(uid|jwt|role)\\(\\)','','gi')~'auth\\.(uid|jwt|role)\\(\\)' order by 1`)).rows.map(r=>r.n);
const unindexed=async db=>(await db.query(`select c.conrelid::regclass::text||'.'||(select string_agg(a.attname,',' order by k.n) from unnest(c.conkey) with ordinality k(att,n) join pg_attribute a on a.attrelid=c.conrelid and a.attnum=k.att) n
 from pg_constraint c join pg_class t on t.oid=c.conrelid join pg_namespace s on s.oid=t.relnamespace where c.contype='f' and s.nspname='public'
  and not exists(select 1 from pg_index i where i.indrelid=c.conrelid and (i.indkey::smallint[])[0:cardinality(c.conkey)-1]@>c.conkey) order by 1`)).rows.map(r=>r.n);
const policies=async db=>(await db.query("select polname,polrelid::regclass::text t,polcmd,polpermissive,polroles::regrole[]::text r,pg_get_expr(polqual,polrelid) q from pg_policy where polname=any($1) order by polname",[Object.keys(POLICIES)])).rows;
const indexes=async db=>(await db.query('select indexname,indexdef from pg_indexes where indexname=any($1) order by indexname',[Object.keys(INDEXES)])).rows;

async function people(db){
 for(const uid of Object.values(ids))await db.query('insert into auth.users(id) values($1)',[uid]);
 await db.query("insert into panda_accounts(user_id,username,role,active,must_change_password) values($1,'coach','coach',true,false),($2,'client.a','client',true,false),($3,'client.b','client',true,false)",Object.values(ids));
 for(const c of [ids.a,ids.b]){
  await db.query('insert into panda_events(actor_id,owner_id,label) values($1,$2,$3),($2,$2,$4)',[ids.coach,c,'By the coach','By the client']);
  const t=await one(db,'insert into panda_chat_threads(coach_id,client_id) values($1,$2) returning id',[ids.coach,c]);
  await db.query('insert into panda_chat_reads(thread_id,user_id) values($1,$2),($1,$3)',[t.id,ids.coach,c]);
 }
 await db.query("insert into panda_events(actor_id,owner_id,label) values($1,null,'No owner')",[ids.coach]);
}
// What each account can read in the four tables.
async function visible(db){
 const out={};
 for(const [who,uid] of Object.entries(ids)){out[who]={};
  out[who].panda_accounts=await as(db,uid,async()=>(await db.query('select username k from panda_accounts order by 1')).rows.map(r=>r.k));
  out[who].panda_events=await as(db,uid,async()=>(await db.query('select actor_id::text a,owner_id::text o,label k from panda_events order by id')).rows.map(r=>[r.a,r.o,r.k].join()));
  out[who].panda_chat_threads=await as(db,uid,async()=>(await db.query('select client_id::text k from panda_chat_threads order by 1')).rows.map(r=>r.k));
  out[who].panda_chat_reads=await as(db,uid,async()=>(await db.query('select user_id::text k from panda_chat_reads order by 1')).rows.map(r=>r.k));
 }
 return out;
}

async function sql({PGlite,bootstrap,migrations},pass){
 const text=migrations.find(([f])=>f===MIGRATION)?.[1];assert(text,'Migration 036 is missing');
 const before=migrations.filter(([f])=>f<MIGRATION);

 // 1. The advisor findings exist before 036 and are gone after it; who can read what is the same.
 const db=await install(PGlite,bootstrap,before);await people(db);
 assert.deepEqual(await perRow(db),Object.entries(POLICIES).map(([p,t])=>t+'.'+p).sort());
 assert.deepEqual(await unindexed(db),['panda_chat_reads.user_id','panda_chat_threads.client_id','panda_events.actor_id','panda_events.owner_id','panda_setup_tokens.order_ref']);
 const old=await policies(db),seen=await visible(db);
 assert.equal(seen.coach.panda_accounts.length,3);assert.equal(seen.coach.panda_events.length,5);assert.equal(seen.coach.panda_chat_threads.length,2);assert.equal(seen.coach.panda_chat_reads.length,2);
 for(const c of ['a','b'])assert.deepEqual(Object.values(seen[c]).map(x=>x.length),[1,2,1,1],c);
 await db.exec(text);
 assert.deepEqual(await perRow(db),[]);assert.deepEqual(await unindexed(db),[]);
 assert.deepEqual(await visible(db),seen);
 const now=await policies(db);
 assert.deepEqual(now.map(({q,...rest})=>rest),old.map(({q,...rest})=>rest));
 assert.deepEqual(Object.fromEntries((await indexes(db)).map(r=>[r.indexname,r.indexdef.match(/\((.*)\)/)[1]])),INDEXES);
 await assert.rejects(()=>db.query('set role anon').then(()=>db.query('select * from panda_accounts')));await db.exec('reset role');
 await db.exec(text);assert.deepEqual(await policies(db),now);assert.deepEqual(await visible(db),seen);
 await db.close();
 pass('Migration 036 clears both advisor findings: the four read policies work out auth.uid() once per query and the five foreign keys have an index; the coach and two clients read exactly the same accounts, events, chat threads and read marks as before; a re-run changes nothing');

 // 2. A policy someone changed: 036 stops, changes nothing, and says so.
 for(const [p,t] of Object.entries(POLICIES)){
  const up=await install(PGlite,bootstrap,before);
  await up.exec(`alter policy ${p} on public.${t} using (panda_private.coach())`);
  const was=await policies(up);
  await assert.rejects(()=>up.exec(text),/review migration 036/,p);await up.exec('rollback').catch(()=>{});
  assert.deepEqual(await policies(up),was);assert.deepEqual(await indexes(up),[]);
  await up.close();
 }
 pass('Migration 036 stops with "review migration 036" and changes nothing if one of the four policies is not the one 001 or 017 installed');
}

const COACH_NOTE=/Coach template|review suitability|before assignment|before publishing|نموذج للمدرب|قالب للمدرب|راجع الملاءمة|قبل التخصيص|قبل النشر/i;
const COACH_WORDING=new RegExp(COACH_NOTE.source+'|before assigning|coaching template|require individual review|Targets initially match|Remove anything not needed|قالب تدريب|مراجعة فردية|تطابق الأهداف القائمة|احذف ما لا يلزم','i');
const NO_CHAT=/does not include chat|لا تتضمن البوابة|لا تشمل البوابة|المراسلة غير/i;

// A demo client signed in, with helpers. Each part of ui() opens its own, so the parts do not affect each other.
async function client(html){
 const p=demo(html),{w}=p,$=s=>w.document.querySelector(s),all=s=>[...w.document.querySelectorAll(s)],main=()=>$('#main').textContent;
 // The page's text with a space between elements, so "1 exercises" is found whatever stands next to it.
 const words=()=>{const t=w.document.createTreeWalker($('#main'),4);let out='';while(t.nextNode())out+=t.currentNode.data+' ';return out.replace(/\s+/g,' ');};
 await until(()=>$('[data-auth-action="demo"]'),'demo button');$('[data-auth-action="demo"]').click();
 await until(()=>w.PandaServices?.get().preferences.role==='client'&&$('#sidebar .nav-link'),'demo client');
 const S=w.PandaServices,state=()=>S.get(),me=()=>state().clients.find(c=>c.id===state().preferences.client_id);
 const commit=async task=>{await S.commit(s=>task(s,s.clients.find(x=>x.id===s.preferences.client_id)),'Test');w.PandaPortal.render();await tick();};
 const pack=features=>commit((s,c)=>{s.packages.find(x=>x.id===c.package_id).features=[...features];});
 const go=async route=>{w.location.hash='#/'+route;await tick(40);w.PandaPortal.render();await until(()=>w.PandaPortal.getRoute()===route.split('?')[0],route);await tick();};
 const lang=async l=>{w.PandaExperience.set('language',l);w.PandaPortal.render();await tick(40);};
 const click=async sel=>{const b=$(sel);assert(b,'missing '+sel);b.click();await tick(60);};
 // Switch workspace and open a page of it at once (the two dashboards are slow to draw here).
 const role=async(r,route)=>{await S.commit(s=>{s.preferences.role=r;},'Test');w.PandaPortal.resetView?.();await go(route);};
 const today=new Date().toISOString().slice(0,10),plus=days=>new Date(Date.now()+days*864e5).toISOString().slice(0,10);
 await go('profile');
 await commit((s,c)=>{c.onboarding={profile:true,guidelines:true,plans:true};});
 await pack(ALL);
 return {p,w,$,all,main,words,state,commit,pack,go,lang,click,role,today,done(){assert.deepEqual(p.errors,[]);}};
}

// A plural noun after exactly 1, and a plan with one of everything.
const ONE=/(?<![\d.,–-])1 (weeks|sessions|days|exercises|blocks|meals|recipes|coach-selected recipes|servings|steps|chapters|hours|planned sessions|training days|day variants|assigned clients|confirmations|moves|foods|foods need|guides|published guides|topics|records shown|open steps|reusable recipes|educational articles|coach templates|conditioning plans|flexible plans|ingredient records)\b/;
const single=today=>(s,c)=>{
 const prog=s.programs.find(x=>x.id===c.program_id),cardio=s.programs.find(x=>x.plan_type==='cardio'&&x.status==='published')||s.programs.find(x=>x.plan_type==='cardio'),plan=s.nutrition_plans.find(x=>x.id===c.nutrition_id);
 c.cardio_id=cardio.id;cardio.status='published';
 for(const x of [prog,cardio]){x.weeks=1;x.sessions=x.sessions.slice(0,1);x.sessions[0].exercises=x.sessions[0].exercises.slice(0,1);}
 plan.variants=plan.variants.slice(0,1);plan.variants[0].meals=plan.variants[0].meals.slice(0,1);
 c.cardio_days=1;c.sleep_target=1;c.training_days=1;c.start_date=today;
};

const PARTS={
 // 1. Coach-only notes: every built-in strength and cardio plan, in every client view and print, English and Arabic.
 async notes({w,$,state,main,commit,go,lang,click,role},pass){
  const noted=state().programs.filter(x=>COACH_NOTE.test(x.notes+' '+(x.notes_ar||''))),cardio=noted.filter(x=>x.plan_type==='cardio'),strength=noted.filter(x=>x.plan_type!=='cardio');
  assert(cardio.length>=5,'cardio templates with a coach note');assert(strength.length>=1,'strength templates with a coach note');
  const rest=x=>x.replace(/^.*?(before assignment|before publishing|قبل التخصيص|قبل النشر)\.\s*/,'').slice(0,40);
  for(const l of ['en','ar']){await lang(l);
   for(let i=0;i<Math.max(cardio.length,strength.length);i++){
    const c1=cardio[i%cardio.length],s1=strength[i%strength.length];
    await commit((s,c)=>{c.cardio_id=c1.id;c.program_id=s1.id;for(const x of s.programs)if(x.id===c1.id||x.id===s1.id)x.status='published';});
    for(const [route,plan] of [['cardio',c1],['training',s1],['training?day=1',s1],...(i?[]:[['dashboard'],['activity'],['roadmap'],['profile']])]){
     await go(route);assert(!COACH_NOTE.test($('#main').innerHTML),`${l} ${route} shows the coach note of ${plan?.id}`);
     // The part meant for the client is still there.
     if(route==='cardio'||route==='training'){const want=rest(l==='ar'?plan.notes_ar||'':plan.notes);if(want)assert(main().includes(want),`${l} ${route} lost the client part of ${plan.id}: ${want}`);}
    }
    if(!i)for(const [route,action] of [['cardio','print-cardio'],['training?day=0','print-training']]){
     await go(route);await click(`#main [data-action="${action}"]`);await until(()=>$('#print-area')?.textContent,'print');
     assert(!COACH_NOTE.test($('#print-area').innerHTML),`${l} ${action} prints the coach note`);
    }
   }
  }
  await lang('en');
  // The coach still reads the whole note, on the plan and in the builder.
  const t=cardio[0];assert.equal(state().programs.find(x=>x.id===t.id).notes,t.notes);
  await role('coach','cardio-plans');
  await click(`[data-action="plan-edit"][data-id="${t.id}"]`);await until(()=>w.PandaPortal.getRoute()==='editor'&&$('#main [data-form="editor"] [name="notes"]'),'builder');
  assert.equal($('#main [name="notes"]').value,t.notes);assert(COACH_NOTE.test($('#main [name="notes"]').value));
  if($('#main [name="notes_ar"]'))assert.equal($('#main [name="notes_ar"]').value,t.notes_ar);
  await click('[data-action="editor-cancel"]');
  pass(`The coach-only opening of plan notes ("Coach template: review suitability…") is left out of every client page and PDF, for all ${cardio.length} cardio and ${strength.length} strength templates, in English and Arabic, while the client's instructions after it stay; the stored note is unchanged and the coach reads all of it in the builder`);
 },

 // 2. Ingredient rows: the name and the amount are separate, and no extra arrow is drawn.
 async rows({w,$,all,state,commit,go,lang,click,role},pass){
  const icons=el=>[...el.querySelectorAll('svg,.icon')].length;
  for(const l of ['en','ar']){await lang(l);
   await go('nutrition');await click('#main [data-action="meal-detail"][data-index="0"]');await until(()=>$('#modal .ingredient-link'),'meal details');
   const rows=all('#modal .ingredient-link');assert(rows.length>1);
   for(const r of rows){
    const top=r.querySelector('.ingredient-main'),[name,amount]=top.children;
    assert.equal(top.children.length,2);assert(name.matches('.ingredient-name')&&amount.matches('.ingredient-amount'));
    assert(name.textContent.trim());assert(/^[\d.,٠-٩]+ \S/.test(amount.textContent.trim()),amount.textContent);assert.equal(icons(r),0,'arrow in a meal ingredient row');
    const css=w.getComputedStyle(top);assert.equal(css.display,'flex');assert.equal(css.justifyContent,'space-between');
   }
   $('#modal [data-action="close"]')?.click();await tick();
   const recipe=state().recipes.find(r=>r.status==='published'&&r.ingredients.length>1)||state().recipes.find(r=>r.ingredients.length>1);
   await commit((s,c)=>{const r=s.recipes.find(x=>x.id===recipe.id);r.status='published';});
   await role('coach','recipes');
   const open=$(`#main [data-action^="recipe"][data-id="${recipe.id}"]`)||$('#main [data-action="recipe-detail"],#main [data-action="recipe-view"],#main [data-action="recipe-open"]');assert(open,'recipe card');open.click();
   await until(()=>$('.recipe-ingredients .recipe-ingredient summary'),'recipe details');await tick(60);
   const items=all('.recipe-ingredients .recipe-ingredient summary');assert(items.length>1);
   for(const s of items){
    const copy=s.querySelector('.summary-copy')||s,parts=[...copy.children];
    assert.equal(parts.length,2);assert(parts[0].textContent.trim());assert(/^[\d.,٠-٩]+ (g|غ)$/.test(parts[1].textContent.trim()),parts[1].textContent);
    assert.equal(icons(copy),0,'arrow inside a recipe ingredient row');
    if(s.querySelector('.summary-copy')){const css=w.getComputedStyle(copy);assert.equal(css.display,'flex');assert.equal(css.justifyContent,'space-between');}
   }
   $('#modal [data-action="close"]')?.click();await tick();await role('client','profile');
  }
  await lang('en');
  pass('Ingredient rows in meal and recipe details keep the name and the amount in separate parts at opposite ends of the row, with no extra arrow, in English and Arabic');
 },

 // 3. One is singular, everywhere a count is shown.
 async counts({main,words,commit,go,lang,today},pass){
  await commit(single(today));
  const pages=['dashboard','training','training?day=0','cardio','nutrition','progress','checkins','activity','roadmap','profile','supplements','education','library'];
  for(const r of pages){await go(r);const bad=words().match(ONE);assert(!bad,`${r}: "${bad?.[0]}"`);}
  await go('training');assert(/1 week programme|1 week plan|1 week\b/.test(main()));
  // "N weeks remaining" with 2, 1 and 0 weeks left.
  const remaining=async weeks=>{await commit((s,c)=>{const x=s.programs.find(y=>y.id===c.program_id);x.weeks=weeks+1;c.start_date=today;});await go('training?day=0');return main().replace(/\s+/g,' ');};
  assert(/2 weeks ?remaining/.test(await remaining(2)));const last=await remaining(1);assert(/1 week ?remaining/.test(last)&&!/1 weeks/.test(last));assert(/0 weeks ?remaining/.test(await remaining(0)));
  await lang('ar');const ar=await remaining(1);assert(/الأسابيع المتبقية: 1/.test(ar),'Arabic weeks remaining');assert(!/weeks? ?remaining/i.test(ar));await lang('en');
  pass('Counts are singular for one ("1 week remaining", "1 session", "1 exercise") and plural otherwise on 13 client pages; in Arabic the number follows the noun ("الأسابيع المتبقية: 1"), which is correct for every number');
 },
 async coachCounts({$,main,words,state,commit,go,role,click,today},pass){
  await commit(single(today));
  await role('coach','clients');for(const r of ['coach','clients','plans','cardio-plans','meal-plans','recipes','packages']){await go(r);const bad=words().match(ONE);assert(!bad,`coach ${r}: "${bad?.[0]}"`);}
  // The builder, the content overview, the food page and the education page with one of everything.
  await commit((s,c)=>{const p=s.programs.find(x=>x.id===c.program_id),k=s.programs.find(x=>x.id===c.cardio_id),move=[{exercise_id:p.sessions[0].exercises[0].exercise_id,prescription:'5 min',notes:''}];p.sessions[0].warmup=move;p.sessions[0].cooldown=move;s.programs=[p,k];s.nutrition_plans=s.nutrition_plans.filter(x=>x.id===c.nutrition_id);s.recipes=s.recipes.slice(0,1);s.articles=s.articles.filter(x=>x.status==='published'&&!x.hidden).slice(0,1);s.foods.forEach((f,i)=>{f.fiber=i?1:null;});for(const x of s.clients){x.program_id=p.id;x.cardio_id=k.id;x.nutrition_id=c.nutrition_id;}});
  for(const [r,want] of [['sources',['1 reusable recipe','1 educational article']],['foods',['1 food needs a fiber value']]]){await go(r);const bad=words().match(ONE);assert(!bad,`coach ${r}: "${bad?.[0]}"`);for(const x of want)assert(main().includes(x),`coach ${r}: ${x} in ${main().replace(/\s+/g,' ').slice(0,900)}`);}
  await go('plans');await click(`[data-action="plan-edit"][data-id="${state().clients.find(c=>c.id===state().preferences.client_id).program_id}"]`);await until(()=>$('#main [data-form="editor"]'),'builder');assert(/1 move /.test(words())&&!ONE.test(words()),'builder: '+words().match(ONE)?.[0]);await click('[data-action="editor-cancel"]');
  await role('client','education');assert(/1 published guide across \d+ topics\./.test(main()));
  pass('Counts are singular for one on 10 coach pages too, in the plan builder ("1 move") and on the education page ("1 published guide across 15 topics")');
 },

 // 4-7. The profile text, and what each package sees. Hidden means not in the page at all, and nothing links to it.
 async packages({$,all,main,pack,go,lang},pass,{html}){
 for(const l of ['en','ar']){await lang(l);await go('profile');assert(!NO_CHAT.test(main()),l);assert(l==='en'?/Support details are set by your coach\.(?! )/.test(main()):/يحدد مدربك بيانات/.test(main()),l+' caption');if(l==='ar')assert(!/Support details/.test(main()));}
 await lang('en');assert(!/portal does not include chat/i.test(html));
 pass('The profile page no longer says "The portal does not include chat", in English or Arabic');

 const text=sel=>all(sel).map(x=>x.getAttribute('href')).filter(Boolean).map(h=>h.replace('#/','').split('?')[0]);
 const menu=async()=>{$('#sidebar [data-action="menu"]').click();await until(()=>$('#modal .menu-rows'),'menu');const out=text('#modal .menu-rows a[href]');$('#modal [data-action="close"]')?.click();await tick();return out;};
 const GATED={training:'training',cardio:'training',nutrition:'nutrition',progress:'progress',checkins:'checkins',education:'education',supplements:'supplements',activity:'activity',roadmap:'roadmap'};
 const seen={};
 for(const key of ['essential','nutrition_only','coaching']){
  const f=DEFAULTS[key].features,has=r=>f.includes(GATED[r]);await go('profile');await pack(f);
  // Every page the menus offer opens, and links only to pages that open.
  const links=r=>{assert(!/not in your current package/i.test(main()),`${key} ${r} is refused`);for(const h of text('#main a[href^="#/"]'))if(GATED[h])assert(has(h),`${key} ${r} links to ${h}`);};
  const side=text('#sidebar .nav-items a[href]'),phone=text('#mobile-nav a[href]'),more=await menu(),rows=[];
  // The pages that a tab holds are rows on it.
  for(const r of side){await go(r);links(r);rows.push(...text('#main .tab-rows a[href]'));}
  await go('dashboard');links('dashboard');
  const quick=text('#main .quick-grid a[href]');
  assert.equal(quick.includes('checkins'),f.includes('checkins'),key+' check-ins tile');
  if(!f.includes('checkins')){assert.equal($('#main a[href="#/checkins"]'),null,key+' dashboard links to check-ins');assert(!/Weekly check-in|Last check-in|Check-ins/i.test(main()),key+' dashboard mentions check-ins');}
  await go('progress');links('progress');
  assert.equal(!!$('#main .adherence-feature'),f.includes('checkins'),key+' adherence ring');
  assert.equal(!!$('#main .progress-patterns'),f.includes('checkins'),key+' training bars');
  assert($('#main .progress-milestones')&&$('#main .progress-history'),key+' progress page');
  if(!f.includes('checkins'))assert(!/check-in|Plan adherence|Training consistency/i.test(main()),key+' progress page mentions check-ins');
  for(const [where,list] of Object.entries({side,phone,more,rows}))for(const r of Object.keys(GATED))if(!has(r))assert(!list.includes(r),`${key} ${where} shows ${r}`);
  // Nothing is lost: every page is a tab, a row on a tab or behind the profile picture, and only once.
  const reach=[...side,...rows,...more];assert.deepEqual(phone,side,key+' the same tabs on a phone');assert.equal(new Set(reach).size,reach.length,key+' twice: '+reach);
  for(const r of [...Object.keys(GATED),'recipes'])if(has(r==='recipes'?'nutrition':r))assert(reach.includes(r),`${key} lost ${r}`);
  for(const r of ['dashboard','library','messages','contact','profile','settings'])assert(reach.includes(r),`${key} lost ${r}`);
  const done=['dashboard','progress','messages',...(key==='essential'?[]:['library'])];   // the library page is the same for every package
  for(const r of new Set(reach))if(!done.includes(r)){await go(r);links(r);}
  seen[key]={quick,side,rows,more};
 }
 assert.deepEqual(seen.coaching.quick,['training','nutrition','progress','checkins']);assert.deepEqual(seen.nutrition_only.quick,['training','nutrition','progress']);
 const all5=['dashboard','training','nutrition','progress','messages'];assert.deepEqual(seen.essential.side,['dashboard','training','progress','messages'],'no Eat for Starter');assert.deepEqual(seen.nutrition_only.side,all5);assert.deepEqual(seen.coaching.side,all5);
 assert.deepEqual(seen.essential.rows,['cardio','library','activity','education']);assert.deepEqual(seen.nutrition_only.rows,['cardio','library','recipes','supplements','activity','education']);assert.deepEqual(seen.coaching.rows,['cardio','library','recipes','supplements','activity','checkins','education']);
 // A package without training or progress still leads to everything it has.
 await pack(['activity','supplements']);assert.deepEqual(text('#mobile-nav a[href]'),['dashboard','supplements','activity','messages']);const few=await menu();assert(few.includes('library')&&!few.includes('training'));await go('library');assert(!/not in your current package/i.test(main()));
 pass('The dashboard Check-ins tile and every check-in link are gone for packages without check-ins (Starter, Pro) and stay for Elite');
 pass('The Progress page leaves out the adherence ring, the training bars and the check-in count for packages without check-ins, and keeps them for Elite');
 pass('The tabs, their rows and the menu behind the profile picture show only the pages in the client\'s package (Starter, Pro and Elite), each exactly once; Starter has no Eat tab, no page links to a locked one, and the tabs change as soon as the package does');

 // Bottom-bar labels are translated.
 await go('profile');await lang('ar');for(const key of ['essential','coaching']){await pack(DEFAULTS[key].features);const labels=all('#mobile-nav span').map(x=>x.textContent.trim()).filter(Boolean);assert(labels.length>=4&&labels.every(x=>/[\u0600-\u06ff]/.test(x)),labels.join());}
 },

 // Round 2, 1. Coach wording in nutrition and supplement plan notes: every built-in plan, pages and PDFs, English and Arabic.
 async guidance({w,$,state,main,commit,go,lang,click,role},pass){
  const wording=x=>COACH_WORDING.test(x.notes+' '+(x.notes_ar||'')),plans=state().nutrition_plans.filter(wording),packs=(state().supplement_templates||[]).filter(wording);
  assert(plans.length>=5,'nutrition plans with coach wording: '+plans.length);assert(packs.length>=6,'supplement plans with coach wording: '+packs.length);
  const keep={en:['Check allergies, preparation state and product labels.','Recipe amounts are estimates, not a clinical prescription.'],ar:['راجع الحساسية وحالة التحضير وملصقات المنتجات.','الكميات تقديرية']};
  const printed=async action=>{await click(`#main [data-action="${action}"]`);await until(()=>$('#print-area')?.textContent,'print');const out=$('#print-area').innerHTML;$('#print-area').replaceChildren();return out;};
  for(const l of ['en','ar']){await lang(l);
   for(let i=0;i<Math.max(plans.length,packs.length);i++){
    const plan=plans[i%plans.length],set=packs[i%packs.length];
    await commit((s,c)=>{c.nutrition_id=plan.id;s.nutrition_plans.find(x=>x.id===plan.id).status='published';Object.assign(c,{supplement_plan_name:set.name,supplement_plan_name_ar:set.name_ar,supplement_plan_notes:set.notes,supplement_plan_notes_ar:set.notes_ar});});
    await go('nutrition');assert(!COACH_WORDING.test($('#main').innerHTML),`${l} nutrition page: ${plan.id}`);
    for(const k of keep[l])assert(main().includes(k),`${l} nutrition page lost "${k}" of ${plan.id}`);
    const pdf=await printed('print-nutrition');assert(!COACH_WORDING.test(pdf),`${l} nutrition PDF: ${plan.id}`);for(const k of keep[l])assert(pdf.includes(k),`${l} nutrition PDF lost "${k}"`);
    await go('supplements');assert(!COACH_WORDING.test($('#main').innerHTML),`${l} supplements page: ${set.id}`);assert(main().includes(l==='ar'?set.name_ar:set.name),l+' supplement plan name');
    if(!i&&$('#main [data-action="supplement-print"]:not([disabled])'))assert(!COACH_WORDING.test(await printed('supplement-print')),l+' supplement PDF');
   }
   // A note without coach wording stays whole; one with nothing else leaves no empty box.
   const own='Eat slowly.\nDrink 2.5 L of water; adjust servings if hungry.';
   await commit((s,c)=>{const p=s.nutrition_plans.find(x=>x.id===c.nutrition_id);p.notes=own;p.notes_ar=own;c.supplement_plan_notes=own;c.supplement_plan_notes_ar=own;});
   await go('nutrition');assert(main().includes(own),l+' own note');await go('supplements');assert(main().includes(own),l+' own supplement note');
   await commit((s,c)=>{const p=s.nutrition_plans.find(x=>x.id===c.nutrition_id);p.notes=p.notes_ar='Adjust servings, targets and timing before publishing.';});
   await go('nutrition');assert(!$('#main .nutrition-notes .notice'),l+' empty note box');assert(!/<h3>(Coach guidance|إرشادات المدرب)<\/h3>/.test(await printed('print-nutrition')),l+' empty guidance in the PDF');
   await commit(s=>{for(const p of plans)Object.assign(s.nutrition_plans.find(x=>x.id===p.id),{notes:p.notes,notes_ar:p.notes_ar});});
  }
  await lang('en');
  // The coach reads all of it: in the meal plan builder and on the client's supplement plan.
  await commit((s,c)=>{c.supplement_plan_notes=packs[0].notes;});
  await role('coach','supplements');assert(main().includes(packs[0].notes),'coach supplement note');
  await go('meal-plans');await click(`[data-action="plan-edit"][data-id="${plans[0].id}"]`);await until(()=>$('#main [data-form="editor"] [name="notes"]'),'meal plan builder');
  assert.equal($('#main [name="notes"]').value,plans[0].notes);await click('[data-action="editor-cancel"]');
  pass(`Coach wording in nutrition plan notes ("Adjust servings, targets and timing before publishing") and supplement plan notes is left out of every client page and PDF, for all ${plans.length} nutrition and ${packs.length} supplement templates, in English and Arabic; the allergy and label advice stays, a coach's own note stays whole, and the coach reads everything in the builder`);
 },

 // Round 2, 2-4. Check-in lines by package, the contact card, and one arrow per folding section.
 async lines({w,$,all,main,state,commit,pack,go,lang,click},pass){
  const steps=async()=>{await click('[data-action="attention"]');await until(()=>$('#modal .attention-intro'),'notifications');const out=$('#modal').textContent;$('#modal [data-action="close"]')?.click();await tick();return out;};
  const CHECKIN=/check-?in|المتابعة|متابعات/i;
  for(const l of ['en','ar']){await lang(l);
   for(const key of ['essential','nutrition_only','coaching']){
    const f=DEFAULTS[key].features,has=f.includes('checkins');await go('contact');await pack(f);if(!has)assert(!CHECKIN.test(main()),`${key} ${l} contact page mentions check-ins`);await go('profile');
    assert.equal(/Check-in day|يوم المتابعة/.test(main()),has,`${key} ${l} profile`);if(!has)assert(!CHECKIN.test(main()),`${key} ${l} profile mentions check-ins`);
    // With nothing left to do, and with a setup step left.
    await commit((s,c)=>{c.onboarding={profile:true,guidelines:true,plans:true};});const none=await steps();
    await commit((s,c)=>{c.onboarding={profile:true,guidelines:false,plans:true};});const some=await steps();
    await commit((s,c)=>{c.onboarding={profile:true,guidelines:true,plans:true};});
    if(!has){assert(!CHECKIN.test(none),`${key} ${l} notifications: ${none}`);assert(!CHECKIN.test(some),`${key} ${l} notifications with a step: ${some}`);assert(none.includes(l==='en'?'There are no unfinished setup steps to complete.':'لا توجد خطوات إعداد غير مكتملة.'),none);}
   }
  }
  await lang('en');
  pass('The "Check-in day" line on the profile and the check-in line in the notifications window are gone for packages without check-ins (Starter, Pro) and stay for Elite, in English and Arabic');

  for(const r of ['profile','contact']){await go(r);const card=$('#main .coach-contact-card .row'),name=card.querySelector('strong'),brand=card.querySelector('.caption');
   assert(name.textContent.trim()&&brand.textContent.trim());for(const x of [name,brand])assert.equal(w.getComputedStyle(x).display,'block',r+' contact card');}
  await commit(s=>{s.brand.email='coach@example.test';});await go('contact');for(const x of all('#main .coach-contact-list .caption'))assert.equal(w.getComputedStyle(x).display,'block','contact label');
  pass('On the contact card the coach\'s name, the brand and each contact label stand on their own line');

  await pack(ALL);const arrow=w.PandaUI.icon('down');let seen=0;
  const summaries=where=>{for(const s of all(where+' summary')){seen++;assert(!s.innerHTML.includes(arrow),'second arrow: '+s.textContent);assert(s.querySelectorAll('.summary-symbol').length<=1);}};
  for(const [r,label] of [['progress','Your full measurement history'],['nutrition','Planned meal totals'],['training','Exercise prescriptions'],['cardio'],['checkins'],['supplements']]){await go(r);if(label){const s=all('#main summary').find(x=>x.textContent.includes(label));assert(s,label);assert.equal(s.querySelectorAll('svg').length,1,label+': one symbol, and the arrow from the stylesheet');}summaries('#main');}
  await go('nutrition');assert.equal(all('#main summary').find(x=>x.textContent.includes('Your complete nutrition strategy')).querySelectorAll('svg').length,1);
  const move=state().programs.find(p=>p.id===state().clients.find(c=>c.id===state().preferences.client_id).program_id).sessions[0].exercises[0].exercise_id;
  const b=w.document.createElement('button');b.dataset.action='exercise';b.dataset.id=move;$('#main').append(b);b.click();await until(()=>$('#modal .exercise-more'),'exercise');summaries('#modal');b.remove();
  $('#modal [data-action="close"]')?.click();await tick(200);
  assert(seen>8,'folding sections seen: '+seen);
  pass('"Planned meal totals", "Your full measurement history" and every other folding section show one arrow');
 },

 // Round 2, 5. Meal details in Arabic: nothing in English is left in the meal and food windows.
 async meals({w,$,all,state,commit,go,lang,click},pass,{root}){
  await go('nutrition');await lang('ar');
  const read=()=>{const out=[],t=w.document.createTreeWalker($('#modal'),4);while(t.nextNode())out.push(t.currentNode.data);for(const el of all('#modal [aria-label],#modal [alt],#modal [title]'))for(const a of ['aria-label','alt','title'])if(el.hasAttribute(a))out.push(el.getAttribute(a));return out.map(x=>x.replace(/\s+/g,' ').trim()).filter(Boolean);};
  // Brand names, and the name and record number of the source a food's fiber value comes from, stay as they are.
  const BRANDS=/Grenade|Weetabix|Alpro|Kelloggs|Rice Crispy Square|Snack A Jack|Quorn|Pink Lady|Skinny Whip|Coco Pops|Crunchy Nut|Fry Light|USDA/gi;
  const sources=new Set(state().foods.flatMap(f=>f.fiber_reference?[f.fiber_reference.dataset+' · '+f.fiber_reference.record_id,f.fiber_reference.description]:[]).map(x=>String(x).replace(/\s+/g,' ').trim()));
  const english=where=>{for(const x of read())if(!sources.has(x))assert(!/[A-Za-z]/.test(x.replace(BRANDS,'')),`English in the Arabic ${where}: ${x}`);};
  const plans=[state().nutrition_plans.find(p=>p.id==='nutrition_balanced'),state().nutrition_plans.find(p=>p.id.startsWith('studio_'))];let meals=0,foods=0;
  for(const plan of plans){
   await commit((s,c)=>{c.nutrition_id=plan.id;s.nutrition_plans.find(x=>x.id===plan.id).status='published';});
   for(let v=0;v<plan.variants.length;v++){$(`#main [data-action="variant"][data-index="${v}"]`).click();await tick(20);
    for(let i=0;i<plan.variants[v].meals.length;i++){
     $(`#main [data-action="meal-detail"][data-index="${i}"]`).click();await tick(20);if(!$('#modal .meal-detail'))continue;   // a recipe has its own window
     meals++;english('meal window');assert.equal(all('#modal .ingredient-link').length,plan.variants[v].meals[i].items.length);
     $('#modal [data-action="food-detail"]').click();await tick(20);foods++;assert(/العودة إلى الوجبة/.test($('#modal').textContent));english('food window');
     $('#modal [data-action="close"]')?.click();await tick();
    }
   }
  }
  assert(meals>=8,'meals opened: '+meals);
  // One food of every unit, fiber status and review state.
  const kinds=new Map(state().foods.map(f=>[[f.unit,f.fiber_reference?.status,!!f.reviewed,!!f.fiber_reference?.correction].join(),f]));
  for(const f of kinds.values()){const b=w.document.createElement('button');Object.assign(b.dataset,{action:'food-detail',id:f.id,foodLibrary:'true'});$('#main').append(b);b.click();await tick(4);b.remove();foods++;english('food window of '+f.name);}
  $('#modal [data-action="close"]')?.click();await tick();
  // A meal with no instructions, and one the coach typed.
  await commit((s,c)=>{const p=s.nutrition_plans.find(x=>x.id==='nutrition_balanced');c.nutrition_id=p.id;p.variants[0].meals[0].instructions='';p.variants[0].meals[1].instructions='Grill it, says Coach.';});
  $('#main [data-action="variant"][data-index="0"]').click();await tick(20);
  for(const [i,want] of [[0,'اتبع طريقة التحضير التي حددها مدربك.'],[1,'Grill it, says Coach.']]){$(`#main [data-action="meal-detail"][data-index="${i}"]`).click();await tick(20);assert($('#modal').textContent.includes(want),want);$('#modal [data-action="close"]')?.click();await tick();}
  // Every string of the DRAFT dictionary for these windows is on the list in DEPLOY.md, with its English.
  const source=fs.readFileSync(path.join(root,'src/js/24-account-ui.js'),'utf8'),block=source.slice(source.lastIndexOf('(dictionary=>{')),words=JSON.parse(block.slice(block.indexOf('})({')+3,block.lastIndexOf('}')+1));
  const guide=fs.readFileSync(path.join(root,'docs/DEPLOY.md'),'utf8'),list=guide.slice(guide.indexOf('**Arabic text awaiting a native speaker'),guide.indexOf('**Updating to the coach intake rule'));
  const added=Object.entries(words).slice(Object.keys(words).indexOf('Quantities for one planned meal'));assert(added.length>=25);
  for(const [en,ar] of added)assert(list.includes(`"${en}" → \`${ar}\``),'Not on the DRAFT list in DEPLOY.md: '+en);
  for(const s of ['البروتين','الكربوهيدرات','الدهون','الألياف','الكمية المختارة','الحصة المرجعية','صورة توضيحية للتقديم','القيم الغذائية: ','تُحسب الطاقة من البروتين والكربوهيدرات والدهون.','من الطاقة المحسوبة: ','حبة روبيان','الأهداف وإجماليات الخطة منفصلة. إجمالي الألياف','اضرب الكميات فقط في عدد الأيام التي ستكرر فيها هذا اليوم.','تبقى خططك وتقدمك في أقسامها.'])assert(list.includes(s),'Not on the DRAFT list in DEPLOY.md: '+s);
  await lang('en');
  pass(`In Arabic no English is left in the meal details (${meals} built-in meals) or the food windows opened from them (${foods} foods), including the descriptions for screen readers; brand names, nutrition sources and what a coach types stay as written, and every new string is on the DRAFT list in DEPLOY.md`);
 },

 // 9. The two password errors on the setup page, in Arabic; every DRAFT string is on the list in DEPLOY.md.
 async arabic(_,pass,{root,html}){
  const answer=(url,body)=>{if(!url.startsWith('/functions/v1/panda-signup'))return [404,{message:'no'}];if(body.action==='check_setup')return [200,{username:'client.a'}];
   if(body.password.length<12)return [400,{error:'Use a password with 12–128 characters.'}];return [422,{error:'This password has appeared in a data breach. Please choose a different one.'}];};
  const t=setupPage(html,'https://panda.test/#setup='+'a'.repeat(43),w=>{w.fetch=async(url,o={})=>{const u=new URL(url),[status,data]=answer(u.pathname,o.body?JSON.parse(o.body):{});return {ok:status<300,status,headers:new Map(),text:async()=>JSON.stringify(data)};};}),$=s=>t.w.document.querySelector(s);
  try{
   await until(()=>t.w.PandaExperience&&t.w.PandaCloud,'portal');t.w.PandaExperience.set('language','ar');
   const form=()=>$('[data-auth-form="setup-password"]');await until(()=>form()&&!form().hidden,'setup form');
   const attempt=async v=>{form().querySelector('[name="password"]').value=v;form().querySelector('[name="confirm"]').value=v;form().dispatchEvent(new t.w.Event('submit',{bubbles:true,cancelable:true}));await tick(120);return form().querySelector('.form-error').textContent;};
   assert.equal(await attempt('password1234'),'ظهرت كلمة المرور هذه في تسريب بيانات. يُرجى اختيار كلمة مرور مختلفة.');
   assert.equal(await attempt('short'),'استخدم كلمة مرور من 12 إلى 128 حرفاً.');
   assert.equal(t.w.PandaI18n.translate('Use a password with 12–128 characters.'),'استخدم كلمة مرور من 12 إلى 128 حرفاً.');
  }finally{await tick(100);t.close();}
  const read=f=>fs.readFileSync(path.join(root,f),'utf8'),guide=read('docs/DEPLOY.md'),list=guide.slice(guide.indexOf('**Arabic text awaiting a native speaker'),guide.indexOf('**Updating to the coach intake rule'));
  const nouns=new Set([...read('src/js/26-portal.js').matchAll(/counted\((?:[^()']|\([^()]*(?:\([^()]*\)[^()]*)*\)|'[^']*'(?=\?|:|\]))*,'[^']*','[^']*','([^']*)'\)/g)].map(m=>m[1]));
  assert(nouns.size>=15,'counted nouns found: '+nouns.size);
  for(const s of [...nouns,'المدة بالأسابيع','الأدلة المنشورة','الموضوعات','أطعمة تحتاج إلى قيمة الألياف','التمارين المطابقة','القياسات المسجلة','الأقسام المكتملة','ظهرت كلمة المرور هذه في تسريب بيانات. يُرجى اختيار كلمة مرور مختلفة.','استخدم كلمة مرور من 12 إلى 128 حرفاً.','يحدد مدربك بيانات الدعم.','يحدد مدربك بيانات التواصل.'])assert(list.includes(s),'Not on the DRAFT list in DEPLOY.md: '+s);
  pass('On the Arabic setup page the "appeared in a data breach" and 12–128 character errors are in Arabic (DRAFT); every new Arabic string is on the list in DEPLOY.md awaiting a native speaker');
 }
};
async function ui({root},html,pass,only=Object.keys(PARTS)){
 for(const name of only){
  const c=name==='arabic'?null:await client(html);
  try{await PARTS[name](c,pass,{root,html});c?.done();}finally{c?.p.close();}
 }
}
module.exports={sql,ui,client};
