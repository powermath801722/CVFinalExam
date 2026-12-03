import {createRequire} from 'module'; const require=createRequire(import.meta.url);
const P=require('./pipeline_dbg2.cjs'); globalThis.DBG=1; globalThis.WS_MEYER=process.argv[2]==='meyer';
const cv=await require('/home/user/CVFinalExam/knowledge/_shared/load-opencv.cjs')();
const W=256, data=new Uint8ClampedArray(W*W*4);
const inside=(x,y)=>((x-110)**2+(y-128)**2<=324)||((x-140)**2+(y-128)**2<=324);
for(let p=0;p<W*W;p++){const x=p%W,y=(p-x)/W;const v=inside(x,y)?170:20;data[p*4]=data[p*4+1]=data[p*4+2]=v;data[p*4+3]=255;}
for(const a of [0.4,0.6,0.7]){ console.log('α',a); let r; try { r=P.analyze(cv,{data,width:W,height:W},{background:{method:'none'},instance:{method:'watershed',alpha:a,smoothSigma:1}}); } catch(e){ console.log("ERR",e.message,e.stage); continue;} console.log('  final count',r.count,r.objects.map(o=>o.area+'@'+o.cx.toFixed(0)).join(' '));}
