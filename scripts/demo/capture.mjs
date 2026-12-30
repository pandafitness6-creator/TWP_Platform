// Captures the promo library from the dev portal: screenshots and frame-by-frame MP4 recordings of the
// client side, the coach side and draft Arabic client screens, at phone, laptop and monitor sizes.
// Run: npm run demo:capture:dev (after npm run demo:seed:dev). Output: Desktop/TWP-Promo-Assets, never the repo.
// Options (environment variables, all optional):
//   DEMO_ONLY=<regex>   only scenes whose "<group>/<device>/<NN-slug>" matches; device is phone, laptop or monitor,
//                       e.g. DEMO_ONLY="^coach/laptop/0[1-3]". Scenes finished in an earlier run are skipped.
//   DEMO_FORCE=1        capture again even where the scene or file already exists (default: keep them)
//   DEMO_OUT=<folder>   another output folder (default: <home>/Desktop/TWP-Promo-Assets)
//   DEMO_TODAY, FFMPEG, CHROME_PATH
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {devSettings,client,main,say,stop,demoToday,at,DEMO_TAG} from './guard.mjs';
import {launchChrome} from './cdp.mjs';
import {openScene,closeScene,screenshot,settle,waitReady,Recording,DEVICES} from './stage.mjs';
import {PEOPLE,COACH_TZ} from './data.mjs';
import {writeDocs} from './docs.mjs';

const OUT=path.resolve(process.env.DEMO_OUT||path.join(os.homedir(),'Desktop','TWP-Promo-Assets'));
const ONLY=process.env.DEMO_ONLY?new RegExp(process.env.DEMO_ONLY,'i'):null,FORCE=process.env.DEMO_FORCE==='1';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

function findFfmpeg(){
 const tries=[process.env.FFMPEG,'ffmpeg'];
 const base='C:/ffmpeg';try{for(const d of fs.readdirSync(base))tries.push(path.join(base,d,'bin','ffmpeg.exe'));}catch{}
 for(const p of tries.filter(Boolean)){const r=spawnSync(p,['-hide_banner','-encoders'],{encoding:'utf8'});if(r.status===0&&/libx264/.test(r.stdout))return p;}
 stop('ffmpeg with libx264 was not found. Install ffmpeg or set FFMPEG to ffmpeg.exe.');
}

// --- Scenes --------------------------------------------------------------------------------------------
// Each scene runs once per device. s.shot() and s.record() name the files; about/use go into the README.
const layla='demo-layla',hamad='demo-hamad',nikau='demo-nikau',coach='panda-coach';
const modal='#modal',inModal={within:modal};
const firstAction=(a,extra='')=>`[data-action=${a}]${extra}`;
const tapText=(sel,text)=>`const e=[...document.querySelectorAll(${JSON.stringify(sel)})].find(x=>(x.getAttribute('aria-label')||x.textContent||'').includes(${JSON.stringify(text)}));if(!e)throw Error('No element for '+${JSON.stringify(text)});e.click();`;

