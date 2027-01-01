// Puts pictures side by side in .work/sheet.jpg, to look at many at once.
//   node docs/handbook/scripts/sheet.mjs <cell width> <cell height> <picture or name part> ...
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import {fileURLToPath} from 'node:url';
const book=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),[w,h,...names]=process.argv.slice(2),W=+w,H=+h;
const walk=d=>fs.existsSync(d)?fs.readdirSync(d,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(path.join(d,e.name)):[path.join(d,e.name)]):[];
const all=[...walk(path.join(book,'shots')),...walk(path.join(book,'.work'))].filter(f=>/\.(jpg|png)$/.test(f)&&!/sheet|[\\/]small[\\/]/.test(f)).map(f=>f.replaceAll('\\','/'));
const files=names.flatMap(n=>{const exact=all.filter(f=>path.basename(f,path.extname(f))===n);return exact.length?exact:all.filter(f=>n.includes('/')?f.includes(n):f.includes('/shots/'+n));});
const per=Math.max(1,Math.floor(1990/(W+10))),rows=Math.ceil(files.length/per),cells=[];
for(const [i,f] of files.entries()){const b=await sharp(f).resize({width:W}).toBuffer(),m=await sharp(b).metadata();cells.push({input:m.height>H?await sharp(b).extract({left:0,top:0,width:W,height:H}).toBuffer():b,left:(i%per)*(W+10),top:Math.floor(i/per)*(H+10)});}
await sharp({create:{width:Math.min(files.length,per)*(W+10),height:rows*(H+10),channels:3,background:'#c8c'}}).composite(cells).jpeg({quality:80}).toFile(path.join(book,'.work/sheet.jpg'));
console.log(files.map((f,i)=>(i+1)+' '+path.basename(f)).join('\n'));
