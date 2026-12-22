
/* Panda media: images kept in Supabase Storage (migration 033), never in records or browser storage.
   Records hold a path. Two private buckets:
     progress-photos  {client user id}/{uuid}.jpg, plus {uuid}.thumb.jpg
     coach-media      {exercises|recipes|articles}/{uuid}.jpg, plus {uuid}.thumb.jpg
   Upload: the browser redraws the photo on a canvas, 1600 px on the long edge plus a 400 px thumbnail, always
   JPEG. A canvas holds only pixels, so the saved file carries no EXIF, GPS or XMP; the header is scanned
   before upload and a file with any metadata block is refused. The thumbnail is stored first, so a main
   image never exists without it.
   Showing: PandaUI.img() hands a stored path to slot(), which draws a neutral placeholder. When the image
   scrolls into view, a signed link is requested (all visible images in one request per bucket) and kept in
   memory only: 5 minutes for progress photos, 1 hour for coach media. A link that has expired, or is about
   to, is signed again when an image is shown again; a link that fails to load is signed once more; an image
   that still cannot be loaded shows "Image unavailable", never a broken image. */
(function(){'use strict';
const UUID='[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const PATTERNS={'progress-photos':new RegExp('^'+UUID+'/'+UUID+'\\.(?:jpg|webp)$'),'coach-media':new RegExp('^(?:exercises|recipes|articles)/'+UUID+'\\.(?:jpg|webp)$')};
const FOLDER=new RegExp('^(?:'+UUID+'|exercises|recipes|articles)$');
const LIFETIME={'progress-photos':300,'coach-media':3600};
const FULL=1600,THUMB=400,LIMIT=1048576,MARGIN=30000;
const TYPES=['image/jpeg','image/png','image/webp'],MAX_INPUT=25*1024*1024;
// HEIC/HEIF, the iPhone camera's format. Safari opens it; Chrome and Edge do not (on Windows they also report
// no type for it). Safari on iPhone usually hands over a JPEG copy, because the file inputs do not list HEIC.
const HEIC_TYPES=['image/heic','image/heif','image/heic-sequence','image/heif-sequence'],HEIC_BRANDS=['heic','heix','hevc','hevx','heim','heis','hevm','hevs'];
const HEIC_MESSAGE='This photo is in HEIC format (the iPhone camera format), which this browser cannot open. Save it as a JPG and choose it again, or add it from your iPhone.';
const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const svg=body=>'data:image/svg+xml,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 120">${body}</svg>`);
const PENDING=svg('<rect width="160" height="120" fill="#151b1c"/>');
const UNAVAILABLE=svg('<rect width="160" height="120" fill="#151b1c"/><g fill="none" stroke="#7d8a8b" stroke-width="3" stroke-linejoin="round"><rect x="58" y="36" width="44" height="34" rx="4"/><path d="M62 66l12-12 9 9 6-6 9 9"/></g><text x="80" y="92" fill="#9aa6a7" font-family="sans-serif" font-size="11" text-anchor="middle">Image unavailable</text>');

// --- Paths ----------------------------------------------------------------------------------------
function bucketOf(path){if(typeof path!=='string')return null;for(const [bucket,re] of Object.entries(PATTERNS))if(re.test(path))return bucket;return null;}
const thumbOf=path=>path.replace(/\.(jpg|webp)$/,'.thumb.$1');

// --- Preparing a photo -------------------------------------------------------------------------------
// Width and height after scaling the long edge down to `max` (never up).
function fit(width,height,max){const scale=Math.min(1,max/Math.max(width,height));return {width:Math.max(1,Math.round(width*scale)),height:Math.max(1,Math.round(height*scale))};}
// The metadata blocks in a JPEG's header segments (everything before the image data): 'exif' (APP1 Exif,
// which holds GPS), 'xmp' (APP1 XMP), 'app1' (any other APP1) and 'iptc' (APP13). Empty for a clean file.
function metadata(input){
 const b=input instanceof Uint8Array?input:new Uint8Array(input),found=[];
 if(b.length<4||b[0]!==0xFF||b[1]!==0xD8)throw Error('The prepared photo is not a JPEG file.');
 let i=2;
 while(i+4<=b.length){
  if(b[i]!==0xFF)throw Error('The prepared photo is damaged.');
  const marker=b[i+1];
  if(marker===0xFF){i++;continue;}
  if(marker===0xD9||marker===0xDA)break;
  if(marker===0x01||(marker>=0xD0&&marker<=0xD7)){i+=2;continue;}
  const length=b[i+2]<<8|b[i+3],end=i+2+length;
  if(length<2||end>b.length)throw Error('The prepared photo is damaged.');
  const head=String.fromCharCode(...b.subarray(i+4,Math.min(i+4+29,end)));
  if(marker===0xE1)found.push(head.startsWith('Exif\0')?'exif':head.startsWith('http://ns.adobe.com/xap/1.0/')?'xmp':'app1');
  if(marker===0xED)found.push('iptc');
  i=end;
 }
 return found;
}
// A first check when a file is chosen: a JPG, PNG or WebP, or something that may be HEIC (named or typed so, or with
// no type, as Chrome and Edge on Windows report it). prepare() decides from the file itself.
const choosable=file=>!!file&&(TYPES.includes(file.type)||HEIC_TYPES.includes(file.type)||file.type===''||/\.(?:heic|heif|hif)$/i.test(file.name||''));
// Recognised by type, by name, or by the file's own header (ftyp box), so a renamed or untyped file counts too.
async function heic(file){
 if(HEIC_TYPES.includes(file.type)||/\.(?:heic|heif|hif)$/i.test(file.name||''))return true;
 const b=new Uint8Array(await file.slice(0,64).arrayBuffer());
 if(b.length<16||String.fromCharCode(...b.subarray(4,8))!=='ftyp')return false;
 const end=Math.min(b.length,(b[0]<<24|b[1]<<16|b[2]<<8|b[3])>>>0),brands=[];
 for(let i=8;i+4<=end;i+=4)if(i!==12)brands.push(String.fromCharCode(...b.subarray(i,i+4)));
 return brands.some(x=>HEIC_BRANDS.includes(x))||(brands.some(x=>x==='mif1'||x==='msf1')&&!brands.some(x=>x==='avif'||x==='avis'));
}
async function decode(file){
 // from-image applies the phone's rotation while drawing, so the stored photo is the right way up.
 if(typeof createImageBitmap==='function'){try{return await createImageBitmap(file,{imageOrientation:'from-image'});}catch{}}
 const url=URL.createObjectURL(file);
 try{const im=new Image();await new Promise((resolve,reject)=>{const fail=()=>reject(Error('This image could not be opened. Choose a JPG, PNG or WebP photo.')),timer=setTimeout(fail,30000);im.onload=()=>{clearTimeout(timer);resolve();};im.onerror=()=>{clearTimeout(timer);fail();};im.src=url;});return im;}
 finally{URL.revokeObjectURL(url);}
}
const toBlob=(canvas,quality)=>new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('This browser could not prepare the photo.')),'image/jpeg',quality));
async function encode(source,width,height,max,qualities){
 const size=fit(width,height,max),canvas=document.createElement('canvas');canvas.width=size.width;canvas.height=size.height;
 const ctx=canvas.getContext('2d');if(!ctx)throw Error('This browser could not prepare the photo.');
 ctx.fillStyle='#0a0a0a';ctx.fillRect(0,0,size.width,size.height);ctx.drawImage(source,0,0,size.width,size.height);
 for(const quality of qualities){
  const blob=await toBlob(canvas,quality);
  // Safari cannot save every format from a canvas and quietly returns PNG instead: the bucket would refuse it.
  if(blob.type!=='image/jpeg')throw Error('This browser could not save the photo as JPEG.');
  if(blob.size<=LIMIT-24000)return {blob,...size,quality};
 }
 return null;
}
// The photo and its thumbnail, as metadata-free JPEG blobs no larger than the bucket's 1 MiB.
async function prepare(file){
 if(!file)throw Error('Choose a JPG, PNG or WebP photo.');
 const isHeic=await heic(file);
 if(!TYPES.includes(file.type)&&!isHeic)throw Error('Choose a JPG, PNG or WebP photo.');
 if(file.size>MAX_INPUT)throw Error('Choose a photo smaller than 25 MB.');
 // A HEIC photo goes through like any other where the browser can open it (Safari), and comes out as JPEG.
 let source;try{source=await decode(file);}catch(err){throw isHeic?Error(HEIC_MESSAGE):err;}
 const width=source.width||source.naturalWidth,height=source.height||source.naturalHeight;
 try{
  if(width<100||height<100)throw Error('Choose an image at least 100 × 100 pixels.');
  const full=await encode(source,width,height,FULL,[.82,.74,.66,.58,.5])||await encode(source,width,height,Math.round(FULL*.75),[.7,.55,.45]);
  const thumb=await encode(source,width,height,THUMB,[.75,.6,.45]);
  if(!full||!thumb)throw Error('This photo is too detailed to store. Choose a smaller photo.');
  for(const [label,part] of [['photo',full],['thumbnail',thumb]]){
   const found=metadata(new Uint8Array(await part.blob.arrayBuffer()));
   if(found.length)throw Error(`The prepared ${label} still contains ${found.join(', ')} data, so it was not uploaded. Try another browser.`);
  }
  return {full,thumb};
 }finally{source.close?.();}
}