const CLIENT=[
 {n:1,slug:'dashboard',user:layla,route:'dashboard',run:async s=>{
  await s.shot('dashboard',{about:'Client home: welcome, today\u2019s workout, nutrition targets, latest check-in adherence.',use:'Opening shot: everything in one portal.'});
  await s.shot('dashboard-2',{y:.9,about:'Home, second screen: current plan and this week\u2019s sessions.'});
  await s.shot('dashboard-3',{y:1.8,about:'Home, third screen: nutrition summary, consistency ring, explore tiles.'});
  await s.record('dashboard-scroll',async r=>{await r.hold(1.2);await r.tour({maxSteps:6});await r.hold(1);},{about:'Slow scroll down the client home.',use:'Hero b-roll; the whole-portal overview.'});
 }},
 {n:2,slug:'training-plan',user:layla,route:'training',run:async s=>{
  await s.shot('training-plan',{about:'Training plans: the client\u2019s personal 12-week programme.'});
  await s.shot('training-plan-2',{y:.9,about:'Programme timeline and the week\u2019s training days.'});
  await s.record('training-plan-scroll',async r=>{await r.hold(1);await r.tour({maxSteps:5});await r.hold(.8);},{about:'Scroll through the training programme page.'});
 }},
 {n:3,slug:'workout',user:layla,route:'training',run:async s=>{
  await s.record('workout-open-exercise',async r=>{
   await r.hold(1);await r.tap(firstAction('open-training-day'));await r.waitFor(`document.querySelector('[data-action=exercise]')`);await r.hold(1);
   await r.scrollToElement(firstAction('exercise'),1.4,{margin:s.vh*.25});await r.hold(.8);
   await r.tour({maxSteps:2,pause:.5});
   await r.scrollToElement(firstAction('exercise'),1.2,{margin:s.vh*.25});await r.hold(.5);
   await r.tap(firstAction('exercise'));await r.hold(1.4);await r.tour({...inModal,maxSteps:2,pause:.8});
   await r.tap(`${modal} [data-action=close]`);await r.hold(.8);
  },{about:'Open today\u2019s workout, scroll the exercises, open the exercise guide with photo and muscles worked.',use:'Training feature beat.'});
  await s.go('training?day=2');
  await s.shot('workout',{about:'Today\u2019s workout (Upper B): exercises with sets, reps, rest and effort.'});
  await s.shot('workout-2',{el:firstAction('exercise'),about:'Workout exercises with technique links.'});
  await s.tap(firstAction('exercise'));
  await s.shot('exercise-guide',{about:'Exercise guide: photo, cues and muscles worked.'});
  await s.shot('exercise-guide-2',{y:.75,within:modal,about:'Exercise guide: muscles worked and coaching cues.'});
 }},
 {n:4,slug:'nutrition',user:layla,route:'nutrition',run:async s=>{
  await s.shot('nutrition',{about:'Nutrition: daily calorie and macro targets, hydration.',use:'Nutrition feature beat.'});
  await s.shot('nutrition-2',{y:.9,about:'Meal plan for the day with menu tabs.'});
  await s.shot('nutrition-3',{y:1.8,about:'Meals and recipe links.'});
  await s.record('nutrition-meal-detail',async r=>{await r.hold(1);await r.tour({maxSteps:3});await r.scrollToElement(firstAction('meal-detail'),1,{margin:s.vh*.4});await r.hold(.5);await r.tap(firstAction('meal-detail'));await r.hold(1.4);await r.tour({...inModal,maxSteps:2});await r.tap(`${modal} [data-action=close]`);await r.hold(.8);},{about:'Scroll the meal plan and open a meal\u2019s ingredients and macros.'});
  await s.record('nutrition-grocery-list',async r=>{await r.hold(.8);await r.tap(firstAction('grocery'));await r.hold(1.4);await r.tour({...inModal,maxSteps:3});await r.tap(`${modal} [data-action=close]`);await r.hold(.6);},{about:'Open the automatic grocery list.'});
  await s.go('nutrition');await s.tap(firstAction('meal-detail'));await s.shot('meal-detail',{about:'Meal details: ingredients and macros.'});
  await s.go('nutrition');await s.tap(firstAction('grocery'));await s.shot('grocery-list',{about:'Grocery list built from the meal plan.'});
 }},
 {n:5,slug:'progress',user:layla,route:'progress',run:async s=>{
  await s.shot('progress',{about:'Progress: body-weight chart, 74.0 to 68.9 kg over 10 weeks.',use:'Progress feature beat; results through charts.'});
  await s.shot('progress-2',{y:.9,about:'Body measurements (waist, chest, hips, arm) with change since last time.'});
  await s.shot('progress-3',{y:1.8,stopAbove:firstAction('photo'),about:'Consistency ring and training-days chart.'});
  await s.record('progress-scroll',async r=>{await r.hold(1.2);await r.tour({until:firstAction('photo'),maxSteps:6});await r.hold(1);},{about:'Scroll the progress charts and measurements (stops before the photo section).'});
 }},
 {n:6,slug:'checkin',user:layla,route:'checkins',run:async s=>{
  await s.shot('checkin',{about:'Weekly check-in: status complete, 11 check-ins shared, 89% adherence.',use:'Check-in feature beat.'});
  await s.shot('checkin-2',{y:.9,about:'This week\u2019s check-in and the history list.'});
  await s.record('checkin-coach-feedback',async r=>{await r.hold(1);await r.scrollToElement(firstAction('checkin-detail'),1.6,{margin:s.vh*.3});await r.hold(.6);await r.tap(firstAction('checkin-detail'));await r.hold(1.4);await r.tour({...inModal,maxSteps:3});await r.hold(.6);},{about:'Open the latest check-in and read the coach\u2019s feedback.'});
  await s.go('checkins');await s.tap(firstAction('checkin-detail'));await s.shot('checkin-coach-feedback',{about:'A reviewed check-in with the coach\u2019s written feedback.'});
 }},
 {n:7,slug:'checkin-form',user:nikau,route:'checkins',run:async s=>{
  await s.shot('checkin-form',{about:'Check-in due today (client Nikau, Auckland).'});
  await s.shot('checkin-form-2',{el:'form[data-form=checkin]',about:'The weekly check-in form: weight, sleep, ratings, adherence and notes.'});
  await s.record('checkin-form-submit',async r=>{
   await r.hold(1);await r.scrollToElement('form[data-form=checkin]',1.4,{margin:s.vh*.12});await r.hold(.4);
   const field=async(sel,text)=>{await r.scrollToElement(sel,.6,{margin:s.vh*.35});await r.type(sel,text,16);await r.hold(.2);};
   await field('input[name=sleep_hours]','7.5');
   for(const [k,v] of [['sleep_quality',4],['digestion',4],['energy',5],['hunger',3],['stress',2]]){const sel=`input[name=${k}][value="${v}"]`;await r.scrollToElement(sel,.45,{margin:s.vh*.4});await r.tap(sel);await r.hold(.3);}
   await field('input[name=training_days]','4');
   await field('textarea[name=training]','All four sessions. Incline press 32.5 kg for 8.');
   await field('input[name=adherence]','92');
   await field('textarea[name=nutrition]','Hit my calories every day, even on site.');
   await field('textarea[name=wins]','Up to 82 kg!');
   await r.scrollToElement('form[data-form=checkin] button[type=submit]',.8,{margin:s.vh*.55});await r.hold(.4);
   await r.tap('form[data-form=checkin] button[type=submit]');await r.hold(2.2);
  },{about:'Fill in and submit the weekly check-in (ratings, sleep, adherence, notes).',use:'Check-in feature beat: how easy the weekly reflection is.'});
 }},
 {n:8,slug:'messages',user:layla,route:'messages',run:async s=>{
  await s.waitFor(`document.querySelector('[data-chat-status]')?.textContent.includes('Live')`,20000).catch(()=>{});
  await s.shot('messages',{keep:true,about:'Private coach chat with live updates.',use:'Communication beat.'});
  await s.record('messages-live-reply',async r=>{
   await r.waitFor(`document.querySelector('[data-chat-status]')?.textContent.includes('Live')`,20000).catch(()=>{});
   await r.hold(1.5);
   const id=await s.chat(layla,'Sunday 10am works. I\u2019ll send your next block on Saturday so you can look it over first.');
   try{
    await r.waitFor(`[...document.querySelectorAll('[data-chat-log] p')].some(p=>p.textContent.includes('Sunday 10am'))`,25000);
    await r.hold(2.2);await r.type('[data-chat-text]','Perfect, see you Sunday!',15);await r.hold(.4);
    await r.tap('[data-chat-send]');await r.waitFor(`[...document.querySelectorAll('[data-chat-log] p')].some(p=>p.textContent.includes('see you Sunday'))`,10000);await r.hold(2);
   }finally{await s.unchat(id);}
  },{about:'A coach reply arrives live; the client answers.',use:'Communication beat: real-time coach chat.'});
 }},
 {n:9,slug:'recipes',user:layla,route:'recipes',run:async s=>{
  await s.shot('recipes',{about:'Recipes the coach selected for the client, with macros.'});
  await s.shot('recipes-2',{y:.9,about:'Recipe cards with time, calories and protein.'});
  await s.record('recipe-open',async r=>{await r.hold(1);await r.scrollToElement(firstAction('recipe-open'),1.2,{margin:s.vh*.2});await r.hold(.5);await r.tap(firstAction('recipe-open'));await r.hold(1.4);await r.tour({...inModal,maxSteps:3});await r.tap(`${modal} [data-action=close]`);await r.hold(.6);},{about:'Open a recipe: photo, ingredients, steps and macros.'});
  await s.tap(firstAction('recipe-open'));await s.shot('recipe-detail',{about:'Recipe detail with ingredients and macros.'});
 }},
 {n:10,slug:'exercise-library',user:layla,route:'library',run:async s=>{
  await s.shot('exercise-library',{about:'Exercise library: 710 exercises with filters.'});
  await s.record('exercise-library-muscle-map',async r=>{
   await r.hold(1);await r.tap(firstAction('anatomy-toggle'));await r.hold(.8);
   await r.scrollToElement('[data-action=muscle-view]',1.2,{margin:s.vh*.15});await r.hold(1);
   await r.act(`const e=document.querySelector('[data-group="Glutes"]:not([data-action])')||document.querySelector('[data-action=muscle-filter][data-group="Glutes"]');e.dispatchEvent(new MouseEvent('click',{bubbles:true}));`);
   await r.hold(1.2);await r.tour({maxSteps:3});await r.hold(.6);
  },{about:'Open the muscle map, choose a muscle, browse matching exercises.'});
  await s.tap(firstAction('anatomy-toggle'));await s.shot('exercise-library-muscle-map',{el:'[data-action=muscle-view]',margin:.12,about:'Interactive muscle map for finding exercises.'});
 }},
 {n:11,slug:'cardio',user:layla,route:'cardio',run:async s=>{
  await s.shot('cardio',{about:'Cardio HQ: the assigned walking plan and guidance.'});
  await s.shot('cardio-2',{y:.9,about:'Cardio session with warm-up, main set and cool-down.'});
  await s.record('cardio-scroll',async r=>{await r.hold(1);await r.tour({maxSteps:5});await r.hold(.6);},{about:'Scroll the cardio plan.'});
 }},
 {n:12,slug:'activity',user:layla,route:'activity',run:async s=>{
  await s.shot('activity',{about:'Activity and habits: steps, cardio, sleep and water targets.'});
  await s.shot('activity-2',{y:.9,about:'Daily records for the last four weeks.'});
  await s.record('activity-daily-record',async r=>{
   await r.hold(1);await r.tap(firstAction('activity-entry'));await r.hold(1.2);
   await r.type(`${modal} input[name=steps]`,'8420');await r.type(`${modal} input[name=cardio]`,'30');await r.type(`${modal} input[name=water]`,'2.25');
   await r.act(`const e=document.querySelector('${modal} input[name=habit_movement]');if(e&&!e.checked)e.click();`);await r.hold(.5);
   await r.scrollToElement(`${modal} button[type=submit]`,.8,{margin:s.vh*.6,within:modal}).catch(()=>{});await r.hold(.3);
   await r.tap(`${modal} button[type=submit]`);await r.hold(2);
  },{about:'Log today\u2019s steps, cardio, water and habits.'});
 }},
 {n:13,slug:'supplements',user:layla,route:'supplements',run:async s=>{
  await s.shot('supplements',{about:'Supplement plan assigned by the coach.'});
  await s.shot('supplements-2',{y:.9,about:'Supplement entries with dose, timing and purpose.'});
 }},
 {n:14,slug:'education',user:layla,route:'education',run:async s=>{
  await s.shot('education',{about:'Education hub: 34 guides across 15 topics.'});
  await s.shot('education-2',{y:.9,about:'Guide categories.'});
  await s.record('education-read-article',async r=>{await r.hold(1);await r.scrollToElement(firstAction('article'),1.2,{margin:s.vh*.25});await r.hold(.5);await r.tap(firstAction('article'));await r.hold(1.4);await r.tour({...inModal,maxSteps:4,seconds:1.5});await r.hold(.6);},{about:'Open a guide and read with the progress bar.'});
  await s.tap(firstAction('article'));await s.shot('education-article',{about:'Guide reader.'});
 }},
 {n:15,slug:'roadmap',user:layla,route:'roadmap',run:async s=>{
  await s.shot('roadmap',{about:'Coaching roadmap: the journey phase by phase.'});
  await s.shot('roadmap-2',{y:.9,about:'Roadmap phases.'});
 }},
 {n:16,slug:'sign-in',user:layla,route:'',signedIn:false,run:async s=>{
  await s.shot('sign-in',{about:'Sign-in page with video background and language and imagery choice.'});
  await s.record('sign-in-language',async r=>{
   await r.hold(2);await r.tap('[data-experience-language=ar]');await r.hold(2.2);await r.tap('[data-experience-language=en]');await r.hold(1.2);
   await r.type('input[name=username]','layla',10);await r.hold(.3);await r.type('input[name=password]','training2027',14);await r.hold(1.2);
  },{about:'Sign-in page: switch to Arabic and back, type a username and password (not submitted).',use:'Opening or closing shot; shows the Arabic option.'});
 }}
];

