// Euler probe 4: downsampling scale, calibration, intensity, border, morphology ops, minArea/removeBorder. SYNTHETIC.
const ROOT=require('path').resolve(__dirname,'..','..','..');
const load=require(ROOT+'/knowledge/_shared/load-opencv.cjs');const P=require(ROOT+'/js/vision/pipeline.js');
const plain={background:{method:'none'},denoise:{method:'none'},threshold:{method:'global',value:127},morphology:{openRadius:0,closeRadius:0,fillHoles:false,minArea:0,removeBorder:false},instance:{method:'cc'}};
const M=(a,b)=>({...plain,...b,morphology:{...plain.morphology,...(b&&b.morphology)},...a});
const f=(x,n=3)=>(+x).toFixed(n);
function mk(W,H,fn){const d=new Uint8ClampedArray(W*H*4);for(let y=0;y<H;y++)for(let x=0;x<W;x++){const v=fn(x,y);const i=4*(y*W+x);d[i]=d[i+1]=d[i+2]=v;d[i+3]=255;}return{data:d,width:W,height:H};}
(async()=>{const cv=await load();const run=(im,c)=>P.analyze(cv,im,c||plain);
 // Downsampling: disc r=40 at (200.5? no) centre (150,100) in 600x400, intensity 200 inside
 const disc=(W,H,cx,cy,r,v)=>mk(W,H,(x,y)=>((x-cx)**2+(y-cy)**2<=r*r)?v:0);
 const big=disc(600,400,150,100,40,200);
 const full=run(big).objects[0];
 for(const ms of [600,300,200,150]){const R=run(big,{...plain,maxSide:ms,threshold:{method:'global',value:99}});const o=R.objects[0];
  console.log('maxSide',ms,'WxH',R.width+'x'+R.height,'scale',R.scale,'A',f(o.area,1),'(full',full.area+')','P',f(o.perimeter,2),'(full',f(full.perimeter,2)+')','eqD',f(o.eqDiameter,2),'cx',f(o.cx,3),'cy',f(o.cy,3),'(true 150,100)','bbox',o.bbox.map(v=>f(v,1)).join(','),'(full',full.bbox.join(',')+')','II',f(o.integratedIntensity,0),'(full',full.integratedIntensity+')','mean',f(o.meanIntensity,1),'circ',f(o.circularity),'small',o.small);}
 // anisotropic rounding of scale
 {const R=run(mk(3001,1001,()=>0),{...plain,maxSide:2048});console.log('3001x1001 maxSide2048 ->',R.width+'x'+R.height,'scale',f(R.scale,5),'x-scale',f(3001/R.width,5),'y-scale',f(1001/R.height,5));}
 // calibration
 {const R=run(big,{...plain,calibration:{umPerPixel:0.25}});const o=R.objects[0];console.log('calib 0.25: areaUm2',o.areaUm2,'=A*s²',o.area*0.0625,'perimUm',f(o.perimeterUm),'eqDUm',f(o.eqDiameterUm),'eqD*s',f(o.eqDiameter*0.25));}
 {const R=run(big,{...plain,maxSide:300,threshold:{method:'global',value:99},calibration:{umPerPixel:0.25}});const o=R.objects[0];console.log('calib+ds: areaUm2',f(o.areaUm2,2),'vs full',full.area*0.0625,'eqDUm',f(o.eqDiameterUm,3),'vs 2r*s=20 (≈',f(Math.sqrt(4*full.area/Math.PI)*0.25,3),')');}
 // border
 {const R=run(disc(100,100,5,50,15,255));const o=R.objects[0];console.log('border disc: touches',o.touchesBorder,'A',o.area,'bbox',o.bbox.join(','));
  const R2=run(disc(100,100,5,50,15,255),M({},{morphology:{removeBorder:true}}));console.log('removeBorder cc count',R2.count);
  const R3=run(disc(100,100,5,50,15,255),M({instance:{method:'watershed',alpha:0.4,smoothSigma:1}},{morphology:{removeBorder:true}}));console.log('removeBorder ws count',R3.count);}
 // opening radii (ellipse SE): which widths survive
 for(const r of [1,2,3]){const sizes=[];for(let w=1;w<=2*r+2;w++)sizes.push(w);
  const im=mk(200,60,(x,y)=>{let xx=5;for(const w of sizes){if(x>=xx&&x<xx+w&&y>=10&&y<50)return 255;xx+=w+8;}return 0;});
  const R=run(im,M({},{morphology:{openRadius:r}}));const ws=R.objects.map(o=>o.bbox[2]);
  console.log('open r='+r,'vertical bars widths',sizes.join(','),'-> surviving widths',ws.join(','));
  const sp=run(mk(40,40,(x,y)=>((x===10&&y===10)||((x-25)**2+(y-25)**2<=64))?255:0),M({},{morphology:{openRadius:r}}));console.log('   speck+disc r8 count',sp.count,'disc A',sp.objects.map(o=>o.area).join(','));}
 {const k=cv.getStructuringElement(cv.MORPH_ELLIPSE,new cv.Size(3,3));console.log('3x3 ellipse SE',Array.from(k.data).join(''));k.delete();
  const k5=cv.getStructuringElement(cv.MORPH_ELLIPSE,new cv.Size(5,5));console.log('5x5 ellipse SE',Array.from(k5.data).join(''));k5.delete();}
 // closing bridges gap
 for(const g of [1,2,3,4,5]){const R=run(mk(80,40,(x,y)=>(y>=10&&y<30&&((x>=5&&x<30)||(x>=30+g&&x<55+g)))?255:0),M({},{morphology:{closeRadius:2}}));console.log('close r=2 gap',g,'count',R.count);}
 // fillHoles: hole 8-connected to outside via diagonal only
 {const im=mk(30,30,(x,y)=>{const ring=(x>=5&&x<=15&&y>=5&&y<=15)&&!(x>=7&&x<=13&&y>=7&&y<=13);return ring?255:0;});
  const R=run(im,M({},{morphology:{fillHoles:true}}));console.log('fillHoles closed square ring 11x11 wall2: A',R.objects[0].area,'(expect 121)');
  const im2=mk(30,30,(x,y)=>{const ring=(x>=5&&x<=15&&y>=5&&y<=15)&&!(x>=7&&x<=13&&y>=7&&y<=13)&&!(x>=15&&y===10)&&!(x===16);return ring?255:0;});
  const R2=run(im2,M({},{morphology:{fillHoles:true}}));console.log('fillHoles ring with 1-px gap in wall? A',R2.objects.map(o=>o.area).join(','));
  // two disjoint touching objects enclosing background: 4 squares around a gap
  const im3=mk(40,40,(x,y)=>((x>=5&&x<35&&y>=5&&y<35)&&!(x>=15&&x<25&&y>=15&&y<25))?255:0);const R3=run(im3,M({},{morphology:{fillHoles:false}}));console.log('ring holes kept when fillHoles false A',R3.objects[0].area,'(900-100=800)');}
 // minArea applied at component level and then on watershed instances
 {const im=mk(100,60,(x,y)=>{const a=(x-30)**2+(y-30)**2<=400,b=(x-58)**2+(y-30)**2<=36;return(a||b)?255:0;});
  for(const ma of [0,50,150]){const Rc=run(im,M({},{morphology:{minArea:ma}}));const Rw=run(im,M({instance:{method:'watershed',alpha:0.4,smoothSigma:1}},{morphology:{minArea:ma}}));
   const mask=a=>a.reduce((s,v)=>s+(v?1:0),0);
   console.log('minArea',ma,'cc areas',Rc.objects.map(o=>o.area).join('/'),'| ws areas',Rw.objects.map(o=>o.area).join('/'),'labelled px',mask(Rw.labels),'cc px',mask(Rc.labels));}}
})();