// --- Upload ----------------------------------------------------------------------------------------
// Stores the photo and its thumbnail; returns the main path for the record. The record is saved afterwards:
// the database accepts a path only once both files are stored.
async function upload(bucket,folder,file){
 if(!window.PandaCloud?.ready)throw Error('Photos are available in your coaching portal.');
 if(!LIFETIME[bucket]||!FOLDER.test(folder)||(bucket==='progress-photos')!==/^[0-9a-f]{8}-/.test(folder))throw Error('This photo cannot be stored here.');
 const {full,thumb}=await api.prepare(file),name=folder+'/'+crypto.randomUUID()+'.jpg';
 await PandaCloud.storage('POST','/object/'+bucket+'/'+thumbOf(name),{blob:thumb.blob});
 await PandaCloud.storage('POST','/object/'+bucket+'/'+name,{blob:full.blob});
 return name;
}

// --- Signed links --------------------------------------------------------------------------------------
const links=new Map(),queue=new Map();let flushTimer=null;
function link(bucket,name){
 const key=bucket+'/'+name,hit=links.get(key);
 if(hit?.url&&hit.expires-Date.now()>MARGIN)return Promise.resolve(hit.url);
 if(hit?.pending)return hit.pending;
 const entry={};entry.pending=new Promise((resolve,reject)=>{if(!queue.has(bucket))queue.set(bucket,new Map());queue.get(bucket).set(name,{resolve,reject});});
 links.set(key,entry);if(!flushTimer)flushTimer=setTimeout(flush,0);
 return entry.pending;
}
async function flush(){
 flushTimer=null;const batches=[...queue];queue.clear();
 await Promise.all(batches.map(async([bucket,waiting])=>{
  const names=[...waiting.keys()];
  for(let i=0;i<names.length;i+=100){
   const chunk=names.slice(i,i+100),asked=Date.now();let rows;
   try{rows=await PandaCloud.storage('POST','/object/sign/'+bucket,{json:{expiresIn:LIFETIME[bucket],paths:chunk}});}
   catch(err){for(const name of chunk){links.delete(bucket+'/'+name);waiting.get(name).reject(err);}continue;}
   for(const name of chunk){
    const row=Array.isArray(rows)?rows.find(r=>r?.path===name):null,waiter=waiting.get(name);
    if(row?.signedURL&&!row.error){const url=PandaCloud.settings.supabaseUrl+'/storage/v1'+row.signedURL;links.set(bucket+'/'+name,{url,expires:asked+LIFETIME[bucket]*1000});waiter.resolve(url);}
    else{links.delete(bucket+'/'+name);waiter.reject(Object.assign(Error('Image unavailable'),{missing:true}));}
   }
  }
 }));
}
function forget(){links.clear();}

