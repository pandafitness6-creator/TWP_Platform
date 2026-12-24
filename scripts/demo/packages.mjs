// Dev only: give the dev project's three packages the features production has (migration 030), so dev
// screens show what each package really unlocks.   npm run packages:match-prod:dev
// Dev's packages were renamed before 030 ran, so 030 left their old feature sets in place. This changes
// only the name and features of the three package records (price, weeks, currency and archived are kept)
// and bumps their revision, as a save does. It is not a migration and never runs on production.
// Safe to re-run: a package that already matches is left alone.
import {devSettings,client,main,say,stop,PRODUCTION_PACKAGES,sameSet,packagesMatch} from './guard.mjs';

main(async()=>{
 const t=devSettings(),db=client(t);
 say(`Dev project ${t.ref}: matching the three packages to production.`);
 const rows=await db.rest('panda_records?kind=eq.packages&select=id,revision,data');
 for(const [id,p] of Object.entries(PRODUCTION_PACKAGES)){
  const r=rows.find(x=>x.id===id);
  if(!r)stop(`Package ${id} does not exist on dev. Nothing more was changed.`);
  const before=`${r.data.name}: ${(r.data.features||[]).join(', ')}`;
  if(r.data.name===p.name&&sameSet(r.data.features,p.features)){say(`${id} already matches (${before}).`);continue;}
  // The revision in the filter makes this a no-op if the package changed since it was read.
  await db.rest(`panda_records?kind=eq.packages&id=eq.${id}&revision=eq.${r.revision}`,{method:'PATCH',body:{data:{...r.data,name:p.name,features:p.features},revision:r.revision+1,updated_at:new Date().toISOString()},headers:{Prefer:'return=minimal'}});
  say(`${id}: ${before}  ->  ${p.name}: ${p.features.join(', ')}`);
 }
 const after=await db.rest('panda_records?kind=eq.packages&select=id,data');
 if(!packagesMatch(after))stop('The packages do not match production after the update. Check them on the Packages page.');
 say('Dev packages now match production.');
});
