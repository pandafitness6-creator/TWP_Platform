/* The client's tabs: Today, Train, Eat, Progress and Coach, at the bottom of a phone and at the side of a wide screen.
   What the package leaves out has no tab. Every address the portal ever had stays the same: a page that lost its own
   menu entry is a row on its tab, or behind the profile picture. This file draws the tabs, the rows, the way back, the
   profile menu and the note about what moved. What a client may open is decided in 26-portal.js and passed in as has(). */
window.PandaTabs=(()=>{'use strict';
const U=PandaUI,{esc:e,icon}=U;
// ARABIC: a DRAFT awaiting a native speaker's check, listed in docs/DEPLOY.md.
const AR={
 'Today':'اليوم','Train':'التمرين','Eat':'الطعام','Progress':'التقدم','Coach':'المدرب',
 'Cardio':'الكارديو','Your cardio plan':'خطة الكارديو الخاصة بك','Exercise guides':'شرح التمارين','How to do each exercise':'طريقة أداء كل تمرين',
 'Recipes':'الوصفات','Picked by your coach':'اختارها لك مدربك','Supplements':'المكملات','What to take and when':'ماذا تتناول ومتى',
 'Daily records':'السجلات اليومية','Steps, water, sleep and habits':'الخطوات والماء والنوم والعادات',
 'Weekly check-in':'المتابعة الأسبوعية','Tell your coach how the week went':'أخبر مدربك كيف كان أسبوعك','Report a problem':'الإبلاغ عن مشكلة','Pain, injury or illness':'ألم أو إصابة أو مرض','Guides':'الأدلة','Short reads for your plan':'قراءات قصيرة تدعم خطتك',
 'Profile and settings':'الملف الشخصي والإعدادات','My profile':'ملفي الشخصي','Your details and your package':'بياناتك وباقتك','Complete your setup':'أكمل إعدادك','A few quick confirmations':'بعض التأكيدات السريعة','Coaching roadmap':'خارطة التدريب','The phases of your coaching':'مراحل تدريبك',
 'Contact details':'بيانات التواصل','How to reach your coach':'كيف تتواصل مع مدربك','Settings':'الإعدادات','Reminders, notifications and account':'التذكيرات والإشعارات والحساب','Language':'اللغة','Account':'الحساب','Pages':'الصفحات',
 'The menu is simpler now':'أصبحت القائمة أبسط','Nothing is gone. This is where things are:':'لم يُحذف شيء. إليك أماكن الصفحات:','Got it':'فهمت',
 'Messages':'الرسائل','Everything else':'كل ما عدا ذلك','Behind your picture at the top':'خلف صورتك في الأعلى',
 // Today
 'Hi':'مرحباً','Start workout':'ابدأ التمرين','See today’s meals':'اعرض وجبات اليوم','See your next workout':'اعرض تمرينك القادم','Do your weekly check-in':'أكمل متابعتك الأسبوعية','Finish your check-in':'أنهِ متابعتك','Due now':'حان موعدها','Message your coach':'راسل مدربك',
 'Sleep, cardio and notes':'النوم والكارديو والملاحظات','Sleep · hours':'النوم · ساعات','Cardio · minutes':'الكارديو · دقائق','Notes':'ملاحظات','Save':'حفظ','Fill in at least one.':'املأ خانة واحدة على الأقل.','The day changed. Open it again.':'تغيّر اليوم. افتحه من جديد.','Enter sleep from 0 to 24 hours.':'أدخل ساعات نوم من 0 إلى 24.','Enter cardio from 0 to 1,440 minutes.':'أدخل دقائق كارديو من 0 إلى 1,440.',
 // Train and Eat
 'Your sessions':'جلساتك','Week':'الأسبوع','No workout today.':'لا تمرين اليوم.','Today’s workout is done.':'أنجزت تمرين اليوم.','Done':'تم','Grocery list':'قائمة التسوق','Next meal':'الوجبة التالية',
 // Progress and Daily records
 'Add weight':'أضف الوزن','Change today’s weight':'عدّل وزن اليوم','Last':'الأخير','One number is enough':'رقم واحد يكفي','Today’s weight · kg':'وزن اليوم · كغ','Another date or measurement':'تاريخ أو قياس آخر','Enter a weight from 20 to 400 kg.':'أدخل وزناً من 20 إلى 400 كغ.','Save':'حفظ',
 'Add photo':'أضف صورة','Older photos':'صور أقدم','Take a photo every few weeks to see the change.':'التقط صورة كل بضعة أسابيع لترى التغيّر.','Older records':'سجلات أقدم',
 'Steps, cardio, water, sleep and habits':'الخطوات والكارديو والماء والنوم والعادات','Add today’s record':'أضف سجل اليوم','Change today’s record':'عدّل سجل اليوم','You can also choose an older day':'يمكنك أيضاً اختيار يوم سابق','Your targets':'أهدافك','Your days':'أيامك','Due':'مستحقة',
 // The first week, and a plan that is not there yet
 'Your first week':'أسبوعك الأول','Answer a few questions so your coach can plan for you.':'أجب عن بعض الأسئلة ليتمكن مدربك من إعداد خطتك.','Look at your plan and confirm three things.':'اطّلع على خطتك وأكّد ثلاثة أمور.','Tap what you did today in the list below.':'اضغط على ما أنجزته اليوم في القائمة أدناه.','One number shows your coach where you start.':'رقم واحد يوضح لمدربك نقطة بدايتك.','You will be glad to compare it later. Only you and your coach see it.':'ستسعد بالمقارنة لاحقاً. لا يراها إلا أنت ومدربك.',
 'Start the questions':'ابدأ الأسئلة','Check your plan':'اطّلع على خطتك','Add your first weight':'أضف وزنك الأول','Add your first photo':'أضف صورتك الأولى','Not now':'ليس الآن','Your plan':'خطتك','Open each one, then tick it.':'افتح كل بند ثم ضع علامة عليه.','All done. Go to Today':'اكتمل كل شيء. انتقل إلى اليوم',
 'Your coach is preparing your plan.':'مدربك يعدّ خطتك.','You will see the plan here as soon as it is ready':'ستظهر خطتك هنا فور جاهزيتها',
 'Cardio guide':'دليل الكارديو','Follow the cardio agreed with your coach.':'اتبع الكارديو المتفق عليه مع مدربك.'
};
const arabic=()=>window.PandaExperience?.get().language==='ar',t=x=>arabic()?AR[x]||x:x;

// The first page of a tab that the package contains is where the tab opens.
const TABS=[['today','Today','home',['dashboard']],['train','Train','workouts',['training']],['eat','Eat','nutrition',['nutrition','supplements']],['progress','Progress','progress',['progress','activity']],['coach','Coach','messages',['messages']]];
const ROWS={
 train:[['cardio','Cardio','Your cardio plan','energy'],['library','Exercise guides','How to do each exercise','library']],
 eat:[['recipes','Recipes','Picked by your coach','nutrition'],['supplements','Supplements','What to take and when','checkins']],
 progress:[['activity','Daily records','Steps, water, sleep and habits','list']],
 coach:[['checkins','Weekly check-in','Tell your coach how the week went','checkins'],['health?new=1','Report a problem','Pain, injury or illness','health'],['education','Guides','Short reads for your plan','education']]};
const TAB={dashboard:'today',training:'train',cardio:'train',library:'train',nutrition:'eat',recipes:'eat',supplements:'eat',progress:'progress',activity:'progress',messages:'coach',checkins:'coach',health:'coach',education:'coach'};

function tabs(has){return TABS.map(([key,label,ic,routes])=>({key,label,icon:ic,route:routes.find(has)})).filter(x=>x.route);}
const tabOf=(route,has)=>tabs(has).find(x=>x.key===TAB[route])||null;
const badge='<b class="nav-chat-unread" data-chat-unread hidden>0</b>';
function links(has,cls=''){return tabs(has).map(x=>`<a href="#/${x.route}" ${cls?`class="${cls}"`:''} data-tab="${x.key}" aria-label="${e(t(x.label))}" title="${e(t(x.label))}">${icon(x.icon)}<span>${e(t(x.label))}</span>${x.key==='coach'?badge:''}</a>`).join('');}
const pageOf=route=>route.split('?')[0];
// One line that opens a page: what it is, a few words about it, and a mark that something is waiting there.
const row=(route,label,sub,ic,mark='')=>`<a class="tab-row" href="#/${route}">${icon(ic)}<span><strong>${e(t(label))}</strong><small>${e(t(sub))}</small></span>${mark}${icon('arrow')}</a>`;
function rows(key,has,marks={},cls=''){
 const home=tabs(has).find(x=>x.key===key)?.route,list=(ROWS[key]||[]).filter(([r])=>r!==home&&has(pageOf(r)));
 return list.length?`<nav class="panel tab-rows ${cls}" data-no-translate aria-label="${e(t(TABS.find(x=>x[0]===key)[1]))}">${list.map(([r,label,sub,ic])=>row(r,label,sub,ic,marks[r])).join('')}</nav>`:'';
}
// The way back from a page to its tab. The intake asks to be finished and Settings has its own way out.
function back(route,has){
 if(['intake','settings'].includes(route))return '';
 const to=tabOf(route,has)||tabs(has)[0];if(to.route===route)return '';
 return `<nav class="tab-back" data-no-translate><a href="#/${to.route}">${icon('back')}<span>${e(t(to.label))}</span></a></nav>`;
}

// --- Behind the profile picture ---------------------------------------------------------------------------------------------
let open=null;
function menu(x){
 open=x;const has=x.has;
 const list=x.list?x.list():[['profile','My profile','Your details and your package','user'],...(has('roadmap')?[x.roadmap?['roadmap','Coaching roadmap','The phases of your coaching','target']:['roadmap','Complete your setup','A few quick confirmations','target']]:[]),...(tabOf('library',has)?[]:[['library','Exercise guides','How to do each exercise','library']]),['contact','Contact details','How to reach your coach','info'],['settings','Settings','Reminders, notifications and account','settings']];
 U.modal(t('Profile and settings'),`<div class="profile-menu"><div class="profile-summary" data-no-translate><span class="avatar">${x.title?icon('user'):e(x.initials)}</span><div><h3>${e(x.title?x.title():x.name)}</h3><p class="caption">${e(x.package)}</p></div></div>${x.first||''}<nav class="tab-rows menu-rows" data-no-translate aria-label="${e(t('Pages'))}">${list.map(a=>row(...a)).join('')}</nav><div class="menu-language" data-no-translate><h3>${e(t('Language'))}</h3><div class="experience-segments"><button type="button" data-experience-language="en" aria-pressed="${!arabic()}" lang="en" dir="ltr">English</button><button type="button" data-experience-language="ar" aria-pressed="${arabic()}" lang="ar" dir="rtl">العربية</button></div></div>${x.account?`<h3 class="menu-account" data-no-translate>${e(t('Account'))}</h3>${x.account}`:''}</div>`);
}
window.addEventListener('panda:experience',()=>{if(document.querySelector('#modal[open] .profile-menu')&&open)menu(open);});

// --- What moved, once ---------------------------------------------------------------------------------------------------------
const seenKey=id=>'panda:moved:v1:'+id;let hiddenFor='';
// Someone who starts with this menu has nothing to be told about it.
function settled(id){try{if(!localStorage.getItem(seenKey(id)))localStorage.setItem(seenKey(id),'1');}catch{/* no storage */}}
function moved(id,has){
 if(!id||hiddenFor===id)return '';
 try{if(localStorage.getItem(seenKey(id)))return '';}catch{/* no storage: shown again at the next visit */}
 const on=Object.fromEntries(tabs(has).map(x=>[x.key,x])),lines=Object.keys(on).map(k=>[t(on[k].label),[...(k==='coach'?['Messages']:[]),...(ROWS[k]||[]).filter(([r])=>r!==on[k].route&&has(pageOf(r))).map(x=>x[1])].map(t).join(' · ')]).filter(x=>x[1]);
 lines.push([t('Everything else'),t('Behind your picture at the top')]);
 return `<section class="panel moved-note" data-moved="${e(id)}" data-no-translate><h2>${e(t('The menu is simpler now'))}</h2><p>${e(t('Nothing is gone. This is where things are:'))}</p><dl>${lines.map(([a,b])=>`<div><dt>${e(a)}</dt><dd>${e(b)}</dd></div>`).join('')}</dl><button type="button" class="btn" data-moved-ok>${e(t('Got it'))}</button></section>`;
}
document.addEventListener('click',event=>{
 const el=event.target.closest?.('[data-moved-ok]');if(!el)return;const box=el.closest('[data-moved]');hiddenFor=box.dataset.moved;
 try{localStorage.setItem(seenKey(hiddenFor),'1');}catch{/* told once in this visit */}
 box.remove();
});
for(const [k,v] of Object.entries(AR))if(!Object.hasOwn(window.PandaI18n.dictionary,k))window.PandaI18n.dictionary[k]=v;
return {AR,t,tabs,tabOf,links,row,rows,back,menu,moved,settled};
})();
