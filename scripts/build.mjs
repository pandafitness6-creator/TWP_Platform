// Build public/ from the standalone page (scripts/assemble.mjs):
//   index.html            a few KB: the page frame, the connection settings and links to the files below
//   app/<hash>.*          the portal's code, its data, its styles and its fonts
//   media/**/<hash>.*     every photograph and film as a file of its own, plus the smaller copies in src/thumbs
// Everything under app/ and media/ is named after its content, so browsers may keep it for a year: a changed
// file has a new name and index.html, which is checked on every visit, points to it.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {readMediaIndex} from './media-index.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const sourceFile=path.join(root,'standalone/Train-With-Panda-Portal.html');
const source=fs.readFileSync(sourceFile,'utf8');
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
const out=path.join(root,'public');
for(const d of ['media','app','icons']){fs.rmSync(path.join(out,d),{recursive:true,force:true});}
fs.mkdirSync(out,{recursive:true});
const written=new Set();
const put=(name,content)=>{if(!written.has(name)){fs.mkdirSync(path.dirname(path.join(out,name)),{recursive:true});fs.writeFileSync(path.join(out,name),content);written.add(name);}return '/'+name;};
const once=(text,part,replacement,what)=>{if(text.split(part).length!==2)throw Error('Expected exactly one '+what+'.');return text.replace(part,()=>replacement);};

