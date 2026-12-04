const rows=require('./sweep.json');const f=x=>(100*x).toFixed(1);
const conds=[...new Set(rows.map(r=>r.c))];
for(const k of [1,3,5,7,9]){console.log('\n## k='+k+'  edge% (F2)');
 const LH=[...new Set(rows.map(r=>r.lo+'/'+r.hi))];console.log(['cond',...LH].join(' | '));
 for(const c of conds)console.log([c,...LH.map(t=>{const r=rows.find(r=>r.c===c&&r.k===k&&r.lo+'/'+r.hi===t);return f(r.ef)+' ('+r.F.toFixed(2)+')'})].join(' | '));}
console.log('\n## best F2 per condition');
for(const c of conds){const b=rows.filter(r=>r.c===c).sort((a,b)=>b.F-a.F)[0];console.log(c,b.k,b.lo,b.hi,'F',b.F.toFixed(3),'P',b.P.toFixed(3),'R',b.R.toFixed(3),'ef',f(b.ef));}
console.log('\n## mean F2 over 10 conditions per setting, top 12');
const g={};for(const r of rows){const key=r.k+' '+r.lo+'/'+r.hi;(g[key]??=[]).push(r)}
const m=Object.entries(g).map(([k,a])=>[k,a.reduce((s,r)=>s+r.F,0)/a.length,Math.min(...a.map(r=>r.F)),a.reduce((s,r)=>s+r.P,0)/a.length,a.reduce((s,r)=>s+r.R,0)/a.length]).sort((a,b)=>b[1]-a[1]);
for(const x of m.slice(0,12))console.log(x[0],'meanF',x[1].toFixed(3),'minF',x[2].toFixed(3),'P',x[3].toFixed(3),'R',x[4].toFixed(3));
console.log('ref 5 50/150',m.find(x=>x[0]==='5 50/150').map(v=>typeof v==='number'?v.toFixed(3):v).join(' '));
console.log('canny ms median',rows.map(r=>r.ms).sort((a,b)=>a-b)[rows.length>>1].toFixed(2));
