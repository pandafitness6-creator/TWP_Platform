// Writes the library's 00-README.md, 01-feature-list.md and contact-sheet.html, with small thumbnails in
// _thumbs/ so the contact sheet opens quickly. Only files that exist on disk are listed.
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {PEOPLE} from './data.mjs';

const DEVICE_LABEL={phone:'Phone 393×852 @3× (1179×2556; MP4 1180×2556)',laptop:'Laptop 1440×900 @2× (2880×1800, 16:10)',monitor:'Monitor 1920×1080 @2× (3840×2160, 16:9)'};
const GROUP_LABEL={client:'Client side (English)',coach:'Coach side (English)','arabic-draft':'Arabic client screens: DRAFT TRANSLATION'};
const PACKAGE={coaching:'Elite',nutrition_only:'Pro',essential:'Starter'};
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));

function thumb(ffmpeg,out,rel){
 const src=path.join(out,rel),dst=path.join(out,'_thumbs',rel.replace(/\.(png|mp4)$/,'.jpg'));
 try{if(fs.statSync(dst).mtimeMs>=fs.statSync(src).mtimeMs)return dst;}catch{}
 fs.mkdirSync(path.dirname(dst),{recursive:true});
 const args=rel.endsWith('.mp4')?['-y','-v','error','-ss','1.5','-i',src,'-frames:v','1','-vf','scale=480:-2','-q:v','4',dst]:['-y','-v','error','-i',src,'-vf','scale=480:-2','-q:v','4',dst];
 spawnSync(ffmpeg,args);return dst;
}

