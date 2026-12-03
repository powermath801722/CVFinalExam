import {createRequire} from 'module'; const require=createRequire(import.meta.url);
const P=require('/home/user/CVFinalExam/js/vision/pipeline.js'); const cv=await require('/home/user/CVFinalExam/knowledge/_shared/load-opencv.cjs')();
// C rounding: uniform 100 field, centre pixel 106, block 51
const m=new cv.Mat(101,101,cv.CV_8UC1,new cv.Scalar(100)); m.data[50*101+50]=106; const b=new cv.Mat();
for(const C of [-5,-5.5,-6,-6.5]){cv.adaptiveThreshold(m,b,255,cv.ADAPTIVE_THRESH_MEAN_C,cv.THRESH_BINARY,51,C); console.log('C',C,'pixel 106 vs local mean≈100.0 → fg',b.data[50*101+50]===255);}
m.delete(); b.delete();
// fresh heap: first run at 2048² (tile of dense sample)
const {load}=require('./common.cjs'); const s=load('dense_s1'); const W=2048,data=new Uint8ClampedArray(W*W*4);
for(let ty=0;ty<4;ty++)for(let tx=0;tx<4;tx++)for(let y=0;y<512;y++)data.set(s.img.data.subarray(y*2048,(y+1)*2048),((ty*512+y)*W+tx*512)*4);
console.log('heap before MB',cv.HEAPU8.length/2**20);
const r=P.analyze(cv,{data,width:W,height:W},{}); console.log('first 2048² run: count',r.count,'(expected 1440) total ms',r.timings.total.toFixed(0),'background ms',r.timings.background.toFixed(0),'heap after MB',cv.HEAPU8.length/2**20);
