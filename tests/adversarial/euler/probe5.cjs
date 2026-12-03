// Euler probe 5: watershed + minArea on touching discs; does a dropped instance leave mask pixels unlabelled? SYNTHETIC.
const ROOT=require('path').resolve(__dirname,'..','..','..');
const load=require(ROOT+'/knowledge/_shared/load-opencv.cjs');const P=require(ROOT+'/js/vision/pipeline.js');
const mk=(W,H,fn)=>{const d=new Uint8ClampedArray(W*H*4);for(let y=0;y<H;y++)for(let x=0;x<W;x++){const v=fn(x,y);const i=4*(y*W+x);d[i]=d[i+1]=d[i+2]=v;d[i+3]=255;}return{data:d,width:W,height:H};};
(async()=>{const cv=await load();
 const im=mk(100,60,(x,y)=>((x-30)**2+(y-30)**2<=400||(x-58)**2+(y-30)**2<=81)?255:0);
 let maskPx=0;for(let i=0;i<im.data.length;i+=4)if(im.data[i])maskPx++;
 for(const ma of [0,332,400]){const R=P.analyze(cv,im,{background:{method:'none'},denoise:{method:'none'},threshold:{method:'global',value:127},morphology:{openRadius:0,fillHoles:false,minArea:ma},instance:{method:'watershed',alpha:0.4,smoothSigma:1}});
  const lab=R.labels.reduce((s,v)=>s+(v?1:0),0);console.log('minArea',ma,'count',R.count,'areas',R.objects.map(o=>o.area).join('/'),'labelled',lab,'of mask',maskPx);}
})();
