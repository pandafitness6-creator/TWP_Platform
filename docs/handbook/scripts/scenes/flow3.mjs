// Part 2 f to h: emails before the access ends, renewal, package change, refunds, the 14-day rule, a client leaves.
import {main} from '../../../../scripts/demo/guard.mjs';
import {runScenes,sleep} from '../stage.mjs';
import {buy} from '../buy.mjs';
import {mail,mails,links,shootMail} from '../mailbox.mjs';
import {get,put,username} from '../state.mjs';
import {refund,notices,atNoon} from '../pay.mjs';
import {sql} from '../lib.mjs';
import {client,part,YUSUF,PASS,portal,firstScreen} from './flow1.mjs';
const OMAR={name:'Omar Haddad',email:'omar.haddad@example.com',phone:'+971 50 000 0005'};
const say=(...a)=>console.log(...a);
const scenes=[
{name:'g-ending',alone:true,async run(open,stage){
 const t0=Date.now();say('given back',await atNoon(stage,'omar.h',()=>notices(stage)));
 const m=await mail(OMAR.email,'',{since:t0-1000});say(m.subject,links(m).map(l=>l.slice(0,90)));put({omarRenew:links(m).find(l=>/renew/i.test(l))||links(m)[0]});
 await shootMail(stage,m,'g-mail-ending',[{q:'a::Renew',n:1}],{at:'a::Renew',where:.75});}},
{name:'f-renew',alone:true,async run(open,stage){
 const t0=Date.now(),{v,ref}=await buy(stage,{url:get('omarRenew'),pick:'::Get Pro — AED 2,159'},OMAR,{shot:async(n,v)=>{
  if(n==='renew')await v.shot('f-duration',[{q:'::Get Pro — AED 2,159',n:2}],{at:'::Get Pro — AED 2,159',where:.45});
  if(n==='checkout'){await v.top();await v.shot('f-place',[{q:'button::Place order',n:3}],{at:'button::Place order',where:.7});}
  if(n==='done')await v.shot('f-thanks');}});await v.close();put({omarOrder:ref});await sleep(9000);
 for(const m of mails().filter(m=>Date.parse(m.at)>t0)){say(m.to,'|',m.subject);}
 const m=mails().filter(m=>m.to.includes(OMAR.email)&&Date.parse(m.at)>t0&&!/receipt/i.test(m.subject)).at(-1);if(m)await shootMail(stage,m,'f-mail-renewed');
 const c=await open({user:'panda-coach',route:'coach'});await client(c,'Omar').catch(async()=>{});await part(c,'Package and access');await c.shot('f-history',[],{at:'h3::History of access',where:.08});say((await c.outline()).split('Package and access').at(-1).slice(0,1800));}},
{name:'f-up',alone:true,async run(open,stage){
 const t0=Date.now(),{v,ref}=await buy(stage,'elite-3-months',YUSUF);await v.close();put({yusufElite:ref});await sleep(9000);
 for(const m of mails().filter(m=>Date.parse(m.at)>t0))say(m.to,'|',m.subject);
 await shootMail(stage,mails().filter(m=>m.to.includes(YUSUF.email)&&Date.parse(m.at)>t0&&!/receipt/i.test(m.subject)).at(-1),'f-mail-changed');
 const c=await open({user:'panda-coach',route:'coach'});await client(c,'Yusuf');await c.shot('f-needs',[{q:'.client-reasons [data-action=plan-choose]',n:1}]);await part(c,'Package and access');await c.shot('f-changed',[],{at:'h3::History of access',where:.08});say((await c.outline()).split('Package and access').at(-1).slice(0,1500));}},
{name:'f-down',alone:true,async run(open,stage){
 const t0=Date.now(),{v,ref}=await buy(stage,'starter-1-month',YUSUF);await v.close();put({yusufLater:ref});await sleep(9000);
 for(const m of mails().filter(m=>Date.parse(m.at)>t0))say(m.to,'|',m.subject);
 await shootMail(stage,mails().filter(m=>m.to.includes(YUSUF.email)&&Date.parse(m.at)>t0&&!/receipt/i.test(m.subject)).at(-1),'f-mail-later');
 const c=await open({user:'panda-coach',route:'coach'});say((await c.outline()).slice(0,900));await client(c,'Yusuf');await part(c,'Package and access');await c.shot('f-next',[{q:'::Switch now',n:1}],{at:'[data-access-next]',where:.3});
 await c.tap('::Switch now',900);await c.top();await c.shot('f-switch');say(await c.outline());}},
{name:'f-hand',alone:true,async run(open,stage){
 const t0=Date.now(),{v,ref}=await buy(stage,'pro-1-month',{name:'Daniel Reed',email:'daniel.reed@example.com',phone:'+971 50 000 0004'});await v.close();put({danielOrder:ref});await sleep(9000);
 for(const m of mails().filter(m=>Date.parse(m.at)>t0))say(m.to,'|',m.subject);
 const c=await open({user:'panda-coach',route:'coach'});say((await c.outline()).slice(0,1200));await c.top();await c.shot('f-overview');}},
{name:'f-wait',alone:true,async run(open,stage){
 const t0=Date.now(),{v,ref}=await buy(stage,'elite-1-month',{name:'Mia Thompson',email:'mia.thompson@example.com',phone:'+971 50 000 0006',country:'Australia'});await v.close();put({miaOrder:ref});await sleep(9000);
 for(const m of mails().filter(m=>Date.parse(m.at)>t0))say(m.to,'|',m.subject);
 const c=await open({user:'panda-coach',route:'coach'});await c.see('[data-access-waiting]');say((await c.outline()).slice(0,1200));await c.top();await c.shot('f-waiting',[{q:'::Decide · Mia',n:1}],{at:'[data-access-waiting]',where:.15});
 await c.tap('::Decide · Mia',1500);await c.top();await c.shot('f-decide');
 await c.eval("document.querySelector('input[name=how][value=after]').click()");await c.settle(600);await c.shot('f-decide-how',[{q:'label::Start after the days that are left',n:2},{q:'dialog button[type=submit]',n:3}],{at:'dialog button[type=submit]',where:.86}).catch(()=>{});say(await c.eval("[...document.querySelectorAll('.access-choice')].map(x=>x.innerText).join('|')"));
 await c.tap('dialog button[type=submit]',2500);await client(c,'Mia');await part(c,'Package and access');await c.shot('f-decided',[],{at:'h3::History of access',where:.08});}},
{name:'f-refund',alone:true,async run(open,stage){
 let t0=Date.now();say(await refund(get('omarOrder')));await sleep(14000);for(const m of mails().filter(m=>Date.parse(m.at)>t0))say(m.to,'|',m.subject);
 await shootMail(stage,mails().filter(m=>m.to.includes(OMAR.email)&&Date.parse(m.at)>t0).at(-1),'f-mail-refunded');
 t0=Date.now();say(await refund(get('danielOrder'),200));await sleep(14000);for(const m of mails().filter(m=>Date.parse(m.at)>t0))say(m.to,'|',m.subject);
 const c=await open({user:'panda-coach',route:'coach'});await client(c,'Omar');await part(c,'Package and access');await c.shot('f-refunded',[],{at:'h3::History of access',where:.08});
 await c.go('coach');await c.see('::Decide · Daniel');await c.shot('f-refund-waiting',[{q:'::Decide · Daniel',n:1}],{at:'[data-access-waiting]',where:.15});await c.tap('::Decide · Daniel',1500);await c.top();await c.shot('f-refund-decide',[{q:'input[name=days]',n:2}]);await c.shot('f-refund-take',[{q:'dialog button[type=submit]',n:3}],{at:'dialog button[type=submit]',where:.7});t0=Date.now();
 await c.tap('dialog button[type=submit]',3000);await sleep(6000);for(const m of mails().filter(m=>Date.parse(m.at)>t0))say('after the decision',m.to,'|',m.subject);}},
{name:'g-start',alone:true,async run(open,stage){
 const N={name:'Noor Saleh',email:'noor.saleh@example.com',phone:'+971 50 000 0007'},{v,ref}=await buy(stage,'pro-1-month',N);await v.close();await mail(N.email,'Set up');const user=await username(stage.api,N.email);put({noor:user,noorOrder:ref});
 const c=await open({user:'panda-coach',route:'coach'});await client(c,'Noor');await part(c,'Package and access');await c.shot('g-starts',[],{at:'[data-access-starts]',where:.3});say((await c.outline()).split('Package and access').at(-1).slice(0,900));
 const age=(due,days)=>sql(stage.t,`with s as (update public.panda_signups set access_start_due_at=now()+interval '${due}',paid_at=paid_at-interval '${days} days',created_at=created_at-interval '${days} days' where order_ref='${ref}' returning user_id),t as (update public.panda_setup_tokens set created_at=created_at-interval '${days} days' where user_id in (select user_id from s) returning 1),n as (update panda_private.access_notices set created_at=created_at-interval '${days} days',claimed_at=claimed_at-interval '${days} days',for_date=for_date-${days} where client_id in (select user_id from s) returning 1) select (select count(*) from t) t,(select count(*) from n) n`)[0];
 say(age('10 days 23 hours',3));let t0=Date.now();await atNoon(stage,user,()=>notices(stage));let m=await mail(N.email,'',{since:t0-500});say(m.subject);await shootMail(stage,m,'g-mail-setup',[],{at:'a::Set',where:.72});
 say(age('-5 minutes',11));}},
{name:'g-begun',alone:true,async run(open,stage){
 // The first look starts the access, the next one (ten minutes later on the real site) sends the email.
 const t0=Date.now(),user=get('noor');sql(stage.t,`update public.panda_setup_tokens set created_at=created_at-interval '1 day' where user_id=(select user_id from public.panda_accounts where username='${user}') returning 1`);await atNoon(stage,user,async()=>{for(let i=0;i<4;i++){notices(stage);await sleep(3000);if(mails().some(m=>m.to.includes('noor.saleh@example.com')&&/started/.test(m.subject)))break;}});const m=await mail('noor.saleh@example.com','',{since:t0-500});say(m.subject);await shootMail(stage,m,'g-mail-started');}},
{name:'h-ended',alone:true,async run(open,stage){
 const c=await open({user:'panda-coach',route:'clients'});await client(c,'Yusuf');await part(c,'Package and access');
 const edit=async status=>{await c.tap('[data-action=client-edit][data-part=access]',800);await c.choose('status',status);};
 await c.shot('h-edit',[{q:'summary::Package and access',n:1},{q:'[data-action=client-edit][data-part=access]',n:2}]);await edit('paused');
 await c.shot('h-pause',[{q:'dialog button[data-select-key^="status|"]',n:3}],{at:'dialog button[data-select-key^="status|"]',where:.4});await c.shot('h-pause-save',[{q:'::Save profile',n:4}],{at:'::Save profile',where:.8});await c.tap('::Save profile',2500);
 await c.go('clients');await c.tap('::Paused (',700);await c.top();await c.shot('h-paused-list',[{q:'::Paused (',n:5}]);
 const v=await open({url:portal(stage)+'/',size:'phone'});await firstScreen(v);await v.see('input[name=username]');await v.fill('input[name=username]',get('yusuf'));await v.fill('input[name=password]',PASS);await v.tap('main button[type=submit]',3500);await v.see('[data-access-blocked]');await v.shot('h-paused',[],{at:'[data-access-blocked]',where:.3});
 await client(c,'Yusuf');await part(c,'Package and access');await edit('active');await c.tap('::Save profile',4000);say('active again:',await c.eval("document.querySelector('#toast')?.innerText"),await c.eval("PandaServices.get().clients.find(x=>x.name.startsWith('Yusuf')).status"));}},
{name:'h-delete',alone:true,async run(open,stage){
 const c=await open({user:'panda-coach',route:'clients'});await client(c,'Daniel');await part(c,'More');await c.shot('h-login',[{q:'summary::More',n:1},{q:'::Login and recovery email',n:2}]);await c.tap('::Login and recovery email',1500);
 await c.shot('h-plans',[],{at:'[data-delete-client]',where:.1,blur:['input[name=password]']});await c.fill('input[name=confirm_name]','Daniel Reed');await c.shot('h-delete',[{q:'input[name=confirm_name]',n:3},{q:'button::Delete client and all data',n:4}],{at:'button::Delete client and all data',where:.75,blur:['input[name=password]']});
 await c.tap('button::=Delete client and all data',5000);await c.shot('h-gone',[],{toast:true});say(c.dialogs);}},
];
export default scenes;
if(process.argv[1].endsWith('flow3.mjs'))main(()=>runScenes(scenes));
