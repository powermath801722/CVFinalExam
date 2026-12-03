import {createRequire} from 'module'; const require=createRequire(import.meta.url);
const P=require('/home/user/CVFinalExam/js/vision/pipeline.js');
const cv=await require('/home/user/CVFinalExam/knowledge/_shared/load-opencv.cjs')();
const W=256, data=new Uint8ClampedArray(W*W*4);
const inside=(x,y)=>((x-110)**2+(y-128)**2<=324)||((x-140)**2+(y-128)**2<=324);
for(let p=0;p<W*W;p++){const x=p%W,y=(p-x)/W;const v=inside(x,y)?170:20;data[p*4]=data[p*4+1]=data[p*4+2]=v;data[p*4+3]=255;}
for(const bg of ['tophat','none']) for(const a of [0.3,0.4,0.5,0.6,0.7,0.8]){
 const r=P.analyze(cv,{data,width:W,height:W},{background:{method:bg},instance:{method:'watershed',alpha:a,smoothSigma:1}});
 console.log('bg',bg,'α',a,'count',r.count,'areas',r.objects.map(o=>o.area).join(','));}
