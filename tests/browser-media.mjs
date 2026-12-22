// Real-browser check of photo preparation (src/js/16-media.js), which jsdom cannot run (no canvas).
//   node tests/browser-media.mjs        (or: npm run test:browser)
// Opens headless Microsoft Edge or Google Chrome on a page that builds phone-style JPEGs carrying GPS
// coordinates, an XMP block and a rotation tag, runs them through PandaMedia.prepare(), and checks the
// output: JPEG, no EXIF/GPS/XMP left, 1600 px / 400 px long edges, under 1 MiB, the right way up.
// It also gives prepare() a real iPhone-style HEIC photo (tests/fixtures/photo.heic, with no type, and renamed
// .jpg): a browser that cannot open HEIC must refuse it with the HEIC message; one that can must return clean JPEG.
// Nothing leaves this machine: the page is a local file and makes no network request.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const candidates=[process.env.PANDA_BROWSER,'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','C:/Program Files/Microsoft/Edge/Application/msedge.exe','C:/Program Files/Google/Chrome/Application/chrome.exe','/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge','/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/microsoft-edge'].filter(Boolean);
const browser=candidates.find(p=>fs.existsSync(p));
if(!browser){console.log('SKIP no Edge or Chrome found (set PANDA_BROWSER to a Chromium-based browser).');process.exit(0);}

const media=fs.readFileSync(path.join(root,'src/js/16-media.js'),'utf8');
const heic=fs.readFileSync(path.join(root,'tests/fixtures/photo.heic')).toString('base64');
const page=`<!doctype html><meta charset="utf-8"><title>panda-media-check</title><pre id="out">running</pre><script>${media}</script><script>
// A TIFF/EXIF block: IFD0 with Orientation=6 (rotate 90° clockwise) and a GPS IFD (25°12'N, 55°16'E).
function exifBlock(){
 const b=[],u16=v=>b.push(v&255,v>>8&255),u32=v=>b.push(v&255,v>>8&255,v>>16&255,v>>>24&255);
 b.push(...'Exif'.split('').map(c=>c.charCodeAt(0)),0,0);const t=b.length;
 b.push(0x49,0x49);u16(42);u32(8);
 u16(2);u16(0x0112);u16(3);u32(1);u16(6);u16(0);u16(0x8825);u16(4);u32(1);u32(38);u32(0);
 u16(4);
 u16(1);u16(2);u32(2);b.push(78,0,0,0);
 u16(2);u16(5);u32(3);u32(92);
 u16(3);u16(2);u32(2);b.push(69,0,0,0);
 u16(4);u16(5);u32(3);u32(116);
 u32(0);
 for(const v of [25,1,12,1,0,1,55,1,16,1,0,1])u32(v);
 return new Uint8Array(b);
}
function segment(marker,payload){const len=payload.length+2;return new Uint8Array([0xFF,marker,len>>8,len&255,...payload]);}
function withMetadata(jpeg){
 const xmp=new TextEncoder().encode('http://ns.adobe.com/xap/1.0/\\0<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:exif="http://ns.adobe.com/exif/1.0/" exif:GPSLatitude="25,12N"/></rdf:RDF></x:xmpmeta>');
 const parts=[jpeg.subarray(0,2),segment(0xE1,exifBlock()),segment(0xE1,xmp),jpeg.subarray(2)];
 const out=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));let o=0;for(const p of parts){out.set(p,o);o+=p.length;}return out;
}
// A test photo: left half red, right half blue (noise makes it compress badly, like a real photo).
async function photo(w,h,noise){
 const c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d');
 x.fillStyle='#d00000';x.fillRect(0,0,w/2,h);x.fillStyle='#0000d0';x.fillRect(w/2,0,w/2,h);
 if(noise){const img=x.getImageData(0,0,w,h);for(let i=0;i<img.data.length;i+=4){const n=(Math.random()*120)|0;img.data[i]=Math.min(255,img.data[i]+n);img.data[i+1]=n;img.data[i+2]=Math.min(255,img.data[i+2]+n);}x.putImageData(img,0,0);}
 const blob=await new Promise(r=>c.toBlob(r,'image/jpeg',.95));return withMetadata(new Uint8Array(await blob.arrayBuffer()));
}
async function pixel(blob,fx,fy){const bm=await createImageBitmap(blob),c=document.createElement('canvas');c.width=bm.width;c.height=bm.height;const x=c.getContext('2d');x.drawImage(bm,0,0);const d=x.getImageData(Math.floor(bm.width*fx),Math.floor(bm.height*fy),1,1).data;return d[0]>d[2]?'red':'blue';}
// The header only (everything before the image data starts at FF DA): compressed pixels could match by chance.
const text=async blob=>{const b=new Uint8Array(await blob.arrayBuffer());let end=b.length;for(let i=2;i<b.length-1;i++)if(b[i]===0xFF&&b[i+1]===0xDA){end=i;break;}return new TextDecoder('latin1').decode(b.subarray(0,end));};
window.checkDone=(async()=>{const results=[];
 try{
  for(const [label,w,h,noise] of [['4000x3000 phone photo (rotated, GPS, XMP)',4000,3000,false],['4000x3000 detailed photo (noise)',4000,3000,true],['800x400 small photo',800,400,false]]){
   const bytes=await photo(w,h,noise),input=PandaMedia.metadata(bytes);
   const {full,thumb}=await PandaMedia.prepare(new File([bytes],'phone.jpg',{type:'image/jpeg'}));
   const r={label,input_metadata:input,input_bytes:bytes.length};
   for(const [k,part] of [['full',full],['thumb',thumb]]){const raw=await text(part.blob);
    r[k]={type:part.blob.type,width:part.width,height:part.height,bytes:part.blob.size,quality:part.quality,metadata:PandaMedia.metadata(new Uint8Array(await part.blob.arrayBuffer())),
     has_exif_text:raw.includes('Exif\\0'),has_gps_text:/GPS|xmpmeta|25,12N/.test(raw),top:await pixel(part.blob,.5,.1),bottom:await pixel(part.blob,.5,.9)};}
   results.push(r);
  }
  const heic=Uint8Array.from(atob('${heic}'),c=>c.charCodeAt(0));
  for(const [name,type] of [['IMG_0001.HEIC',''],['IMG_0001.jpg','image/jpeg']]){
   try{const {full,thumb}=await PandaMedia.prepare(new File([heic],name,{type}));
    results.push({heic:name,opened:true,parts:await Promise.all([full,thumb].map(async p=>({type:p.blob.type,width:p.width,height:p.height,metadata:PandaMedia.metadata(new Uint8Array(await p.blob.arrayBuffer()))})))});}
   catch(err){results.push({heic:name,opened:false,message:String(err&&err.message||err)});}
  }
 }catch(err){results.push({error:String(err&&err.message||err)});}
 document.getElementById('out').textContent='done';return results;
})();
</script>`;

