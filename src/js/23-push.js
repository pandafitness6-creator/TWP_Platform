/* Notifications on this device (migration 039). The browser asks for permission only after a tap on "Turn on
   notifications". The service worker (src/pwa/sw.js) shows them and hands a tap to open() below; it caches nothing.
   The server decides what is sent: this file only registers the device and keeps its switches. */
window.PandaPush=(()=>{'use strict';
const EVENTS={
 coach:[['message','New messages'],['checkin','Check-ins to review'],['intake','New intakes'],['access','Client access ending soon'],['quiet','Clients who stopped logging'],['update','Client updates']],
 client:[['message','Messages from your coach'],['checkin','Check-in reviewed'],['plan','Plan published or updated']]};
// "Client updates" is the health log's alert (migration 041): no switch for it while the health log is off.
const eventsOf=role=>EVENTS[role].filter(([k])=>k!=='update'||PandaCloud.healthOn);
const nav=window.navigator,key=()=>PandaCloud.settings.vapidPublicKey;
let state={on:false,events:[],busy:false,error:'',note:''},synced='',target='';
// A tap opened the portal in a new window: /?open=#/page. Kept until the portal is on screen, also through a sign-in.
const valid=url=>/^#\/[a-z-]*(\?(peer=[0-9a-f-]{36}|meal=\d{1,2}))?$/.test(url||'');
{const q=new URLSearchParams(location.search);if(q.has('open')){if(valid(q.get('open')))target=q.get('open');history.replaceState(null,'',location.pathname+location.hash);}}
// #/today is a reminder: Home, at the Today card (25-today.js). ?meal=2 is one too: Eat, at the second meal of today's menu.
const place=url=>{const meal=/^#\/nutrition\?meal=(\d+)$/.exec(url);if(meal){window.PandaPortal?.showMeal(Number(meal[1]));return '#/nutrition';}if(url!=='#/today')return url;window.PandaToday?.show();return '#/dashboard';};
function take(){const url=target;target='';return place(url);}
async function open(url){
 if(!valid(url))return;
 if(!PandaCloud.ready){target=url;return;}
 url=place(url);
 const s=PandaServices.preferences();
 if(PandaCloud.account.role==='coach'&&s.role!=='coach'){if(!PandaPortal.mayLeave())return;await PandaServices.commit(x=>{x.preferences.role='coach';},'Opened coach workspace');PandaPortal.resetView(false);}
 if(location.hash!==url){location.hash=url;return;}
 const peer=new URLSearchParams(url.split('?')[1]||'').get('peer');if(peer)window.PandaChat?.openPeer(peer);
}
nav.serviceWorker?.addEventListener?.('message',event=>{if(event.data?.type==='panda-open')open(event.data.url);});

const ios=()=>/iPad|iPhone|iPod/.test(nav.userAgent)||(nav.platform==='MacIntel'&&nav.maxTouchPoints>1);
const installed=()=>nav.standalone===true||!!window.matchMedia?.('(display-mode: standalone)').matches;
function support(){
 if(!key()||PandaCloud.mode==='demo')return 'none';
 if(ios()&&!installed())return 'install';
 if(!nav.serviceWorker||!window.PushManager||!window.Notification)return ios()?'ios-old':'unsupported';
 return Notification.permission==='denied'?'blocked':'ok';
}
const bytes=value=>Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
const language=()=>PandaExperience.get().language==='ar'?'ar':'en';
const within=(promise,ms)=>Promise.race([promise,new Promise((_,no)=>setTimeout(()=>no(Error('Notifications could not be turned on. Try again.')),ms))]);
async function current(){const reg=await nav.serviceWorker?.getRegistration?.();return await reg?.pushManager?.getSubscription()||null;}
// Made with the keys this portal uses now? After a key change the old subscription is useless.
function ours(sub){const k=sub.options?.applicationServerKey;if(!k)return true;const a=new Uint8Array(k),b=bytes(key());return a.length===b.length&&a.every((x,i)=>x===b[i]);}
function save(sub,events){const j=sub.toJSON();return PandaCloud.pushCall('save',{p_endpoint:sub.endpoint,p_p256dh:j.keys.p256dh,p_auth:j.keys.auth,p_language:language(),p_events:events});}

// After sign-in, a new session or a language change: ties this device to the sign-in, and reads its switches.
async function sync(){
 if(!PandaCloud.ready||!['ok','blocked'].includes(support()))return;
 const now=PandaCloud.sessionId+'|'+language();if(synced===now)return;synced=now;
 try{
  const sub=await current();let r=null;
  if(sub&&support()==='ok'&&ours(sub))r=await PandaCloud.pushCall('sync',{p_endpoint:sub.endpoint,p_language:language()});
  // Off on the server (signed out elsewhere, reset, another person's device): off here too.
  if(sub&&!r)await sub.unsubscribe();
  state={...state,on:!!r,events:r?.events||[]};
 }catch{synced='';}
 paint();
}
async function turnOn(){
 // First, while the tap still counts: the browser's own question.
 const answer=await Notification.requestPermission();
 if(answer!=='granted'){state.note=answer==='denied'?'':'Notifications stay off until you allow them.';return;}
 const reg=await nav.serviceWorker.register('/sw.js',{updateViaCache:'none'});await within(nav.serviceWorker.ready,15000);
 let sub=await reg.pushManager.getSubscription();if(sub&&!ours(sub)){await sub.unsubscribe();sub=null;}
 sub=sub||await within(reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bytes(key())}),30000);
 try{const r=await save(sub,null);state.on=true;state.events=r.events;synced=PandaCloud.sessionId+'|'+language();}
 catch(err){await sub.unsubscribe().catch(()=>{});throw err;}
}
async function turnOff(){const sub=await current();if(sub){await PandaCloud.pushCall('off',{p_endpoint:sub.endpoint});await sub.unsubscribe();}state.on=false;state.events=[];}
async function choose(event,on){
 const sub=await current();if(!sub)throw Error('Notifications are off on this device. Turn them on again.');
 const events=eventsOf(PandaCloud.account.role).map(([k])=>k).filter(k=>k===event?on:state.events.includes(k));state.events=(await save(sub,events)).events;
}
// Signing out: this browser stops at once and its address is removed from the server. The person's other devices keep
// theirs. tell=false: "Sign out of all devices" has already removed them all (16-cloud.js).
async function detach(tell=true){state={on:false,events:[],busy:false,error:'',note:''};synced='';try{await within((async()=>{const sub=await current();if(sub)await Promise.all([sub.unsubscribe(),tell&&PandaCloud.pushCall('off',{p_endpoint:sub.endpoint}).catch(()=>{})]);})(),3000);}catch{}}

const button=(action,label,primary)=>`<button type="button" class="btn ${primary?'primary':''}" data-push-action="${action}" ${state.busy?'disabled aria-busy="true"':''}>${label}</button>`;
function body(){return main()+(window.PandaReminders?.body(state.on&&support()==='ok')||'');}
function main(){
 const s=support(),head='<div class="panel-head"><h2>Notifications</h2></div>';
 const more=state.error?`<p class="form-error" role="alert">${PandaUI.esc(state.error)}</p>`:state.note?`<p class="caption" role="status">${PandaUI.esc(state.note)}</p>`:'';
 if(s==='install')return head+'<p class="muted">On iPhone and iPad, add the portal to your Home Screen first:</p><ol class="push-steps"><li>Tap Share in your browser. It may be under the ••• menu.</li><li>Choose “Add to Home Screen”, then “Add”.</li><li>Open Panda from your Home Screen and sign in.</li><li>Come back to Settings and turn on notifications.</li></ol>';
 if(s==='ios-old')return head+'<p class="muted">Notifications need iOS 16.4 or later. Update your iPhone or iPad, then try again.</p>';
 if(s==='unsupported')return head+'<p class="muted">This browser does not support notifications.</p>';
 if(s==='blocked')return head+'<p class="muted">Notifications are blocked for this site. Allow them in your browser or phone settings, then open this page again.</p>';
 if(!state.on)return head+`<p class="muted">Get an alert on this device when something needs you. Alerts never show names, messages or health details.</p><div class="actions section">${button('on','Turn on notifications',true)}</div>${more}`;
 return head+`<p class="muted">Notifications are on for this device. Choose what you want to hear about.</p><div class="push-events">${eventsOf(PandaCloud.account.role).map(([k,label])=>`<label class="check-label"><input type="checkbox" data-push-event="${k}" ${state.events.includes(k)?'checked':''} ${state.busy?'disabled':''}>${label}</label>`).join('')}</div>${PandaCloud.stay?'':'<p class="caption">To open the right page straight from a notification, turn on “Stay signed in on this device” under Your account.</p>'}<div class="actions section">${button('off','Turn off on this device')}</div>${more}`;
}
const panel=()=>support()==='none'?'':`<section class="panel" data-push-panel>${window.PandaReminders?.load(),body()}</section>`;
function paint(){document.querySelectorAll('[data-push-panel]').forEach(x=>{x.innerHTML=body();window.PandaI18n?.apply(x);});}
async function run(task){
 if(state.busy)return;state={...state,busy:true,error:'',note:''};
 // Started before painting, so the tap still counts for the permission question.
 const work=task();paint();
 try{await work;}catch(err){state.error=err?.name==='AbortError'||err?.name==='NotAllowedError'?'This browser could not connect to its notification service. Try again later.':err.message;}
 finally{state.busy=false;paint();}
}
document.addEventListener('click',event=>{const el=event.target.closest?.('[data-push-action]');if(el&&!el.disabled)run(el.dataset.pushAction==='on'?turnOn:turnOff);});
document.addEventListener('change',event=>{const el=event.target;if(el.matches?.('[data-push-event]'))run(()=>choose(el.dataset.pushEvent,el.checked));});
window.addEventListener('panda:cloud-status',event=>{if(event.detail==='ready')sync();});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')sync().then(paint,()=>{});});
return {panel,take,open,sync,detach,support};
})();
