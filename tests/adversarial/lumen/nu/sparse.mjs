import {createRequire} from 'module'; const require=createRequire(import.meta.url);
const fs=require('fs'); const P=require('/home/user/CVFinalExam/js/vision/pipeline.js'); const {evaluate}=await import('../validation.mjs');
const cv=await require('/home/user/CVFinalExam/knowledge/_shared/load-opencv.cjs')();
const meta=JSON.parse(fs.readFileSync('raw/meta.json'));
console.log('SYNTHETIC tuning seeds 21-23; mean over 3 seeds: true FG% | bg | Otsu objF1/DSB/dice (T) | Triangle objF1/DSB/dice (T)');
for(const n of [1,2,3,5,8,15]) for(const bg of ['none','tophat']){ const acc={otsu:[0,0,0,0],triangle:[0,0,0,0]}; let fg=0;
 for(const s of [21,22,23]){const name=`sparse_n${n}_s${s}`, e=meta[name]; const data=new Uint8ClampedArray(fs.readFileSync(`raw/${name}.rgba`));
  const lb=fs.readFileSync(`raw/${name}.lab`); const lab=new Int32Array(lb.buffer,lb.byteOffset,lb.length/4); fg+=lab.reduce((a,v)=>a+(v?1:0),0)/lab.length/3;
  for(const th of ['otsu','triangle']){const r=P.analyze(cv,{data,width:e.w,height:e.h},{background:{method:bg},threshold:{method:th}}); const ev=evaluate(r.labels,lab,{});
   const a=acc[th]; a[0]+=ev.objF1/3; a[1]+=ev.dsb/3; a[2]+=ev.dice/3; a[3]+=r.threshold/3;}}
 const f=a=>`${a[0].toFixed(3)}/${a[1].toFixed(3)}/${a[2].toFixed(3)} (T${a[3].toFixed(0)})`;
 console.log(`n${n}`.padEnd(4),(fg*100).toFixed(2)+'%','|',bg.padEnd(6),'|',f(acc.otsu),'|',f(acc.triangle));}
