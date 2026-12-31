// Part 5: the website's admin, and what a visitor sends from the website. Everything is saved for real on the local website.
import path from 'node:path';
import {main} from '../../../../scripts/demo/guard.mjs';
import {runScenes,sleep} from '../stage.mjs';
import {openAdmin,visit,submit,loaded,adminUrl} from '../websign.mjs';
import {URL_,ADMIN_LOGIN,artisan} from '../site.mjs';
import {buy} from '../buy.mjs';
import {ART} from '../art.mjs';
import {mail,links,shootMail} from '../mailbox.mjs';
import {get} from '../state.mjs';
import {YUSUF,PASS,firstScreen} from './flow1.mjs';
const say=(...a)=>console.log(...a),SAVE='#admin-content form button[type=submit]';
const flash=async v=>say('   ->',await v.eval("[...document.querySelectorAll('.admin-alert,.alert,.invalid-feedback')].filter(e=>e.checkVisibility()).map(e=>e.innerText.trim().replace(/\\s+/g,' ')).join(' | ').slice(0,300)"));
const press=async(v,q)=>{await submit(v,q);await flash(v);};
// The settings page has many forms; one form's button.
const box=(id,q)=>`#${id} ${q}`;
const scenes=[
{name:'w-sign',async run(open){
 const v=await open({url:adminUrl('login'),size:'web'});await v.fill('#email',ADMIN_LOGIN.email);await v.fill('#password',ADMIN_LOGIN.password);
 await v.shot('w-signin',[{q:['#email','#password'],n:1},{q:'form button[type=submit]',n:2}]);
 await v.shot('w-forgot',[{q:'a::Forgot',n:1}]);
 await submit(v,'form button[type=submit]');await v.shot('w-code',[{q:'#code',n:3},{q:'form button[type=submit]',n:4}]);
 const f=await open({url:adminUrl('forgot-password'),size:'web'});await f.fill('input[type=email]',ADMIN_LOGIN.email);await f.shot('w-forgot2',[{q:'form button[type=submit]',n:2}]);await press(f,'form button[type=submit]');}},
{name:'w-dash',async run(open,stage){
 const l=await openAdmin(stage,'',{size:'laptop'});await l.shot('w-dashboard');
 await visit(l,'tiers');await l.shot('w-tiers-laptop');
 const v=await openAdmin(stage,'');await v.tap('.admin-live-toggle',400);await v.shot('w-alerts',[{q:'.admin-live-toggle',n:1},{q:['label::Play a sound','label::Browser notifications'],n:2}]);await v.tap('.admin-live-toggle',200);
 const b=await v.eval("[...document.querySelectorAll('header button,.admin-topbar button,.admin-topbar a')].filter(e=>e.checkVisibility()).map(e=>(e.getAttribute('aria-label')||e.title||e.innerText).trim()+' '+e.className).join(' | ')");say(b);}},
{name:'w-orders',async run(open,stage){
 const v=await openAdmin(stage,'orders');await v.shot('w-orders',[{q:'#filter-status',n:1},{q:'#table-search',n:2},{q:'button::Filter',n:3}]);
 await v.shot('w-orders-open',[{q:'a::Open',n:4}],{at:'a::Open',where:.5});
 const id=await v.eval(`[...document.querySelectorAll('tr')].find(r=>r.innerText.includes(${JSON.stringify(get('noorOrder')||get('yusufOrder'))}))?.querySelector('a')?.href.split('/').pop()`);
 await visit(v,'orders/'+id);await v.top();await v.shot('w-order');await v.shot('w-order-portal',[{q:'button::Send a new setup link',n:1}],{at:'#coaching-portal h2',where:.03});
 await v.tap('button::Send a new setup link',700);await v.tap('.modal.show input[type=checkbox]',200);await v.shot('w-order-resend',[{q:'.modal.show input[type=checkbox]',n:2},{q:'.modal.show button[type=submit]',n:3}]);await press(v,'.modal.show button[type=submit]');
 await v.shot('w-order-status',[{q:'a::pi_',n:1}],{at:'h2::=Status',where:.05});await v.shot('w-order-people',[],{at:'h2::Customer',where:.05});}},
{name:'w-buy-pdf',alone:true,async run(open,stage){
 const who={name:'Adam Cole',email:'adam.cole@example.com',phone:'+971 50 000 0001'},{v}=await buy(stage,{url:URL_+'/merch/grocery-guide',product:true},who,{shot:async(n,v)=>{if(n==='product')await v.shot('w-pdf-page',[{q:'button::Add to cart',n:1}],{at:'button::Add to cart',where:.7});if(n==='done')await v.shot('w-pdf-thanks',[],{at:'main h2,main h3,section h2,section h3',where:.1}).catch(()=>{});}});await v.close();
 const m=await mail(who.email,'Your downloads');await shootMail(stage,m,'w-mail-downloads',[],{});
 const a=await openAdmin(stage,'orders');await a.eval("window.__old=1;[...document.querySelectorAll('tr')].find(r=>r.innerText.includes('Adam Cole')).querySelector('a').click()");await loaded(a);
 await a.shot('w-downloads',[{q:'button::Resend download email',n:1},{q:'button::Send a new link',n:2}],{at:'h2::Downloads',where:.03});// The website allows ten of these a minute from one address, and the purchase above came from the same one.
 await new Promise(r=>setTimeout(r,61000));await press(a,'button::Resend download email');await a.wait("__hb.find('button::Revoke')",20000).catch(async e=>{throw Error(e.message+' '+await a.eval("location.pathname+' '+document.body.innerText.slice(0,300)"));});
 await press(a,'button::Revoke');await a.shot('w-downloads2',[{q:'button::Allow again',n:3}],{at:'h2::Downloads',where:.03});await press(a,'button::Allow again');}},
{name:'w-tiers',alone:true,async run(open,stage){
 const v=await openAdmin(stage,'tiers');await v.shot('w-tiers',[{q:'a::=Edit',n:1}]);await v.shot('w-mapping',[],{at:'#portal-mapping-title',where:.05});
 await visit(v,'tiers/2/edit');await v.shot('w-tier-top',[{q:'#field-name',n:2},{q:'#field-tagline',n:3}],{at:'#field-name',where:.2});
 await v.shot('w-tier-lines',[{q:'#field-for_you-0',n:4}],{at:'h2::For you if',where:.04});
 await v.shot('w-tier-modules',[{q:'#module-1',n:5}],{at:'h2::Modules included',where:.04});
 await v.shot('w-tier-publish',[{q:'#field-is_published',n:6},{q:'#field-is_popular',n:7}],{at:'h2::Publishing',where:.04});
 const id=await v.eval("document.querySelector('input[id$=\"-AED\"]').id");await v.eval("document.querySelector('.table-responsive')&&0");
 await v.fill('#'+id,'799');await v.shot('w-tier-prices',[{q:'#'+id,n:1}],{at:'h2::Prices and durations',where:.03});
 await v.shot('w-tier-save',[{q:'button::Save changes',n:2}],{at:'button::Save changes',where:.75});await press(v,'button::Save changes');
 await visit(v,'tiers/modules');await v.shot('w-modules',[{q:'a::=Edit',n:1}]);await visit(v,'tiers/modules/1/edit');await v.shot('w-module',[{q:'#field-description',n:2},{q:'button::Save module',n:3}]);await press(v,'button::Save module');}},
{name:'w-packages',alone:true,async run(open,stage){
 const v=await openAdmin(stage,'packages');await v.shot('w-packages',[{q:'a::Add package',n:1}]);await visit(v,'packages/create');
 await v.fill('#field-name','Form check call');await v.fill('#field-short_description','A 30-minute video call about your technique.');await v.shot('w-package1',[{q:['#field-name'],n:2},{q:'#field-short_description',n:3}],{at:'#field-name',where:.15});
 await v.tap('button::Add a line',300);await v.eval("(()=>{const i=[...document.querySelectorAll('[data-feature-row] input')].at(-1);i.value='30 minutes on video';})()");
 await v.fill('#field-prices-AED','150');await v.fill('#field-duration','30 minutes');await v.shot('w-package2',[{q:'#field-prices-AED',n:4},{q:'#field-duration',n:5}],{at:'h2::Prices',where:.03});
 await v.fill('#field-is_published',true);await v.shot('w-package3',[{q:'#field-is_published',n:6},{q:'#field-cta',n:7}],{at:'h2::Publishing',where:.05});await v.shot('w-package4',[{q:'form button::Add package',n:8}],{at:'form button::Add package',where:.7});await press(v,'form button::Add package');say(await v.eval('location.pathname'));}},
{name:'w-products',alone:true,async run(open,stage){
 const v=await openAdmin(stage,'products');await v.shot('w-products',[{q:'a::Add product',n:1}]);await visit(v,'products/create');
 await v.fill('#field-name','Travel workouts');await v.fill('#field-type','digital');await v.fill('#field-short_description','Six hotel-room workouts.');await v.fill('#field-description','A short PDF with six workouts that need no equipment.');
 await v.shot('w-product1',[{q:'#field-name',n:2},{q:'#field-type',n:3}],{at:'#field-name',where:.15});
 await v.file('#field-file',path.join(ART,'home-workouts.pdf'));await v.file("input[name='images[]']",path.join(ART,'product2.jpg'));await v.shot('w-product2',[{q:'#field-file',n:4},{q:"input[name='images[]']",n:5}],{at:'h2::PDF file',where:.03});
 await v.fill('#field-prices-AED','59');await v.shot('w-product3',[{q:'#field-prices-AED',n:6}],{at:'h2::Prices',where:.05});
 await v.fill('#field-is_published',true);await v.shot('w-product4',[{q:'#field-is_published',n:7},{q:'form button::Add product',n:8}],{at:'form button::Add product',where:.8});await press(v,'form button::Add product');say(await v.eval('location.pathname'));
 await visit(v,'products');await v.shot('w-product-row',[{q:'a::=Edit',n:1},{q:'button::=Delete',n:2}],{at:'a::=Edit',where:.4});}},
{name:'w-results',alone:true,async run(open,stage){
 const v=await openAdmin(stage,'transformations/create');await v.fill('#field-client_name','Sam (demo)');await v.fill('#field-duration','12 Weeks');await v.fill('#field-result_headline','-8 kg');await v.fill('#field-program','Pro coaching');await v.fill('#field-story','Sam trained three days a week and ate at regular times.');
 await v.shot('w-result1',[{q:['#field-client_name','#field-duration'],n:2}],{at:'#field-client_name',where:.15});
 await v.file('#field-before_image',path.join(ART,'before.jpg'));await v.file('#field-after_image',path.join(ART,'after.jpg'));await v.shot('w-result2',[{q:'#field-before_image',n:3},{q:'#field-after_image',n:4}],{at:'h2::Photos',where:.03});
 await v.fill('#field-is_published',true);await v.fill('#field-is_featured',true);await v.fill('#field-consent',true);await v.shot('w-result3',[{q:'#field-is_published',n:5},{q:'#field-consent',n:6},{q:'form button::Add transformation',n:7}],{at:'h2::Publishing',where:.05});await press(v,'form button::Add transformation');
 await visit(v,'transformations');await v.shot('w-results',[{q:'a::Add transformation',n:1}]);}},
{name:'w-blog',alone:true,async run(open,stage){
 const v=await openAdmin(stage,'blog/posts');await v.shot('w-blog',[{q:'a::New post',n:1}]);await visit(v,'blog/posts/create');await v.wait("window.tinymce?.activeEditor?.initialized",15000);
 await v.fill('#field-title','How to sleep better');await v.fill('#field-excerpt','Three habits for a good night.');await v.eval("(()=>{tinymce.activeEditor.setContent('<p>Good sleep helps you train and recover. Start with one habit this week.</p><h2>1. The same bedtime</h2><p>Go to bed at the same time, also at the weekend.</p>');tinymce.triggerSave();})()");
 await v.shot('w-post1',[{q:'#field-title',n:2},{q:'#field-excerpt',n:3}],{at:'#field-title',where:.15});await v.shot('w-post2',[{q:'.tox-tinymce',n:4}],{at:'.tox-tinymce',where:.08});
 await v.fill('#field-is_published',true);await v.fill('#field-blog_category_id','Training');await v.fill('#field-tags','sleep, recovery');await v.shot('w-post3',[{q:'#field-is_published',n:5},{q:'#field-blog_category_id',n:6}],{at:'h2::Publishing',where:.05});
 await v.file('#field-cover_image',path.join(ART,'blog.jpg'));await v.shot('w-post4',[{q:'#field-cover_image',n:7}],{at:'h2::Cover image',where:.05});await v.shot('w-post5',[{q:'button::Save post',n:8}],{at:'button::Save post',where:.75});await press(v,'button::Save post');say(await v.eval('location.pathname'));
 await visit(v,'blog/categories');await v.fill('#new-name','Lifestyle');await v.shot('w-categories',[{q:'#new-name',n:1},{q:'button::=Add',n:2}]);await press(v,'button::=Add');}},
{name:'w-pages',alone:true,async run(open,stage){
 const v=await openAdmin(stage,'pages');await v.shot('w-pages',[{q:'a::=Edit',n:1}]);await visit(v,'pages/1/edit');await v.wait("window.tinymce?.activeEditor?.initialized",15000);await v.settle(600);await v.shot('w-page',[{q:'.tox-tinymce',n:2}],{at:'#field-title',where:.12});await v.shot('w-page2',[{q:'button::Save page',n:3}],{at:'button::Save page',where:.75});await press(v,'button::Save page');
 await visit(v,'how-it-works');await v.shot('w-how',[{q:'a::Add step',n:1},{q:'a::=Edit',n:2}],{at:'a::Add step',where:.25});await v.shot('w-how2',[{q:'a::Add question',n:1}],{at:'a::Add question',where:.25});
 await visit(v,'how-it-works/steps/1/edit');await v.shot('w-step',[{q:'#field-body',n:3},{q:'button::Save step',n:4}]);await press(v,'button::Save step');await visit(v,'how-it-works/faqs/1/edit');await v.shot('w-faq',[{q:'#field-answer',n:2},{q:'button::Save question',n:3}]);await press(v,'button::Save question');}},
{name:'w-visitor',alone:true,async run(open,stage){
 const v=await open({url:URL_+'/coaching/pro',size:'phone'});await v.shot('w-visit-tier',[{q:'a.tier-text-link',n:1}],{at:'a.tier-text-link',where:.6});await v.tap('a.tier-text-link',900);
 const f='#exampleModal ';await v.fill(f+'[name=name]','Lina Aziz');await v.fill(f+'[name=email]','lina.aziz@example.com');await v.fill(f+'[name=phone]','+971 50 000 0009');
 await v.eval("for(const n of ['goal','meeting_type']){const s=document.querySelector('#exampleModal [name='+n+']');if(!s.value)s.selectedIndex=1;s.dispatchEvent(new Event('change',{bubbles:true}));}");
 const day=n=>{const d=new Date(Date.now()+n*864e5);return d.toISOString().slice(0,10)+'T'+(n%2?'10:00':'17:00');};for(const i of [0,1,2])if(await v.has(f+`#meeting-time-${i}`))await v.fill(f+`#meeting-time-${i}`,day(i+3));
 await v.fill(f+'[name=message]','I would like to know how Pro works.');await v.shot('w-visit-form',[],{at:f+'[name=name]',where:.2});await v.shot('w-visit-form2',[{q:f+'button[type=submit]',n:2}],{at:f+'button[type=submit]',where:.8});
 await v.tap(f+'button[type=submit]',4000);say((await v.eval("(document.querySelector('#exampleModal').innerText+document.body.innerText.slice(0,200)).replace(/\\s+/g,' ').slice(0,400)")));}},
{name:'w-meet',alone:true,async run(open,stage){
 const v=await openAdmin(stage,'meeting-requests');await v.shot('w-meetings',[{q:'a::=Open',n:1}],{at:'a::=Open',where:.6});await v.eval("window.__old=1;__hb.find('a::=Open').click()");await loaded(v);await v.top();await v.shot('w-meeting');
 await v.fill('input[name=meeting_location]','https://meet.example.com/lina');await v.shot('w-meeting2',[{q:"input[name=slot]",n:2},{q:'#field-duration_minutes',n:3}],{at:'h2::Confirm a time',where:.04});await v.shot('w-meeting3',[{q:'input[name=meeting_location]',n:4},{q:'button::Confirm meeting',n:5}],{at:'button::Confirm meeting',where:.8});
 const t0=Date.now();await press(v,'button::Confirm meeting');const m=await mail('lina.aziz','',{since:t0-500});say(m.subject);await shootMail(stage,m,'w-mail-meeting');
 await v.shot('w-meeting-cancel',[{q:'button::Cancel meeting',n:1}],{at:'h2::=Cancel',where:.05});}},
{name:'w-enquiry',alone:true,async run(open,stage){
 const c=await open({url:URL_+'/contact',size:'phone'});const F='form[action*=contact] ';await c.fill(F+'[name=name]','Ben Ortiz');await c.fill(F+'[name=email]','ben.ortiz@example.com');await c.fill(F+'[name=phone]','+971 50 000 0010');await c.fill(F+'[name=message]','I travel a lot. Can I train in hotel gyms?');await c.eval("(()=>{const s=document.querySelector('form[action*=contact] [name=subject]');s.selectedIndex=2;s.dispatchEvent(new Event('change',{bubbles:true}));})()");
 await c.shot('w-contact',[{q:F+'button[type=submit]',n:1}],{at:F+'button[type=submit]',where:.85});await c.tap(F+'button[type=submit]',4000);
 const v=await openAdmin(stage,'enquiries');await v.shot('w-enquiries',[{q:'a::=Open',n:1}],{at:'a::=Open',where:.6});await v.eval("window.__old=1;__hb.find('a::=Open').click()");await loaded(v);await v.top();await v.shot('w-enquiry');
 await v.shot('w-enquiry2',[{q:'a::Reply by email',n:2},{q:'a::Message on WhatsApp',n:3}],{at:'h2::=Reply',where:.06});await v.fill('#field-status','Replied');await v.shot('w-enquiry3',[{q:'#field-status',n:4},{q:'button::Save status',n:5}],{at:'h2::=Status',where:.06});await press(v,'button::Save status');
 await v.fill('#field-admin_notes','Wants to start next month.');await v.shot('w-enquiry4',[{q:'button::Save notes',n:6},{q:'button::=Delete',n:7}],{at:'#field-admin_notes',where:.2});await press(v,'button::Save notes');}},
{name:'w-settings',alone:true,async run(open,stage){
 const v=await openAdmin(stage,'settings');await v.top();await v.shot('w-settings',[{q:'.admin-settings-nav',n:1}]);
 await v.shot('w-set-alerts',[{q:'#field-coach_notification_email',n:1},{q:'#field-current_password',n:2},{q:'button::=Save notifications',n:3}],{at:'#notifications-title',where:.03});
 await v.shot('w-set-contact',[{q:'#field-contact_phone',n:1}],{at:'#contact-title',where:.03});await v.shot('w-set-contact2',[{q:'button::=Save contact details',n:2}],{at:'button::=Save contact details',where:.75});await press(v,'button::=Save contact details');
 await v.shot('w-set-social',[{q:'button::=Save social links',n:1}],{at:'#social-title',where:.03});await v.shot('w-set-site',[{q:'#field-announcement_bar',n:1},{q:'button::=Save site',n:2}],{at:'#site-title',where:.03});await press(v,'button::=Save site');
 await v.shot('w-set-portal',[{q:'#field-portal_login_url',n:1}],{at:'#field-portal_name',where:.1});
 await v.shot('w-set-summary',[{q:['#field-portal_summary_time','#field-portal_summary_timezone'],n:1},{q:'button::=Save coaching portal emails',n:2}],{at:'#field-portal_summary_time',where:.3});await press(v,'button::=Save coaching portal emails');
 await v.shot('w-set-inbox',[{q:'#field-enquiry_response_time',n:1},{q:'#field-meeting_goal_options',n:2}],{at:'#inbox-title',where:.03});await v.shot('w-set-stats',[{q:'#field-stat_1_number',n:1}],{at:'#stats-title',where:.03});await v.shot('w-set-coach',[{q:'#field-coach_stat_1_number',n:1}],{at:'#coach_stats-title',where:.03});
 await visit(v,'settings/currencies');await v.shot('w-currencies',[{q:'#symbol-1',n:1},{q:'button::=Save',n:3},{q:'#enabled-1',n:2}]);await v.shot('w-currency-add',[{q:'#new-code',n:4},{q:'button::=Add',n:5}],{at:'h2::Add a currency',where:.05});}},
{name:'w-security',alone:true,async run(open,stage){
 const v=await openAdmin(stage,'security');await v.fill('#field-password','not-my-password').catch(()=>{});await v.shot('w-security',[{q:'#field-password',n:1},{q:'button::Generate new codes',n:2}]);
 await visit(v,'login-history');await v.shot('w-logins',[],{at:'table',where:.2});await visit(v,'activity-log');await v.shot('w-activity',[{q:'button::View changes',n:1}],{at:'button::View changes',where:.5});await v.tap('button::View changes',700);await v.shot('w-activity2');}},
{name:'w-daily',alone:true,async run(open,stage){
 const v=await openAdmin(stage,'settings'),now=new Date(Date.now()+4*36e5-3*6e4).toISOString().slice(11,16);await v.fill('#field-portal_summary_time',now);await press(v,'button::=Save coaching portal emails');
 const t0=Date.now();artisan(['portal:coach-summary']);const m=await mail(ADMIN_LOGIN.email,'waiting in your coaching portal',{since:t0-500});say(m.subject);await shootMail(stage,m,'w-mail-daily',[],{});await v.fill('#field-portal_summary_time','08:00');await press(v,'button::=Save coaching portal emails');}},
{name:'w-menu',async run(open,stage){const v=await openAdmin(stage,'');await v.shot('w-menu-btn',[{q:'.admin-menu-toggle',n:1}]);await v.tap('.admin-menu-toggle',700);await v.shot('w-menu',[],{height:760});}},
{name:'w-reset',alone:true,async run(open,stage){
 const v=await open({url:URL_+'/forgot-password',size:'phone'});await v.fill('input[name=email]',YUSUF.email);await v.shot('w-reset1',[{q:'input[name=email]',n:2},{q:'button::Email me a link',n:3}],{at:'input[name=email]',where:.4});const t0=Date.now();await v.tap('button::Email me a link',2500);say(await v.eval("document.body.innerText.match(/If that address[^\\n]*/)?.[0]"));
 const m=await mail(YUSUF.email,'Reset',{since:t0-500});await shootMail(stage,m,'w-mail-reset',[{q:'a::password',n:4}],{at:'a::password',where:.7});
 const link=links(m).find(l=>/#reset=/.test(l)),p=await open({url:link,size:'phone'});await firstScreen(p).catch(()=>{});await p.see('input[name=password]');await p.fill('input[name=password]',PASS+'2');await p.fill('input[name=confirm]',PASS+'2');await p.shot('w-reset2',[{q:['input[name=password]','input[name=confirm]'],n:5},{q:'main button[type=submit]',n:6}],{at:'input[name=password]',where:.4});await p.tap('main button[type=submit]',4000);await p.shot('w-reset3');say((await p.outline()).slice(0,500));}}];
main(()=>runScenes(scenes));
