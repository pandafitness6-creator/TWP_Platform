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
const usedBy=(s,id)=>s.clients.filter(c=>[c.program_id,c.cardio_id,c.nutrition_id].includes(id));
// Made for one person: then also the cues in it can be about that person.
const personal=(s,p,names)=>!!p.calorie_calculation||/^individual/i.test(p.origin||'')||/individual copy/i.test(p.name)||TARGETS.test(p.name)||names(p.name)||names(p.name_ar)||usedBy(s,p.id).length===1;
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
 delete p.calorie_calculation;delete p.origin;delete p._restricted;
 const hidden=one?unread(s,source,names):()=>false,plain=k=>{const v=plainName(source,k,names);return readyMade(v)?v:v.split(' · ').filter(x=>!hidden(x)).join(' · ');};
 const name=plain('name')||{nutrition_plans:'Nutrition plan',supplement_templates:'Supplement plan'}[type]||(source.plan_type==='cardio'?'Cardio plan':'Training plan'),ar=plain('name_ar');
 clean(p,names,one,hidden);
 p.name=name.slice(0,110)+' · copy';p.name_ar=ar?ar.slice(0,110)+' · نسخة':'';
 for(const k of NOTES)if(top[k]!==undefined)p[k]=readyMade(top[k])?top[k]:'';
 return p;
}
// A copy for one client who already has the plan. They see the same text as before, except where it is about somebody else.
function forClient(s,type,source,client){
 const about=namer(s.clients.filter(c=>c.id!==client.id),client),p=copy(source);
 const client_notes=new Map();(function keep(x){if(!x||typeof x!=='object')return;for(const k of FOR_CLIENT)if(x[k])client_notes.set(x,{...client_notes.get(x),[k]:x[k]});for(const k of ['sessions','exercises','warmup','cooldown','variants','meals'])if(Array.isArray(x[k]))x[k].forEach(keep);})(p);
 clean(p,about,false);for(const [x,notes] of client_notes)for(const [k,v] of Object.entries(notes))x[k]=about(v)?'':v;
 for(const k of NOTES)if(about(p[k]))p[k]='';
 if(usedBy(s,source.id).some(c=>c.id!==client.id))delete p.calorie_calculation;
 const any=namer(s.clients),base=plainName(source,'name',any),ar=plainName(source,'name_ar',any),first=client.name.trim().split(/\s+/)[0];
 p.id=S.id(type==='programs'?'plan':'nutrition');p.name=(first+' · '+(base||(type==='nutrition_plans'?'Nutrition plan':source.plan_type==='cardio'?'Cardio plan':'Training plan'))).slice(0,120);
 if(ar)p.name_ar=(first+' · '+ar).slice(0,120);else delete p.name_ar;
 p.origin='Individual plan';p.version=1;p.versions=[];p.status='published';return p;
}
return {t,WATER,blank,duplicate,forClient,usedBy,readyMade};
})();
