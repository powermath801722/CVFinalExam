import {createRequire} from 'module'; const require=createRequire(import.meta.url);
const {meta,load}=require('./common.cjs'); const cv=await require('/home/user/CVFinalExam/knowledge/_shared/load-opencv.cjs')();
const xf=(img,a,b)=>{const d=new Uint8ClampedArray(img.data.length);for(let i=0;i<d.length;i++)d[i]=(i&3)===3?255:img.data[i]*a+b;return {data:d,width:img.width,height:img.height};};
const pct=(arr,q)=>{const s=Float32Array.from(arr).sort();return s[Math.floor(q*(s.length-1))];};
function metrics(im,inv){ const T=[];const t=m=>(T.push(m),m);
 try{ const rgba=t(cv.matFromImageData(im)), g=t(new cv.Mat()); cv.cvtColor(rgba,g,cv.COLOR_RGBA2GRAY); if(inv) cv.bitwise_not(g,g);
  const s=t(new cv.Mat()); cv.resize(g,s,new cv.Size(128,128),0,0,cv.INTER_AREA);
  const k=t(cv.getStructuringElement(cv.MORPH_ELLIPSE,new cv.Size(13,13)));
  const o=t(new cv.Mat()); cv.morphologyEx(s,o,cv.MORPH_OPEN,k); const bg=t(new cv.Mat()); cv.GaussianBlur(o,bg,new cv.Size(0,0),8,8,cv.BORDER_REFLECT);
  const k2=t(cv.getStructuringElement(cv.MORPH_ELLIPSE,new cv.Size(25,25)));
  const e=t(new cv.Mat()); cv.dilate(s,e,k2); const env=t(new cv.Mat()); cv.GaussianBlur(e,env,new cv.Size(0,0),8,8,cv.BORDER_REFLECT);
  const gd=Array.from(g.data), b=Array.from(bg.data32F?.length?bg.data32F:bg.data), ev=Array.from(env.data);
  const p50=pct(gd,0.5), p99=pct(gd,0.99), bgMed=pct(b,0.5);
  const A=(pct(b,0.95)-pct(b,0.05))/Math.max(1,p99-p50);                          // background spread / signal range
  const envS=ev.map(v=>v-bgMed); const B=(pct(envS,0.95)-pct(envS,0.05))/Math.max(1,pct(envS,0.95)); // envelope relative drop
  return [A,B];
 } finally{T.forEach(m=>m.delete());}}
console.log('image | transform | A=bg spread/(p99−p50) | B=envelope relative drop');
for(const name of ['baseline_s1','dense_s1','sparse_s1','uneven-illumination_s1','very-noisy_s1','blurred_s1','brightfield-like_s1']){const s=load(name);
 for(const [lab,a,b] of [['I',1,0],['I+40',1,40],['0.6·I+40',0.6,40]]){const [A,B]=metrics(xf(s.img,a,b),name.startsWith('bright')); console.log(name,'|',lab,'|',A.toFixed(3),'|',B.toFixed(3));}}
