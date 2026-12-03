// Euler probe 3: Gauss-digitised discs (x²+y²<=r², centre at pixel centre and at half-pixel) through the pipeline. SYNTHETIC.
const ROOT=require('path').resolve(__dirname,'..','..','..');
const load=require(ROOT+'/knowledge/_shared/load-opencv.cjs');const P=require(ROOT+'/js/vision/pipeline.js');
const plain={background:{method:'none'},denoise:{method:'none'},threshold:{method:'global',value:127},morphology:{openRadius:0,closeRadius:0,fillHoles:false,minArea:0,removeBorder:false},instance:{method:'cc'}};
const f=(x,n=3)=>(+x).toFixed(n);
(async()=>{const cv=await load();
 for(const off of [0,0.5]) for(const r of [3,5,8,10,15,20,40]){const S=2*r+20,c=S/2+off;const d=new Uint8ClampedArray(S*S*4);
  for(let y=0;y<S;y++)for(let x=0;x<S;x++){const v=((x-c)**2+(y-c)**2<=r*r)?255:0;const i=4*(y*S+x);d[i]=d[i+1]=d[i+2]=v;d[i+3]=255;}
  const o=P.analyze(cv,{data:d,width:S,height:S},plain).objects[0];
  console.log('off',off,'r',r,'A/πr²',f(o.area/(Math.PI*r*r),4),'P/2πr',f(o.perimeter/(2*Math.PI*r),4),'circ',f(o.circularity),'sol',f(o.solidity),'ecc',f(o.eccentricity),'cx-err',f(o.cx-c,4));}
})();