const dir=fs.mkdtempSync(path.join(os.tmpdir(),'panda-media-browser-')),file=path.join(dir,'check.html'),profile=path.join(dir,'profile');
fs.writeFileSync(file,page);
const wait=ms=>new Promise(r=>setTimeout(r,ms));
// Runs the page in the browser and returns window.checkDone, through the DevTools protocol on a local port.
async function evaluate(){
 const child=spawn(browser,['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--remote-debugging-port=0','--user-data-dir='+profile,'file:///'+file.replace(/\\/g,'/')],{stdio:'ignore'});
 try{
  let port=null;for(let i=0;i<150&&!port;i++){await wait(200);try{port=fs.readFileSync(path.join(profile,'DevToolsActivePort'),'utf8').split('\n')[0].trim();}catch{}}
  if(!port)throw Error('the browser did not open its DevTools port');
  let target=null;for(let i=0;i<50&&!target;i++){try{target=(await (await fetch('http://127.0.0.1:'+port+'/json/list')).json()).find(t=>t.type==='page'&&t.url.startsWith('file:'));}catch{}if(!target)await wait(200);}
  if(!target)throw Error('the check page did not open');
  const ws=new WebSocket(target.webSocketDebuggerUrl);await new Promise((res,rej)=>{ws.onopen=res;ws.onerror=()=>rej(Error('DevTools connection failed'));});
  const reply=await new Promise((res,rej)=>{const timer=setTimeout(()=>rej(Error('the check did not finish within 3 minutes')),180000);ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id===1){clearTimeout(timer);res(m);}};
   ws.send(JSON.stringify({id:1,method:'Runtime.evaluate',params:{expression:'new Promise(r=>{const t=setInterval(()=>{if(window.checkDone){clearInterval(t);r(window.checkDone);}},50);})',awaitPromise:true,returnByValue:true}}));});
  ws.close();
  if(reply.error||reply.result?.exceptionDetails)throw Error(JSON.stringify(reply.error||reply.result.exceptionDetails).slice(0,800));
  return reply.result.result.value;
 }finally{child.kill();await wait(500);}
}
try{
 let failed=0;
 const check=(ok,label)=>{console.log((ok?'PASS ':'FAIL ')+label);if(!ok)failed++;};
 console.log('Browser:',path.basename(browser));
 const results=await evaluate();
 for(const r of results){
  if(r.error){check(false,r.error);continue;}
  if(r.heic){
   console.log(`\nHEIC photo as ${r.heic}: ${r.opened?'opened by this browser and converted':'not opened: '+r.message}`);
   if(r.opened)check(r.parts.every(p=>p.type==='image/jpeg'&&!p.metadata.length),'HEIC '+r.heic+' comes out as JPEG without metadata');
   else check(/HEIC format/.test(r.message),'HEIC '+r.heic+' is refused with the HEIC message');
   continue;
  }
  console.log(`\n${r.label}: input ${r.input_bytes} bytes, metadata ${JSON.stringify(r.input_metadata)}`);
  for(const k of ['full','thumb'])console.log(`  ${k}: ${r[k].width}x${r[k].height}, ${r[k].bytes} bytes, ${r[k].type}, quality ${r[k].quality}, metadata ${JSON.stringify(r[k].metadata)}, top ${r[k].top}, bottom ${r[k].bottom}`);
  check(r.input_metadata.includes('exif')&&r.input_metadata.includes('xmp'),'the test input carries EXIF (GPS) and XMP');
  for(const k of ['full','thumb']){
   check(r[k].type==='image/jpeg','output '+k+' is JPEG');
   check(r[k].metadata.length===0&&!r[k].has_exif_text&&!r[k].has_gps_text,'output '+k+' has no EXIF, GPS or XMP');
   check(r[k].bytes<=1048576,'output '+k+' is within the 1 MiB bucket limit');
  }
  const long=r.label.startsWith('800')?[800,400]:[1600,400];
  check(Math.max(r.full.width,r.full.height)===long[0],'full image long edge is '+long[0]+' px (never enlarged)');
  check(Math.max(r.thumb.width,r.thumb.height)===long[1],'thumbnail long edge is '+long[1]+' px');
  check(r.full.height>r.full.width&&r.full.top==='red'&&r.full.bottom==='blue','the rotation tag is applied: portrait, original left side on top');
 }
 console.log(failed?`\n${failed} check(s) failed.`:'\nAll browser checks passed.');process.exit(failed?1:0);
}catch(err){console.error('FAIL '+err.message);process.exitCode=1;}finally{try{fs.rmSync(dir,{recursive:true,force:true});}catch{}}