const ARABIC=[
 {n:1,slug:'dashboard',user:hamad,route:'dashboard',run:async s=>{await s.shot('dashboard',{about:'Arabic client home (Hamad).'});await s.record('dashboard-scroll',async r=>{await r.hold(1.2);await r.tour({maxSteps:5});await r.hold(.8);},{about:'Scroll the Arabic client home.',phoneOnly:true});}},
 {n:2,slug:'training-plan',user:hamad,route:'training',run:async s=>{await s.shot('training-plan',{about:'Arabic training plan.'});await s.record('training-plan-scroll',async r=>{await r.hold(1);await r.tour({maxSteps:4});await r.hold(.8);},{about:'Scroll the Arabic training plan.',phoneOnly:true});}},
 {n:3,slug:'nutrition',user:hamad,route:'nutrition',run:async s=>{await s.shot('nutrition',{about:'Arabic nutrition plan.'});await s.record('nutrition-scroll',async r=>{await r.hold(1);await r.tour({maxSteps:4});await r.hold(.8);},{about:'Scroll the Arabic nutrition plan.',phoneOnly:true});}},
 {n:4,slug:'progress',user:hamad,route:'progress',run:async s=>{await s.shot('progress',{about:'Arabic progress charts.'});await s.record('progress-scroll',async r=>{await r.hold(1);await r.tour({until:firstAction('photo'),maxSteps:4});await r.hold(.8);},{about:'Scroll the Arabic progress charts.',phoneOnly:true});}},
 {n:5,slug:'checkin',user:hamad,route:'checkins',run:async s=>{await s.shot('checkin',{about:'Arabic weekly check-in (submitted, awaiting review).'});await s.record('checkin-scroll',async r=>{await r.hold(1);await r.tour({maxSteps:4});await r.hold(.8);},{about:'Scroll the Arabic check-in page.',phoneOnly:true});}},
 {n:6,slug:'sign-in',user:hamad,route:'',signedIn:false,run:async s=>{await s.shot('sign-in',{about:'Arabic sign-in page.'});}}
];

