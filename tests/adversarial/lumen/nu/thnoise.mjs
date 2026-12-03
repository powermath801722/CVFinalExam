import {createRequire} from 'module'; const require=createRequire(import.meta.url);
const fs=require('fs'); const P=require('/home/user/CVFinalExam/js/vision/pipeline.js'); const {evaluate}=await import('../validation.mjs');
const cv=await require('/home/user/CVFinalExam/knowledge/_shared/load-opencv.cjs')();
const meta=JSON.parse(fs.readFileSync('raw/meta.json'));
function smoothTophat(data,sig){ // I - open_oct(G_sig(I)), clamped; returns RGBA
 const T=[];const t=m=>(T.push(m),m); try{ const rgba=t(cv.matFromImageData({data,width:512,height:512})),g=t(new cv.Mat());cv.cvtColor(rgba,g,cv.COLOR_RGBA2GRAY);
 const s=t(new cv.Mat());cv.GaussianBlur(g,s,new cv.Size(0,0),sig,sig,cv.BORDER_REFLECT);
 const kc=t(cv.getStructuringElement(cv.MORPH_CROSS,new cv.Size(3,3))),kr=t(cv.getStructuringElement(cv.MORPH_RECT,new cv.Size(3,3)));
 for(let i=0;i<25;i++)cv.erode(s,s,i%2?kr:kc); for(let i=0;i<25;i++)cv.dilate(s,s,i%2?kc:kr);
 const o=t(new cv.Mat());cv.subtract(g,s,o); const out=new Uint8ClampedArray(512*512*4); for(let p=0;p<512*512;p++){out[p*4]=out[p*4+1]=out[p*4+2]=o.data[p];out[p*4+3]=255;} return out;} finally{T.forEach(m=>m.delete());}}
console.log('SYNTHETIC tuning seeds 21-23, pipeline',P.VERSION,'otsu+dtws; mean objF1 / DSB / dice');
for(const c of ['f60_ph50x','f60_ph15x','f00_ph50x','f60_base','f00_base']){ const acc={}; let pz=0;
 for(const sd of [21,22,23]){const name=`${c}_s${sd}`; const data=new Uint8ClampedArray(fs.readFileSync(`raw/${name}.rgba`)); const lb=fs.readFileSync(`raw/${name}.lab`); const lab=new Int32Array(lb.buffer,lb.byteOffset,lb.length/4);
  let z=0;for(let p=0;p<data.length;p+=4)if(data[p]===0)z++; pz+=z/262144*100/3;
  const runs={none:[data,'none'],tophat:[data,'tophat'],'tophat(Gσ2 est.)':[smoothTophat(data,2),'none']};
  for(const [k,[d,bg]] of Object.entries(runs)){const r=P.analyze(cv,{data:d,width:512,height:512},{background:{method:bg}});const e=evaluate(r.labels,lab,{});
   const a=acc[k]??=[0,0,0];a[0]+=e.objF1/3;a[1]+=e.dsb/3;a[2]+=e.dice/3;}}
 console.log(c.padEnd(10),'pctZero',pz.toFixed(2)+'%','|',Object.entries(acc).map(([k,a])=>`${k}: ${a.map(x=>x.toFixed(3)).join('/')}`).join(' | '));}
