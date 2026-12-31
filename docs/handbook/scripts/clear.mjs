// Removes the handbook's demo people, plans and orders from dev and puts the overview's first day back.
import fs from 'node:fs';
import path from 'node:path';
import {devSettings,client,main} from '../../../scripts/demo/guard.mjs';
import {sql,clear,BOOK,BUYERS} from './lib.mjs';
const say=m=>console.log('[handbook] '+m);
main(async()=>{
 const t=devSettings(),api=client(t),r=await clear(t,api,say);
 const keep=path.join(BOOK,'.dev-state.json');
 if(fs.existsSync(keep)){const {counts_from}=JSON.parse(fs.readFileSync(keep,'utf8'));sql(t,`update panda_private.overview_settings set counts_from='${counts_from}' where id=1 returning counts_from::text`);fs.rmSync(keep);say('The first day that counts is '+counts_from+' again.');}
 say(`Removed ${r.accounts} accounts, ${r.signups} signups, ${r.orders} orders and ${r.refunds} refunds of the handbook (${BUYERS.length} buyers).`);
});