// The page of one client with one part open (25-client.js).
const clientPart=(s,who,part)=>s.go(`client?id=${s.uid(who)}&part=${part}`);
const COACH=[
 {n:1,slug:'overview',user:coach,route:'coach',run:async s=>{
  await s.shot('overview',{about:'Overview: the clients who need the coach today, worst first, each with one reason.',use:'Coach opening shot.'});
  await s.shot('overview-2',{y:.9,about:'Overview, further down.'});
  await s.record('overview-scroll',async r=>{await r.hold(1.2);await r.tour({maxSteps:5});await r.hold(.8);},{about:'Scroll the coach overview.'});
 }},
 {n:2,slug:'clients',user:coach,route:'clients',run:async s=>{
  await s.shot('clients',{about:'Client list: colour, reason, package and end date per client.',use:'Coach beat: managing many clients.'});
  await s.shot('clients-2',{y:.9,about:'More clients across Starter, Pro and Elite.'});
  await s.record('clients-manage',async r=>{await r.hold(1);await r.tour({maxSteps:2,pause:.5});await r.scrollTo(0,1.2);await r.hold(.4);await r.tap(`[data-client-row="${s.uid(layla)}"] a.btn`);await r.waitFor(`document.querySelector('[data-client-page]')`);await r.hold(1.4);await r.tour({maxSteps:3});await r.hold(.6);},{about:'Scroll the client list and open the page of one client.'});
  await clientPart(s,layla,'plans');await s.shot('client-page',{about:'The page of one client: reasons, buttons and six parts, with the plans open.'});
  await s.tap('#main [data-action=client-edit][data-part=targets]');await s.shot('client-manage',{about:'Client settings: everything about a client in folded groups.'});
 }},
 {n:3,slug:'checkin-reviews',user:coach,route:'reviews',run:async s=>{
  await s.shot('checkin-reviews',{about:'Check-in reviews: two waiting, history below.',use:'Check-in beat from the coach side.'});
  await s.record('checkin-review',async r=>{
   await r.hold(1);await r.tap('[data-action=review][data-id^="demo_checkin_chloe"]');await r.hold(1.5);
   await r.tour({...inModal,maxSteps:3,pause:.6});
   await r.scrollToElement(`${modal} textarea[name=coach_feedback]`,.8,{margin:s.vh*.3,within:modal});
   await r.type(`${modal} textarea[name=coach_feedback]`,'Huge week, Chloe! Keep lifting three days until week 14, then we taper. Add a pinch of salt and a second carb at breakfast before hot long runs.',22);
   await r.hold(.5);await r.scrollToElement(`${modal} button[type=submit]`,.6,{margin:s.vh*.6,within:modal}).catch(()=>{});await r.tap(`${modal} button[type=submit]`);await r.hold(2);
  },{about:'Open Chloe\u2019s check-in, read it, write feedback and mark it reviewed.',use:'Check-in beat: weekly review in under a minute.'});
  await s.tap('[data-action=review][data-id^="demo_checkin_chloe"]');await s.shot('checkin-review',{about:'Check-in review: ratings, adherence and the client\u2019s notes.'});
 }},
 {n:4,slug:'messages',user:coach,route:'messages',run:async s=>{
  await s.waitFor(`document.querySelector('[data-chat-status]')?.textContent.includes('Live')`,20000).catch(()=>{});
  await s.shot('messages',{top:true,about:'Coach inbox: one private thread per client, unread counts.'});
  await s.record('messages-reply',async r=>{await r.hold(1.2);await r.type('[data-chat-text]','Yes, four days stays. I\u2019ll build block two around the hip thrust and send it on Saturday.',20);await r.hold(.4);await r.tap('[data-chat-send]');await r.waitFor(`[...document.querySelectorAll('[data-chat-log] p')].some(p=>p.textContent.includes('block two'))`,10000);await r.hold(2);},{about:'Coach replies to a client in the private chat.'});
 }},
 {n:5,slug:'client-preview',user:coach,route:'clients',run:async s=>{
  await clientPart(s,layla,'more');await s.tap('#main '+firstAction('view-client'));await s.settleRoute();
  await s.shot('client-preview',{about:'Coach previewing a client\u2019s portal exactly as the client sees it.'});
 }},
 {n:6,slug:'training-plans',user:coach,route:'plans',run:async s=>{
  await s.shot('training-plans',{about:'Training plan library: published and draft programmes.'});
  await s.record('plan-editor',async r=>{
   await r.hold(1);await r.tap('[data-action=plan-edit][data-id=demo_program_layla]');await r.waitFor(`document.querySelector('[data-action=add-day]')`);await r.hold(1.2);await r.tap('[data-editor-day] > summary');await r.hold(.6);
   await r.tour({maxSteps:4,pause:.6});await r.scrollToElement(firstAction('pick-exercise'),1,{margin:s.vh*.5});await r.hold(.4);
   await r.tap(firstAction('pick-exercise'));await r.hold(1.4);
   await r.type(`${modal} input[type=search], ${modal} input[name=q], ${modal} input[type=text]`,'hip thrust',10);await r.hold(1.6);
  },{about:'Open the plan builder, scroll the training days, search the exercise picker (not saved).',use:'Coach beat: building a programme.'});
  await s.tap('[data-action=plan-edit][data-id=demo_program_layla]');await s.settleRoute();
  await s.shot('plan-editor',{about:'Plan builder: plan details and publication.'});
  await s.tap('[data-editor-day] > summary');await s.shot('plan-editor-2',{el:'[data-action=remove-day]',margin:.15,about:'Plan builder: a training day with sets, reps, rest, tempo and effort.'});
 }},
 {n:7,slug:'nutrition-plans',user:coach,route:'meal-plans',run:async s=>{
  await s.shot('nutrition-plans',{about:'Nutrition plan library.'});
  await clientPart(s,layla,'plans');await s.tap('#main '+firstAction('calculator'));
  await s.shot('calculator',{about:'Calorie and macro calculator for a client.'});
  await s.record('calculator',async r=>{await r.hold(1.4);await r.tour({...inModal,maxSteps:3});await r.hold(.6);await r.act("const e=document.querySelector('#modal input[name=suitable]');if(e&&!e.checked)e.click();");await r.hold(.6);await r.tap('#modal form[data-form=calculator] button[type=submit]');await r.hold(1);await r.scrollToElement('#calculator-result',1,{within:'#modal',margin:s.vh*.15}).catch(()=>{});await r.hold(2.5);},{about:'The calorie and macro calculator: client data in, daily calorie and macro targets out.'});
  await s.go('meal-plans');await s.tap('[data-action=plan-edit][data-id=demo_nutrition_layla]');await s.settleRoute();
  await s.shot('nutrition-editor',{about:'Nutrition plan builder: targets and day menus.'});
  await s.record('nutrition-editor-scroll',async r=>{await r.hold(1);await r.tour({maxSteps:5});await r.hold(.6);},{about:'Scroll the nutrition plan builder (not saved).'});
 }},
 {n:8,slug:'recipe-library',user:coach,route:'recipes',run:async s=>{
  await s.shot('recipe-library',{about:'Recipe library: 40 recipes with photos and macros.'});
  await s.record('recipe-assign',async r=>{
   await r.hold(1);await r.tap(firstAction('recipe-assign'));await r.hold(1.3);
   await r.act(`const e=document.querySelector('${modal} input[name=clients][value="${s.uid(layla)}"]');if(e&&!e.checked)e.click();`);await r.hold(.6);
   await r.type(`${modal} textarea[name=note]`,'Great for busy mornings.',14);await r.hold(.4);
   await r.scrollToElement(`${modal} button[type=submit]`,.6,{margin:s.vh*.6,within:modal}).catch(()=>{});await r.tap(`${modal} button[type=submit]`);await r.hold(2);
  },{about:'Assign a recipe to a client.'});
 }},
 {n:9,slug:'supplement-plans',user:coach,route:'supplements',run:async s=>{await s.shot('supplement-plans',{about:'Supplement plan templates.'});}},
 {n:10,slug:'food-database',user:coach,route:'foods',run:async s=>{await s.shot('food-database',{about:'Food database: 165 foods with macros and fibre.'});}},
 {n:11,slug:'invoices',user:coach,route:'invoices',run:async s=>{await s.shot('invoices',{about:'Invoice documents in AED with VAT.'});}},
 {n:12,slug:'packages',user:coach,route:'packages',run:async s=>{await s.shot('packages',{about:'Packages and access: Starter, Pro and Elite features.'});}},
 {n:13,slug:'education-content',user:coach,route:'content',run:async s=>{await s.shot('education-content',{about:'Education and content management.'});}},
 {n:14,slug:'content-overview',user:coach,route:'sources',run:async s=>{await s.shot('content-overview',{about:'Content overview and sources.'});}},
 {n:15,slug:'intake',user:coach,route:'clients',run:async s=>{await clientPart(s,layla,'health');await s.shot('intake',{el:'[data-client-section=intake]',margin:.12,about:'Client intake questionnaire as the coach sees it. Note: its submitted date is the real day the demo was seeded.'});}},
 {n:16,slug:'cardio-plans',user:coach,route:'cardio-plans',run:async s=>{await s.shot('cardio-plans',{about:'Cardio plan library.'});}}
];

