// Mixed-size synthetic: isolated small (r4) and large (r18) discs, plus touching pairs of each size. SYNTHETIC.
import {createRequire} from 'module'; const require=createRequire(import.meta.url);
const {evaluate}=await import('./validation.mjs');
const cv=await require('/home/user/CVFinalExam/knowledge/_shared/load-opencv.cjs')();
const W=512, lab=new Int32Array(W*W), img=new Float64Array(W*W).fill(20); let id=0;
const disc=(cx,cy,r)=>{id++; for(let y=Math.floor(cy-r);y<=cy+r;y++)for(let x=Math.floor(cx-r);x<=cx+r;x++){const p=y*W+x; if((x-cx)**2+(y-cy)**2<=r*r && !lab[p]){lab[p]=id;img[p]=170;}}};
for(let i=0;i<6;i++){disc(40+i*80,40,4); disc(40+i*80,110,18);}                    // isolated
for(let i=0;i<5;i++){disc(40+i*95,220,4); disc(40+i*95+7,220,4);}                   // touching small pairs (overlap 1px)
for(let i=0;i<4;i++){disc(60+i*120,330,18); disc(60+i*120+30,330,18);}              // touching large pairs (centre dist 30)
for(let i=0;i<4;i++){disc(60+i*120,440,10); disc(60+i*120+16,440,10);}              // touching medium pairs
let seed=7; const rnd=()=>{seed=(seed*1103515245+12345)%2147483648; return seed/2147483648;};
const data=new Uint8ClampedArray(W*W*4); for(let p=0;p<W*W;p++){const g=Math.sqrt(-2*Math.log(rnd()+1e-12))*Math.cos(2*Math.PI*rnd()); const v=img[p]+4*g; data[p*4]=data[p*4+1]=data[p*4+2]=v; data[p*4+3]=255;}
const C=JSON.parse(require('fs').readFileSync('/home/user/CVFinalExam/benchmarks/configs.json'));
const cfg=C.pipelines.find(p=>p.id==='otsu+dtws').config;
for(const v of ['spec','meyer','global_meyer','rescue_meyer']){ globalThis.WS_GLOBAL=v.startsWith('global'); globalThis.WS_RESCUE=v.startsWith('rescue'); globalThis.WS_MEYER=v.includes('meyer');
 const P=require(v==='spec'?'/home/user/CVFinalExam/js/vision/pipeline.js':'./pipeline_v2.cjs');
 for(const a of [0.4,0.7]){ const r=P.analyze(cv,{data,width:W,height:W},{...cfg,instance:{...cfg.instance,alpha:a}}); const e=evaluate(r.labels,lab,{});
 // per-group recall
 const grp=(lo,hi)=>{let m=0;for(const x of e.matched) if(x.r>=lo&&x.r<=hi) m++; return m+'/'+(hi-lo+1);};
 console.log(v.padEnd(7),'α',a,'count',r.count,'/',id,'objF1',e.objF1.toFixed(3),'merges',e.merges,'splits',e.splits,'| isolated(s+L)',grp(1,12),'small pairs',grp(13,22),'large pairs',grp(23,30),'medium pairs',grp(31,38));}}
