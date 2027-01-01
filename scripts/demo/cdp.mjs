// A small Chrome DevTools Protocol client for the promo capture: starts headless Chrome, opens isolated
// pages (one browser context each, so no storage is shared between scenes) and speaks CDP over Node's
// built-in WebSocket. No browser frame, cursor or notification is ever drawn in a headless screenshot.
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CANDIDATES=[process.env.CHROME_PATH,
 'C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
 path.join(process.env.LOCALAPPDATA||'','Google/Chrome/Application/chrome.exe'),
 '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/usr/bin/google-chrome','/usr/bin/chromium'].filter(Boolean);
export const findChrome=()=>CANDIDATES.find(p=>{try{return fs.statSync(p).isFile();}catch{return false;}});

const sleep=ms=>new Promise(r=>setTimeout(r,ms));

export async function launchChrome(){
 const exe=findChrome();if(!exe)throw Error('Google Chrome was not found. Set CHROME_PATH to chrome.exe.');
 const profile=fs.mkdtempSync(path.join(os.tmpdir(),'twp-capture-'));
 const proc=spawn(exe,['--headless=new','--remote-debugging-port=0',`--user-data-dir=${profile}`,'--no-first-run','--no-default-browser-check',
  '--hide-scrollbars','--mute-audio','--disable-extensions','--disable-sync','--disable-default-apps','--disable-component-update',
  '--disable-background-networking','--disable-notifications','--deny-permission-prompts','--disable-features=Translate,MediaRouter,OptimizationHints,AutofillServerCommunication',
  '--force-color-profile=srgb','--autoplay-policy=no-user-gesture-required','--disable-renderer-backgrounding','--disable-background-timer-throttling','--disable-backgrounding-occluded-windows',
  'about:blank'],{stdio:'ignore'});
 const portFile=path.join(profile,'DevToolsActivePort');
 // A connection that is refused is tried again with what the file says by then: it may have been read while Chrome was still writing it.
 let conn=null,failure=Error('Chrome did not open its DevTools port.');for(let i=0,tries=0;i<200&&!conn&&tries<10;i++){let t=[];try{t=fs.readFileSync(portFile,'utf8').trim().split('\n');}catch{}if(t.length>=2)try{tries++;conn=await Connection.open(`ws://127.0.0.1:${t[0]}${t[1]}`);}catch(err){failure=err;}if(!conn)await sleep(100);}
 if(!conn){proc.kill();throw failure;}
 conn.close=async()=>{try{await conn.send('Browser.close');}catch{}proc.kill();await sleep(500);try{fs.rmSync(profile,{recursive:true,force:true});}catch{}};
 return conn;
}

class Connection{
 static open(url){return new Promise((resolve,reject)=>{const ws=new WebSocket(url);ws.onopen=()=>resolve(new Connection(ws));ws.onerror=e=>reject(Error('CDP connection failed: '+(e.message||'error')));});}
 constructor(ws){
  this.ws=ws;this.id=0;this.pending=new Map();this.listeners=new Set();
  ws.onmessage=ev=>{const m=JSON.parse(typeof ev.data==='string'?ev.data:Buffer.from(ev.data).toString());
   if(m.id){const p=this.pending.get(m.id);if(!p)return;this.pending.delete(m.id);m.error?p.reject(Object.assign(Error(`${p.method}: ${m.error.message}`),{cdp:m.error})):p.resolve(m.result);}
   else for(const l of this.listeners)l(m);};
  ws.onclose=()=>{for(const p of this.pending.values())p.reject(Error('Chrome closed the connection.'));this.pending.clear();};
 }
 send(method,params={},sessionId){const id=++this.id;const msg={id,method,params};if(sessionId)msg.sessionId=sessionId;
  return new Promise((resolve,reject)=>{this.pending.set(id,{resolve,reject,method});this.ws.send(JSON.stringify(msg));});}
 on(fn){this.listeners.add(fn);return ()=>this.listeners.delete(fn);}
}

// One page in its own browser context. device: {width,height,scale,mobile}.
export async function openPage(conn,{width,height,scale,mobile,timezone,locale='en-GB'}){
 const {browserContextId}=await conn.send('Target.createBrowserContext',{disposeOnDetach:true});
 const {targetId}=await conn.send('Target.createTarget',{url:'about:blank',browserContextId,width,height});
 const {sessionId}=await conn.send('Target.attachToTarget',{targetId,flatten:true});
 const send=(m,p)=>conn.send(m,p,sessionId);
 const handlers=new Map();
 const off=conn.on(m=>{if(m.sessionId!==sessionId)return;const h=handlers.get(m.method);if(h)for(const f of h)f(m.params);});
 const page={sessionId,send,
  on(event,fn){if(!handlers.has(event))handlers.set(event,new Set());handlers.get(event).add(fn);return ()=>handlers.get(event).delete(fn);},
  async eval(expression,{await:awaitPromise=true}={}){const r=await send('Runtime.evaluate',{expression,awaitPromise,returnByValue:true,userGesture:true});
   if(r.exceptionDetails)throw Error('Page script failed: '+(r.exceptionDetails.exception?.description||r.exceptionDetails.text));return r.result.value;},
  async close(){off();try{await conn.send('Target.closeTarget',{targetId});}catch{}try{await conn.send('Target.disposeBrowserContext',{browserContextId});}catch{}}
 };
 await send('Page.enable');await send('Runtime.enable');
 await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:scale,mobile:!!mobile,screenWidth:width,screenHeight:height});
 if(mobile){await send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});await send('Emulation.setEmitTouchEventsForMouse',{enabled:true,configuration:'mobile'});}
 if(timezone)await send('Emulation.setTimezoneOverride',{timezoneId:timezone});
 await send('Emulation.setLocaleOverride',{locale}).catch(()=>{});
 await send('Emulation.setScrollbarsHidden',{hidden:true}).catch(()=>{});
 await send('Emulation.setFocusEmulationEnabled',{enabled:true}).catch(()=>{});
 return page;
}
