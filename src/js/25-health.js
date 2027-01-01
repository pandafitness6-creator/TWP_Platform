/* Health log (migrations 040 and 041): injuries, illness, pain and limitations a client reports, separate from the locked
   intake. It is read by its own two calls, after the page is drawn, never with the portal's data: it is not in
   PandaServices, exports, localStorage or the activity list, and it leaves this file's memory at sign-out.
   When it cannot be read the page says so. "No problems" is only ever shown for an answer that arrived.
   It has an on/off switch in the database (041). While on() is false nothing here draws, loads or sends anything. */
window.PandaHealth=(()=>{'use strict';
const C=PandaCloud,U=PandaUI,{esc:e,icon,btn,tag,field,area,select,date}=U;
const SAFETY='This is not medical advice, and your coach may not see it right away. In an emergency, call your local emergency number or get medical help now.';
// The consent statement comes with the log (consent_ask: the newest version in panda_private.health_consents), so approved
// text needs a migration only. The DRAFT mark shows while that version is marked as a draft.
const on=()=>C.healthOn;
// ARABIC: a DRAFT awaiting a native speaker's check, listed in docs/DEPLOY.md.
const AR={
 [SAFETY]:'هذه ليست نصيحة طبية، وقد لا يطّلع مدربك عليها فوراً. في حالات الطوارئ، اتصل برقم الطوارئ المحلي أو اطلب المساعدة الطبية الآن.',
 'Health log':'السجل الصحي','Injuries, illness, pain and limitations your coach should know about.':'الإصابات والأمراض والآلام والقيود التي ينبغي أن يعرفها مدربك.','Tell your coach about injuries, pain and illness.':'أخبر مدربك عن الإصابات والآلام والأمراض.',
 'Current problems':'المشكلات الحالية','Past problems':'المشكلات السابقة','Report a problem':'الإبلاغ عن مشكلة','Add a problem':'إضافة مشكلة','Change this entry':'تعديل هذا الإدخال',
 'No current problems in the health log.':'لا توجد مشكلات حالية في السجل الصحي.','Report a problem when something changes.':'أبلغ عن المشكلة عندما يتغير شيء ما.','No past problems in the health log.':'لا توجد مشكلات سابقة في السجل الصحي.',
 'Your intake questionnaire stays as you sent it. Changes since then belong here.':'يبقى استبيان البداية كما أرسلته. أضف هنا ما تغيّر منذ ذلك الحين.','The intake questionnaire is the original record. This log holds what changed since.':'استبيان البداية هو السجل الأصلي. يضم هذا السجل ما تغيّر منذ ذلك الحين.',
 'Injury':'إصابة','Illness':'مرض','Pain':'ألم','Limitation':'قيد حركي',
 'Head':'الرأس','Neck':'الرقبة','Shoulder':'الكتف','Arm':'الذراع','Elbow':'المرفق','Wrist or hand':'المعصم أو اليد','Chest':'الصدر','Upper back':'أعلى الظهر','Lower back':'أسفل الظهر','Abdomen':'البطن','Hip':'الورك','Thigh':'الفخذ','Knee':'الركبة','Lower leg':'أسفل الساق','Ankle or foot':'الكاحل أو القدم','Whole body':'الجسم كله','Other area':'منطقة أخرى',
 'Left':'اليسار','Right':'اليمين','Both sides':'الجانبان','No side':'بدون جانب محدد',
 'No effect on training':'لا يؤثر في التدريب','Some exercises are harder':'بعض التمارين أصعب','Can’t do some exercises':'لا يمكن أداء بعض التمارين','Can’t train':'لا يمكن التدريب',
 'What is it?':'ما نوع المشكلة؟','Body area':'منطقة الجسم','Side':'الجانب','When did it start?':'متى بدأت؟','Effect on training':'التأثير في التدريب','Note · optional, up to 2,000 characters':'ملاحظة · اختيارية، حتى 2,000 حرف','Choose…':'اختر…',
 'Send to your coach':'إرسال إلى مدربك','Add to the health log':'إضافة إلى السجل الصحي','Save changes':'حفظ التغييرات','Reopen this entry':'إعادة فتح هذا الإدخال','Cancel':'إلغاء',
 'The client sees this entry, marked “Added by coach”.':'يرى العميل هذا الإدخال مع عبارة «أضافه المدرب».','The same entry opens again. Describe how it is now.':'سيُفتح الإدخال نفسه مجدداً. صف الحالة كما هي الآن.',
 'Update':'تحديث','Mark as resolved':'تحديد كمنتهية','It’s back':'عادت المشكلة','Entered by mistake':'أُدخلت بالخطأ','When was it resolved?':'متى انتهت؟',
 'Take this entry off the list? It stays in the history.':'هل تريد إزالة هذا الإدخال من القائمة؟ سيبقى في السجل السابق.',
 'Since':'منذ','Resolved on':'انتهت في','Added by coach':'أضافه المدرب','History':'السجل السابق','Reported':'تم الإبلاغ','Updated':'تم التحديث','Marked as resolved':'حُددت كمنتهية','You':'أنت','Coach':'المدرب','Client':'العميل',
 'Loading the health log…':'جار تحميل السجل الصحي…','The health log could not be loaded. This does not mean it is empty.':'تعذّر تحميل السجل الصحي. لا يعني ذلك أنه فارغ.','Try again':'حاول مرة أخرى',
 'Your consent':'موافقتك','DRAFT · for legal review':'مسودة · قيد المراجعة القانونية','You are asked once. The wording, language and date are saved.':'نطلب ذلك مرة واحدة. يُحفظ النص واللغة والتاريخ.',
 'Consent given on':'مُنحت الموافقة في','Consent given in the intake questionnaire.':'مُنحت الموافقة في استبيان البداية.','You can’t add a problem yet. This client has not given consent in the intake questionnaire or the health log.':'لا يمكنك إضافة مشكلة بعد. لم يمنح هذا العميل موافقته في استبيان البداية ولا في السجل الصحي.',
 'Saved to your health log.':'حُفظ في سجلك الصحي.','Saved to the client’s health log.':'حُفظ في السجل الصحي للعميل.',
 'Anything changed with your health?':'هل تغيّر شيء في صحتك؟','Injuries, illness, pain or a new limitation go in your health log. Your check-in is saved as a draft first.':'أضف الإصابات أو الأمراض أو الآلام أو القيود الجديدة إلى سجلك الصحي. تُحفظ متابعتك كمسودة أولاً.','Open the health log':'فتح السجل الصحي','Back to your check-in':'العودة إلى متابعتك',
 'You are viewing the client’s page. Open the health log from Clients to add or mark an entry.':'أنت تعرض صفحة العميل. افتح السجل الصحي من صفحة العملاء لإضافة إدخال أو تعليمه.','The health log is switched off.':'السجل الصحي متوقف حالياً.',
 'New report':'بلاغ جديد','Got worse':'ازدادت سوءاً','Is back':'عادت','Mark as seen':'تحديد كمقروء','Marked as seen.':'تم التحديد كمقروء.','Seen on':'اطّلعت عليه في','Private note · only you can see it':'ملاحظة خاصة · لا يراها غيرك','Save private note':'حفظ الملاحظة الخاصة','Private note saved.':'حُفظت الملاحظة الخاصة.',
 'New health report':'بلاغ صحي جديد','Health problem got worse':'ازدادت مشكلة صحية سوءاً','Health problem is back':'عادت مشكلة صحية','Reports may be waiting. Try again.':'قد تكون هناك بلاغات بانتظارك. حاول مرة أخرى.','Health log could not be loaded':'تعذّر تحميل السجل الصحي','Checking the health log…':'جار التحقق من السجل الصحي…',
 'Current health problems':'مشكلات صحية حالية','These clients use this plan. Check it against their health log. You can still save.':'يستخدم هؤلاء العملاء هذه الخطة. راجعها وفق سجلهم الصحي. لا يزال بإمكانك الحفظ.','Check the plan against the health log. You can still save.':'راجع الخطة وفق السجل الصحي. لا يزال بإمكانك الحفظ.',
 'The health log could not be loaded. The clients on this plan may have health problems. You can still save.':'تعذّر تحميل السجل الصحي. قد تكون لدى عملاء هذه الخطة مشكلات صحية. لا يزال بإمكانك الحفظ.','The health log could not be loaded. This client may have health problems. You can still save.':'تعذّر تحميل السجل الصحي. قد تكون لدى هذا العميل مشكلات صحية. لا يزال بإمكانك الحفظ.',
 'The health log could not be loaded. This client may have health problems.':'تعذّر تحميل السجل الصحي. قد تكون لدى هذا العميل مشكلات صحية.','This client has current health problems. Check the plan against the health log.':'لدى هذا العميل مشكلات صحية حالية. راجع الخطة وفق السجل الصحي.',
 'Account unavailable. Sign in again.':'الحساب غير متاح. سجّل الدخول مرة أخرى.','This entry is not available.':'هذا الإدخال غير متاح.','This health log is not available.':'هذا السجل الصحي غير متاح.','Only the client can change an entry they added.':'لا يمكن تعديل الإدخال إلا من العميل الذي أضافه.','Only the coach can do this.':'هذا الإجراء متاح للمدرب فقط.',
 'This entry was changed in the meantime. Nothing was saved. Reopen it and try again.':'تم تغيير هذا الإدخال في هذه الأثناء. لم يُحفظ شيء. أعد فتحه وحاول مرة أخرى.','This is no longer possible for this entry.':'لم يعد ذلك ممكناً لهذا الإدخال.','Choose a date between the start date and today.':'اختر تاريخاً بين تاريخ البداية واليوم.','This entry could not be added. Try again.':'تعذّرت إضافة هذا الإدخال. حاول مرة أخرى.','This health log is full. Contact your coach.':'هذا السجل الصحي ممتلئ. تواصل مع مدربك.',
 'Read and tick the consent statement first.':'اقرأ نص الموافقة وحدد المربع أولاً.','The consent statement has changed. Reload the page, read it and tick it again.':'تغيّر نص الموافقة. أعد تحميل الصفحة واقرأه وحدد المربع مرة أخرى.','This entry is not complete.':'هذا الإدخال غير مكتمل.','Choose one of the listed answers.':'اختر إحدى الإجابات المدرجة.','The note can have up to 2,000 characters.':'يمكن أن تصل الملاحظة إلى 2,000 حرف.','Choose a valid start date.':'اختر تاريخ بداية صحيحاً.','The start date cannot be in the future.':'لا يمكن أن يكون تاريخ البداية في المستقبل.'
};
const TYPE={injury:'Injury',illness:'Illness',pain:'Pain',limitation:'Limitation'};
const AREA={head:'Head',neck:'Neck',shoulder:'Shoulder',arm:'Arm',elbow:'Elbow',wrist_hand:'Wrist or hand',chest:'Chest',upper_back:'Upper back',lower_back:'Lower back',abdomen:'Abdomen',hip:'Hip',thigh:'Thigh',knee:'Knee',lower_leg:'Lower leg',ankle_foot:'Ankle or foot',whole_body:'Whole body',other:'Other area'};
const SIDE={none:'No side',left:'Left',right:'Right',both:'Both sides'};
const EFFECT={none:'No effect on training',harder:'Some exercises are harder',some:'Can’t do some exercises',all:'Can’t train'},EFFECT_KIND={none:'',harder:'warning',some:'danger',all:'danger'};
const CHANGE={reported:'Reported',updated:'Updated',resolved:'Marked as resolved',returned:'It’s back',mistake:'Entered by mistake'};
const WHY={new:'New report',worse:'Got worse',returned:'Is back'},WHY_LONG={new:'New health report',worse:'Health problem got worse',returned:'Health problem is back'};
const arabic=()=>window.PandaExperience?.get().language==='ar';
const t=en=>arabic()?AR[en]||en:en,comma=()=>arabic()?'، ':', ';
const today=()=>PandaSeed.day();
const isCoach=()=>C.account?.role==='coach';
const where=i=>t(AREA[i.area]||i.area)+(i.side==='none'?'':comma()+t(SIDE[i.side]||i.side));
const summary=i=>where(i)+' · '+t(TYPE[i.type]||i.type)+' · '+t(EFFECT[i.effect]||i.effect);
const moment=x=>new Date(x).toLocaleString('en-GB',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});
const nameOf=id=>window.PandaServices.read(s=>s?.clients.find(c=>c.id===id)?.name)||t('Client');

// --- Loading ------------------------------------------------------------------------------------------------------
// One client's log, and for the coach the overview of all clients. An answer for another person or another client
// than the one now on screen is thrown away.
const emptyLog=()=>({client:'',status:'idle',data:null,at:0}),emptyBoard=()=>({status:'idle',items:[],at:0});
let wantNew='',log=emptyLog(),logAsk=0,board=emptyBoard(),boardAsk=0,boardRun=null,fromCheckin=false;
function reset(){logAsk++;boardAsk++;log=emptyLog();board=emptyBoard();boardRun=null;fromCheckin=false;}
async function loadLog(client){
 const ask=++logAsk,who=C.account?.user_id;log=log.client===client&&log.status==='ready'?log:{...emptyLog(),client,status:'loading'};paint();
 let next;
 try{const data=await C.healthRPC('log',{p_client:client});if(data?.client_id!==client||!Array.isArray(data.issues)||!Array.isArray(data.history))throw Error();next={client,status:'ready',data,at:Date.now()};}
 catch{next={client,status:'error',data:null,at:Date.now()};}
 if(ask!==logAsk||C.account?.user_id!==who)return;log=next;paint();startNew();
}
// "Report a problem" on the Coach tab opens the form at once, unless a problem is already listed: that one may only need an update.
function startNew(){if(!wantNew||log.client!==wantNew||log.status!=='ready')return;wantNew='';if(!isCoach()&&document.querySelector('#main [data-health-root]')&&!log.data.issues.some(i=>i.status==='current'))entryForm('report');}
function loadBoard(force=false,maxAge=30000){
 if(!isCoach()||!on())return Promise.resolve();
 if(boardRun&&!force)return boardRun;
 if(!force&&board.status==='ready'&&Date.now()-board.at<maxAge)return Promise.resolve();
 const ask=++boardAsk,who=C.account.user_id;if(board.status!=='ready')board={...emptyBoard(),status:'loading'};
 const run=(async()=>{let next;
  try{const items=await C.healthRPC('board');if(!Array.isArray(items))throw Error();next={status:'ready',items,at:Date.now()};}catch{next={...emptyBoard(),status:'error'};}
  if(ask!==boardAsk||C.account?.user_id!==who)return;board=next;boardRun=null;fillWarnings();window.dispatchEvent(new CustomEvent('panda:health'));
 })();
 return boardRun=run;
}
window.addEventListener('panda:cloud-status',event=>{
 if(['signed-out','password-required','setup'].includes(event.detail))reset();
 // After the page is on screen, so Home never waits for it.
 else if(event.detail==='ready'&&isCoach())setTimeout(()=>loadBoard(),50);
});

// --- One log on screen ----------------------------------------------------------------------------------------------
const failed=(action,extra='')=>`<div class="notice danger health-failed" role="alert"><p><strong>${e(t('The health log could not be loaded. This does not mean it is empty.'))}</strong></p><div class="actions section">${btn(action,e(t('Try again')),false,extra)}</div></div>`;
const safety=()=>`<div class="notice warning with-icon health-safety" data-no-translate>${icon('info')}<p>${e(t(SAFETY))}</p></div>`;
const words=note=>note?`<p class="health-note" data-no-translate dir="auto">${e(note)}</p>`:'';
function historyOf(rows,view){
 const by=x=>t(x==='coach'?'Coach':view==='client'?'You':'Client');
 return `<details class="health-history"><summary>${e(t('History'))} (${rows.length})</summary><ol class="section">${rows.map(h=>`<li><p class="caption">${e(moment(h.changed_at)+' · '+by(h.changed_by))}</p><p><strong>${e(t(CHANGE[h.change]||h.change))}</strong>${h.change==='resolved'?' · '+e(date(h.resolved_on)):''}</p><p>${e(summary(h))} · ${e(t('Since')+' '+date(h.started_on))}</p>${words(h.note)}</li>`).join('')}</ol></details>`;
}
function card(i,view){
 const history=log.data.history.filter(h=>h.issue_id===i.id),mine=view==='client'||(view==='coach'&&i.added_by==='coach'),attrs=`data-id="${e(i.id)}"`,note=view==='coach'?(log.data.notes||[]).find(x=>x.issue_id===i.id):null;
 const buttons=!mine||i.status==='mistake'?'':(i.status==='current'?btn('health-update',icon('edit')+e(t('Update')),false,attrs)+btn('health-resolve',icon('check')+e(t('Mark as resolved')),false,attrs):btn('health-return',icon('restore')+e(t('It’s back')),false,attrs))+btn('health-mistake',e(t('Entered by mistake')),false,attrs);
 return `<article class="health-card" data-health-issue="${e(i.id)}">
<div class="between"><h3>${e(where(i))}</h3><span class="health-tags">${i.status==='current'?tag(t(EFFECT[i.effect]||i.effect),EFFECT_KIND[i.effect]):''}${i.added_by==='coach'?tag(t('Added by coach')):''}</span></div>
<p class="caption">${e(t(TYPE[i.type]||i.type)+' · '+t('Since')+' '+date(i.started_on))}${i.status==='resolved'?' · '+e(t('Resolved on')+' '+date(i.resolved_on)):''}</p>
${note?.attention?`<div class="health-attention" data-health-attention>${tag(t(WHY[note.attention]),'danger')}${btn('health-seen',icon('eye')+e(t('Mark as seen')),true,attrs+` data-version="${i.version}"`)}</div>`:note?.seen_at?`<p class="caption">${e(t('Seen on')+' '+moment(note.seen_at))}</p>`:''}
${words(i.note)}${buttons?`<div class="actions">${buttons}</div>`:''}${historyOf(history,view)}
${view==='coach'?`<form data-form="health-note" data-id="${e(i.id)}" data-version="${note?.note_version||0}" class="health-private">${area(t('Private note · only you can see it'),'note',note?.note||'','maxlength="2000" dir="auto" data-no-translate')}<p class="form-error" role="alert"></p><div class="form-actions"><button class="btn" type="submit">${e(t('Save private note'))}</button></div></form>`:''}
</article>`;
}
function body(view){
 if(log.status==='error')return failed('health-retry');
 if(log.status!=='ready')return `<p class="notice" role="status">${e(t('Loading the health log…'))}</p>`;
 const {issues,consent}=log.data,list=status=>issues.filter(i=>i.status===status),current=list('current'),past=list('resolved'),mistakes=list('mistake');
 // The coach's waiting entries come first.
 const waits=i=>view==='coach'&&(log.data.notes||[]).some(x=>x.issue_id===i.id&&x.attention)?0:1;current.sort((a,b)=>waits(a)-waits(b));past.sort((a,b)=>waits(a)-waits(b));
 const mayAdd=view!=='coach'||log.data.may_add===true,add=view==='preview'?'':!mayAdd?`<p class="notice" data-health-no-consent>${e(t('You can’t add a problem yet. This client has not given consent in the intake questionnaire or the health log.'))}</p>`:btn('health-new',icon('plus')+e(t(view==='coach'?'Add a problem':'Report a problem')),true);
 const section=(title,rows,none)=>`<section class="panel health-section"><div class="panel-head"><h2>${e(t(title))}</h2></div>${rows.map(i=>card(i,view)).join('')||`<p class="muted">${e(t(none))}</p>`}</section>`;
 return (!mayAdd?add:add?`<div class="actions health-add">${add}</div>`:'')+section('Current problems',current,'No current problems in the health log.')+section('Past problems',past,'No past problems in the health log.')
  +(mistakes.length?`<details class="panel health-mistakes" ${mistakes.some(i=>!waits(i))?'open':''}><summary>${e(t('Entered by mistake'))} (${mistakes.length})</summary><div class="section">${mistakes.map(i=>card(i,view)).join('')}</div></details>`:'')
  +(view==='preview'?'':consent?`<details class="health-consent-record"><summary>${e(t('Consent given on')+' '+moment(consent.given_at))}</summary><p class="section" data-no-translate dir="auto" lang="${e(consent.language)}">${e(consent.wording)}</p></details>`:view==='coach'&&mayAdd?`<p class="caption">${e(t('Consent given in the intake questionnaire.'))}</p>`:'');
}
function paint(){for(const root of document.querySelectorAll('[data-health-root]'))if(root.dataset.client===log.client&&!U.editing(root)){root.innerHTML=body(root.dataset.view);U.enhance(root);}}
const root=(client,view)=>`<div data-health-root data-client="${e(client)}" data-view="${view}" class="stack">${log.client===client?body(view):`<p class="notice" role="status">${e(t('Loading the health log…'))}</p>`}</div>`;
// The client's page (26-portal.js puts the heading above it). Drawn at once; the log follows.
function page(client){
 const view=isCoach()?'preview':'client';
 if(/^#\/health\?new=1$/.test(location.hash)){history.replaceState(null,'','#/health');if(view==='client'){wantNew=client;setTimeout(startNew,0);}}
 if(log.client!==client||log.status==='error'||log.status==='idle'||log.status==='ready'&&Date.now()-log.at>15000)setTimeout(()=>{if(document.querySelector('#main [data-health-root]')?.dataset.client===client)loadLog(client);},0);
 return `<div class="stack section">${safety()}${fromCheckin?`<div class="actions"><a class="btn" href="#/checkins">${icon('back')}${e(t('Back to your check-in'))}</a></div>`:''}<p class="caption">${e(t(view==='preview'?'You are viewing the client’s page. Open the health log from Clients to add or mark an entry.':'Your intake questionnaire stays as you sent it. Changes since then belong here.'))}</p>${root(client,view)}</div>`;
}
// The coach's page of this client shows the log itself (25-client.js): dialogs then close onto it.
const embedded=client=>[...document.querySelectorAll('#main [data-health-root][data-view="coach"]')].some(x=>x.dataset.client===client);
// For the coach's review of a check-in: what changed on or after a day, newest first. '' when nothing did.
function changes(data,since){
 const rows=data.history.filter(h=>new Date(h.changed_at).toLocaleDateString('en-CA')>=since).sort((a,b)=>b.changed_at.localeCompare(a.changed_at));
 return rows.length?`<ul class="health-changes">${rows.map(h=>`<li><strong>${e(t(CHANGE[h.change]||h.change))}</strong> · ${e(summary(h))}<p class="caption">${e(arabic()?PandaI18n.translate(moment(h.changed_at)):moment(h.changed_at))}</p>${words(h.note)}</li>`).join('')}</ul>`:'';
}
function embed(client){if(!isCoach()||!on())return '';if(log.client!==client){logAsk++;log={...emptyLog(),client,status:'loading'};}return `<p class="caption">${e(t('The intake questionnaire is the original record. This log holds what changed since.'))}</p>${root(client,'coach')}`;}
function openClient(client){
 if(!isCoach())throw Error('Only the coach can do this.');if(!on())throw Error('The health log is switched off.');
 if(log.client!==client){logAsk++;log={...emptyLog(),client,status:'loading'};}
 U.modal(t('Health log')+' · '+nameOf(client),`<p class="caption">${e(t('The intake questionnaire is the original record. This log holds what changed since.'))}</p><div class="section">${root(client,'coach')}</div>`);
 return loadLog(client);
}

// A choice that is one tap for the client: every answer in sight, nothing chosen beforehand. The rarer ones are behind "More".
const chip=(name,k,label,value)=>`<label class="tap-chip"><input type="radio" name="${name}" value="${e(k)}" ${k===value?'checked':''} required><span>${e(t(label))}</span></label>`;
function chips(label,name,value,map,first=Object.keys(map)){const rest=Object.keys(map).filter(k=>!first.includes(k));return `<fieldset class="chips full"><legend>${e(t(label))}</legend><div>${first.map(k=>chip(name,k,map[k],value)).join('')}</div>${rest.length?`<details ${rest.includes(value)?'open':''}><summary>${e(t('More'))}</summary><div>${rest.map(k=>chip(name,k,map[k],value)).join('')}</div></details>`:''}</fieldset>`;}
const COMMON=['neck','shoulder','lower_back','hip','knee','ankle_foot'];
// --- Forms ------------------------------------------------------------------------------------------------------------
const issue=id=>log.data?.issues.find(i=>i.id===id);
const formOf=(kind,data,inner,submit)=>`<form data-form="${kind}" ${Object.entries(data).map(([k,v])=>`data-${k}="${e(v)}"`).join(' ')}>${inner}<p class="form-error" role="alert"></p><div class="form-actions">${btn('health-back',e(t('Cancel')))}<button class="btn primary" type="submit">${e(t(submit))}</button></div></form>`;
function entryForm(mode,i){
 const coach=isCoach(),v=i||{type:'',area:'',side:'',started_on:today(),effect:'',note:''},pick=map=>[['',t('Choose…')],...Object.entries(map).map(([k,x])=>[k,t(x)])],lang=arabic()?'ar':'en',words=log.data.consent_ask;
 const ask=!coach&&!log.data.consent?`<fieldset class="health-consent"><legend>${e(t('Your consent'))}</legend>${words.draft?tag(t('DRAFT · for legal review'),'warning'):''}<label class="check-label"><input type="checkbox" name="consent" value="${lang}" required><span data-no-translate lang="${lang}">${e(words[lang])}</span></label><p class="caption">${e(t('You are asked once. The wording, language and date are saved.'))}</p></fieldset>`:'';
 U.modal(t(mode==='report'?(coach?'Add a problem':'Report a problem'):mode==='return'?'It’s back':'Change this entry'),
  (coach?(mode==='report'?`<p class="caption">${e(t('The client sees this entry, marked “Added by coach”.'))}</p>`:''):safety())+(mode==='return'?`<p class="section">${e(t('The same entry opens again. Describe how it is now.'))}</p>`:'')
  +formOf('health-entry',{mode,client:log.client,id:i?.id||crypto.randomUUID(),version:i?.version||0},`<div class="form-grid section">${coach?select(t('What is it?'),'type',v.type,pick(TYPE),'required')+select(t('Body area'),'area',v.area,pick(AREA),'required')+select(t('Side'),'side',v.side,pick(SIDE),'required'):chips('What is it?','type',v.type,TYPE)+chips('Body area','area',v.area,AREA,COMMON)+chips('Side','side',v.side,SIDE)}${field(t('When did it start?'),'started_on',v.started_on,'date',`required max="${today()}"`)}${coach?select(t('Effect on training'),'effect',v.effect,pick(EFFECT),'required'):chips('Effect on training','effect',v.effect,EFFECT)}${area(t('Note · optional, up to 2,000 characters'),'note',v.note,'maxlength="2000" dir="auto"')}</div>${ask}`,mode==='report'?(coach?'Add to the health log':'Send to your coach'):mode==='return'?'Reopen this entry':'Save changes'));
}
// Back to where the change was made, with what the server now holds.
function after(client){
 if(isCoach()){loadBoard(true);if(!embedded(client))return openClient(client);}
 U.close();return loadLog(client);
}
const saved=()=>U.toast(t(isCoach()?'Saved to the client’s health log.':'Saved to your health log.'));
async function submit(f){
 const {client,id,mode}=f.dataset,version=Number(f.dataset.version),d=Object.fromEntries(new FormData(f)),note=String(d.note??'').replace(/\r\n/g,'\n');
 if(f.dataset.form==='health-note'){
  const next=await C.healthRPC('note',{p_issue:id,p_version:version,p_note:note});
  // Only this form changes on screen: a note being written in another one stays.
  f.dataset.version=next.note_version;const box=f.querySelector('[name="note"]');if(box.value===String(d.note??''))box.value=next.note;box.defaultValue=next.note;
  const kept=log.data?.notes;if(kept){const own=kept.find(x=>x.issue_id===id);if(own)Object.assign(own,next);else kept.push({issue_id:id,attention:null,...next});}
  U.toast(t('Private note saved.'));return;
 }
 if(f.dataset.form==='health-resolve')await C.healthRPC('resolve',{p_issue:id,p_version:version,p_on:d.resolved_on});
 else{
  if(['type','area','side','effect','started_on'].some(k=>!d[k]))throw Error('This entry is not complete.');
  const entry={type:d.type,area:d.area,side:d.side,started_on:d.started_on,effect:d.effect,note},ask=log.data.consent_ask,consent=d.consent?{language:d.consent,version:ask?.version,wording:ask?.[d.consent]}:null;
  if(mode==='report')await C.healthRPC('report',{p_id:id,p_client:client,p_entry:entry,p_consent:consent});
  else await C.healthRPC(mode==='return'?'return':'update',{p_issue:id,p_version:version,p_entry:entry,p_consent:consent});
 }
 saved();after(client);
}
async function action(a,el){
 const id=el.dataset.id,i=issue(id);
 if(a==='health-open'){openClient(id);return;}
 if(a==='health-retry'){if(log.client)await loadLog(log.client);return;}
 if(a==='health-board-retry'){board=emptyBoard();fillWarnings();await loadBoard(true);return;}
 if(a==='health-back'){if(isCoach()&&!embedded(log.client))openClient(log.client);else U.dismiss();return;}
 if(log.status!=='ready')throw Error('This health log is not available.');
 if(a==='health-new'){entryForm('report');return;}
 if(!i)throw Error('This entry is not available.');
 if(a==='health-update'){entryForm('update',i);return;}
 if(a==='health-return'){entryForm('return',i);return;}
 if(a==='health-resolve'){U.modal(t('Mark as resolved'),`<h3>${e(where(i))}</h3>`+formOf('health-resolve',{client:log.client,id,version:i.version},`<div class="form-grid section">${field(t('When was it resolved?'),'resolved_on',today()<i.started_on?i.started_on:today(),'date',`required min="${e(i.started_on)}" max="${today()}"`)}</div>`,'Mark as resolved'));return;}
 const client=log.client;el.disabled=true;
 try{
  if(a==='health-mistake'){if(!confirm(t('Take this entry off the list? It stays in the history.')))return;await C.healthRPC('mistake',{p_issue:id,p_version:i.version});saved();after(client);return;}
  if(a==='health-seen'){
   await C.healthRPC('seen',{p_issue:id,p_version:Number(el.dataset.version)});
   const own=log.data?.notes?.find(x=>x.issue_id===id);if(own)Object.assign(own,{attention:null,seen_at:new Date().toISOString()});
   // In place, so a private note being written stays.
   el.closest('[data-health-attention]')?.replaceWith(Object.assign(document.createElement('p'),{className:'caption',textContent:t('Seen on')+' '+moment(Date.now())}));U.toast(t('Marked as seen.'));await loadBoard(true);
  }
 }catch(err){if(err.code==='40001')loadLog(client);throw err;}finally{el.disabled=false;}
}

// --- The coach's attention list and the plan warnings -----------------------------------------------------------------------
function attentionItems(){
 if(!isCoach()||!on())return [];
 if(board.status==='error')return [{id:'health-log',kind:'action',icon:'health',title:t('Health log could not be loaded'),detail:t('Reports may be waiting. Try again.'),cta:t('Try again'),action:'health-board-retry',data:{id:'board'}}];
 return board.items.filter(i=>i.attention).map(i=>({id:'health-log:'+i.id,kind:'action',icon:'health',title:t(WHY_LONG[i.attention])+' · '+nameOf(i.client_id),detail:summary(i),cta:t('Open the health log'),action:'health-open',data:{id:i.client_id},client:i.client_id,short:t(WHY_LONG[i.attention])}));
}
const checking=()=>isCoach()&&on()&&['idle','loading'].includes(board.status);
// clients: everyone the plan or the dialog affects. 'page' lists each with a button, 'dialog' without one (it would
// replace the dialog and what was typed in it), 'row' is one line in the client list. Never blocks anything.
function warning(clients,kind='page',follow=''){if(!isCoach()||!on()||(!clients.length&&!follow))return '';loadBoard(false,60000);return `<div data-health-warning="${kind}" data-clients="${e(clients.join(','))}" ${follow?`data-follow="${e(follow)}"`:''}>${warningBody(clients,kind)}</div>`;}
function warningBody(clients,kind){
 if(!clients.length||!on())return '';
 if(board.status==='error')return kind==='row'?`<span class="caption health-row danger">${e(t('Health log could not be loaded'))}</span>`:`<div class="notice danger"><p>${e(t(kind==='page'?'The health log could not be loaded. The clients on this plan may have health problems. You can still save.':'The health log could not be loaded. This client may have health problems. You can still save.'))}</p><div class="actions section">${btn('health-board-retry',e(t('Try again')))}</div></div>`;
 if(board.status!=='ready')return `<span class="caption">${e(t('Checking the health log…'))}</span>`;
 const current=board.items.filter(i=>i.status==='current'),hits=clients.map(id=>[id,current.filter(i=>i.client_id===id)]).filter(([,list])=>list.length);
 if(!hits.length)return '';
 if(kind==='row')return `<span class="caption health-row">${icon('health')}<span>${hits[0][1].map(i=>e(where(i)+' · '+t(EFFECT[i.effect]))).join('<br>')}</span></span>`;
 return `<div class="notice warning health-warning"><p><strong>${e(t('Current health problems'))}</strong></p><p>${e(t(kind==='page'?'These clients use this plan. Check it against their health log. You can still save.':'Check the plan against the health log. You can still save.'))}</p><ul>${hits.map(([id,list])=>`<li data-health-client="${e(id)}"><div><strong data-no-translate dir="auto">${e(nameOf(id))}</strong>${list.map(i=>`<p>${e(summary(i))}</p>`).join('')}</div>${kind==='page'?btn('health-open',e(t('Open the health log')),false,`data-id="${e(id)}"`):''}</li>`).join('')}</ul></div>`;
}
// After an assignment was saved from the client list: what to add to "Assignment saved.", or nothing.
function assignedNote(client){
 if(!isCoach()||!on())return '';if(board.status==='error')return t('The health log could not be loaded. This client may have health problems.');
 return board.items.some(i=>i.client_id===client&&i.status==='current')?t('This client has current health problems. Check the plan against the health log.'):'';
}
// Is there something about this client to read before a plan? Asks for the health log first when it is not there yet. An answer that
// could not be loaded counts as yes: the warning says so.
async function current(client){if(!isCoach()||!on())return false;await loadBoard(false,60000);return board.status==='error'||board.items.some(i=>i.client_id===client&&i.status==='current');}
function fillWarnings(){for(const el of document.querySelectorAll('[data-health-warning]')){const next=warningBody(el.dataset.clients.split(',').filter(Boolean),el.dataset.healthWarning);if(el._shown!==next){el._shown=next;el.innerHTML=next;}}}
// A dialog where the client is chosen: the warning follows the choice.
document.addEventListener('change',event=>{const name=event.target.name,box=name&&event.target.closest?.('form')?.querySelector(`[data-follow="${CSS_NAME(name)}"]`);if(box){box.dataset.clients=event.target.value;fillWarnings();}});
function CSS_NAME(name){return String(name).replace(/[^\w-]/g,'');}

// --- The weekly check-in --------------------------------------------------------------------------------------------------------
const checkinQuestion=()=>{fromCheckin=false;return !on()?'':`<section class="notice health-question"><p><strong>${e(t('Anything changed with your health?'))}</strong></p><p>${e(t('Injuries, illness, pain or a new limitation go in your health log. Your check-in is saved as a draft first.'))}</p><div class="actions section">${btn('checkin-health',icon('health')+e(t('Open the health log')))}</div></section>`;};

for(const [k,v] of Object.entries(AR))if(!Object.hasOwn(window.PandaI18n.dictionary,k))window.PandaI18n.dictionary[k]=v;
return {SAFETY,AR,t,get on(){return on();},changes,page,openClient,embed,loadLog,submit,action,attentionItems,checking,warning,assignedNote,current,checkinQuestion,loadBoard,get board(){return board.status;},set fromCheckin(v){fromCheckin=v;}};
})();
