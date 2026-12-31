// Starts headless Chrome for the handbook. Like scripts/demo/cdp.mjs, but notifications stay available (Settings shows
// its Notifications part only where the browser can do them) and dates are in British English. openPage comes from there.
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {findChrome} from '../../../scripts/demo/cdp.mjs';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
export async function launchChrome(){
 const exe=findChrome();if(!exe)throw Error('Google Chrome was not found. Set CHROME_PATH to chrome.exe.');
 const profile=fs.mkdtempSync(path.join(os.tmpdir(),'twp-handbook-chrome-'));
 const proc=spawn(exe,['--headless=new','--remote-debugging-port=0',`--user-data-dir=${profile}`,'--no-first-run','--no-default-browser-check',
  '--hide-scrollbars','--mute-audio','--disable-extensions','--disable-sync','--disable-default-apps','--disable-component-update',
  '--disable-background-networking','--lang=en-GB','--disable-site-isolation-trials','--disable-features=IsolateOrigins,site-per-process,Translate,MediaRouter,OptimizationHints,AutofillServerCommunication',
  '--force-color-profile=srgb','--autoplay-policy=no-user-gesture-required','--disable-renderer-backgrounding','--disable-background-timer-throttling','--disable-backgrounding-occluded-windows',
  'about:blank'],{stdio:'ignore'});
 const portFile=path.join(profile,'DevToolsActivePort');
 let lines=null;for(let i=0;i<200&&!lines;i++){try{const t=fs.readFileSync(portFile,'utf8').trim().split('\n');if(t.length>=2)lines=t;}catch{}if(!lines)await sleep(100);}
 if(!lines){proc.kill();throw Error('Chrome did not open its DevTools port.');}
 const conn=await Connection.open(`ws://127.0.0.1:${lines[0]}${lines[1]}`);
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

