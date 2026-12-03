import {createRequire} from 'module'; const require=createRequire(import.meta.url);
const P=require('/home/user/CVFinalExam/js/vision/pipeline.js'); const {meta,load}=require('./common.cjs');
const cv=await require('/home/user/CVFinalExam/knowledge/_shared/load-opencv.cjs')();
const xf=(img,a,b)=>{const d=new Uint8ClampedArray(img.data.length);for(let i=0;i<d.length;i++)d[i]=(i&3)===3?255:img.data[i]*a+b;return {data:d,width:img.width,height:img.height};};
console.log('image | transform | bgCV | noiseσ | lapVar | warnings');
for(const name of ['baseline_s1','uneven-illumination_s1','very-noisy_s1','brightfield-like_s1']){const s=load(name);const inv=name.startsWith('bright');
 for(const [lab,a,b] of [['I',1,0],['I+20',1,20],['I+60',1,60],['0.5·I',0.5,0],['0.5·I+60',0.5,60]]){
  const q=P.qualityMetrics(cv,xf(s.img,a,b),{invert:inv});
  console.log(name,'|',lab,'|',q.backgroundCV.toFixed(4),'|',q.noiseSigma.toFixed(2),'|',q.laplacianVar.toFixed(0),'|',q.warnings.length?q.warnings.map(w=>w.slice(0,30)).join('; '):'-');}}
// what the bgCV sees on uneven: objects lose 60% -> measure object-envelope ratio corner vs centre from labels
const s=load('uneven-illumination_s1'); const W=512; let c=[0,0],e=[0,0];
for(let p=0;p<W*W;p++){ if(!s.lab[p]) continue; const x=p%W,y=(p-x)/W; const r=Math.hypot(x-256,y-256); const v=s.img.data[p*4];
 if(r<120){c[0]+=v;c[1]++;} else if(r>300){e[0]+=v;e[1]++;}}
console.log('uneven: mean object intensity centre(r<120)=',(c[0]/c[1]).toFixed(1),' corner(r>300)=',(e[0]/e[1]).toFixed(1));
