import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';
import {readMediaIndex} from './media-index.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const release=JSON.parse(fs.readFileSync(path.join(root,'release.json')));
const digest=x=>crypto.createHash('sha256').update(x).digest('hex');
const source=fs.readFileSync(path.join(root,release.standalone.file));
if(digest(source)!==release.standalone.sha256)throw Error('Standalone changed. Rebuild before deployment.');
for(const entry of release.files){const b=fs.readFileSync(path.join(root,'public',entry.name));if(b.length!==entry.bytes||digest(b)!==entry.sha256)throw Error('Changed public file: '+entry.name);if(b.length>25*1048576)throw Error('Asset too large: '+entry.name);if(entry.name.endsWith('.js'))new vm.Script(b.toString(),{filename:entry.name});}
const html=fs.readFileSync(path.join(root,'public/index.html'),'utf8');let count=0;
for(const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)){if(!/\bsrc=/.test(m[1])&&!/\btype=["'](?:application\/json|text\/plain)/.test(m[1])){new vm.Script(m[2],{filename:'inline-'+count++});}}
// The service worker may show notifications and open pages; it must never answer requests or store anything.
const worker=fs.readFileSync(path.join(root,'public/sw.js'),'utf8').replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm,'');
if(/\bfetch\b|\bcaches\b|indexedDB|importScripts/.test(worker))throw Error('sw.js must not fetch, cache or store anything.');
const app=JSON.parse(fs.readFileSync(path.join(root,'public/manifest.webmanifest'),'utf8'));
for(const i of app.icons){const b=fs.readFileSync(path.join(root,'public',i.src)),size=b.readUInt32BE(16)+'x'+b.readUInt32BE(20);if(size!==i.sizes)throw Error('Wrong icon size: '+i.src+' is '+size);}
// Every photograph and film: its own file, byte for byte the original, named after its content; and the page's
// lookup gives exactly that file for every path, with smaller copies made from the same original.
const image=name=>fs.readFileSync(path.join(root,'public',name)),names=new Set(release.files.map(x=>x.name));
const expected=new Map([...source.toString().matchAll(/<script\b([^>]*\btype=["']text\/plain["'][^>]*)>([\s\S]*?)<\/script>/gi)].map(m=>[m[1].match(/\bid=["']([^"']+)/)[1],Buffer.from(m[2],'base64')]));
if(/<script\b[^>]*text\/plain/.test(html)||release.files.some(x=>/panda-media-/.test(x.name)))throw Error('Media must not be embedded or bundled.');
const thumbs=JSON.parse(fs.readFileSync(path.join(root,'src/thumbs/manifest.json'),'utf8')),published=new Map(release.media.map(x=>[x.id,x]));
if(published.size!==release.media.length||release.media_payloads!==expected.size)throw Error('Media count mismatch.');
for(const [id,t] of Object.entries(thumbs)){
 if(digest(fs.readFileSync(path.join(root,t.original)))!==t.source)throw Error(t.original+' changed. Run npm run media:thumbs.');
 for(const c of Object.values(t.files)){if(digest(fs.readFileSync(path.join(root,'src/thumbs',c.file)))!==c.sha256)throw Error('Changed copy: '+c.file);if(Math.abs(c.width*t.height/t.width-c.height)>.51)throw Error('Copy with other proportions: '+c.file);}
}
const full=id=>expected.has(id)&&!/\.png$/.test(thumbs[id]?.original||'')?expected.get(id):fs.readFileSync(path.join(root,'src/thumbs',(thumbs[id].files.f||thumbs[id].files.m).file));
for(const [id,x] of published){
 const bytes=image(x.name);
 if(!bytes.equals(full(id)))throw Error('Published media differs from its original: '+id);
 if(!/^media\/(?:library\/)?[a-f0-9]{24}\.(avif|webp|svg|mp4)$/.test(x.name)||!x.name.includes('/'+digest(bytes).slice(0,24)+'.'))throw Error('Media name is not its content hash: '+x.name);
 for(const [kind,tag] of Object.entries(x.copies))if(!image(x.name.replace(/\.\w+$/,'.'+tag+'$&')).equals(fs.readFileSync(path.join(root,'src/thumbs',thumbs[id].files[kind].file))))throw Error('Wrong copy: '+id+' '+kind);
}
for(const id of expected.keys())if(!published.has(id))throw Error('Media not published: '+id);
const code=image(release.app.code).toString(),sourceResolver=readMediaIndex(source.toString()),publicResolver=readMediaIndex(code);
const runtime={window:{},document:{getElementById:()=>null}};vm.runInNewContext(code.slice(publicResolver.statementStart,publicResolver.statementEnd),runtime);
const resolve=runtime.window.PANDA_RESOLVE_ASSET,articles=Object.keys(publicResolver.index).filter(k=>k.startsWith('media/articles/'));let copies=0;
const owner=[...Object.entries(sourceResolver.index).map(([key,record])=>[key,record[0]]),...articles.map(k=>[k,'article-'+path.basename(k,'.png')])];
for(const [key,id] of owner){
 const x=published.get(id);if(!x||resolve(key)!=='/'+x.name)throw Error('Wrong photograph for '+key);
 for(const [size,tag] of [['m',x.copies.m],['s',x.copies.s||x.copies.m]]){const url=resolve(key,size);if(url!==(tag?'/'+x.name.replace(/\.\w+$/,'.'+tag+'$&'):'/'+x.name)||!names.has(url.slice(1)))throw Error('Wrong '+size+' copy for '+key);if(tag)copies++;}
}
// The data file gives the page the same values as src/data, and the page links only to files that exist.
const box={window:{}};vm.runInNewContext(image(release.app.data).toString(),box);
JSON.parse(fs.readFileSync(path.join(root,'src/data/manifest.json'),'utf8')).forEach(({file},i)=>{if(JSON.stringify(box.window.PANDA_DATA[i])!==JSON.stringify(JSON.parse(fs.readFileSync(path.join(root,'src/data',file),'utf8'))))throw Error('Changed data: '+file);});
for(const text of [html,image(release.app.css).toString()])for(const m of text.matchAll(/(?:src|href)="(\/[^"#]+)"|url\("(\/[^"]+)"\)/g))if(!names.has((m[1]||m[2]).slice(1)))throw Error('Missing file: '+(m[1]||m[2]));
if(html.length>60000)throw Error('index.html should stay small; it is '+html.length+' bytes.');
const headers=image('_headers').toString();
if(/^\/\*\n(?:  .*\n)*?  Cache-Control/m.test(headers)||!/^\/media\/\*\n  Cache-Control: public, max-age=31536000, immutable$/m.test(headers)||!/^\/app\/\*\n  Cache-Control: public, max-age=31536000, immutable$/m.test(headers))throw Error('Wrong cache rules in _headers.');
if(!names.has('404.html'))throw Error('404.html is missing.');
console.log(`PASS: release hashes, asset limits, ${count} inline scripts, ${published.size} separate media files identical to their originals, ${owner.length} image paths with ${copies} smaller copies, data and cache rules. Supabase live setup is a separate deployment step.`);
