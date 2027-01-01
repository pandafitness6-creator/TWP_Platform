// Part 2 c to e: the coach's side of the first week, a normal day, and the weekly check-in.
import path from 'node:path';
import {main} from '../../../../scripts/demo/guard.mjs';
import {runScenes} from '../stage.mjs';
import {get} from '../state.mjs';
import {BOOK} from '../lib.mjs';
import {client,part} from './flow1.mjs';
const art=f=>path.join(BOOK,'.work/art',f);
const scenes=[
{name:'c-coach',alone:true,async run(open){
 const c=await open({user:'panda-coach',route:'coach'});await c.shot('c-overview',[{q:'a::Open · Yusuf',n:4}],{at:'a::Open · Yusuf',where:.45});
 await client(c,'Yusuf');await part(c,'Health and intake');await c.shot('c-health',[{q:'summary::Health and intake',n:5}]);
 await c.at('h3::=Health screening',.1);await c.shot('c-answers');
 // The first plan: what is in the package, the plans to choose from, the health answers to read, and the client is active.
 const kind=(k,a)=>`[data-plan-kind=${k}] [data-action=${a}]`;
 await part(c,'Plans');await c.shot('c-plans',[{q:kind('training','plan-choose'),n:6}],{at:'[data-plan-kind=training]',where:.25});await c.tap(kind('training','plan-choose'),900);
 const give='dialog [data-action=plan-give][data-id=plan_strength]';await c.shot('c-choose',[{q:give,n:7}],{at:'dialog [data-plan-option=plan_strength]',where:.5});await c.tap(give,1500);
 await c.shot('c-read',[{q:'dialog input[name=read]',n:8,pad:8},{q:'dialog button[type=submit]',n:9}],{});await c.tap('dialog input[name=read]',300);await c.tap('dialog button[type=submit]',2500);await c.top();await c.shot('c-active',[],{toast:true});
 await part(c,'Plans');await c.shot('c-cardio',[{q:kind('cardio','plan-choose'),n:10}],{at:'[data-plan-kind=cardio]',where:.35});await c.tap(kind('cardio','plan-choose'),900);await c.tap('dialog [data-action=plan-give]',2500);
 await part(c,'Plans');await c.shot('c-targets',[{q:'::Edit targets',n:11}],{at:'::Edit targets',where:.6});await c.tap('::Edit targets',700);
 await c.fill('input[name=steps_target]','8000');await c.fill('input[name=sleep_target]','7.5');
 await c.shot('c-targets2',[{q:['input[name=training_days]','input[name=steps_target]','input[name=sleep_target]'],n:12}],{at:'input[name=training_days]',where:.3});
 await c.shot('c-save',[{q:'::Save profile',n:13}],{at:'::Save profile',where:.8});await c.tap('::Save profile',2500);
 await c.go('clients');await client(c,'Yusuf');await c.shot('c-message',[{q:'a::=Message',n:14}],{});await c.tap('a::=Message',1800);
 await c.see('textarea[data-chat-text]').catch(()=>{});await c.fill('textarea[data-chat-text]','Welcome, Yusuf! Your plan is ready. Start with the first session, and write to me here when something is unclear.');
 await c.shot('c-send',[{q:'textarea[data-chat-text]',n:15},{q:'[data-chat-send]',n:16}],{at:'textarea[data-chat-text]',where:.6});await c.tap('[data-chat-send]',2500);}},
{name:'c-client',alone:true,async run(open){
 const v=await open({user:get('yusuf'),route:'dashboard'});if(await v.has('[data-moved-ok]'))await v.tap('[data-moved-ok]',800);await v.top();await v.shot('c-today');await v.go('training');await v.shot('c-train');await v.go('messages');await v.settle(900);await v.shot('c-chat');}},
{name:'d-client',alone:true,async run(open){
 const v=await open({user:'layla.m',route:'dashboard'});if(await v.has('[data-moved-ok]'))await v.tap('[data-moved-ok]',800);
 await v.top();await v.shot('d-today',[{q:'a::Start workout',n:1}],{});
 await v.shot('d-list',[{q:'[data-today=workout]',n:2},{q:'[data-today=meals-all]',n:3},{q:'[data-today=all]',n:4}],{at:'[data-today=workout]',where:.25});
 await v.tap('[data-today=workout]',1200);await v.tap('[data-today=meals-all]',1200);await v.tap('[data-today=all]',1200);
 await v.shot('d-steps',[{q:'[data-today=type][data-key=steps]',n:5},{q:'[data-today=add][data-key=water]',n:6}],{at:'[data-today=type][data-key=steps]',where:.35});
 await v.tap('[data-today=type][data-key=steps]',700);console.log((await v.outline()).slice(0,2500));},},
{name:'d-coach',alone:true,async run(open){
 const c=await open({user:'panda-coach',route:'coach'});await c.shot('d-overview',[{q:'a::Open · Nikau',n:1}],{at:'h1',where:.1});
 await c.tap('[data-action=attention]',800);await c.shot('d-bell');console.log((await c.outline()).slice(0,1500));await c.go('coach');await c.shot('d-reviews',[{q:'::Review · Chloe',n:3}],{at:'::Review · Chloe',where:.5});
 await c.go('messages');await c.settle(1500);await c.shot('d-messages',[{q:'[data-chat-thread]::Layla',n:4}],{at:'[data-chat-thread]::Layla',where:.3});await c.tap('[data-chat-thread]::Layla',1500);
 await c.fill('textarea[data-chat-text]','Yes, four days it is. I update your plan today.');await c.shot('d-answer',[{q:'[data-chat-send]',n:5}],{at:'textarea[data-chat-text]',where:.65});await c.tap('[data-chat-send]',2000);}},
{name:'e-client',alone:true,async run(open){
 const v=await open({user:'nikau.p',route:'dashboard'});if(await v.has('[data-moved-ok]'))await v.tap('[data-moved-ok]',800);await v.top();await v.shot('e-today');console.log((await v.outline()).slice(0,900));
 await v.go('messages');await v.shot('e-coach-tab',[{q:'a::Weekly check-in',n:1}]);await v.go('checkins');
 await v.shot('e-week');await v.eval("document.querySelector('input[name=feeling][value=\"3\"]').click()");await v.fill('input[name=weight]','81.9');
 await v.shot('e-feeling',[{q:['input[name=feeling][value="5"]','input[name=feeling][value="2"]','input[name=feeling][value="1"]'],n:2,pad:14},{q:'input[name=weight]',n:3}],{at:'input[name=feeling]',where:.2});
 for(const [p,f] of [['Front','front.jpg'],['Side','side.jpg'],['Back','back.jpg']])await v.file(`input[data-checkin-photo=${p}]`,art(f)).catch(e=>console.log(e.message));
 await v.settle(2500);await v.shot('e-photos',[{q:'h3::Photos',n:4}],{at:'h3::Photos',where:.1});
 await v.fill('textarea[name=note]','Travelling for work since Monday, so no logging and only one session. Back home tomorrow.');
 await v.shot('e-send',[{q:'textarea[name=note]',n:5},{q:'button::Send check-in',n:6}],{at:'button::Send check-in',where:.7});
 await v.tap('button::Send check-in',3000);await v.top();await v.shot('e-sent',[],{toast:true});}},
{name:'e-coach',alone:true,async run(open){
 const c=await open({user:'panda-coach',route:'coach'});await c.shot('e-overview',[{q:'a::Check-in reviews',n:7}],{at:'a::Check-in reviews',where:.6});await c.go('reviews');await c.shot('e-list',[{q:'::Review · Nikau',n:8}]);await c.tap('::Review · Nikau',1500);
 await c.top();await c.shot('e-review');await c.shot('e-review2',[],{at:'h2::Photos',where:.05});
 await c.fill('textarea[name=coach_feedback]','Travel weeks happen. This week: two short hotel sessions and log your steps. You are still 3 kg down.');
 await c.shot('e-reply',[{q:'textarea[name=coach_feedback]',n:9},{q:'button::Send reply',n:10}],{at:'button::Send reply',where:.75});
 await c.tap('button::Send reply',3000);console.log((await c.outline()).slice(0,300));
 const v=await open({user:'nikau.p',route:'checkins'});await v.shot('e-answer');}},
];
export default scenes;
if(process.argv[1].endsWith('flow2.mjs'))main(()=>runScenes(scenes));
