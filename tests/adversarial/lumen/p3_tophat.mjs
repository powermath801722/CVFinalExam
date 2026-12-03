// Top-hat approximations vs exact. node p3_tophat.mjs <mode: acc|time>
import {createRequire} from 'module'; const require=createRequire(import.meta.url);
const P=require('/home/user/CVFinalExam/js/vision/pipeline.js');
const {evaluate}=await import('./validation.mjs'); const {meta,load}=require('./common.cjs');
const cv=await require('/home/user/CVFinalExam/knowledge/_shared/load-opencv.cjs')();
const C=JSON.parse(require('fs').readFileSync('/home/user/CVFinalExam/benchmarks/configs.json'));
const origFn=cv.morphologyEx; const orig=(...a)=>origFn.apply(cv,a);
let MODE='exact';
function approxTophat(src,dst,kernel){
  const r=(kernel.rows-1)/2;
  if(MODE==='exact') return orig(src,dst,cv.MORPH_TOPHAT,kernel);
  const tmp=[]; const T=m=>(tmp.push(m),m);
  try{
    const bg=T(new cv.Mat());
    if(MODE.startsWith('down')){                    // background opening on a downsampled copy
      const f=+MODE.slice(4); const sw=Math.max(1,Math.round(src.cols/f)), sh=Math.max(1,Math.round(src.rows/f));
      const small=T(new cv.Mat()); cv.resize(src,small,new cv.Size(sw,sh),0,0,cv.INTER_AREA);
      const rs=Math.max(1,Math.round(r/f)); const k=T(cv.getStructuringElement(cv.MORPH_ELLIPSE,new cv.Size(2*rs+1,2*rs+1)));
      const os=T(new cv.Mat()); orig(small,os,cv.MORPH_OPEN,k);
      cv.resize(os,bg,new cv.Size(src.cols,src.rows),0,0,cv.INTER_LINEAR);
      cv.min(bg,src,bg);                             // background never above the image
    } else if(MODE.startsWith('iter')){            // repeated small ellipse: r = rk * n
      const rk=+MODE.slice(4); const n=Math.round(r/rk);
      const k=T(cv.getStructuringElement(cv.MORPH_ELLIPSE,new cv.Size(2*rk+1,2*rk+1)));
      orig(src,bg,cv.MORPH_OPEN,k,new cv.Point(-1,-1),n,cv.BORDER_CONSTANT,cv.morphologyDefaultBorderValue());
    } else if(MODE==='oct'){                       // alternating 3x3 cross / rect -> octagon of radius r
      const kc=T(cv.getStructuringElement(cv.MORPH_CROSS,new cv.Size(3,3))), kr=T(cv.getStructuringElement(cv.MORPH_RECT,new cv.Size(3,3)));
      src.copyTo(bg); for(let i=0;i<r;i++) cv.erode(bg,bg,i%2?kr:kc); for(let i=0;i<r;i++) cv.dilate(bg,bg,i%2?kc:kr);
    }
    cv.subtract(src,bg,dst);
  } finally { tmp.forEach(m=>m.delete()); }
}
cv.morphologyEx=function(src,dst,op,kernel,...rest){
  if(op===cv.MORPH_TOPHAT && kernel.rows>15) return approxTophat(src,dst,kernel);
  return orig(src,dst,op,kernel,...rest);
}; cv.morphologyEx.overloadTable=origFn.overloadTable;
const modes=['exact','down2','down4','iter5','iter3','oct'];
function tile(name,k){ const s=load(name); const W=512*k; const data=new Uint8ClampedArray(W*W*4), lab=new Int32Array(W*W);
  for(let ty=0;ty<k;ty++)for(let tx=0;tx<k;tx++){const off=(ty*k+tx)*1000;
   for(let y=0;y<512;y++){ data.set(s.img.data.subarray(y*2048,(y+1)*2048),((ty*512+y)*W+tx*512)*4);
     for(let x=0;x<512;x++){const v=s.lab[y*512+x]; lab[(ty*512+y)*W+tx*512+x]=v?v+off:0;}}}
  return {img:{data,width:W,height:W},lab,n:s.n*k*k}; }
const mode=process.argv[2];
if(mode==='time'){
  const cfg=C.pipelines.find(p=>p.id==='otsu+dtws').config;
  const big=tile('dense_s1',4); P.analyze(cv,big.img,cfg); // warm-up (heap growth bug)
  for(const m of modes){MODE=m; const ts=[];let r;
    for(let i=0;i<2;i++){ r=P.analyze(cv,big.img,cfg); ts.push(r.timings);}
    const bgt=Math.min(...ts.map(t=>t.background)), tot=Math.min(...ts.map(t=>t.total));
    const e=evaluate(r.labels,big.lab,{});
    console.log(m.padEnd(6),'2048² background ms',bgt.toFixed(0),'total ms',tot.toFixed(0),'count',r.count,'/',big.n,'objF1',e.objF1.toFixed(3),'heapMB',(cv.HEAPU8.length/2**20)|0);}
} else {
  const ids=C.pipelines.map(p=>p.id);
  console.log('mode   | Σ|Δcount| | mean dice vs exact | mean |Δarea|% matched | mean objF1 vs GT (100 runs) | min dice vs exact');
  const res={};
  for(const m of modes){MODE=m; let dc=0,dsum=0,dmin=1,n=0,aerr=[],f1=0;
    for(const name of Object.keys(meta)){ if(name.startsWith('brightfield')) continue; const s=load(name);
      for(const p of C.pipelines){ MODE='exact'; const ex=P.analyze(cv,s.img,p.config); MODE=m; const ap=P.analyze(cv,s.img,p.config);
        dc+=Math.abs(ap.count-ex.count); const e=evaluate(ap.labels,ex.labels,{}); dsum+=e.dice; dmin=Math.min(dmin,e.dice); n++;
        for(const mt of e.matched){const aa=ap.objects[mt.p-1].area, ae=ex.objects[mt.r-1].area; aerr.push(Math.abs(aa-ae)/ae*100);}
        f1+=evaluate(ap.labels,s.lab,{}).objF1; }}
    aerr.sort((a,b)=>a-b);
    console.log(m.padEnd(6),'|',dc,'|',(dsum/n).toFixed(4),'|',(aerr.reduce((a,b)=>a+b,0)/aerr.length).toFixed(2),'(p95',aerr[Math.floor(aerr.length*0.95)].toFixed(2)+')','|',(f1/n).toFixed(4),'|',dmin.toFixed(4), 'n',n);
  }
}
