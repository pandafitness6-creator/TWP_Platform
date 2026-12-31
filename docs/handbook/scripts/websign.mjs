// Signs in to the local website's admin, with the two-step code when it is asked for.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {URL_,ADMIN,ADMIN_LOGIN,DIR} from './site.mjs';
export const adminUrl=p=>`${URL_}/${ADMIN}${p?'/'+p:''}`;
const keep=path.join(DIR,'2fa');
export function code(secret,at=Date.now()){let bits='';for(const c of secret.replace(/[\s=]/g,'').toUpperCase())bits+='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5,'0');const key=Buffer.from(bits.match(/.{8}/g).map(b=>parseInt(b,2))),t=Buffer.alloc(8);t.writeBigUInt64BE(BigInt(Math.floor(at/30000)));const h=crypto.createHmac('sha1',key).update(t).digest(),o=h[19]&15;return String((h.readUInt32BE(o)&0x7fffffff)%1e6).padStart(6,'0');}
export const saveSecret=s=>fs.writeFileSync(keep,s);
export const secret=()=>fs.existsSync(keep)?fs.readFileSync(keep,'utf8'):null;
// One sign-in per run; its cookies are given to every other admin page.
let jar=null;
export async function signIn(stage){
 return jar??=(async()=>{
  const v=await stage.open({url:adminUrl('login'),size:'web'});
  await v.fill('#email',ADMIN_LOGIN.email);await v.fill('#password',ADMIN_LOGIN.password);await submit(v);
  if(await v.eval("location.pathname.includes('two-factor-setup')")){const s=await v.eval("document.querySelector('.auth-secret,p code,p.font-monospace')?.innerText||[...document.querySelectorAll('p')].map(p=>p.innerText.trim()).find(t=>/^[A-Z2-7 ]{16,}$/.test(t))");saveSecret(s);
   await v.eval("for(const e of document.querySelectorAll('main *,form *'))if(!e.children.length&&/^[A-Z2-7\\s]{16,}$/.test(e.textContent.trim()))e.style.filter='blur(6px)'");
   await v.shot('w-2fa-set',[{q:'#code',n:1},{q:'main button[type=submit],form button[type=submit]',n:2}],{at:'#code',where:.6,blur:['main svg','main img','form svg','.admin-secret','p code','p.font-monospace','code']});fs.writeFileSync(path.join(DIR,'2fa-step'),String(Math.floor(Date.now()/30000)));await v.fill('#code',code(s));await submit(v);await v.shot('w-2fa-codes',[{q:'a::continue',n:3}],{at:'a::continue',where:.8,blur:['li','code','pre']});await submit(v,'a::continue');}
  else if(await v.eval("location.pathname.includes('two-factor-challenge')")){const used=path.join(DIR,'2fa-step');const step=()=>Math.floor(Date.now()/30000);while(fs.existsSync(used)&&Number(fs.readFileSync(used,'utf8'))>=step())await new Promise(r=>setTimeout(r,1000));fs.writeFileSync(used,String(step()));await v.fill('#code',code(secret()));await submit(v);}
  if(!(await v.eval("location.pathname.startsWith('/admin')&&!/login|two-factor/.test(location.pathname)")))throw Error('The admin sign-in did not work: '+await v.eval('location.pathname+" "+document.body.innerText.slice(0,200)'));
  const {cookies}=await v.page.send('Network.getCookies',{urls:[URL_]});await v.close();return cookies;
 })();
}
// Sends the form on the page (or presses a button) and waits for the next page.
export async function submit(v,q=null){await v.eval('window.__old=1');if(q)await v.tap(q,0);else await v.eval("document.querySelector('main form button[type=submit],form button[type=submit]').click()");await loaded(v);}
export async function loaded(v){for(let i=0;i<150;i++){await new Promise(r=>setTimeout(r,100));if(await v.eval("!window.__old&&document.readyState==='complete'").catch(()=>false))break;}await v.settle(350);}
export async function openAdmin(stage,where,{size='web',height}={}){const cookies=await signIn(stage);return stage.open({url:adminUrl(where),size,height,cookies});}
export async function visit(v,where){await v.eval('window.__old=1');await v.page.send('Page.navigate',{url:adminUrl(where)});await loaded(v);}
