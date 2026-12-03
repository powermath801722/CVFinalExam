import {createRequire} from 'module'; const require=createRequire(import.meta.url);
const fs=require('fs'); const P=require('/home/user/CVFinalExam/js/vision/pipeline.js'); const {evaluate}=await import('../validation.mjs');
const cv=await require('/home/user/CVFinalExam/knowledge/_shared/load-opencv.cjs')();
const meta=JSON.parse(fs.readFileSync('raw/meta.json'));
for(const c of ['sparse_n2_ph50','sparse_n2_ph15','sparse_n5_ph15']) for(const bg of ['none','tophat']) for(const th of ['otsu','triangle']){ let f1=0,dsb=0,cnt=0,T=0,q;
 for(const s of [21,22,23]){const name=`${c}_s${s}`;const data=new Uint8ClampedArray(fs.readFileSync(`raw/${name}.rgba`));const lb=fs.readFileSync(`raw/${name}.lab`);const lab=new Int32Array(lb.buffer,lb.byteOffset,lb.length/4);
  const r=P.analyze(cv,{data,width:512,height:512},{background:{method:bg},threshold:{method:th}});const e=evaluate(r.labels,lab,{});f1+=e.objF1/3;dsb+=e.dsb/3;cnt+=r.count/3;T+=r.threshold/3;q=r.qc.foregroundFraction;}
 console.log(c.padEnd(15),bg.padEnd(6),th.padEnd(8),'objF1',f1.toFixed(3),'DSB',dsb.toFixed(3),'mean count',cnt.toFixed(1),'T',T.toFixed(0),'measured fgFrac(last seed)',(q*100).toFixed(2)+'%');}
// example-02 image through the pipeline
for(const n of [2]){ const W=256,data=new Uint8ClampedArray(W*W*4),lab=new Int32Array(W*W); let s=7>>>0; const rng=()=>(s=(s*1664525+1013904223)>>>0)/2**32;
 const g=new Float64Array(W*W); for(let i=0;i<W*W;i++) g[i]=Math.max(0,Math.min(255,30+(rng()+rng()+rng()-1.5)*30));
 for(let k=0;k<n;k++){const cx=20+(k*53)%216, cy=20+Math.floor(k*53/216)*30; for(let y=0;y<W;y++)for(let x=0;x<W;x++) if((x-cx)**2+(y-cy)**2<=64){g[y*W+x]=170;lab[y*W+x]=k+1;}}
 for(let i=0;i<W*W;i++){data[i*4]=data[i*4+1]=data[i*4+2]=Math.round(g[i]);data[i*4+3]=255;}
 for(const bg of ['none','tophat']) for(const th of ['otsu','triangle']){const r=P.analyze(cv,{data,width:W,height:W},{background:{method:bg},threshold:{method:th}});const e=evaluate(r.labels,lab,{});
  console.log('example02 n2      ',bg.padEnd(6),th.padEnd(8),'objF1',e.objF1.toFixed(3),'DSB',e.dsb.toFixed(3),'count',r.count,'T',r.threshold,'fgFrac',(r.qc.foregroundFraction*100).toFixed(2)+'%');}}