const GROUPS=[
 {group:'client',scenes:CLIENT,devices:['phone','laptop','monitor'],lang:'en'},
 {group:'coach',scenes:COACH,devices:['laptop','monitor','phone'],lang:'en'},
 {group:'arabic-draft',scenes:ARABIC,devices:['phone','laptop','monitor'],lang:'ar',suffix:'-DRAFT-TRANSLATION'}
];

// --- Runner ----------------------------------------------------------------------------------------------
main(async()=>{
 const t=devSettings();if(!t.portal)stop('.env.local needs PANDA_PORTAL_URL (the dev portal address) for the capture.');
 const api=client(t),today=demoToday(),ffmpeg=findFfmpeg();
 const accounts=await api.rest('panda_accounts?select=user_id,username,role');
 const tagged=new Set((await api.authUsers()).filter(u=>u.app_metadata?.twp_demo===DEMO_TAG).map(u=>u.id));
 const uidOf=Object.fromEntries(accounts.map(a=>[a.username,a.user_id]));
 for(const p of PEOPLE)if(!tagged.has(uidOf[p.username]))stop('The demo data is missing. Run npm run demo:seed:dev first.');
 if(!uidOf[coach])stop('The dev coach account panda-coach was not found.');
 const keep=new Set([...tagged,uidOf[coach]]);
 const ctx={t,api,today,keep,at};
 fs.mkdirSync(OUT,{recursive:true});
 say(`Capturing on dev (${t.ref}) with "today" = ${today}. Output: ${OUT}`);
 const manifest=loadManifest(),done=loadDone(),failures=[],started=Date.now();
 let conn=await launchChrome();
 for(const g of GROUPS)for(const device of g.devices)for(const sc of g.scenes){
  const id=`${g.group}/${device}/${String(sc.n).padStart(2,'0')}-${sc.slug}`;
  if(ONLY&&!ONLY.test(id))continue;
  if(done[id]&&!FORCE){say(`${id} was captured before; skipped (DEMO_FORCE=1 captures it again)`);continue;}
  const person=PEOPLE.find(p=>p.username===sc.user);
  const prefs={language:g.lang,imagery:person?.sex==='Female'?'female':'male',confirmed:true};
  const dir=path.join(OUT,g.group,DEVICES[device].folder),nn=String(sc.n).padStart(2,'0');
  for(let attempt=1;;attempt++){
  let page=null,scene=null,retry=false;const t0=Date.now();
  try{
   page=await openScene(conn,ctx,{user:sc.user,device,timezone:person?.tz||COACH_TZ,prefs,route:sc.route,signedIn:sc.signedIn!==false});
   const vh=DEVICES[device].height;
   const s=scene=makeScene({page,ctx,dir,nn,device,group:g,vh,ffmpeg,manifest,uidOf,route:sc.route});
   await sc.run(s);
   if(page.requestFailed)throw Error(`fetch failed for ${page.requestFailed} request(s) during the scene`);
   done[id]=new Date().toISOString();saveDone(done);
   say(`${id} done in ${Math.round((Date.now()-t0)/1000)} s`);
  }catch(e){
   for(const w of scene?.written||[])fs.rmSync(w,{force:true}); // keep no file from a failed attempt
   if(attempt<4&&NETWORK.test(e.message)){retry=true;console.error(`[demo] ${id}: network problem (${e.message}); waiting for dev, then trying again (${attempt}/3)`);}
   else{failures.push(`${id}: ${e.message}`);console.error(`[demo] ${id} FAILED: ${e.message}`);}
   if(/closed the connection|Target closed|WebSocket/i.test(e.message)){try{await conn.close();}catch{}conn=await launchChrome();}}
  finally{if(page)await closeScene(page,ctx).catch(()=>{});saveManifest(manifest);}
  if(!retry)break;
  await waitForDev(ctx);
  }
 }
 await conn.close();
 say('Writing the README, feature list and contact sheet.');
 await writeDocs({out:OUT,manifest,ffmpeg,today,groups:GROUPS});
 say(`Finished in ${Math.round((Date.now()-started)/60000)} min. ${failures.length?failures.length+' scene(s) failed:\n  '+failures.join('\n  '):'Every scene was captured.'}`);
 if(failures.length)process.exitCode=1;
});

