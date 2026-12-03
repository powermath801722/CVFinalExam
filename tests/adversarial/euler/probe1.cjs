// Euler probe 1: shape descriptors on synthetic rendered shapes vs analytic values. SYNTHETIC data.
const ROOT=require('path').resolve(__dirname,'..','..','..');
const load=require(ROOT+'/knowledge/_shared/load-opencv.cjs');
const P=require(ROOT+'/js/vision/pipeline.js');
const plain={background:{method:'none'},denoise:{method:'none'},threshold:{method:'global',value:127},
  morphology:{openRadius:0,closeRadius:0,fillHoles:false,minArea:0,removeBorder:false},instance:{method:'cc'}};
function img(cv,W,H,draw){const m=new cv.Mat(H,W,cv.CV_8UC1,new cv.Scalar(0));draw(m);
  const d=new Uint8ClampedArray(W*H*4);for(let i=0;i<W*H;i++){d[4*i]=d[4*i+1]=d[4*i+2]=m.data[i];d[4*i+3]=255;}m.delete();return{data:d,width:W,height:H};}
const f=(x,n=3)=>x==null?'null':(+x).toFixed(n);
(async()=>{const cv=await load();
 const run=(im,c={})=>P.analyze(cv,im,{...plain,...c});
 const W=cv.Scalar.bind(null,255);
 console.log('--- discs: r, A/πr²-1, P/2πr-1, circ, ecc, AR, solidity, eqD/2r-1');
 for(const r of [1,2,3,5,10,20,50,100]){const S=2*r+21;const R=run(img(cv,S,S,m=>cv.circle(m,new cv.Point(S>>1,S>>1),r,new cv.Scalar(255),-1)));const o=R.objects[0];
  console.log(r,f(o.area/(Math.PI*r*r)-1,4),f(o.perimeter/(2*Math.PI*r)-1,4),f(o.circularity),f(o.eccentricity),f(o.aspectRatio),f(o.solidity),f(o.eqDiameter/(2*r)-1,4),'small='+o.small);}
 console.log('--- axis-aligned squares n: A, P (true 4n), circ (true π/4=0.785), solidity, extent, AR');
 for(const n of [1,2,3,5,10,20,50,100]){const S=n+20;const R=run(img(cv,S,S,m=>cv.rectangle(m,new cv.Point(10,10),new cv.Point(10+n-1,10+n-1),new cv.Scalar(255),-1)));const o=R.objects[0];
  console.log(n,o.area,f(o.perimeter),f(o.circularity),f(o.solidity),f(o.extent),f(o.aspectRatio),'cx',f(o.cx),'bbox',o.bbox.join(','));}
 console.log('--- squares side 40 rotated θ (fillPoly): A, P/(160)-1, circ, orientation');
 for(const th of [0,15,30,45]){const S=120,c=60,h=20,t=th*Math.PI/180;const pts=[[-h,-h],[h,-h],[h,h],[-h,h]].map(([x,y])=>[c+x*Math.cos(t)-y*Math.sin(t),c+x*Math.sin(t)+y*Math.cos(t)]);
  const R=run(img(cv,S,S,m=>{const pv=cv.matFromArray(4,1,cv.CV_32SC2,pts.flatMap(p=>[Math.round(p[0]),Math.round(p[1])]));const mv=new cv.MatVector();mv.push_back(pv);cv.fillPoly(m,mv,new cv.Scalar(255));pv.delete();mv.delete();}));const o=R.objects[0];
  console.log(th,o.area,f(o.perimeter/160-1,4),f(o.circularity),f(o.orientation,1));}
 console.log('--- ellipses a=60,b=30 at angle θ (cv.ellipse angle: +x toward +y in image coords): AR, ecc(true 0.866), orientation, A/πab-1');
 for(const th of [0,30,45,60,89,90,120,-30,135]){const S=200;const R=run(img(cv,S,S,m=>cv.ellipse(m,new cv.Point(100,100),new cv.Size(60,30),th,0,360,new cv.Scalar(255),-1)));const o=R.objects[0];
  console.log(th,f(o.aspectRatio),f(o.eccentricity),f(o.orientation,2),f(o.area/(Math.PI*1800)-1,4),'cx',f(o.cx,3),'cy',f(o.cy,3));}
 console.log('--- thin ellipse a=20,b=2 (AR true 10) and lines');
 {const R=run(img(cv,80,80,m=>cv.ellipse(m,new cv.Point(40,40),new cv.Size(20,2),0,0,360,new cv.Scalar(255),-1)));const o=R.objects[0];console.log('ell20x2',o.area,f(o.aspectRatio),f(o.eccentricity),f(o.solidity),f(o.circularity));}
 {const R=run(img(cv,40,40,m=>cv.line(m,new cv.Point(5,10),new cv.Point(30,10),new cv.Scalar(255),1)));const o=R.objects[0];console.log('hline26',o.area,'P',f(o.perimeter),f(o.aspectRatio),'ecc',f(o.eccentricity),'sol',f(o.solidity),'circ',f(o.circularity),'orient',o.orientation);}
 {const R=run(img(cv,40,40,m=>{cv.line(m,new cv.Point(5,30),new cv.Point(30,30),new cv.Scalar(255),1);cv.line(m,new cv.Point(5,5),new cv.Point(5,30),new cv.Scalar(255),1);}));const o=R.objects[0];console.log('L 1px',o.area,'P',f(o.perimeter),'sol',f(o.solidity),'circ',f(o.circularity));}
 {const R=run(img(cv,40,40,m=>{cv.rectangle(m,new cv.Point(5,25),new cv.Point(30,30),new cv.Scalar(255),-1);cv.rectangle(m,new cv.Point(5,5),new cv.Point(10,30),new cv.Scalar(255),-1);}));const o=R.objects[0];
   // pixel-hull solidity reference
   console.log('L 6px wide',o.area,'sol(polygon)',f(o.solidity),'circ',f(o.circularity));}
 console.log('--- tiny: 1 px, 2 px, 2x2, 3x3 plus');
 for(const [name,draw] of [['1px',m=>{m.data[5*20+5]=255}],['2px',m=>{m.data[5*20+5]=255;m.data[5*20+6]=255}],['2x2',m=>{for(const p of[105,106,125,126])m.data[p]=255}],['diag2',m=>{m.data[105]=255;m.data[126]=255}],['plus',m=>{for(const p of[106,125,126,127,146])m.data[p]=255}]]){
  const R=run(img(cv,20,20,draw));const o=R.objects[0];console.log(name,'A',o.area,'P',f(o.perimeter),'circ',f(o.circularity),'AR',f(o.aspectRatio),'ecc',f(o.eccentricity),'sol',f(o.solidity),'ext',f(o.extent),'orient',f(o.orientation,1),'small',o.small);}
 console.log('--- ring R=30 r=15 (fillHoles false / true)');
 for(const fh of [false,true]){const R=run(img(cv,100,100,m=>{cv.circle(m,new cv.Point(50,50),30,new cv.Scalar(255),-1);cv.circle(m,new cv.Point(50,50),15,new cv.Scalar(0),-1);}),{morphology:{...plain.morphology,fillHoles:fh}});const o=R.objects[0];
  console.log('fillHoles',fh,'A',o.area,'A/π(R²-r²)',f(o.area/(Math.PI*(900-225)),4),'P/2πR',f(o.perimeter/(2*Math.PI*30),4),'circ',f(o.circularity),'solidity',f(o.solidity),'pixelSol≈A/π900',f(o.area/(Math.PI*900)),'eqD',f(o.eqDiameter));}
 console.log('--- C-shape (open ring, 90° gap): solidity');
 {const R=run(img(cv,100,100,m=>cv.ellipse(m,new cv.Point(50,50),new cv.Size(30,30),0,45,315,new cv.Scalar(255),8)));const o=R.objects[0];console.log('C A',o.area,'sol',f(o.solidity),'circ',f(o.circularity));}
})();
