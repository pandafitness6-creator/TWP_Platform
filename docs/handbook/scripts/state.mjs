// What one capture run hands to the next: usernames, order numbers and links. Kept out of the repository.
import fs from 'node:fs';
import path from 'node:path';
import {BOOK} from './lib.mjs';
const file=path.join(BOOK,'.work/state.json');
export const get=k=>{const s=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{};return k?s[k]:s;};
export const put=o=>{const s={...get(),...o};fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,JSON.stringify(s,null,1));return s;};
// The portal's username of a person by email (the website makes it: name and a number).
export async function username(api,email){const s=(await api.rest(`panda_signups?select=username&email_norm=eq.${encodeURIComponent(email)}&username=not.is.null&order=created_at.desc&limit=1`))[0];return s?.username;}