const NETWORK=/fetch failed|timeout|did not finish loading|ECONN|ENOTFOUND|EAI_AGAIN|socket/i;
// After a network failure: wait until dev answers again (up to 30 minutes), then a short extra pause.
async function waitForDev(ctx){
 const until=Date.now()+30*60000;
 while(Date.now()<until){
  await sleep(20000);
  try{const r=await fetch(ctx.t.url+'/auth/v1/health',{headers:{apikey:ctx.t.publicKey},signal:AbortSignal.timeout(10000)});const p=await fetch(ctx.t.portal,{signal:AbortSignal.timeout(10000)});if(r.status<500&&p.ok){await sleep(10000);return;}}catch{}
 }
}
// Scenes finished in an earlier run, so a re-run after a failure only redoes what is missing.
function loadDone(){try{return JSON.parse(fs.readFileSync(path.join(OUT,'.scenes-done.json'),'utf8'));}catch{return {};}}
function saveDone(d){fs.writeFileSync(path.join(OUT,'.scenes-done.json'),JSON.stringify(d,null,1));}
function loadManifest(){try{return JSON.parse(fs.readFileSync(path.join(OUT,'.manifest.json'),'utf8'));}catch{return {};}}
function saveManifest(m){fs.writeFileSync(path.join(OUT,'.manifest.json'),JSON.stringify(m,null,1));}