// --- Removing files ----------------------------------------------------------------------------------
// Every stored-image path in a value, at any depth (main paths; a thumbnail path is not a bucket path).
function paths(value,out=new Set()){
 if(typeof value==='string'){if(bucketOf(value))out.add(value);}
 else if(Array.isArray(value))for(const v of value)paths(v,out);
 else if(value&&typeof value==='object')for(const v of Object.values(value))paths(v,out);
 return out;
}
// Deletes files through the Storage API as the signed-in user (the storage rules decide). drop() takes
// object names as they are; remove() takes main paths and deletes each with its thumbnail.
async function drop(bucket,names){
 if(!LIFETIME[bucket])throw Error('Unknown image store.');
 for(const n of names)links.delete(bucket+'/'+n);
 for(let i=0;i<names.length;i+=500)await PandaCloud.storage('DELETE','/object/'+bucket,{json:{prefixes:names.slice(i,i+500)}});
}
async function remove(list){
 const by=new Map();for(const p of list){const b=bucketOf(p);if(b)(by.get(b)||by.set(b,[]).get(b)).push(p,thumbOf(p));}
 for(const [bucket,names] of by)await drop(bucket,names);
}
window.addEventListener?.('panda:cloud-status',event=>{if(['signed-out','demo','password-required'].includes(event.detail))forget();});

