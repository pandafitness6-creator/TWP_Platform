/* Plans as a whole: an empty one, a clean copy for anybody, a copy for one client, and who uses a plan. A plan that was made for
   a client can hold their name, their injuries and their numbers in any text. So a copy for anybody keeps the structure (days,
   exercises, sets, meals, portions, targets) and only such text as is safe; what is dropped is decided here and nowhere else.
   The pages are in 26-portal.js. */
window.PandaPlans=(()=>{'use strict';
const S=PandaServices,copy=x=>structuredClone(x);
const arabic=()=>window.PandaExperience?.get().language==='ar';
// ARABIC: a DRAFT awaiting a native speaker's check, listed in docs/DEPLOY.md.
const AR={
 'A clean copy. Names of clients, the description and all notes were left out. Write your own, or leave them empty.':'نسخة نظيفة. لم تُنسخ أسماء العملاء ولا الوصف ولا الملاحظات. اكتب نصك أو اتركها فارغة.',
 'Enter the calorie target before you publish this plan.':'أدخل هدف السعرات قبل نشر هذه الخطة.',
 'Needs a plan':'يحتاج إلى خطة','since today':'منذ اليوم','waiting 1 day':'ينتظر منذ يوم واحد','waiting {n} days':'أيام الانتظار: {n}',
 'No training plan':'بدون خطة تدريب','No nutrition plan':'بدون خطة تغذية','This client has no nutrition plan yet. Assign one first.':'ليس لهذا العميل خطة تغذية بعد. خصص له خطة أولاً.','No client has a nutrition plan yet. Assign one first.':'لا يوجد عميل لديه خطة تغذية بعد. خصص خطة أولاً.','Your coach has not assigned this plan yet.':'لم يخصص مدربك هذه الخطة بعد.',
 'This plan is used by':'هذه الخطة يستخدمها','Your changes apply to all of them when you save.':'تنطبق تغييراتك عليهم جميعاً عند الحفظ.','Your changes apply to this client when you save.':'تنطبق تغييراتك على هذا العميل عند الحفظ.','Make a copy for this client':'إنشاء نسخة لهذا العميل','The copy keeps the changes you made here. It is assigned to this client at once, and the others keep the plan as it was saved.':'تحتفظ النسخة بالتغييرات التي أجريتها هنا. تُخصص لهذا العميل فوراً، ويحتفظ الآخرون بالخطة كما حُفظت.','The copy is assigned. You are now editing the plan of':'تم تخصيص النسخة. أنت الآن تعدّل خطة',
 'Clients with a standard plan':'عملاء لديهم خطة قياسية','They still have the plan that every new client used to get by itself. New clients start without one.':'ما زالت لديهم الخطة التي كان كل عميل جديد يحصل عليها تلقائياً. يبدأ العملاء الجدد الآن بدون خطة.',
 'Copies from recipes':'نسخ من الوصفات','Adding a recipe to a meal plan used to make a new food for every ingredient. It no longer does. Nothing was deleted: plans still use some of these.':'كانت إضافة وصفة إلى خطة وجبات تنشئ طعاماً جديداً لكل مكوّن. لم يعد ذلك يحدث. لم يُحذف شيء: ما زالت بعض الخطط تستخدمها.','copies':'عدد النسخ','used in plans':'خطط تستخدمها',
};
const t=x=>arabic()?AR[x]||x:x;

// What a day of water is when nobody has set a target, in liters. The database uses the same number (migration 056).
const WATER=3;
const empty=(name,type)=>({id:S.id(type==='programs'?'plan':'nutrition'),name,name_ar:'',status:'draft',version:0,versions:[],notes:'',notes_ar:''});
function blank(type,planType=''){
 const day=(name,image)=>({id:S.id('session'),name,day:'Flexible',focus:'',image,exercises:[]});
 if(type==='nutrition_plans')return {...empty('New nutrition plan',type),targets:{calories:0,protein:0,carbs:0,fat:0,fiber:0,water:WATER},variants:[{id:S.id('variant'),name:'Day 1',meals:[{id:S.id('meal'),name:'Meal 1',time:'',image:'',instructions:'',items:[]}]}]};
 const cardio=planType==='cardio';
 return {...empty(cardio?'New cardio plan':'New training plan',type),weeks:8,...(cardio?{plan_type:'cardio'}:{}),description:'',description_ar:'',sessions:[cardio?day('Cardio session 1','assets/treadmill.webp'):day('Training day 1','assets/equipment.webp')]};
}

// --- What a copy may keep ----------------------------------------------------------------------------------------------------
// Every text that came with the portal. It was written before there was a client, so it is safe in every copy.
let own=null;
function readyMade(x){
 if(!own){own=new Set();const walk=v=>{if(typeof v==='string')own.add(v.trim());else if(v&&typeof v==='object')Object.values(v).forEach(walk);};[PANDA_PLAN_LIBRARY,PANDA_CARDIO_TEMPLATES,PANDA_SUPPLEMENT_PLANS,PANDA_SEED_BASE.programs,PANDA_SEED_BASE.nutrition_plans].forEach(walk);}
 return own.has(String(x).trim());
}
const LETTER='[\\p{L}\\p{M}\\p{N}]',quote=x=>x.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const word=(x,flags)=>new RegExp(`(?<!${LETTER})${quote(x)}(?!${LETTER})`,flags);
// Does a text name one of these clients? The whole name in any case; a part of it when it is written like a name ("Will", not
// "you will") or is long enough not to be an everyday word.
const partsOf=c=>(c.name||'').trim().split(/[\s,.·-]+/).filter(p=>[...p].length>=3);
function namer(clients,except=null){
 const tests=[],same=new Set(except?partsOf(except).map(x=>x.toLowerCase()):[]);
 for(const c of clients){const full=(c.name||'').trim();if(!full||full===except?.name.trim())continue;tests.push(x=>word(full,'iu').test(x));
  for(const part of partsOf(c).filter(p=>!same.has(p.toLowerCase())))tests.push(x=>{for(const m of x.matchAll(word(part,'giu'))){const first=m[0][0];if(first===first.toUpperCase()||[...part].length>=5)return true;}return false;});}
 return x=>typeof x==='string'&&!readyMade(x)&&tests.some(f=>f(x));
}
const TARGETS=/nutrition targets|أهداف التغذية/i,COPY=/^(individual copy|copy|نسخة( فردية)?|restored v\d+|nutrition targets|أهداف التغذية)$/i;
// --- Who has which plan -------------------------------------------------------------------------------------------------------
// The plan a client still waits for: the training plan, or in a package without training the nutrition plan. '' when there is none.
function missing(s,c){const f=s.packages.find(p=>p.id===c.package_id)?.features||[];return f.includes('training')?c.program_id?'':'training':f.includes('nutrition')&&!c.nutrition_id?'nutrition':'';}
// How long, in words. The database knows the day (client_light, migration 056); before its answer, or in the demo, the day the
// account was made, or the start date.
function waiting(s,c,light){
 const cloud=window.PandaCloud,x=cloud.expiry,zone=x.validZone(c.timezone)?c.timezone:x.defaultZone(s.brand),today=light?.today||x.localDay(zone),made=cloud.accounts?.find(a=>a.user_id===c.id)?.created_at;
 const since=light?.plan_since||(made?x.localDay(zone,Date.parse(made)):c.start_date),n=Math.max(0,Math.round((Date.parse(today)-Date.parse(since))/864e5));
 return t('Needs a plan')+' · '+(n?n===1?t('waiting 1 day'):t('waiting {n} days').replace('{n}',n):t('since today'));
}
// The two plans that every new client got by itself until migration 056.
const STANDARD=['plan_strength','nutrition_balanced'];
function standardCard(s){
 const {esc:e}=PandaUI,rows=s.clients.filter(c=>c.status!=='archived').map(c=>[c,[['program_id','programs','training'],['nutrition_id','nutrition_plans','nutrition']].filter(([k,,part])=>STANDARD.includes(c[k])&&/* Only what the package shows the client. */s.packages.find(p=>p.id===c.package_id)?.features.includes(part)).map(([k,type])=>s[type].find(p=>p.id===c[k])?.name).filter(Boolean)]).filter(([,names])=>names.length).sort(([a],[b])=>a.name.localeCompare(b.name));
 return rows.length?`<details class="panel section" data-standard-plans data-no-translate><summary>${e(t('Clients with a standard plan'))} (${rows.length})</summary><p class="caption section">${e(t('They still have the plan that every new client used to get by itself. New clients start without one.'))}</p>${rows.map(([c,names])=>`<a class="list-row" href="#/client?id=${encodeURIComponent(c.id)}&amp;part=plans"><span><strong><bdi>${e(c.name)}</bdi></strong><small class="caption"> · ${names.map(x=>`<bdi>${e(x)}</bdi>`).join(' · ')}</small></span></a>`).join('')}</details>`:'';
}
// In the editor: who has this plan, and a way to change it for one of them only. Above a client's own plan stands the client.
function users(s,p){
 const {esc:e,btn}=PandaUI,list=p.client_id?[]:usedBy(s,p.id);if(!list.length)return '';
 // The names are always there. A long list of buttons is folded, so the plan itself stays in reach.
 const many=list.length>4,fold=x=>many?`<details class="section"><summary>${e(t('Make a copy for this client'))}</summary>${x}</details>`:x;
 return `<div class="notice ${list.length>1?'warning':''} section" data-plan-users data-no-translate><p><strong>${e(t('This plan is used by'))}${list.length>1?` (${list.length})`:''}: ${list.map(c=>`<bdi>${e(c.name)}</bdi>`).join(arabic()?'، ':', ')}</strong></p><p>${e(t(list.length>1?'Your changes apply to all of them when you save.':'Your changes apply to this client when you save.'))}</p>${list.length>1?fold(list.map(c=>`<div class="list-row"><div class="spacer"><strong><bdi>${e(c.name)}</bdi></strong></div>${btn('plan-copy-for',e(t('Make a copy for this client')),false,`data-id="${e(c.id)}" aria-label="${e(t('Make a copy for this client')+' · '+c.name)}"`)}</div>`).join('')+`<p class="caption section">${e(t('The copy keeps the changes you made here. It is assigned to this client at once, and the others keep the plan as it was saved.'))}</p>`):''}</div>`;
}
const usedBy=(s,id)=>s.clients.filter(c=>[c.program_id,c.cardio_id,c.nutrition_id].includes(id));
// Made for one person: then also the cues in it can be about that person.
const personal=(s,p,names)=>!!p.client_id||!!p.calorie_calculation||/^individual/i.test(p.origin||'')||/individual copy/i.test(p.name)||TARGETS.test(p.name)||names(p.name)||names(p.name_ar)||usedBy(s,p.id).length===1;
// "Ada · Balanced" → "Balanced". A client who was deleted is not in the list: in front of "Nutrition targets" is always a name.
function plainName(p,key,names){
 const name=p[key]||'',parts=name.split(' · ');if(!name||readyMade(name))return name;
 if(TARGETS.test(name)||/^individual recipe/i.test(p.origin||'')&&parts.length>1)parts.shift();
 return parts.filter(x=>!names(x)&&!COPY.test(x.trim())).join(' · ');
}
// A name in the other alphabet is not found by its letters: "ماريسول" is Marisol. Then only the portal's own words are safe.
const arabicText=x=>/\p{Script=Arabic}/u.test(x);
function unread(s,p,names){
 const users=usedBy(s,p.id),who=users.length?users:s.clients.filter(c=>{const n=namer([c]);return n(p.name)||n(p.name_ar);});
 return x=>typeof x==='string'&&!!x&&!readyMade(x)&&who.some(c=>arabicText(c.name||'')!==arabicText(x));
}
const NOTES=['description','description_ar','summary','summary_ar','notes','notes_ar'],CUES=['notes','notes_ar','instructions','instructions_ar'],FOR_CLIENT=['client_note','client_note_ar','recipe_note'];
const TEXTS=['name','name_ar','focus','focus_ar','load','tempo','intervals','prescription','time','duration','speed','incline_resistance','distance_target','step_target','recovery','dose','dose_ar','timing','timing_ar','purpose','purpose_ar'];
// The instructions of a meal from the recipe library are the recipe's own steps.
const fromRecipe=(x,k)=>k==='instructions'&&x.recipe_snapshot?.steps?.join('\n\n')===x[k];
const TITLES=['name','name_ar','focus','focus_ar'];
function clean(x,names,forOne,hidden=()=>false){
 for(const k of FOR_CLIENT)if(x[k])x[k]='';
 for(const k of CUES)if(x[k]&&!readyMade(x[k])&&!fromRecipe(x,k)&&(forOne||names(x[k])))x[k]='';
 for(const k of TEXTS)if(names(x[k])||TITLES.includes(k)&&hidden(x[k]))x[k]='';
 if(x.cardio&&typeof x.cardio==='object')clean(x.cardio,names,forOne);
 for(const k of ['sessions','exercises','warmup','cooldown','variants','meals','items'])if(Array.isArray(x[k]))x[k].forEach((y,i)=>{clean(y,names,forOne,hidden);if(y.name==='')y.name={sessions:'Training day ',variants:'Day ',meals:'Meal ',items:'Item '}[k]+(i+1);});
}
// A copy for anybody: of a training, cardio or nutrition plan (type), or of a supplement template.
function duplicate(s,type,source){
 const names=namer(s.clients),p=copy(source),one=personal(s,source,names),top=Object.fromEntries(NOTES.map(k=>[k,p[k]]));
 p.id=S.id({programs:'plan',nutrition_plans:'nutrition',supplement_templates:'supp_template'}[type]);p.status='draft';p.version=type==='supplement_templates'?1:0;if(type!=='supplement_templates')p.versions=[];
 delete p.calorie_calculation;delete p.origin;delete p._restricted;delete p.client_id;
 const hidden=one?unread(s,source,names):()=>false,plain=k=>{const v=plainName(source,k,names);return readyMade(v)?v:v.split(' · ').filter(x=>!hidden(x)).join(' · ');};
 const name=plain('name')||{nutrition_plans:'Nutrition plan',supplement_templates:'Supplement plan'}[type]||(source.plan_type==='cardio'?'Cardio plan':'Training plan'),ar=plain('name_ar');
 clean(p,names,one,hidden);
 p.name=name.slice(0,110)+' · copy';p.name_ar=ar?ar.slice(0,110)+' · نسخة':'';
 for(const k of NOTES)if(top[k]!==undefined)p[k]=readyMade(top[k])?top[k]:'';
 return p;
}
// A copy for one client. They see the same text as before, except where it is about somebody else. The copy belongs to them
// (client_id, migration 057); their name is not in its title.
function forClient(s,type,source,client){
 const about=namer(s.clients.filter(c=>c.id!==client.id),client),p=copy(source);
 const client_notes=new Map();(function keep(x){if(!x||typeof x!=='object')return;for(const k of FOR_CLIENT)if(x[k])client_notes.set(x,{...client_notes.get(x),[k]:x[k]});for(const k of ['sessions','exercises','warmup','cooldown','variants','meals'])if(Array.isArray(x[k]))x[k].forEach(keep);})(p);
 clean(p,about,false);for(const [x,notes] of client_notes)for(const [k,v] of Object.entries(notes))x[k]=about(v)?'':v;
 for(const k of NOTES)if(about(p[k]))p[k]='';
 if(usedBy(s,source.id).some(c=>c.id!==client.id))delete p.calorie_calculation;
 const any=namer(s.clients),base=plainName(source,'name',any),ar=plainName(source,'name_ar',any);
 p.id=S.id({programs:'plan',nutrition_plans:'nutrition',supplement_templates:'supp_template'}[type]);p.name=(base||{nutrition_plans:'Nutrition plan',supplement_templates:'Supplement plan'}[type]||(source.plan_type==='cardio'?'Cardio plan':'Training plan')).slice(0,120);
 if(ar)p.name_ar=ar.slice(0,120);else delete p.name_ar;
 p.client_id=client.id;p.version=1;p.status='published';if(type!=='supplement_templates'){p.origin='Individual plan';p.versions=[];}return p;
}
// The foods that recipes left behind in Foods until this was fixed: one line for each name. Only a list; plans may still use them.
function recipeCopies(s){
 const {esc:e}=PandaUI,rows=new Map(),used=new Map();
 for(const p of s.nutrition_plans)for(const id of new Set((p.variants||[]).flatMap(v=>v.meals.flatMap(m=>m.items.map(i=>i.food_id)))))used.set(id,[...(used.get(id)||[]),p.id]);
 const copies=s.foods.filter(f=>PandaRecipes.isCopy(f));for(const f of copies){const x=rows.get(f.name)||{n:0,plans:new Set()};x.n++;for(const p of used.get(f.id)||[])x.plans.add(p);rows.set(f.name,x);}
 return copies.length?`<details class="panel section" data-recipe-copies data-no-translate><summary>${e(t('Copies from recipes'))} (${copies.length})</summary><p class="caption section">${e(t('Adding a recipe to a meal plan used to make a new food for every ingredient. It no longer does. Nothing was deleted: plans still use some of these.'))}</p><ul class="section">${[...rows].sort(([a],[b])=>a.localeCompare(b)).map(([name,x])=>`<li><bdi>${e(name)}</bdi> · ${e(t('copies'))}: ${x.n} · ${e(t('used in plans'))}: ${x.plans.size}</li>`).join('')}</ul></details>`:'';
}
for(const [k,v] of Object.entries(AR))if(!Object.hasOwn(window.PandaI18n.dictionary,k))window.PandaI18n.dictionary[k]=v;
return {AR,t,WATER,STANDARD,blank,duplicate,forClient,usedBy,missing,waiting,standardCard,recipeCopies,users,
 personal:(s,p,except)=>personal(s,p,namer(s.clients,except)),names:(p,c)=>{const n=namer([c]);return n(p.name)||n(p.name_ar);}};
})();