function makeScene({page,ctx,dir,nn,device,group,vh,ffmpeg,manifest,uidOf,route}){
 const rel=f=>path.relative(OUT,f).split(path.sep).join('/');
 const file=(kind,name,ext)=>path.join(dir,kind,`${nn}-${name}${group.suffix||''}.${ext}`);
 const scrollEl=within=>within?`document.querySelector(${JSON.stringify(within)})`:'document.scrollingElement';
 const s={page,device,vh,written:[],
  uid:u=>uidOf[u],
  async settleRoute(){await sleep(400);await settle(page);},
  async go(r){await page.eval(`(()=>{const d=document.getElementById('modal');if(d?.open)d.close();document.body.classList.remove('modal-open');location.hash='#/'+${JSON.stringify(r)};})()`);await sleep(300);await page.eval(`document.scrollingElement.scrollTop=0`);await settle(page);},
  async fresh(r=route){await page.eval(`window.__twpOld=1;location.hash='#/'+${JSON.stringify(r)}`);await page.send('Page.reload',{});for(let i=0;i<100;i++){if(!(await page.eval('!!window.__twpOld').catch(()=>true)))break;await sleep(100);}await waitReady(page);},
  async tap(sel){await page.eval(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)throw Error('No element: '+${JSON.stringify(sel)});e.click();})()`);await settle(page);},
  async tapText(sel,text,fallback){const ok=await page.eval(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(sel)})].find(x=>(x.getAttribute('aria-label')||'').includes(${JSON.stringify(text)}));if(!e)return false;e.click();return true;})()`);if(!ok&&fallback)return s.tap(fallback);if(!ok)throw Error('No element for '+text);await settle(page);},
  async waitFor(expr,timeout=15000){const end=Date.now()+timeout;while(Date.now()<end){if(await page.eval(`!!(${expr})`))return;await sleep(150);}throw Error('Timed out waiting for: '+expr);},
  // A screenshot. y: scroll by this many view heights; el: scroll to an element; within: a dialog.
  async shot(name,{y=null,el=null,within=null,margin=.08,stopAbove=null,keep=false,top=false,about='',use=''}={}){
   const f=file('screenshots',name,'png');manifest[rel(f)]={about,use,kind:'screenshot',device,group:group.group};
   if(!FORCE&&fs.existsSync(f))return;
   const se=scrollEl(within);
   if(top)await page.eval(`${se}.scrollTop=0`);
   if(y!==null||el){
    const target=el?await page.eval(`(()=>{const e=document.querySelector(${JSON.stringify(el)});if(!e)return null;const s=${se};return s.scrollTop+e.getBoundingClientRect().top-(s===document.scrollingElement?0:s.getBoundingClientRect().top)-${margin}*s.clientHeight;})()`):await page.eval(`${y}*${se}.clientHeight`);
    if(target===null)throw Error('Not on the page: '+el);
    let limit=await page.eval(`${se}.scrollHeight-${se}.clientHeight`);
    if(stopAbove){const a=await page.eval(`(()=>{const e=document.querySelector(${JSON.stringify(stopAbove)});return e?document.scrollingElement.scrollTop+e.getBoundingClientRect().top-innerHeight*.75:null;})()`);if(a!==null)limit=Math.min(limit,a);}
    await page.eval(`${se}.scrollTop=${Math.max(0,Math.min(limit,target))}`);
   }
   await settle(page,{min:500});
   if(!keep)await page.eval(`document.activeElement?.blur?.()`);
   await screenshot(page,f);s.written.push(f);
  },
  // A recording. Starts from a freshly loaded page unless it is the scene's first step.
  async record(name,fn,{about='',use='',phoneOnly=false}={}){
   if(phoneOnly&&device!=='phone')return;
   const f=file('recordings',name,'mp4');manifest[rel(f)]={about,use,kind:'recording',device,group:group.group,seconds:manifest[rel(f)]?.seconds};
   if(!FORCE&&fs.existsSync(f))return;
   if(s.used)await s.fresh();
   await page.eval(`document.scrollingElement.scrollTop=0;document.activeElement?.blur?.()`);await settle(page,{min:300});
   const r=new Recording(page,f+'.part.mp4',ffmpeg);
   try{await r.begin();await fn(r);const frames=await r.end();fs.renameSync(f+'.part.mp4',f);s.written.push(f);manifest[rel(f)].seconds=+(frames/60).toFixed(1);}
   catch(e){r.abort();throw e;}
   finally{s.used=true;}
  },
  // A coach message inserted for real (dev, demo thread only) with the page's clock, removed afterwards.
  async chat(username,body){
   const th=(await ctx.api.rest(`panda_chat_threads?select=id,coach_id&client_id=eq.${uidOf[username]}`))[0];if(!th)throw Error('No demo chat thread.');
   const at=new Date(Date.now()+page.offset).toISOString();
   const [m]=await ctx.api.rest('panda_chat_messages?select=id',{method:'POST',body:[{thread_id:th.id,sender_id:th.coach_id,request_id:crypto.randomUUID(),body,created_at:at}],headers:{Prefer:'return=representation'}});
   return m.id;
  },
  async unchat(id){if(id)await ctx.api.rest(`panda_chat_messages?id=eq.${id}`,{method:'DELETE'}).catch(e=>console.error('[demo] could not remove the live chat message '+id+': '+e.message));}
 };
 // Screenshots taken after a recording need the page as the scene started.
 const shot=s.shot;s.shot=async(...a)=>{if(s.used&&!s.refreshedForShots){s.refreshedForShots=true;await s.fresh();}return shot(...a);};
 const go=s.go,tap=s.tap,tapText=s.tapText;
 s.go=async(...a)=>{if(s.used&&!s.refreshedForShots){s.refreshedForShots=true;await s.fresh();}return go(...a);};
 s.tap=async(...a)=>{if(s.used&&!s.refreshedForShots){s.refreshedForShots=true;await s.fresh();}return tap(...a);};
 s.tapText=async(...a)=>{if(s.used&&!s.refreshedForShots){s.refreshedForShots=true;await s.fresh();}return tapText(...a);};
 return s;
}
