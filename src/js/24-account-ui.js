
/* Account UI belongs to the existing Panda design system. */
(function(){'use strict';
const C=PandaCloud,U=PandaUI,{esc:e,icon,img,field,btn}=U;
const $=s=>document.querySelector(s);
function redraw(){window.PandaPortal?.render();}
const submit=label=>`<button class="btn primary" type="submit">${icon('arrow')}${label}</button><p class="form-error" role="alert"></p>`;
const authButton=(action,label,primary=false)=>`<button class="btn ${primary?'primary':''}" type="button" data-auth-action="${action}">${label}</button>`;
const password=(label,name,auto='current-password')=>`<label class="field"><span>${label}</span><span class="password-control"><input type="password" name="${name}" autocomplete="${auto}" required ${auto==='new-password'?'minlength="12" maxlength="128"':''}><button type="button" class="icon-btn" data-auth-action="show-password" aria-label="Show password" title="Show password" aria-pressed="false">${icon('eye')}</button></span></label>`;
// The public website, for whoever cannot reach the coach another way: the coach's own address, else the site that has the
// "Forgot password" page, else the address of the site itself.
const WEBSITE='https://trainwithpanda.com';
function website(s){
 const own=String(s?.website||'').trim();for(const x of [own&&(/^https?:\/\//i.test(own)?own:'https://'+own),C.settings.passwordResetUrl&&new URL(C.settings.passwordResetUrl).origin])try{if(x&&/^https?:$/.test(new URL(x).protocol))return x;}catch{/* Not an address. */}
 return WEBSITE;
}
// Support contact: the coach's published details (brand settings, or panda_access_status when signed out).
function supportContact(s){
 s=s||{};const ar=window.PandaExperience?.get().language==='ar',v=k=>String(s[k]||'').trim(),hours=(ar&&v('hours_ar'))||v('hours');
 const rows=[['Email',v('email'),x=>'mailto:'+x,'info',false],['Phone',v('phone'),x=>'tel:'+x.replace(/[^\d+]/g,''),'bell',false],['WhatsApp',v('whatsapp'),x=>'https://wa.me/'+x.replace(/\D/g,''),'smile',true]].filter(x=>x[1]);
 if(!rows.length){const url=website(s);return `<p class="caption">You can reach us through our website:</p><p><a class="text-link" href="${e(url)}" target="_blank" rel="noopener noreferrer" dir="ltr" data-support-website data-no-translate>${e(url.replace(/^https?:\/\//i,'').replace(/\/$/,''))}</a></p>`;}
 return `<p class="caption">Support contact${v('coach')?` · <span data-no-translate>${e(v('coach'))}</span>`:''}</p><ul class="coach-contact-list">${rows.map(([label,value,href,ic,external])=>`<li><span class="section-symbol">${icon(ic)}</span><div><span class="caption">${label}</span><a href="${e(href(value))}" ${external?'target="_blank" rel="noopener noreferrer"':''} dir="ltr" data-no-translate>${e(value)}</a></div></li>`).join('')}</ul>${hours?`<p class="caption">${icon('clock')} ${e(hours)}</p>`:''}`;
}
// Shown after sign-in when access ends within 7, 3 or 1 days; dismissible for this session.
function accessBanner(brand){
 const w=C.accessWarning();if(!w||w.dismissed)return '';
 return `<div class="notice with-icon access-notice ${w.level<=3?'warning':''}" role="status" data-access-warning="${w.level}">${icon('clock')}<div class="access-notice-copy"><p><strong>${e(w.text)}</strong></p><p>${e(w.detail)}</p>${supportContact(brand)}</div><button type="button" class="text-link" data-auth-action="dismiss-access-warning">Dismiss</button></div>`;
}
// The client is somewhere else: their portal keeps its time zone until they say so (16-cloud.js, migration 047).
// ARABIC: a DRAFT awaiting a native speaker's check, listed in docs/DEPLOY.md.
const ZONE_AR={
 'Are you in another time zone?':'هل أنت في منطقة زمنية أخرى؟',
 'This device:':'هذا الجهاز:','Your portal:':'بوابتك:',
 'Your days, your reminders and the end of your access follow the time of your portal.':'أيامك وتذكيراتك ونهاية وصولك تتبع توقيت بوابتك.',
 'Use the time of this device':'استخدم توقيت هذا الجهاز','Keep the time of my portal':'أبقِ توقيت بوابتي',
 'Your portal now uses the time of this device.':'تستخدم بوابتك الآن توقيت هذا الجهاز.','Your portal keeps its time.':'تحتفظ بوابتك بتوقيتها.'};
const arabicPage=()=>window.PandaExperience?.get().language==='ar',zt=x=>arabicPage()?ZONE_AR[x]||x:x;
const zoneBanner=()=>C.account?.role==='client'?`<div data-zone-question data-no-translate>${zoneBody()}</div>`:'';
function zoneBody(){
 const q=C.zoneQuestion();if(!q)return '';
 const clock=(label,tz)=>`<div><dt>${e(zt(label))}</dt><dd>${e(arabicPage()?C.expiry.zoneName(tz):C.expiry.cityName(tz))} · <bdi>${e(new Intl.DateTimeFormat('en-GB',{timeZone:tz,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(Date.now()))}</bdi></dd></div>`;
 return `<section class="panel zone-question" role="status"><h2>${e(zt('Are you in another time zone?'))}</h2><dl>${clock('This device:',q.to)}${clock('Your portal:',q.from)}</dl><p>${e(zt('Your days, your reminders and the end of your access follow the time of your portal.'))}</p><div class="actions"><button type="button" class="btn primary" data-auth-action="zone-use">${e(zt('Use the time of this device'))}</button><button type="button" class="btn" data-auth-action="zone-keep">${e(zt('Keep the time of my portal'))}</button></div></section>`;
}
const paintZone=(answered=false)=>{const root=$('[data-zone-question]');if(root&&(answered||!root.querySelector('[aria-busy=true]')))root.innerHTML=zoneBody();};
// Website signup (migration 026): the one-time link from the purchase email opens this form. The link is
// only checked when the page opens; the token is used when the client submits a password.
// The "Forgot password" link (migration 037) works the same way.
const LINKS={
 setup:{form:'setup-password',cancel:'cancel-setup',title:'Set your password',heading:'Set your password.',ready:'Choose a password to open your portal. This link works once.',submit:'Save password & open portal',token:()=>C.setupToken,check:()=>C.checkSetup()},
 reset:{form:'reset-password',cancel:'cancel-reset',title:'Set a new password',heading:'Set a new password.',ready:'Choose a new password. This link works once, and you will be signed out on your other devices.',submit:'Save new password',token:()=>C.resetToken,check:()=>C.checkReset()}};
let linkCheck=null;
const activeLink=()=>!C.configured()?null:C.resetToken?'reset':C.setupToken?'setup':null;
const resetUrl=()=>C.settings.passwordResetUrl;
// "Stay signed in" (off by default): kept on this device until sign-out, or 30 days without use (16-cloud.js).
const stayField=(attrs='')=>`<div class="stay-signed-in"><label class="check-label"><input type="checkbox" ${attrs}>Stay signed in on this device</label><p class="caption">Don’t use this on a shared device.</p></div>`;
function linkScreen(kind){const L=LINKS[kind];return `<p class="eyebrow">Your personal account</p><h1>${L.heading}</h1><p class="muted" data-setup-status role="status">Checking your link…</p><form data-auth-form="${L.form}" hidden>${field('Your username','setup_username','','text','readonly autocomplete="username" autocapitalize="none" spellcheck="false"')}<p class="caption">You sign in with this username, not your email address. Keep it somewhere safe.</p>${password('New password · at least 12 characters','password','new-password')}${password('Confirm new password','confirm','new-password')}${submit(L.submit)}</form><div class="actions section">${kind==='reset'&&resetUrl()?`<a class="btn primary" href="${e(resetUrl())}" data-reset-again hidden>Request a new link</a>`:''}${authButton(L.cancel,'Back to sign in')}</div>`;}
function loadLink(kind){
 const L=LINKS[kind],token=L.token();if(!linkCheck||linkCheck.token!==token)linkCheck={token,promise:L.check()};
 linkCheck.promise.then(r=>{const status=$('[data-setup-status]'),form=$(`[data-auth-form="${L.form}"]`);if(L.token()!==token||!status||!form)return;status.textContent=L.ready;form.querySelector('[name="setup_username"]').value=r.username;form.hidden=false;window.PandaI18n?.apply(status);},
  err=>{const status=$('[data-setup-status]'),again=$('[data-reset-again]');if(L.token()!==token||!status)return;status.textContent=err.message;status.classList.add('form-error');if(again)again.hidden=false;window.PandaI18n?.apply(status);});
}
function gate(){
 if(window.PandaExperience?.gate())return true;
 if(C.mode==='demo'||C.ready){document.body.classList.remove('auth-gate');window.PandaLoginVideo?.destroy();return false;}
 document.body.classList.add('auth-gate');$('#sidebar').innerHTML='';$('#topbar').innerHTML='';$('#mobile-nav').innerHTML='';
 // A saved session is being checked, or could not be checked: never the sign-in form while it might be valid.
 if(C.status==='restoring'||C.status==='offline'){window.PandaLoginVideo?.destroy();$('#main').innerHTML=C.status==='restoring'?loadingScreen():offlineScreen();document.title='Train With Panda';U.enhance($('#main'));PandaExperience.apply();return true;}
 const forced=C.status==='password-required',link=forced?null:activeLink();
 const content=link?linkScreen(link):forced?`<p class="eyebrow">Your personal account</p><h1>Make it yours.</h1><p class="muted">Set your own password before opening your portal.</p><form data-auth-form="password">${password('Start / current password','current_password')}${password('New password · at least 12 characters','password','new-password')}${password('Confirm new password','confirm','new-password')}${submit('Save password & continue')}</form>${authButton('sign-out','Back to sign in')}`:
 `<p class="eyebrow">Your coaching. Your progress.</p><h1>Welcome to<br>your next chapter.</h1><p class="muted">Sign in with the username and password from your coach.</p>${C.blocked?`<div class="notice warning with-icon access-notice" role="alert" data-access-blocked="${e(C.blocked.state)}">${icon('info')}<div class="access-notice-copy"><p><strong>${e(C.blocked.message)}</strong></p>${supportContact(C.blocked.support)}</div></div>`:''}<form data-auth-form="login">${field('Username','username','','text','required autocomplete="username" autocapitalize="none" spellcheck="false" minlength="3" maxlength="32" placeholder="Your username"')}${password('Password','password')}${stayField('name="remember" value="yes"')}${submit('Sign in')}</form>${resetUrl()?`<div class="actions"><a class="text-link" href="${e(resetUrl())}" data-forgot-password>Forgot password?</a><button class="text-link" type="button" data-auth-action="help">Need your access details?</button></div>`:'<button class="text-link" type="button" data-auth-action="help">Need your access details?</button>'}${!C.configured()?`<div class="connection-note">${icon('settings')}<div><strong>Connection not set up yet</strong><p>The portal is ready for your Supabase connection.</p><div class="actions">${authButton('setup','Connect portal')}${authButton('demo','Explore the demo')}</div></div></div>`:''}`;
 $('#main').innerHTML=`<section class="auth-layout"><div class="auth-story">${PandaLoginVideo.markup()}<div class="auth-story-copy"><span class="eyebrow">TRAIN WITH PANDA</span><p>Discipline builds<br>freedom.</p><span class="green-rule"></span></div></div><div class="auth-panel"><a class="brand auth-brand" href="#/">${PandaBrand.logo('horizontal','panda-logo-full')}</a><div class="auth-content">${PandaExperience.controls(true)}${content}</div><p class="auth-footer">TRAIN WITH PANDA</p></div></section>`;
 document.title=(link?LINKS[link].title:'Sign in')+' · Train With Panda';U.enhance($('#main'));PandaExperience.apply();if(link)loadLink(link);return true;
}
function loadingScreen(){return `<section class="portal-loading" role="status" aria-live="polite" aria-busy="true"><span class="portal-loading-mark">${PandaBrand.logo('mark')}</span><p>Opening your portal…</p></section>`;}
function offlineScreen(){return `<section class="portal-loading portal-offline" role="alert"><span class="portal-loading-mark">${PandaBrand.logo('mark')}</span><h1>Can’t reach your account</h1><p class="muted">Check your internet connection, then try again. You are still signed in.</p><div class="actions">${authButton('retry-start','Try again',true)}${authButton('sign-out','Sign out')}</div></section>`;}
// Everything about the sign-in itself; the client's profile menu (25-tabs.js) shows it below its pages.
function accountPart(){
 const a=C.account;return `<div class="account-menu">${a.role==='coach'?`${authButton('coach','Open coach workspace')}${PandaServices.get().clients.length?`<label class="field"><span>Preview a client portal</span><select data-auth-client><option value="">Choose a client</option>${PandaServices.get().clients.map(c=>`<option value="${e(c.id)}">${e(c.name)}</option>`).join('')}</select></label>`:''}`:''}${authButton('password','Change password')}${authButton('refresh','Refresh saved data')}${authButton('sign-out','Sign out')}</div>`;
}
function menu(){
 const a=C.account;U.modal('Your account',`<div class="account-heading"><span class="context-symbol">${icon('user')}</span><div><h3>${e(a.username)}</h3><p class="caption">${a.role==='coach'?'Coach account':'Client account'} · ${icon('shield')} Connected</p></div></div>${accountPart()}`);
}
function setup(){const c=C.settings;U.modal('Connect your portal',`<p class="muted">Use the public connection values from your Supabase project. Run the supplied setup first.</p><form data-auth-form="setup"><div class="form-grid">${field('Project URL','supabaseUrl',c.supabaseUrl,'url','required placeholder="https://your-project.supabase.co"')}${field('Publishable key / anon key','publishableKey',c.publishableKey,'text','required autocomplete="off" spellcheck="false"')}</div><p class="caption">Never enter a secret or service-role key. This connects this browser. Your deployment agent sets the same public values in the deployment package for everyone.</p>${submit('Save connection')}</form>`);}
function passwordModal(){U.modal('Change your password',`<form data-auth-form="password">${password('Current password','current_password')}${password('New password · at least 12 characters','password','new-password')}${password('Confirm new password','confirm','new-password')}${submit('Change password')}</form>`);}
function credentials(login,pass,title='Client access is ready'){
 // These credentials exist only in this dialog. Closing it destroys them.
 U.modal(title,`<div class="success-confirmation">${icon('check')}<div><h3>Give these details to your client.</h3><p>The client chooses a new password at first sign-in. No email is sent.</p></div></div><div class="credential-box">${field('Username','issued_username',login,'text','readonly')}${field('Start password','issued_password',pass,'text','readonly autocomplete="off"')}</div><div class="actions section">${authButton('copy-access','Copy access details',true)}${authButton('close','Done')}</div><p class="caption section">This password will not be shown again. You can issue a new one from the client’s Access button.</p>`);
}
// Texts with a value in them are put together here, in the coach's language; the Arabic is in 25-coach.js.
const say=x=>PandaExperience.get().language==='ar'?window.PandaI18n.dictionary[x]||x:x;
function access(id){const row=C.accounts.find(a=>a.user_id===id);if(!row)throw Error('Refresh the portal to load this account.');const X=C.expiry,s=PandaServices.get(),c=s.clients.find(x=>x.id===id),expires=c?.access_expires_on||'',tz=X.validZone(c?.timezone)?c.timezone:X.defaultZone(s.brand),days=X.daysUntil(expires,tz),expired=!!expires&&Date.now()>=X.endsAt(expires,tz);U.modal('Client access',`<div class="account-heading"><span class="context-symbol">${icon('shield')}</span><div><h3>${e(row.username)}</h3><p class="caption">${!row.active?'Access paused':expired?'Access expired':'Access enabled'}</p></div></div><p class="muted">${expires?e((expired?say('Access has ended.'):days===0?say('Last day of access today.'):PandaExperience.get().language==='ar'?say('Days left')+': '+days+'.':days+(days===1?' day left.':' days left.'))+' '+X.endText(expires,tz,'coach')):'No access expiry date. Access continues until you pause or archive the client.'}</p><p class="caption"><span data-no-translate>${e(say('Timezone'))}: ${e(X.zoneLabel(tz,c?.country))}${X.validZone(c?.timezone)?'':' · '+e(say('default'))}</span></p><p class="muted">Pause or reactivate access using the client’s status in Manage profile. Set, extend or renew the access expiry date there as well. Issue a new start password if the client cannot sign in.</p><div class="actions section"><button type="button" class="btn" data-action="client-edit" data-part="access" data-id="${e(id)}">${icon('edit')}Manage profile</button></div><form data-auth-form="reset" data-user-id="${e(id)}">${field('New start password','password',C.generatePassword(),'text','required minlength="12" maxlength="128" autocomplete="off"')}${submit('Issue new start password')}</form>${recoverySection(id)}${deleteSection(id,row,c)}`);loadRecovery(id,c?.email||'');}
// Recovery email (migration 037): where "Forgot password" links go. Not the contact email on the profile, which
// the client can edit; that one is only offered as a suggestion and saved when the coach saves it here.
function recoverySection(id){return `<form class="section" data-auth-form="recovery" data-user-id="${e(id)}"><h3>Recovery email</h3><p class="muted">Links to reset a forgotten password go to this address. Only you can change it.</p><p class="caption" data-recovery-status role="status">Loading…</p>${field('Recovery email','recovery_email','','email','maxlength="160" autocomplete="off" spellcheck="false" disabled')}<button class="btn" type="submit" disabled>Save recovery email</button><p class="form-error" role="alert"></p></form>`;}
function showRecovery(f,r,contact){
 const input=f.querySelector('[name="recovery_email"]'),status=f.querySelector('[data-recovery-status]');input.value=r.email||contact;input.disabled=false;
 status.textContent=r.email?(r.source==='order'?'From the website order. Clear the field and save to remove it.':'Set by you. Clear the field and save to remove it.'):contact?'Not saved yet. This is the contact email from the client’s profile: check it with the client, then save.':'No recovery email. This client cannot reset a password by email.';
 window.PandaI18n?.apply(status);
}
async function loadRecovery(id,contact){
 const form=()=>$(`[data-auth-form="recovery"][data-user-id="${id}"]`);
 try{const r=await C.recoveryEmail(id),f=form();if(!f)return;showRecovery(f,r,contact.trim().toLowerCase());f.querySelector('[type="submit"]').disabled=false;}
 catch{const f=form(),status=f?.querySelector('[data-recovery-status]');if(status){status.textContent='The recovery email could not be loaded. Close this window and try again.';window.PandaI18n?.apply(status);}}
}
// Delete client and all data (migration 035). The coach types the client's name; the database checks it again.
const sameName=(a,b)=>String(a||'').trim().replace(/\s+/g,' ')===String(b||'').trim().replace(/\s+/g,' ');
function deleteSection(id,row,c){const name=(c?.name||'').trim()||row.username;return `<section class="danger-zone section" data-delete-client><h3>Delete client and all data</h3><p class="muted" data-no-translate>${e(say('Permanently deletes'))} <strong>${e(name)}</strong> (<bdi>${e(row.username)}</bdi>): ${e(say(`their sign-in, profile, intake, ${PandaCloud.healthOn?'health log, ':''}check-ins, measurements, progress photos, messages and history. This cannot be undone.`))}</p>${PandaClientPlans.leaving(PandaServices.get(),c)}<p class="caption">Invoices are kept, read-only, with the client’s name and email. Website orders are not affected. The deletion is recorded in your activity log.</p><form data-auth-form="delete-client" data-user-id="${e(id)}">${field(say('Type {name} to confirm').replace('{name}',()=>name),'confirm_name','','text','required autocomplete="off" spellcheck="false" maxlength="120"')}<button class="btn danger" type="submit">${icon('close')}Delete client and all data</button><p class="form-error" role="alert"></p></form></section>`;}
function statusLabel(){return ({saving:'Saving…',saved:'Saved',error:'Not saved · retry',stale:'Not up to date · retry',ready:'Connected'})[C.status]||'Connected';}
function settings(){return `${PandaExperience.panel()}<div class="grid two section"><section class="panel"><div class="panel-head"><h2>Your account</h2></div><p class="muted">${e(C.account.username)} · ${C.account.role==='coach'?'Coach':'Client'}</p><div class="actions section">${authButton('password','Change password')}${authButton('sign-out','Sign out')}</div>${stayField('data-auth-stay '+(C.stay?'checked':''))}<label class="check-label section"><input type="checkbox" data-control="motion" ${PandaServices.get().preferences.reduced_motion?'checked':''}>Reduce interface motion</label><div class="section"><h3>Lost a phone or used a shared device?</h3><p class="caption">“Sign out” ends your sign-in and notifications on this device only. This ends them on every device, including this one.</p><div class="actions section">${authButton('sign-out-all','Sign out of all devices')}</div></div></section><section class="panel"><div class="panel-head"><h2>Saved data</h2></div><p class="muted">Your changes are stored in your coaching account. An internet connection is required to save.</p><p class="sync-state" role="status" data-sync-status>${e(statusLabel())}</p><div class="actions section">${authButton('refresh','Refresh data')}${btn('backup','Export data')}</div>${C.account.role==='coach'?`<label class="btn import-label section">${icon('upload')} Restore data export<input class="import-file" type="file" accept="application/json,.json" data-upload="backup"></label><p class="caption section">This restores portal records for existing accounts. Full database and account backups are managed separately.</p>`:''}</section>${window.PandaPush?.panel()||''}${C.account.role==='coach'?accessDefaults():''}</div>`;}
// Coach setting: the timezone used for clients who have none of their own.
function accessDefaults(){const X=C.expiry,current=X.defaultZone(PandaServices.get().brand),zones=[...new Set(Object.values(window.PANDA_TIMEZONES||{}).flat().concat(current))].sort();return `<section class="panel"><div class="panel-head"><h2>Client access timezone</h2></div><p class="muted">Access ends at 00:00 after the last day, in each client’s own timezone. Clients without a country or timezone use this default.</p><form data-form="access-defaults"><label class="field"><span>Default timezone</span><select name="default_timezone" required>${zones.map(z=>`<option value="${e(z)}" ${z===current?'selected':''}>${e(z.replace(/_/g,' ')+' ('+X.offsetLabel(z)+')')}</option>`).join('')}</select></label><p class="form-error" role="alert"></p><div class="form-actions"><button class="btn primary" type="submit">Save default timezone</button></div></form></section>`;}
// Signing out removes what was typed in a plan and not saved: this device may be shared.
const leavePlans=()=>PandaClientPlans.kept().length?confirm(PandaClientPlans.t('Signing out removes the unsaved plan changes on this device. Sign out?')):window.PandaPortal.mayLeave();
async function run(action,el){
 if(action==='show-password'){const input=el.parentElement.querySelector('input'),visible=input.type==='password';input.type=visible?'text':'password';for(const name of ['aria-label','title'])el.setAttribute(name,visible?'Hide password':'Show password');el.setAttribute('aria-pressed',String(visible));el.innerHTML=icon(visible?'eyeoff':'eye');window.PandaI18n?.apply(el);return;}
 if(action==='help'){U.modal('Your coach manages your access',`<p class="muted">${resetUrl()?'Use “Forgot password?” to get an email with your username and a link to set a new password. If no email arrives, ask your coach.':'Ask your coach for your username or a new start password. Access details are handed over personally; this portal does not send emails.'}</p><div class="actions section">${authButton('close','Got it',true)}</div>`);return;}
 if(action==='dismiss-access-warning'){C.dismissWarning();el.closest('[data-access-warning]')?.remove();return;}
 if(action==='cancel-setup'||action==='cancel-reset'){if(action==='cancel-setup')C.clearSetup();else C.clearReset();linkCheck=null;redraw();return;}
 if(action==='setup'){setup();return;}if(action==='password'){passwordModal();return;}if(action==='close'){U.close();return;}
 if(action==='demo'){C.demo();U.close();window.PandaPortal.resetView();return;}
 if(action==='online'){await C.signOut();location.reload();return;}
 if(action==='zone-use'||action==='zone-keep'){const use=action==='zone-use';if(use&&!window.PandaPortal.mayLeave())return;if(use)await window.PandaToday?.settle?.(3000);await C.answerZone(use?'use':'keep');if(use)window.PandaPortal.resetView(false);else paintZone(true);U.toast(zt(use?'Your portal now uses the time of this device.':'Your portal keeps its time.'));return;}
 if(action==='sign-out'||action==='sign-out-all')await window.PandaCheckin?.settle();
 if(action==='sign-out'){if(!leavePlans())return;window.PandaCheckin?.forget();PandaClientPlans.forget();try{await C.signOut();}finally{U.close();window.PandaPortal.resetView();}return;}
 if(action==='sign-out-all'){if(!leavePlans()||!confirm('Sign out of all devices? Every device, including this one, must sign in again and turn notifications on again.'))return;window.PandaCheckin?.forget();PandaClientPlans.forget();await C.signOutEverywhere();U.close();window.PandaPortal.resetView();U.toast('You are signed out of all devices.');return;}
 if(action==='retry-start'){await C.start();window.PandaPortal.resetView(false);return;}
 if(action==='refresh'){if(!window.PandaPortal.mayLeave())return;await C.refresh();U.close();window.PandaPortal.resetView(false);U.toast('Your saved data is up to date.');return;}
 if(action==='coach'){if(!window.PandaPortal.mayLeave())return;await PandaServices.commit(s=>s.preferences.role='coach','Opened coach workspace');U.close();window.PandaPortal.resetView();return;}
 if(action==='copy-access'){const text='TRAIN WITH PANDA\nPortal: '+(location.protocol==='https:'?location.origin+location.pathname:'Ask your coach for the portal link')+'\nUsername: '+$('[name="issued_username"]').value+'\nStart password: '+$('[name="issued_password"]').value+'\nPlease choose your own password at first sign-in.';try{await navigator.clipboard.writeText(text);U.toast('Access details copied.');}catch{U.toast('Select and copy the access details above.','info');}return;}
}
async function submitForm(f){const d=Object.fromEntries(new FormData(f));
 if(f.dataset.authForm==='login'){$('[data-access-blocked]')?.remove();await C.signIn(d.username,d.password,d.remember==='yes');f.reset();window.PandaPortal.resetView();return;}
 if(f.dataset.authForm==='setup'){C.configure(d);U.close();redraw();return;}
 if(f.dataset.authForm==='setup-password'){if(d.password!==d.confirm)throw Error('The new passwords do not match.');const r=await C.completeSetup(d.password);linkCheck=null;f.reset();window.PandaPortal.resetView();U.toast(r.session?'Your password is saved. Welcome to your portal.':'Your password is saved. Sign in with your username.');return;}
 if(f.dataset.authForm==='reset-password'){if(d.password!==d.confirm)throw Error('The new passwords do not match.');const r=await C.completeReset(d.password);linkCheck=null;f.reset();window.PandaPortal.resetView();U.toast(C.ready?'Your password is saved. Welcome to your portal.':r.session?'Your password is saved.':'Your password is saved. Sign in with your username.');return;}
 if(f.dataset.authForm==='recovery'){const r=await C.setRecoveryEmail(f.dataset.userId,d.recovery_email);showRecovery(f,r,'');U.toast(r.email?'Recovery email saved.':'Recovery email removed.');return;}
 if(f.dataset.authForm==='password'){if(d.password!==d.confirm)throw Error('The new passwords do not match.');await C.changePassword(d.current_password,d.password);f.reset();U.close();window.PandaPortal.resetView();U.toast('Your password has been changed.');return;}
 if(f.dataset.authForm==='delete-client'){const row=C.accounts.find(a=>a.user_id===f.dataset.userId),c=PandaServices.get().clients.find(x=>x.id===f.dataset.userId);if(!row)throw Error('Refresh the portal to load this account.');
  if(!sameName(d.confirm_name,(c?.name||'').trim()||row.username))throw Error('Type the client’s name exactly as shown to confirm.');
  const r=await C.deleteClient(f.dataset.userId,d.confirm_name);U.close();window.PandaPortal.resetView();
  U.toast('Client '+r.username+' and all their data were deleted.'+(r.invoices_kept?' '+r.invoices_kept+(r.invoices_kept===1?' invoice was':' invoices were')+' kept.':'')+(r.files_left||r.refresh_error?' Some photo files will be removed automatically later.':''));return;}
 if(f.dataset.authForm==='reset'){if(!confirm('Replace this client’s password? They must use the new details to continue.'))return;const result=await C.resetPassword(f.dataset.userId,d.password);credentials(result.username,d.password,'New access details');return;}
}
async function withFeedback(el,task){const button=el.matches?.('form')?el.querySelector('[type="submit"]'):el,original=button?.innerHTML;if(button){button.disabled=true;button.setAttribute('aria-busy','true');if(el.matches?.('form'))button.innerHTML=icon('clock')+' Please wait…';}try{await task();}catch(err){const out=el.querySelector?.('.form-error');if(out){out.textContent=err.message;out.tabIndex=-1;out.focus();}else U.toast(err.message,'error');}finally{if(button){button.disabled=false;button.removeAttribute('aria-busy');button.innerHTML=original;}}}
 document.addEventListener('click',event=>{const el=event.target.closest?.('[data-auth-action]');if(!el||el.disabled)return;event.preventDefault();withFeedback(el,()=>run(el.dataset.authAction,el));});
 document.addEventListener('submit',event=>{const f=event.target.closest?.('[data-auth-form]');if(!f)return;event.preventDefault();if(f.dataset.pending)return;f.dataset.pending='true';withFeedback(f,()=>submitForm(f)).finally(()=>delete f.dataset.pending);});
 document.addEventListener('change',event=>{const el=event.target;if(!el.matches?.('[data-auth-stay]'))return;try{C.setStay(el.checked);U.toast(el.checked?'You will stay signed in on this device.':'You will be signed out when you close this tab.');}catch(err){el.checked=C.stay;U.toast(err.message,'error');}});
 document.addEventListener('change',event=>{const el=event.target;if(!el.matches?.('[data-auth-client]')||!el.value)return;withFeedback(el,async()=>{if(!window.PandaPortal.mayLeave())return;await PandaServices.commit(s=>{s.preferences.client_id=el.value;s.preferences.role='client';},'Previewed client portal');U.close();window.PandaPortal.resetView();});});
 window.addEventListener('panda:cloud-status',()=>{document.querySelectorAll('[data-sync-status]').forEach(x=>{x.textContent=statusLabel();x.dataset.state=C.status;});if(['signed-out','password-required','restoring','offline'].includes(C.status))redraw();});
 // The browser reports a closing a moment later: by then the next window may be open, with the password in it.
 $('#modal').addEventListener('close',()=>{if($('#modal').open)return;const secret=$('[name="issued_password"]');if(secret){secret.value='';secret.removeAttribute('value');}});
 // A phone that stays open while it travels: asked when the portal comes back into view.
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')paintZone();});
 window.PandaAccountUI={zoneBanner,ZONE_AR,gate,menu,accountPart,setup,credentials,access,settings,statusLabel,supportContact,accessBanner};
})();

Object.assign(window.PandaI18n.dictionary,{/* DRAFT, listed in docs/DEPLOY.md. */"You can reach us through our website:": "يمكنك التواصل معنا عبر موقعنا:", "Your access has expired. If you have already paid, please contact the support team.": "انتهت صلاحية وصولك. إذا كنت قد دفعت بالفعل، يرجى التواصل مع فريق الدعم.", "Your account is temporarily paused. Please contact the support team.": "حسابك متوقف مؤقتاً. يرجى التواصل مع فريق الدعم.", "Your account has been archived and is no longer active. Please contact the support team to restore access.": "تمت أرشفة حسابك ولم يعد نشطاً. يرجى التواصل مع فريق الدعم لاستعادة الوصول.", "Your account is not active. Please contact the support team.": "حسابك غير نشط. يرجى التواصل مع فريق الدعم.", "Support contact": "التواصل مع الدعم", "Contact your coach directly.": "تواصل مع مدربك مباشرة.", "Dismiss": "إخفاء", "Email": "البريد الإلكتروني", "Access expired": "انتهى الوصول", "Access enabled": "الوصول مفعّل", "Manage profile": "إدارة الملف", "No access expiry date. Access continues until you pause or archive the client.": "لا يوجد تاريخ لانتهاء الوصول. يستمر الوصول حتى تقوم بإيقاف العميل مؤقتاً أو أرشفته.", "Choose a valid access expiry date.": "اختر تاريخاً صالحاً لانتهاء الوصول.", "Choose a valid IANA timezone, for example Asia/Colombo.": "اختر منطقة زمنية صالحة، مثل Asia/Colombo.", "Choose a valid country.": "اختر دولة صالحة.", "Client access timezone": "المنطقة الزمنية لوصول العملاء", "Default timezone": "المنطقة الزمنية الافتراضية", "Save default timezone": "حفظ المنطقة الزمنية الافتراضية", "Access ends at 00:00 after the last day, in each client’s own timezone. Clients without a country or timezone use this default.": "ينتهي الوصول عند الساعة 00:00 بعد اليوم الأخير، حسب المنطقة الزمنية لكل عميل. يستخدم العملاء بدون دولة أو منطقة زمنية هذا الإعداد الافتراضي.", "Access has ended.": "انتهى الوصول.", "Last day of access today.": "اليوم هو آخر يوم للوصول.", "Set your password.": "عيّن كلمة المرور.", "Checking your link…": "جارٍ التحقق من الرابط…", "Your username": "اسم المستخدم الخاص بك", "You sign in with this username, not your email address. Keep it somewhere safe.": "تسجّل الدخول باسم المستخدم هذا وليس ببريدك الإلكتروني. احتفظ به في مكان آمن.", "Save password & open portal": "احفظ كلمة المرور وافتح البوابة", "Choose a password to open your portal. This link works once.": "اختر كلمة مرور لفتح بوابتك. يعمل هذا الرابط مرة واحدة.", "Your password is saved. Welcome to your portal.": "تم حفظ كلمة المرور. مرحباً بك في بوابتك.", "Your password is saved. Sign in with your username.": "تم حفظ كلمة المرور. سجّل الدخول باسم المستخدم.", "This link is no longer valid. Use the newest link you received, or contact support.": "هذا الرابط لم يعد صالحاً. استخدم أحدث رابط وصلك أو تواصل مع الدعم.", "This link has expired. Contact support for a new one.": "انتهت صلاحية هذا الرابط. تواصل مع الدعم للحصول على رابط جديد.", "This link has already been used. Sign in with your username and password.": "تم استخدام هذا الرابط من قبل. سجّل الدخول باسم المستخدم وكلمة المرور.", "Complete all calculation fields.": "أكمل جميع حقول الحساب.", "Check protein (0.5–3.5 g/kg) and fat (0.3–2 g/kg).": "راجع معامل البروتين (0.5–3.5 غ/كغ) والدهون (0.3–2 غ/كغ).", "Choose a goal.": "اختر هدفاً.", "The goal and adjustment do not match. Select Custom to change the percentage.": "الهدف والتعديل غير متطابقين. اختر تعديل مخصص لتغيير النسبة.", "Enter a whole calorie target from 1,200 to 10,000, or leave it blank.": "أدخل هدف سعرات صحيحاً بين 1,200 و10,000 أو اتركه فارغاً.", "Protein and fat exceed the calorie target. Reduce the multipliers or revise the target.": "يتجاوز البروتين والدهون هدف السعرات. خفض المعاملات أو راجع الهدف.", "The client or plan changed. Reopen the calculator.": "تغير العميل أو الخطة. أعد فتح الحاسبة.", "A published nutrition plan and nutrition access are required.": "يلزم وجود خطة تغذية منشورة وصلاحية التغذية."});
// Loading, offline and refresh-status strings, the setup page's password errors (the page's own length check and
// the two answers of the panda-signup function), the meal and food windows, the grocery list, the notifications window, forgot password / recovery email (migration 037), and stay signed in / notifications (migration 039). ARABIC: a DRAFT awaiting a native speaker's check before
// launch, like the intake consent wording. Not verified. Add-only: an existing translation wins.
(dictionary=>{for(const [k,v] of Object.entries(dictionary))if(!Object.hasOwn(window.PandaI18n.dictionary,k))window.PandaI18n.dictionary[k]=v;})({"Opening your portal…":"جارٍ فتح بوابتك…","Can’t reach your account":"تعذّر الوصول إلى حسابك","Check your internet connection, then try again. You are still signed in.":"تحقّق من اتصالك بالإنترنت ثم حاول مرة أخرى. جلسة دخولك ما زالت قائمة.","Try again":"حاول مرة أخرى","Not up to date · retry":"غير محدَّث · أعد المحاولة","This password has appeared in a data breach. Please choose a different one.":"ظهرت كلمة المرور هذه في تسريب بيانات. يُرجى اختيار كلمة مرور مختلفة.","Use a password with 12–128 characters.":"استخدم كلمة مرور من 12 إلى 128 حرفاً.","Use 12–128 characters for your password.":"استخدم كلمة مرور من 12 إلى 128 حرفاً.",
"Quantities for one planned meal":"كميات لوجبة واحدة مخططة",
"Open an ingredient to compare its planned portion with the food reference.":"افتح أحد المكونات لمقارنة حصته المخططة بمرجع الطعام.",
"The photograph illustrates the meal. Use the ingredient quantities and preparation state in your plan.":"الصورة توضيحية للوجبة. اتبع كميات المكونات وطريقة التحضير المحددة في خطتك.",
"Follow the preparation method assigned by your coach.":"اتبع طريقة التحضير التي حددها مدربك.",
"Prepare the oats with water; serve the yoghurt and banana alongside. Weigh oats dry.":"حضّر الشوفان بالماء، وقدّم الزبادي والموز إلى جانبه. زِن الشوفان وهو جاف.",
"Weigh the rice uncooked. Prepare and portion the chicken and vegetables consistently. Season to preference.":"زِن الأرز قبل الطهي. حضّر الدجاج والخضروات وقسّمها بالطريقة نفسها في كل مرة. تبّل حسب رغبتك.",
"Serve the yoghurt with the weighed almonds. Report any food preference or allergy before using this example.":"قدّم الزبادي مع اللوز الموزون. أبلغ مدربك بأي تفضيل غذائي أو حساسية قبل استخدام هذا المثال.",
"Prepare the salmon and sweet potato and serve with vegetables. The photograph is a serving illustration.":"حضّر السلمون والبطاطا الحلوة وقدّمهما مع الخضروات. الصورة توضيحية للتقديم.",
"Energy composition":"تركيب الطاقة",
"No energy split is available for this reference.":"لا يتوفر توزيع الطاقة لهذا المرجع.",
"Back to meal":"العودة إلى الوجبة",
"All foods":"كل الأطعمة",
"recipe ingredients":"مكونات الوصفات",
"Values scale directly with the weighed or measured amount.":"تتغير القيم بما يتناسب مع الكمية الموزونة أو المقاسة.",
"This reference uses counted portions. Gram weights are not available for this item.":"يعتمد هذا المرجع على عدد القطع. الوزن بالغرام غير متاح لهذا الصنف.",
"Nutrient":"العنصر الغذائي",
"Carbohydrate":"الكربوهيدرات",
"Not available":"غير متاح",
"Per 100 ml":"لكل 100 مل",
"Energy = protein × 4 + carbohydrate × 4 + fat × 9. Unknown fibre is left blank in calculations, not treated as a known zero.":"الطاقة = البروتين × 4 + الكربوهيدرات × 4 + الدهون × 9. تُترك الألياف غير المعروفة فارغة في الحسابات ولا تُعد صفراً.",
"Reference & preparation notes":"ملاحظات المرجع والتحضير",
"Released food reference. Values vary by brand and preparation.":"مرجع غذائي منشور. تختلف القيم حسب العلامة التجارية والتحضير.",
"Reviewed by your coach.":"راجعه مدربك.",
"Food values vary by brand and preparation.":"تختلف القيم الغذائية حسب العلامة التجارية والتحضير.",
"Use the raw, cooked or count-based state specified in the food name and meal instructions. Where a preparation state is not specified, ask your coach before changing the portion.":"اعتمد حالة الطعام (نيئ أو مطبوخ أو بالعدد) المذكورة في اسم الطعام وتعليمات الوجبة. إذا لم تُذكر حالة التحضير، فاسأل مدربك قبل تغيير الحصة.",
"Preparation states and count-based units are retained from the food database. Check your cupboard and package sizes before shopping.":"حالات التحضير ووحدات العدد مأخوذة من قاعدة بيانات الأطعمة. راجع ما لديك في المنزل وأحجام العبوات قبل التسوق.",
"Your next steps":"خطواتك التالية",
"You’re up to date":"لا توجد خطوات معلقة",
"There are no due check-ins or unfinished setup steps to complete.":"لا توجد متابعات مستحقة أو خطوات إعداد غير مكتملة.",
"There are no unfinished setup steps to complete.":"لا توجد خطوات إعداد غير مكتملة.",
"Forgot password?":"هل نسيت كلمة المرور؟",
"Set a new password.":"عيّن كلمة مرور جديدة.",
"Choose a new password. This link works once, and you will be signed out on your other devices.":"اختر كلمة مرور جديدة. يعمل هذا الرابط مرة واحدة، وسيتم تسجيل خروجك من أجهزتك الأخرى.",
"Save new password":"حفظ كلمة المرور الجديدة",
"Request a new link":"اطلب رابطاً جديداً",
"Your password is saved.":"تم حفظ كلمة المرور.",
"This link is no longer valid. Request a new one from the sign-in page.":"لم يعد هذا الرابط صالحاً. اطلب رابطاً جديداً من صفحة تسجيل الدخول.",
"This link has expired. Request a new one from the sign-in page.":"انتهت صلاحية هذا الرابط. اطلب رابطاً جديداً من صفحة تسجيل الدخول.",
"This link has already been used. Sign in with your new password, or request a new link.":"تم استخدام هذا الرابط من قبل. سجّل الدخول بكلمة المرور الجديدة، أو اطلب رابطاً جديداً.",
"Your password is already being saved. Please try again in a minute.":"يجري حفظ كلمة المرور بالفعل. حاول مرة أخرى بعد دقيقة.",
"Use “Forgot password?” to get an email with your username and a link to set a new password. If no email arrives, ask your coach.":"استخدم «هل نسيت كلمة المرور؟» لتصلك رسالة فيها اسم المستخدم ورابط لتعيين كلمة مرور جديدة. إذا لم تصلك الرسالة، فاسأل مدربك.",
"Recovery email":"البريد الإلكتروني للاسترداد",
"Links to reset a forgotten password go to this address. Only you can change it.":"تُرسل روابط إعادة تعيين كلمة المرور المنسية إلى هذا العنوان. أنت وحدك من يمكنه تغييره.",
"Save recovery email":"حفظ بريد الاسترداد",
"From the website order. Clear the field and save to remove it.":"من طلب الموقع. امسح الحقل واحفظ لإزالته.",
"Set by you. Clear the field and save to remove it.":"أنت من حدّده. امسح الحقل واحفظ لإزالته.",
"Not saved yet. This is the contact email from the client’s profile: check it with the client, then save.":"لم يُحفظ بعد. هذا بريد التواصل من ملف العميل: تأكّد منه مع العميل ثم احفظ.",
"No recovery email. This client cannot reset a password by email.":"لا يوجد بريد استرداد. لا يمكن لهذا العميل إعادة تعيين كلمة المرور بالبريد.",
"The recovery email could not be loaded. Close this window and try again.":"تعذّر تحميل بريد الاسترداد. أغلق هذه النافذة وحاول مرة أخرى.",
"Recovery email saved.":"تم حفظ بريد الاسترداد.",
"Recovery email removed.":"تمت إزالة بريد الاسترداد.",
"Another client already uses this recovery email.":"يستخدم عميل آخر بريد الاسترداد هذا.",
"Enter a valid email address.":"أدخل بريداً إلكترونياً صالحاً.",
"Stay signed in on this device":"البقاء مسجّلاً للدخول على هذا الجهاز",
"Don’t use this on a shared device.":"لا تستخدم هذا الخيار على جهاز مشترك.",
"Lost a phone or used a shared device?":"هل فقدت هاتفك أو استخدمت جهازاً مشتركاً؟",
"“Sign out” ends your sign-in and notifications on this device only. This ends them on every device, including this one.":"«تسجيل الخروج» ينهي دخولك وإشعاراتك على هذا الجهاز فقط. أما هذا الخيار فينهيهما على جميع الأجهزة، بما فيها هذا الجهاز.",
"Sign out of all devices":"تسجيل الخروج من جميع الأجهزة",
"Sign out of all devices? Every device, including this one, must sign in again and turn notifications on again.":"هل تريد تسجيل الخروج من جميع الأجهزة؟ سيلزم تسجيل الدخول وتفعيل الإشعارات من جديد على كل جهاز، بما فيها هذا الجهاز.",
"You are signed out of all devices.":"تم تسجيل خروجك من جميع الأجهزة.",
"Your devices could not be signed out. Check your connection and try again.":"تعذّر تسجيل الخروج من أجهزتك. تحقّق من اتصالك وحاول مرة أخرى.",
"You will stay signed in on this device.":"ستبقى مسجّلاً للدخول على هذا الجهاز.",
"You will be signed out when you close this tab.":"سيتم تسجيل خروجك عند إغلاق علامة التبويب هذه.",
"This browser does not allow staying signed in.":"لا يسمح هذا المتصفح بالبقاء مسجّلاً للدخول.",
"You have been signed out. Please sign in again.":"تم تسجيل خروجك. يُرجى تسجيل الدخول مرة أخرى.",
"Notifications":"الإشعارات",
"On iPhone and iPad, add the portal to your Home Screen first:":"على iPhone وiPad، أضف البوابة إلى الشاشة الرئيسية أولاً:",
"Tap Share in your browser. It may be under the ••• menu.":"اضغط على «مشاركة» في المتصفح. قد تجدها ضمن قائمة •••.",
"Choose “Add to Home Screen”, then “Add”.":"اختر «إضافة إلى الشاشة الرئيسية» ثم «إضافة».",
"Open Panda from your Home Screen and sign in.":"افتح Panda من الشاشة الرئيسية وسجّل الدخول.",
"Come back to Settings and turn on notifications.":"عُد إلى الإعدادات وفعّل الإشعارات.",
"Notifications need iOS 16.4 or later. Update your iPhone or iPad, then try again.":"تتطلب الإشعارات نظام iOS 16.4 أو أحدث. حدّث جهاز iPhone أو iPad ثم حاول مرة أخرى.",
"This browser does not support notifications.":"لا يدعم هذا المتصفح الإشعارات.",
"Notifications are blocked for this site. Allow them in your browser or phone settings, then open this page again.":"الإشعارات محظورة لهذا الموقع. اسمح بها من إعدادات المتصفح أو الهاتف، ثم افتح هذه الصفحة مرة أخرى.",
"Get an alert on this device when something needs you. Alerts never show names, messages or health details.":"احصل على تنبيه على هذا الجهاز عندما يحتاج أمر إلى انتباهك. لا تعرض التنبيهات أسماء أو رسائل أو تفاصيل صحية.",
"Turn on notifications":"تفعيل الإشعارات",
"Notifications are on for this device. Choose what you want to hear about.":"الإشعارات مفعّلة على هذا الجهاز. اختر ما تريد أن تصلك تنبيهات بشأنه.",
"New messages":"الرسائل الجديدة","Client updates":"تحديثات العملاء",
"Check-ins to review":"متابعات بانتظار المراجعة",
"New intakes":"استبيانات جديدة",
"Client access ending soon":"وصول العملاء الذي ينتهي قريباً",
"Messages from your coach":"رسائل من مدربك",
"Check-in reviewed":"تمت مراجعة المتابعة",
"Plan published or updated":"نشر خطة أو تحديثها",
"To open the right page straight from a notification, turn on “Stay signed in on this device” under Your account.":"لفتح الصفحة المناسبة مباشرة من الإشعار، فعّل «البقاء مسجّلاً للدخول على هذا الجهاز» ضمن حسابك.",
"Turn off on this device":"إيقافها على هذا الجهاز",
"Notifications stay off until you allow them.":"تبقى الإشعارات متوقفة حتى تسمح بها.",
"Notifications could not be turned on. Try again.":"تعذّر تفعيل الإشعارات. حاول مرة أخرى.",
"Notifications are off on this device. Turn them on again.":"الإشعارات متوقفة على هذا الجهاز. فعّلها مرة أخرى.",
"This browser could not connect to its notification service. Try again later.":"تعذّر على المتصفح الاتصال بخدمة الإشعارات. حاول لاحقاً.",
"This browser cannot receive notifications from the portal.":"لا يمكن لهذا المتصفح استقبال إشعارات البوابة."});
