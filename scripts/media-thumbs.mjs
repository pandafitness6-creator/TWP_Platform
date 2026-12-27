// Make the smaller copies of the portal's own photographs: src/thumbs/<payload id>.<m|s>.<ext>.
//   m: at most 800 px wide, for cards.   s: at most 360 px wide, for pickers and small rows.
// The copies are committed, so a build needs no image tools. Run `npm run media:thumbs` after adding or
// changing a file in src/media or assets/articles; it only remakes copies whose original changed, and
// scripts/check.mjs refuses a build whose copies do not match their originals.
// A copy keeps the original's format (so nothing needs a newer browser than before), its whole frame and
// its proportions. When it would save less than a quarter of the bytes there is no copy and the original
// is used instead.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import sharp from 'sharp';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),out=path.join(root,'src/thumbs');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
export const VARIANTS={m:800,s:360};
const originals=[
 ...JSON.parse(fs.readFileSync(path.join(root,'src/media/manifest.json'),'utf8')).map(f=>['src/media/'+f,f.replace(/\.\w+$/,'')]),
 ...fs.readdirSync(path.join(root,'assets/articles')).map(f=>['assets/articles/'+f,'article-'+f.replace(/\.\w+$/,'')])
].filter(([f])=>/\.(avif|webp|png)$/.test(f));
fs.mkdirSync(out,{recursive:true});
const listFile=path.join(out,'manifest.json'),before=fs.existsSync(listFile)?JSON.parse(fs.readFileSync(listFile,'utf8')):{},list={};
let made=0,next=0;
const encode=(image,ext)=>ext==='avif'?image.avif({quality:58,effort:5,chromaSubsampling:'4:2:0'}):image.webp({quality:80,effort:6,smartSubsample:true});
async function one([file,id]){
 const bytes=fs.readFileSync(path.join(root,file)),source=hash(bytes),old=before[id];
 if(old?.source===source&&Object.values(old.files).every(x=>fs.existsSync(path.join(out,x.file)))){list[id]=old;return;}
 const meta=await sharp(bytes).metadata(),entry={original:file,source,width:meta.width,height:meta.height,files:{}};
 const logo=/\.png$/.test(file)&&file.startsWith('src/media/'),ext=file.endsWith('.avif')?'avif':'webp';
 const save=(kind,data,info)=>{const name=`${id}.${kind}.${ext}`;fs.writeFileSync(path.join(out,name),data);entry.files[kind]={file:name,width:info.width,height:info.height,bytes:data.length,sha256:hash(data)};made++;};
 // Logos are drawn from a 2048 px square; half of that is still sharper than any screen shows them.
 if(logo){const r=await sharp(bytes).resize({width:1024}).webp({lossless:true,effort:6}).toBuffer({resolveWithObject:true});save('m',r.data,r.info);}
 else{
  // The three article pictures are 2 MB PNGs: f is the same picture at full size as a WebP.
  if(file.startsWith('assets/articles/')){const r=await sharp(bytes).webp({quality:90,effort:6,smartSubsample:true}).toBuffer({resolveWithObject:true});save('f',r.data,r.info);}
  // Wide banners are cropped to their height on a phone, so an 800 px copy would look soft.
  const banner=meta.width/meta.height>2;
  for(const [kind,width] of Object.entries(VARIANTS)){
   if(banner&&kind==='m'||meta.width<=width)continue;
   const r=await encode(sharp(bytes).resize({width,kernel:'lanczos3'}),ext).toBuffer({resolveWithObject:true});
   if(r.data.length<(entry.files.f?.bytes||bytes.length)*.75)save(kind,r.data,r.info);
  }
 }
 list[id]=entry;
}
sharp.concurrency(1);
await Promise.all(Array.from({length:Math.max(1,os.availableParallelism()-2)},async()=>{while(next<originals.length)await one(originals[next++]);}));
const sorted=Object.fromEntries(originals.map(([,id])=>[id,list[id]])),keep=new Set(['manifest.json',...Object.values(sorted).flatMap(x=>Object.values(x.files).map(f=>f.file))]);
for(const f of fs.readdirSync(out))if(!keep.has(f))fs.unlinkSync(path.join(out,f));
fs.writeFileSync(listFile,JSON.stringify(sorted,null,1)+'\n');
console.log(`${made} copies made, ${keep.size-1} in total (${(Object.values(sorted).flatMap(x=>Object.values(x.files)).reduce((s,x)=>s+x.bytes,0)/1e6).toFixed(1)} MB) for ${originals.length} photographs.`);
