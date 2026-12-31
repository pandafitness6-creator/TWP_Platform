// Answers one step of the client's intake questionnaire with demo answers, and goes on.
const VALUES={age:34,height:180,weight:84,neck_cm:39,waist_cm:92,experience_years:2,days_per_week:4,minutes_per_session:60,goal:'Lose fat and feel stronger'};
export const answer=v=>v.js(values=>{
 const f=document.querySelector('[data-intake]'),fire=e=>{e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));},seen=new Set();
 for(const e of [...f.querySelectorAll('input,select,textarea')]){
  if(e.disabled)continue;
  if(e.type==='radio'){if(seen.has(e.name))continue;seen.add(e.name);const all=[...f.querySelectorAll(`input[name="${CSS.escape(e.name)}"]`)];if(!all.some(x=>x.checked))(all.find(x=>/^(no|false|unknown)$/i.test(x.value))||all[0]).click();}
  else if(e.type==='checkbox'){const label=(e.closest('label')?.innerText||'');if(/none|consent|confirm|accurate|barbells|dumbbells|benches|core/i.test(label+e.name)&&!e.checked)e.click();}
  else if(e.tagName==='SELECT'){if(/sex/.test(e.name)){e.value='Male';fire(e);}else if(!e.value){e.selectedIndex=1;fire(e);}}
  else if(!e.value&&VALUES0(e,values)!=null){e.value=VALUES0(e,values);fire(e);}
 }
 function VALUES0(e,x){const k=e.name.split('.').at(-1);return x[k]??(e.type==='number'?null:null);}
},VALUES);