export async function writeDocs({out,manifest,ffmpeg,today}){
 const items=Object.entries(manifest).filter(([rel])=>fs.existsSync(path.join(out,rel))).map(([rel,m])=>({rel,...m,size:fs.statSync(path.join(out,rel)).size})).sort((a,b)=>a.rel.localeCompare(b.rel));
 for(const it of items)it.thumb=path.relative(out,thumb(ffmpeg,out,it.rel)).split(path.sep).join('/');
 // Recordings kept from an earlier run may have no length recorded: measure them.
 const ffprobe=path.join(path.dirname(ffmpeg),'ffprobe'+path.extname(ffmpeg));
 for(const it of items)if(it.kind==='recording'&&!it.seconds){const r=spawnSync(ffprobe,['-v','error','-show_entries','format=duration','-of','csv=p=0',path.join(out,it.rel)],{encoding:'utf8'});const d=parseFloat(r.stdout);if(d>0)it.seconds=+d.toFixed(1);}
 fs.writeFileSync(path.join(out,'01-feature-list.md'),FEATURES);
 const mb=n=>(n/1048576).toFixed(n>1048576*10?0:1)+' MB';
 let md=`# Train With Panda: promo screenshots and recordings\n\nCaptured from the dev portal with fictional demo data. Every screen shows **${today}** as today.\n`+
 `Total: ${items.filter(i=>i.kind==='screenshot').length} screenshots and ${items.filter(i=>i.kind==='recording').length} recordings (${mb(items.reduce((n,i)=>n+i.size,0))}). Open **contact-sheet.html** to pick at a glance.\n\n`+
 `## How these were made\n\n- Real portal screens (the same code as production), filled with demo data: one coach and eight invented clients from the UAE, Australia and New Zealand. No real person appears and no progress photos of people were used; progress is shown with charts and measurements. The athlete photos are the portal's own stock imagery.\n`+
 `- Screenshots are PNG at the device's full pixel size. Recordings are MP4 (H.264, 60 fps, BT.709), made frame by frame so scrolling and animations are perfectly smooth. Phone MP4s are 1180 px wide (H.264 needs an even width; the extra column is black).\n- No cursor, browser bars or system notifications. The portal has one (dark) theme.\n`+
 `- Saves shown in recordings (check-in, review, chat, recipe assignment, daily record) were answered locally by the capture script, so the dev data never changed.\n- Arabic files end in **-DRAFT-TRANSLATION**: the portal's Arabic interface with Hamad's demo text in Arabic. Have a native speaker check before use.\n\n`+
 `## Demo clients\n\n| Client | Package | From | Shown in |\n|---|---|---|---|\n`+PEOPLE.map(p=>`| ${p.name} | ${PACKAGE[p.package]} | ${p.location} | ${{layla:'Client screens (English)',hamad:'Arabic draft screens',nikau:'Check-in form recording',chloe:'Coach check-in review'}[p.key]||'Coach lists'} |`).join('\n')+`\n\n`+
 `## Screens that need a real phone\n\nThese were not recorded here: the camera or photo picker (progress photo upload), typing with the on-screen keyboard, the print or share sheet (Save PDF buttons), native date pickers, and push or home-screen behaviour.\n\n`+
 `## Notes\n\n- The intake questionnaire shows the date the demo was seeded as its submitted date (the database stamps it).\n- The coach's client preview uses the portal's coach imagery, which can differ from the client's own choice.\n- Kept out of shot on purpose: the Profile page (it still says the portal has no chat) and the Pro dashboard's check-in tile.\n\n## Files\n`;
 for(const g of ['client','coach','arabic-draft'])for(const d of ['phone','laptop','monitor']){
  const rows=items.filter(i=>i.group===g&&i.device===d);if(!rows.length)continue;
  md+=`\n### ${GROUP_LABEL[g]} · ${DEVICE_LABEL[d]}\n\n| File | What it shows | Suggested use |\n|---|---|---|\n`;
  for(const i of rows)md+=`| \`${i.rel}\`${i.seconds?` (${i.seconds} s)`:''} | ${i.about||''} | ${i.use||''} |\n`;
 }
 fs.writeFileSync(path.join(out,'00-README.md'),md);
 let html=`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>TWP promo assets · contact sheet</title><style>
body{margin:0;background:#0b0f10;color:#e8ecec;font:14px/1.4 system-ui,Segoe UI,sans-serif}header{position:sticky;top:0;background:#0b0f10ee;padding:14px 24px;border-bottom:1px solid #223;z-index:2}
h1{margin:0;font-size:18px}h2{margin:28px 24px 10px;font-size:16px;color:#5cff3c}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:14px;padding:0 24px}
a.card{display:block;color:inherit;text-decoration:none;background:#131a1c;border:1px solid #223035;border-radius:10px;overflow:hidden}a.card:hover{border-color:#5cff3c}
.img{position:relative;background:#000;display:flex;align-items:center;justify-content:center;height:220px}.img img{max-width:100%;max-height:220px}
.badge{position:absolute;right:8px;bottom:8px;background:#5cff3c;color:#000;font-weight:700;border-radius:6px;padding:2px 7px;font-size:12px}.meta{padding:8px 10px}.name{font-weight:600;word-break:break-all}.about{color:#9aa;font-size:12px;margin-top:3px}
nav{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}nav button{background:#18211f;color:#e8ecec;border:1px solid #2c3b3e;border-radius:6px;padding:4px 10px;cursor:pointer}nav button.on{background:#5cff3c;color:#000}
</style></head><body><header><h1>Train With Panda · promo assets (${esc(today)})</h1><nav id="f"><button data-k="all" class="on">All</button><button data-k="screenshot">Screenshots</button><button data-k="recording">Recordings</button><button data-k="phone">Phone</button><button data-k="laptop">Laptop</button><button data-k="monitor">Monitor</button></nav></header>`;
 for(const g of ['client','coach','arabic-draft'])for(const d of ['phone','laptop','monitor']){
  const rows=items.filter(i=>i.group===g&&i.device===d);if(!rows.length)continue;
  html+=`<section data-d="${d}"><h2>${esc(GROUP_LABEL[g])} · ${esc(d)}</h2><div class="grid">`+rows.map(i=>`<a class="card" data-kind="${i.kind}" href="${esc(i.rel)}" target="_blank"><div class="img"><img loading="lazy" src="${esc(i.thumb)}" alt="">${i.kind==='recording'?`<span class="badge">▶ ${i.seconds||''} s</span>`:''}</div><div class="meta"><div class="name">${esc(path.basename(i.rel))}</div><div class="about">${esc(i.about)}</div></div></a>`).join('')+`</div></section>`;
 }
 html+=`<script>document.getElementById('f').onclick=e=>{const k=e.target.dataset.k;if(!k)return;document.querySelectorAll('#f button').forEach(b=>b.classList.toggle('on',b===e.target));document.querySelectorAll('section').forEach(s=>{const dev=['phone','laptop','monitor'].includes(k);s.hidden=dev&&s.dataset.d!==k;s.querySelectorAll('.card').forEach(c=>c.hidden=!dev&&k!=='all'&&c.dataset.kind!==k);});};</script></body></html>`;
 fs.writeFileSync(path.join(out,'contact-sheet.html'),html);
}

