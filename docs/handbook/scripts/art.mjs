// Draws the pictures that the demo people upload (progress photos, a before and after, covers) and a small PDF product.
// They are drawings: no photograph of a person is used. Written to .work/art, not to the repository.
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import {BOOK} from './lib.mjs';
export const ART=path.join(BOOK,'.work/art');
const png=async(name,svg,q=88)=>sharp(Buffer.from(svg)).jpeg({quality:q}).toFile(path.join(ART,name+'.jpg'));
// A plain figure; w is how wide the middle is.
const figure=(w,side,label,bg)=>{const x=450,W=side?w*.62:w;return `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="1200"><defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="${bg}"/><stop offset="1" stop-color="#d5dbd6"/></linearGradient></defs><rect width="900" height="1200" fill="url(#g)"/><rect y="1040" width="900" height="160" fill="#b9c2bb"/><g fill="#5d6b62"><circle cx="${x+(side?14:0)}" cy="225" r="72"/><rect x="${x-26}" y="280" width="52" height="60" rx="20"/><path d="M${x-W} 360 Q${x} 320 ${x+W} 360 L${x+W*.82} 640 Q${x+W*.95} 700 ${x+W*.86} 740 L${x-W*.86} 740 Q${x-W*.95} 700 ${x-W*.82} 640 Z"/>${side?`<rect x="${x-34}" y="370" width="62" height="330" rx="31" fill="#6d7d73"/>`:`<rect x="${x-W-52}" y="365" width="56" height="340" rx="28"/><rect x="${x+W-4}" y="365" width="56" height="340" rx="28"/>`}<rect x="${x-W*.8}" y="700" width="${W*.74}" height="400" rx="40"/><rect x="${x+W*.06}" y="700" width="${W*.74}" height="400" rx="40"/></g><rect x="${x-W*.88}" y="690" width="${W*1.76}" height="110" rx="26" fill="#2c3a31"/><text x="450" y="1160" font-family="Arial" font-size="40" fill="#39453d" text-anchor="middle">${label}</text></svg>`;};
const cover=(a,b,c,w,h)=>`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="#0b1210"/><circle cx="${w*.86}" cy="${h*.18}" r="${h*.42}" fill="#5cfc00" opacity=".16"/><rect x="${w*.08}" y="${h*.16}" width="${w*.12}" height="${h*.02}" fill="#5cfc00"/><text x="${w*.08}" y="${h*.42}" font-family="Arial" font-weight="700" font-size="${h*.13}" fill="#fff">${a}</text><text x="${w*.08}" y="${h*.58}" font-family="Arial" font-weight="700" font-size="${h*.13}" fill="#5cfc00">${b}</text><text x="${w*.08}" y="${h*.76}" font-family="Arial" font-size="${h*.05}" fill="#b8c4bc">${c}</text></svg>`;
function pdf(title){const lines=['%PDF-1.4','1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj','2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj','3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj'],s=`BT /F1 24 Tf 60 760 Td (${title}) Tj ET`;lines.push(`4 0 obj<</Length ${s.length}>>stream\n${s}\nendstream endobj`,'5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj');const out=[lines[0]],at=[];let n=lines[0].length+1;for(const l of lines.slice(1)){at.push(n);out.push(l);n+=l.length+1;}return out.join('\n')+`\nxref\n0 6\n0000000000 65535 f \n${at.map(x=>String(x).padStart(10,'0')+' 00000 n \n').join('')}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${n}\n%%EOF`;}
export async function art(){
 fs.mkdirSync(ART,{recursive:true});
 await Promise.all([
  png('front',figure(120,false,'Front','#eef2ef')),png('side',figure(120,true,'Side','#eef2ef')),png('back',figure(120,false,'Back','#eef2ef')),
  png('before',figure(152,false,'Demo picture','#ece7df')),png('after',figure(112,false,'Demo picture','#e3efe4')),
  png('product',cover('GROCERY','GUIDE','A demo PDF product',1344,864)),png('product2',cover('HOME','WORKOUTS','A demo PDF product',1344,864)),png('blog',cover('PROTEIN','MADE SIMPLE','A demo article',1600,900)),png('tier',cover('STARTER','COACHING','A demo picture',1600,900))]);
 fs.writeFileSync(path.join(ART,'grocery-guide.pdf'),pdf('Grocery guide (demo)'),'latin1');fs.writeFileSync(path.join(ART,'home-workouts.pdf'),pdf('Home workouts (demo)'),'latin1');
 return ART;
}
if(process.argv[1]?.endsWith('art.mjs'))console.log(await art());
