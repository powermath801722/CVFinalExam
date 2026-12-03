// Euler probe 2: candidate fix for solidity (pixel/pixel) and circularity alternatives. SYNTHETIC.
const ROOT=require('path').resolve(__dirname,'..','..','..');
const load=require(ROOT+'/knowledge/_shared/load-opencv.cjs');
const f=(x,n=3)=>(+x).toFixed(n);
(async()=>{const cv=await load();
 function meas(S,draw){const m=new cv.Mat(S,S,cv.CV_8UC1,new cv.Scalar(0));draw(m);const A=cv.countNonZero(m);
  const cs=new cv.MatVector(),h=new cv.Mat();cv.findContours(m,cs,h,cv.RETR_EXTERNAL,cv.CHAIN_APPROX_NONE);
  let best=null,ba=-1;for(let i=0;i<cs.size();i++){const c=cs.get(i);const a=cv.contourArea(c);if(a>ba){if(best)best.delete();best=c;ba=a;}else c.delete();}
  const Pp=cv.arcLength(best,true);const hull=new cv.Mat();cv.convexHull(best,hull,false,true);const hA=cv.contourArea(hull);
  const hm=new cv.Mat(S,S,cv.CV_8UC1,new cv.Scalar(0));const hv=new cv.MatVector();hv.push_back(hull);cv.drawContours(hm,hv,0,new cv.Scalar(255),-1);const hPix=cv.countNonZero(hm);
  const r={A,cA:ba,P:Pp,solPoly:ba/hA,solPix:A/hPix,circPix:4*Math.PI*A/Pp**2,circPoly:4*Math.PI*ba/Pp**2};
  [m,cs,h,best,hull,hm,hv].forEach(x=>x.delete());return r;}
 console.log('shape | A | solidity poly/poly (current) | solidity pixel/hull-raster (proposed) | circ pixelA (current) | circ polygonA');
 for(const r of [3,5,10,20,50]){const o=meas(2*r+21,m=>cv.circle(m,new cv.Point(r+10,r+10),r,new cv.Scalar(255),-1));console.log('disc r='+r,o.A,f(o.solPoly),f(o.solPix),f(o.circPix),f(o.circPoly));}
 for(const n of [5,10,20,50]){const o=meas(n+20,m=>cv.rectangle(m,new cv.Point(10,10),new cv.Point(9+n,9+n),new cv.Scalar(255),-1));console.log('square '+n,o.A,f(o.solPoly),f(o.solPix),f(o.circPix),f(o.circPoly),'(true circ 0.785)');}
 {const o=meas(100,m=>{cv.circle(m,new cv.Point(50,50),30,new cv.Scalar(255),-1);cv.circle(m,new cv.Point(50,50),15,new cv.Scalar(0),-1);});console.log('ring 30/15',o.A,f(o.solPoly),f(o.solPix),'(true 0.75)');}
 {const o=meas(40,m=>{cv.line(m,new cv.Point(5,30),new cv.Point(30,30),new cv.Scalar(255),1);cv.line(m,new cv.Point(5,5),new cv.Point(5,30),new cv.Scalar(255),1);});console.log('L 1px',o.A,f(o.solPoly,4),f(o.solPix));}
 {const o=meas(40,m=>{cv.rectangle(m,new cv.Point(5,25),new cv.Point(30,30),new cv.Scalar(255),-1);cv.rectangle(m,new cv.Point(5,5),new cv.Point(10,30),new cv.Scalar(255),-1);});console.log('L 6px (true continuum 276/(26²-20²/2)=',f(276/(676-200)),')',o.A,f(o.solPoly),f(o.solPix));}
 {const o=meas(200,m=>cv.ellipse(m,new cv.Point(100,100),new cv.Size(60,30),30,0,360,new cv.Scalar(255),-1));console.log('ellipse 60x30@30',o.A,f(o.solPoly),f(o.solPix));}
})();