const FEATURES=`# Train With Panda portal: feature list

From the portal code (version on dev = production). Packages unlock features through 9 feature keys:
training, library, nutrition, supplements, progress, checkins, activity, education, roadmap.

| Package | Feature keys |
|---|---|
| Starter | library, training, progress, activity, education |
| Pro | library, training, nutrition, supplements, progress, activity, education |
| Elite | all nine (adds check-ins and roadmap) |

Messages and the exercise library are open to every client. **CHECK** marks something partly built or not proven end to end.

## Client

| Feature | What it does | Package |
|---|---|---|
| Home dashboard | Today's workout, nutrition targets, latest check-in and next step on one screen. | All (full view needs training and nutrition) |
| Training plans | The client's assigned programme with weeks, days, sets, reps, rest, tempo and effort (RIR/RPE). | Starter, Pro, Elite (training) |
| Workout view | One day's session with technique links and coach notes; print or save as PDF. | training |
| Exercise guide | Photo, cues and muscles worked for each exercise. | All |
| Exercise library | 710 exercises with type and muscle filters, a muscle map and saved favourites. | All (library) |
| Cardio HQ | Assigned cardio plan with warm-up, main set, cool-down and the coach's cardio guidance. | training |
| Nutrition plan | Daily calorie, macro, fibre and water targets; day menus; meal details; food reference. | Pro, Elite (nutrition) |
| Grocery list | Shopping list built from the meal plan; printable. | nutrition |
| Recipes | Recipes the coach assigned, with photos, ingredients, steps and macros. | nutrition |
| Hydration | Log water for the day against the plan target. | nutrition or activity |
| Activity and habits | Daily steps, cardio minutes, sleep, water and three habit ticks against targets. | activity |
| Progress | Body-weight chart, body measurements with change, consistency ring, training-days chart. | progress |
| Progress photos | Upload dated progress photos (stored privately). Not used in this library. | progress |
| Weekly check-in | Weekly form (weight, sleep, ratings, adherence, notes) and history with coach feedback. | Elite (checkins) |
| Supplements | The supplement plan the coach assigned: dose, timing, purpose; printable. | Pro, Elite (supplements) |
| Education hub | 34 guides in 15 topics with search and a reader. | education |
| Coaching roadmap | The coaching journey phase by phase. | Elite (roadmap) |
| Messages | Private real-time chat with the coach. | All |
| Intake questionnaire | First-time health, training, goals, schedule and equipment questions with consent. | All |
| Language and imagery | English or Arabic interface (right to left) and female or male athlete imagery. | All |
| Access reminders | Warns when access ends within 7 days. | All |
| Profile | Personal details. **CHECK**: still says the portal has no chat. | All |
| Pro dashboard tile | **CHECK**: the full dashboard shows a check-in link to Pro clients, who have no check-ins. | Pro |

## Coach

| Feature | What it does |
|---|---|
| Overview | Active clients, reviews waiting, plans and next steps (health flags, check-ins, ending access, drafts). |
| Clients | Add clients, assign package and plans, edit targets, preview the client's portal, intake, access. |
| Check-in reviews | Read each check-in and write feedback plus a private note; mark reviewed. |
| Messages | Inbox of private client threads with unread counts and live updates. |
| Training plan builder | Programmes with days, exercises, warm-up and cool-down, effort, Arabic text, versions, publish. |
| Cardio plans | Cardio prescriptions (method, duration, frequency, intensity) to assign. |
| Nutrition plan builder | Targets, day variants and meals from the food database or recipes; publish. |
| Calorie and macro calculator | Works out a client's targets and applies them. |
| Recipe library | 40 recipes; edit, publish, assign to clients or place in a meal plan. |
| Supplement plans | Templates and references to assign to clients. |
| Food database | 165 foods with macros and fibre; coach edits. |
| Exercise library | Hide or edit exercises; add custom ones. |
| Education and content | Edit guides, the roadmap and strategy. |
| Packages and access | Package names, prices and feature keys; access length. |
| Invoice documents | Printable invoices (AED, discount, VAT). No payments are taken. |
| Content overview | Sources and content status. |
| Settings and backup | Brand, contact details, time zone defaults, backup and restore. |
`;