// --- Photographs and films --------------------------------------------------------------------------------
let html=source;const payloads=new Map();
html=html.replace(/<script\b([^>]*\btype=["']text\/plain["'][^>]*)>([\s\S]*?)<\/script>\n?/gi,(full,attrs,body)=>{
 const id=attrs.match(/\bid=["']([^"']+)["']/)?.[1];
 if(!id||!/^panda-/.test(id)||!/^[A-Za-z0-9+/=\s]+$/.test(body)||payloads.has(id))throw Error('Unexpected embedded asset block.');
 payloads.set(id,Buffer.from(body,'base64'));return '';
});
if(!payloads.size)throw Error('No embedded media found.');
const manifest=JSON.parse(fs.readFileSync(path.join(root,'src/media/manifest.json'),'utf8')),extension=new Map(manifest.map(f=>[f.replace(/\.\w+$/,''),f.split('.').pop()]));
const thumbs=JSON.parse(fs.readFileSync(path.join(root,'src/thumbs/manifest.json'),'utf8')),media=[];
// The copy's name is the photograph's own name plus the kind and part of the copy's hash.
function publish(id,bytes,ext,kinds=['m','s'],folder='media/'){
 const sha256=hash(bytes),name=folder+sha256.slice(0,24)+'.'+ext,entry={id,name,bytes:bytes.length,sha256,copies:{}};put(name,bytes);
 for(const kind of kinds){
  const copy=thumbs[id]?.files[kind];if(!copy)continue;
  const data=fs.readFileSync(path.join(root,'src/thumbs',copy.file)),tag=kind+hash(data).slice(0,6);
  put(name.replace(/\.\w+$/,'.'+tag+'.'+copy.file.split('.').pop()),data);entry.copies[kind]=tag;
  if(!copy.file.endsWith('.'+ext))throw Error('A smaller copy must have the format of its original: '+copy.file);
 }
 media.push(entry);return ['','','/'+name,...(entry.copies.m||entry.copies.s?[entry.copies.m||'']:[]),...(entry.copies.s?[entry.copies.s]:[])];
}
const resolver=readMediaIndex(html),records=new Map(),index={};
for(const [id,bytes] of payloads){
 // Brand logos are drawn small from a 2048 px PNG: the page uses the WebP copy, published as a photograph of its own.
 if(extension.get(id)==='png'){const copy=thumbs[id]?.files.m;if(!copy)throw Error('Missing logo copy: '+id);records.set(id,publish(id,fs.readFileSync(path.join(root,'src/thumbs',copy.file)),'webp',[]));continue;}
 records.set(id,publish(id,bytes,extension.get(id),undefined,id.startsWith('panda-library-image-')?'media/library/':'media/'));
}
for(const [key,record] of Object.entries(resolver.index)){if(!records.has(record[0]))throw Error('Missing media payload: '+record[0]);index[key]=records.get(record[0]);}
// The login films are looked up by their payload id.
for(const id of payloads.keys())if(extension.get(id)==='mp4')index[id]=records.get(id);
// Article pictures: the PNGs stay at their old address (saved articles name it); the page shows WebP copies.
const articles=path.join(root,'assets/articles');
for(const f of fs.readdirSync(articles)){
 const id='article-'+f.replace(/\.\w+$/,''),name='media/articles/'+f,full=thumbs[id]?.files.f;if(!full)throw Error('Missing article picture copy: '+f);
 put(name,fs.readFileSync(path.join(articles,f)));index[name]=publish(id,fs.readFileSync(path.join(root,'src/thumbs',full.file)),'webp');
}
html=html.slice(0,resolver.start)+JSON.stringify(index)+html.slice(resolver.end);

// --- Styles and fonts -------------------------------------------------------------------------------------
const styles=[];html=html.replace(/<style\b[^>]*>([\s\S]*?)<\/style>\n?/g,(_,css)=>{styles.push(css);return styles.length===1?'<!--PANDA_STYLES-->\n':'';});
const fonts=[];const css=styles.join('\n').replace(/url\("data:font\/woff;base64,([A-Za-z0-9+/=]+)"\)/g,(_,data)=>{const bytes=Buffer.from(data,'base64'),url=put('app/'+hash(bytes).slice(0,24)+'.woff',bytes);fonts.push(url);return `url("${url}")`;});
if(/url\(["']?data:font/.test(css)||fonts.length!==3)throw Error('Unexpected font in the styles.');
const cssUrl=put('app/'+hash(css).slice(0,24)+'.css',css);

// --- Code and data ----------------------------------------------------------------------------------------
// The data is a file of its own, so a release that only changes code leaves it in the browser's cache. Both
// scripts run in order at the end of the page, exactly where the one inline script ran.
const open=html.lastIndexOf('<script>\n'),close=html.indexOf('</script>',open);if(open<0||close<0||html.indexOf('<script',close)>=0)throw Error('Unexpected scripts in the page.');
let code=html.slice(open+9,close);
let config=JSON.parse('{"mode":"online","supabaseUrl":"","publishableKey":"","authDomain":"accounts.panda.invalid"}'),connected=false;
const configPath=path.join(root,'deployment-config.json');
if(fs.existsSync(configPath)){
 config=JSON.parse(fs.readFileSync(configPath,'utf8'));
 const {validatePublicConfig}=await import('./public-config.mjs');validatePublicConfig(config);connected=true;
}
const configLine=code.match(/window\.PANDA_CONFIG\s*=\s*\{[\s\S]*?\};/)?.[0];if(!configLine)throw Error('Public configuration marker missing.');
code=once(code,configLine,'','connection setting');
const values=JSON.parse(fs.readFileSync(path.join(root,'src/data/manifest.json'),'utf8')).map(({global,file},i)=>{
 const text=fs.readFileSync(path.join(root,'src/data',file),'utf8');
 code=once(code,`window.${global}=${text}`,`window.${global}=window.PANDA_DATA[${i}]`,global+' data');
 return `JSON.parse('${text.replace(/[\\']/g,'\\$&').replace(/\n/g,'\\n').replace(/\r/g,'\\r')}')`;
});
const data=`window.PANDA_DATA=[\n${values.join(',\n')}\n];\n`;
const dataUrl=put('app/'+hash(data).slice(0,24)+'.js',data),codeUrl=put('app/'+hash(code).slice(0,24)+'.js',code);
html=html.slice(0,open)+`<script>window.PANDA_CONFIG = ${JSON.stringify(config).replace(/</g,'\\u003c')};</script>\n<script src="${dataUrl}"></script>\n<script src="${codeUrl}"></script>`+html.slice(close+9);

// --- The page ---------------------------------------------------------------------------------------------
const logo=index['assets/brand/horizontal.png'][2];
html=once(html,'<!--PANDA_STYLES-->',[
 ...(connected?[`<link rel="preconnect" href="${config.supabaseUrl}" crossorigin>`]:[]),
 `<link rel="stylesheet" href="${cssUrl}">`,
 `<link rel="preload" as="script" href="${dataUrl}">`,`<link rel="preload" as="script" href="${codeUrl}">`,
 ...fonts.slice(0,2).map(f=>`<link rel="preload" as="font" type="font/woff" href="${f}" crossorigin>`),
 `<link rel="preload" as="image" href="${logo}">`
].join('\n'),'style marker');
html=html.replace(/\n{3,}/g,'\n\n').replace(/<link rel="icon"[^>]*>/,'<link rel="icon" type="image/png" href="/icons/icon-192.png">');
// The installable app and notifications: only the published page has them (the standalone file has no server).
const pwa=path.join(root,'src/pwa'),pwaFiles=['manifest.webmanifest','sw.js',...fs.readdirSync(path.join(pwa,'icons')).map(f=>'icons/'+f)];
for(const f of pwaFiles)put(f,fs.readFileSync(path.join(pwa,f)));
html=once(html,'</head>','<link rel="manifest" href="/manifest.webmanifest">\n<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">\n<meta name="apple-mobile-web-app-title" content="Panda">\n</head>','head');
put('index.html',html);
// A missing file must be a 404. Without this page Cloudflare answers with index.html, and a browser would keep
// that as the picture or script. A person who opens a wrong address is sent to the portal.
put('404.html','<!doctype html>\n<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>TRAIN WITH PANDA</title>\n<script>location.replace(\'/\'+location.search+location.hash)</script>\n<p><a href="/">Open the coaching portal</a></p></html>\n');
// No Cache-Control under /*: Cloudflare Pages already sends "max-age=0, must-revalidate" by itself, and it joins
// the values of every matching rule, so a rule here would switch off the one-year rule below.
const year='  Cache-Control: public, max-age=31536000, immutable\n';
put('_headers',`/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin\n  X-Frame-Options: DENY\n  X-Robots-Tag: noindex, nofollow\n/media/*\n${year}/app/*\n${year}`);
const files=[...written].map(name=>{const b=fs.readFileSync(path.join(out,name));return {name,bytes:b.length,sha256:hash(b)};});
if(files.some(x=>x.bytes>25*1024*1024))throw Error('A public asset exceeds the Cloudflare Pages limit.');
fs.writeFileSync(path.join(root,'release.json'),JSON.stringify({version:JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8')).version,standalone:{file:'standalone/Train-With-Panda-Portal.html',bytes:Buffer.byteLength(source),sha256:hash(source)},public_configured:connected,deployed:false,backend_live_tested:false,media_payloads:payloads.size,media,app:{data:dataUrl.slice(1),code:codeUrl.slice(1),css:cssUrl.slice(1)},files},null,2)+'\n');
console.log(`Built ${files.length} public files: index.html ${(html.length/1024).toFixed(1)} KB, ${media.length} photographs and films as separate files with ${media.reduce((n,x)=>n+Object.keys(x.copies).length,0)} smaller copies; largest asset ${(Math.max(...files.map(x=>x.bytes))/1048576).toFixed(2)} MiB.`);
