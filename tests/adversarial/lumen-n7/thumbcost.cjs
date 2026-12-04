const R=require('node:path').resolve(__dirname,'../../..')+'/';const cv0=require(R+'knowledge/_shared/load-opencv.cjs');
(async()=>{const cv=await cv0();const now=()=>performance.now();
for(const [W,H] of [[512,512],[2048,1536],[4032,3024]]){
 const row={size:W+'x'+H};
 for(const [k,type] of [['rgba',cv.CV_8UC4],['gray',cv.CV_8UC1]]){
  const m=new cv.Mat(H,W,type,new cv.Scalar(90,90,90,255)),s=new cv.Mat(),r=new cv.Mat();const ts=[];
  const f=Math.min(1,160/Math.max(W,H));
  for(let i=0;i<7;i++){const t0=now();cv.resize(m,s,new cv.Size(Math.round(W*f),Math.round(H*f)),0,0,cv.INTER_AREA);
   if(type===cv.CV_8UC1)cv.cvtColor(s,r,cv.COLOR_GRAY2RGBA);new Uint8ClampedArray((type===cv.CV_8UC1?r:s).data);ts.push(now()-t0);}
  ts.sort((a,b)=>a-b);row[k]=+ts[3].toFixed(1);m.delete();s.delete();r.delete();}
 console.log(JSON.stringify(row));}})();