// --- Showing ---------------------------------------------------------------------------------------------
// Large views get the full image; everything else the thumbnail.
const fullSize=cls=>/(?:^|[\s-])(?:detail|full|preview)(?:[\s-]|$)|article-image|detail-photo|detail-image/.test(cls||'');
function slot(path,alt='',cls='',eager=false){
 const bucket=bucketOf(path);if(!bucket)return '';
 const name=fullSize(cls)?path:thumbOf(path);
 return `<img data-panda-media="${bucket}" data-media-name="${esc(name)}" src="${PENDING}" alt="${esc(alt)}" class="${esc(cls)} media-pending" loading="${eager?'eager':'lazy'}" decoding="async">`;
}
function unavailable(el){el.src=UNAVAILABLE;el.dataset.mediaState='unavailable';el.classList.remove('media-pending');el.classList.add('media-unavailable');}
function show(el){
 if(el.dataset.mediaState)return;el.dataset.mediaState='loading';
 link(el.dataset.pandaMedia,el.dataset.mediaName).then(url=>{el.src=url;el.dataset.mediaState='shown';el.classList.remove('media-pending');},()=>unavailable(el));
}
let observer=null;
function watch(el){
 if(el.dataset.mediaWatched)return;el.dataset.mediaWatched='1';
 if(typeof IntersectionObserver!=='function'){show(el);return;}
 observer??=new IntersectionObserver(entries=>{for(const entry of entries)if(entry.isIntersecting){observer.unobserve(entry.target);show(entry.target);}},{rootMargin:'300px'});
 observer.observe(el);
}
function scan(root=document){root.querySelectorAll?.('img[data-panda-media]').forEach(watch);}
// A link that fails to load (expired, or the file changed) is signed once more; a second failure shows the
// "unavailable" picture. Load errors do not bubble, so they are caught on the way down.
document.addEventListener?.('error',event=>{
 const el=event.target;if(!el?.dataset?.pandaMedia||el.dataset.mediaState!=='shown')return;
 if(el.dataset.mediaRetried){unavailable(el);return;}
 el.dataset.mediaRetried='1';links.delete(el.dataset.pandaMedia+'/'+el.dataset.mediaName);el.dataset.mediaState='';show(el);
},true);
if(typeof MutationObserver==='function'&&document.documentElement)new MutationObserver(records=>{for(const r of records)for(const node of r.addedNodes)if(node.nodeType===1){if(node.matches?.('img[data-panda-media]'))watch(node);else scan(node);}}).observe(document.documentElement,{childList:true,subtree:true});

const api={bucketOf,thumbOf,fit,metadata,heic,choosable,paths,drop,remove,prepare,upload,link,slot,scan,forget,LIFETIME,FULL,THUMB,LIMIT};
window.PandaMedia=api;
})();
