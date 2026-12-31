// Buys on the local website as a visitor does: package page, checkout, Stripe's test page with the test card.
import {URL_} from './site.mjs';
import {loaded} from './websign.mjs';
import {sleep} from './stage.mjs';
const none=async()=>{};
// Stripe's own payment page, in test mode, with Stripe's test card. Its form is inside a frame.
async function stripeCard(v,who){
 const field=(id,text)=>v.waitFrames(`(()=>{const e=document.getElementById('${id}');if(!e)return false;e.focus();return true;})()`).then(()=>v.page.send('Input.insertText',{text})).then(()=>sleep(200));
 await v.waitFrames("!!document.getElementById('payment-numberInput')");await sleep(1500);
 // A visitor in another country is offered a second currency; the price of the website is the one to show.
 await v.frames("(()=>{const b=[...document.querySelectorAll('button,[role=radio],label')].find(e=>/AED/.test(e.innerText));if(!b)return false;b.click();return true;})()");await sleep(1200);
 await v.frames("(()=>{const c=document.getElementById('payment-linkOptInInput');if(!c)return false;if(c.checked)c.click();return true;})()");await sleep(400);
 await field('payment-numberInput','4242424242424242');await field('payment-expiryInput','1234');await field('payment-cvcInput','123');await field('payment-nameInput',who.name);
 await v.frames("(()=>{const s=document.querySelector('select[name=country],#payment-countryInput');if(!s||s.value==='AE')return !!s;Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(s,'AE');s.dispatchEvent(new Event('change',{bubbles:true}));return true;})()");await sleep(500);
 if(process.env.HB_DEBUG)console.log(await v.waitFrames("[...document.querySelectorAll('input,select,button')].map(e=>e.tagName+' '+e.id+' '+(e.value||e.innerText).slice(0,40)).join(' | ')"));
}
// what: a package address such as "pro-3-months", or {url} of a Renew button. Returns the order's number and page.
export async function buy(stage,what,who,{shot=none,size='phone',v=null}={}){
 v??=await stage.open({url:what.url||`${URL_}/coaching/${what}`,size});
 if(!what.url){
  if(await v.eval("document.querySelector('select[name=currency]')?.value")!=='AED'){await v.eval("window.__old=1;const s=document.querySelector('select[name=currency]');s.value='AED';s.dispatchEvent(new Event('change',{bubbles:true}));setTimeout(()=>{if(window.__old)s.form?.requestSubmit()},400)");await loaded(v);}
  await shot('package',v);
  await v.eval('window.__old=1');await v.tap('main button::Buy now, button::Buy now'.split(', ')[1],0);await loaded(v);
 }
 else if(what.product){await v.eval("window.__old=1;const s=document.querySelector('select[name=currency]');s.value='AED';s.dispatchEvent(new Event('change',{bubbles:true}));setTimeout(()=>{if(window.__old)s.form?.requestSubmit()},400)");await loaded(v);await shot('product',v);await v.tap('button::Add to cart',2500);await v.eval('window.__old=1');await v.page.send('Page.navigate',{url:URL_+'/checkout'});await loaded(v);}
 else if(what.pick){await shot('renew',v);await v.eval('window.__old=1');await v.tap(what.pick,0);await loaded(v);if(await v.eval("location.pathname!=='/checkout'")){await v.eval('window.__old=1');await v.tap('button::Buy now',0);await loaded(v);}}
 await v.wait("location.pathname==='/checkout'",15000);
 await v.fill('input[name=name]',who.name);await v.fill('input[name=email]',who.email);await v.fill('input[name=phone]',who.phone||'+971 50 000 0002');
 await v.fill('#country-name',who.country||'United Arab Emirates');
 await v.eval("(()=>{const c=document.querySelector('#accept-terms');if(!c.checked)c.click();})()");
 await shot('checkout',v);
 await v.eval('window.__old=1');await v.eval("[...document.querySelectorAll('button[type=submit]')].find(b=>/place order/i.test(b.innerText)).click()");
 await v.wait("location.host==='checkout.stripe.com'",30000);await stripeCard(v,who);
 await shot('stripe',v);
 if(!(await v.frames("(()=>{const b=[...document.querySelectorAll('button')].filter(b=>/^(pay|complete order)/i.test(b.innerText.trim())&&!/link|apple|google/i.test(b.innerText)).at(-1);if(!b)return false;b.scrollIntoView({block:'center'});b.click();return true;})()")))throw Error('No Pay button on the Stripe page.');
 await v.wait("location.host==='127.0.0.1:8123'",60000);await loaded(v);
 for(let i=0;i<30&&!/thank|paid|received|confirmed/i.test(await v.eval('document.querySelector("main,body").innerText'));i++){await sleep(1500);if(i%4===3){await v.eval('window.__old=1;location.reload()');await loaded(v);}}
 await shot('done',v);
 const ref=await v.eval("(location.pathname.match(/TWP-\\d{4}-[0-9A-Z]{6}/)||[])[0]");
 return {v,ref,url:await v.eval('location.href')};
}
