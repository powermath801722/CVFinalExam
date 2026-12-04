// Lumen N7 review measurements. All images SYNTHETIC (generated here, seeded PRNG).
const R = require('node:path').resolve(__dirname, '../../..') + '/';
const loadOpenCV = require(R + 'knowledge/_shared/load-opencv.cjs');
const P = require(R + 'js/vision/pipeline.js');
function mulberry32(s){return()=>{s|=0;s=(s+0x6D2B79F5)|0;let t=Math.imul(s^(s>>>15),1|s);t=(t+Math.imul(t^(t>>>7),61|t))^t;return((t^(t>>>14))>>>0)/4294967296;};}
function gauss(r){return (r()+r()+r()+r()-2)*Math.sqrt(3);}
// nuclei-like scene: discs radius rad on a grid, contrast c, noise sd, size W
function scene(W, H, {rad, pitch, fg=200, bg=40, sd=0, seed=1, rgb=[1,1,1]}){
  const r=mulberry32(seed), d=new Uint8ClampedArray(W*H*4);
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){const dx=(x%pitch)-pitch/2, dy=(y%pitch)-pitch/2;
    let v=(dx*dx+dy*dy<=rad*rad?fg:bg)+(sd?sd*gauss(r):0); const j=(y*W+x)*4;
    d[j]=v*rgb[0];d[j+1]=v*rgb[1];d[j+2]=v*rgb[2];d[j+3]=255;}
  return {data:d,width:W,height:H};
}
const med=a=>{const s=[...a].sort((x,y)=>x-y);return s[s.length>>1];};
(async()=>{
  const cv=await loadOpenCV(); const out={};
  // 1 defaults and normalisation edge cases
  const n=[]; out.defaults=P.normalizeEdgeOptions();
  out.clamp=P.normalizeEdgeOptions({blurKsize:32,low:600,high:-5,maxSide:63.4,blurSigma:11},n); out.clampNotes=n;
  const n2=[]; out.ksize2=P.normalizeEdgeOptions({blurKsize:2.4},n2); out.ksize2notes=n2;
  // 2 OpenCV's own handling of low>high (pipeline swaps; does cv.Canny already?)
  { const img=scene(256,256,{rad:30,pitch:64,sd:12,seed:3}); const t=P.scope();
    try{const m=t(cv.matFromImageData(img)),g=t(new cv.Mat()),b=t(new cv.Mat()),e1=t(new cv.Mat()),e2=t(new cv.Mat());
      cv.cvtColor(m,g,cv.COLOR_RGBA2GRAY);cv.GaussianBlur(g,b,new cv.Size(5,5),0,0,cv.BORDER_DEFAULT);
      cv.Canny(b,e1,150,50,3,false);cv.Canny(b,e2,50,150,3,false);
      let d=0;for(let i=0;i<e1.data.length;i++)if(e1.data[i]!==e2.data[i])d++; out.rawCannySwapDiffPx=d;}finally{t.free();} }
  // 3 grey conversion vs colour channel (fluorescence rendered as pure R/G/B)
  out.channel={};
  for(const [name,rgb] of [['grey',[1,1,1]],['red',[1,0,0]],['green',[0,1,0]],['blue',[0,0,1]]]){
    const img=scene(512,512,{rad:14,pitch:48,fg:200,bg:20,sd:4,seed:5,rgb});
    const r=P.edgeDetect(cv,img,{thumbnails:false}); out.channel[name]=+(100*r.edgeFraction).toFixed(3);
  }
  // 4 order: resize→blur (pipeline) vs blur→resize vs blur(σ·s)→resize. 4096² input, maxSide 2048 and 1024
  out.order=[];
  for(const sd of [0,20,40]){
    const W=4096; const img=scene(W,W,{rad:40,pitch:128,sd,seed:11});
    for(const maxSide of [2048,1024]){
      const s=W/maxSide;
      const pipe=P.edgeDetect(cv,img,{maxSide,thumbnails:false});
      const t=P.scope(); let alt={};
      try{const m=t(cv.matFromImageData(img)),g=t(new cv.Mat());cv.cvtColor(m,g,cv.COLOR_RGBA2GRAY);
        for(const [key,ks,sig] of [['blur5ThenResize',5,0],['blurScaledThenResize',0,1.1*s]]){
          const b=t(new cv.Mat()),sm=t(new cv.Mat()),e=t(new cv.Mat());
          cv.GaussianBlur(g,b,new cv.Size(ks,ks),sig,sig,cv.BORDER_DEFAULT);
          cv.resize(b,sm,new cv.Size(maxSide,maxSide),0,0,cv.INTER_AREA);
          cv.Canny(sm,e,50,150,3,false); alt[key]=new Uint8Array(e.data);}
      }finally{t.free();}
      const agree=(a,b,w)=>{ // fraction of a's edge px with a b edge px within 1 px (Chebyshev)
        let n=0,h=0;for(let i=0;i<a.length;i++)if(a[i]){n++;const x=i%w,y=(i/w)|0;let f=0;
          for(let yy=y-1;yy<=y+1&&!f;yy++)for(let xx=x-1;xx<=x+1;xx++)if(xx>=0&&yy>=0&&xx<w&&yy<w&&b[yy*w+xx]){f=1;break;}h+=f;}return n?h/n:1;};
      const cnt=a=>a.reduce((s,v)=>s+(v?1:0),0);
      const row={sd,maxSide,scale:s,pipeFrac:+(100*pipe.edgeFraction).toFixed(3)};
      for(const k in alt){row[k+'Frac']=+(100*cnt(alt[k])/(maxSide*maxSide)).toFixed(3);
        row[k+'_pipeIn1px']=+agree(pipe.edges,alt[k],maxSide).toFixed(3);row[k+'_in1pxOfPipe']=+agree(alt[k],pipe.edges,maxSide).toFixed(3);
        let same=0;for(let i=0;i<alt[k].length;i++)if(alt[k][i]===pipe.edges[i])same++;row[k+'_pixelIdentical']=+(same/alt[k].length).toFixed(5);}
      // truth: outline length of discs at analysed scale ≈ number of discs * 2πr/s
      row.truthFracApprox=+(100*((W/128)**2*2*Math.PI*40/s)/(maxSide*maxSide)).toFixed(3);
      out.order.push(row);
    }
  }
  // 5 thumbnail faithfulness for the Canny step at large sizes
  out.thumb=[];
  for(const W of [512,2048]){
    const img=scene(W,W,{rad:Math.round(W/40),pitch:Math.round(W/8),sd:6,seed:2});
    const r=P.edgeDetect(cv,img,{});
    const c=r.steps.canny.data; let nz=0,mx=0,sum=0,cntPx=0;
    for(let j=0;j<c.length;j+=4){if(c[j]){nz++;sum+=c[j];} if(c[j]>mx)mx=c[j]; cntPx++;}
    out.thumb.push({W,thumb:[r.steps.canny.width,r.steps.canny.height],edgeFracFull:+(100*r.edgeFraction).toFixed(2),
      thumbNonzeroFrac:+(100*nz/cntPx).toFixed(2),thumbMax:mx,thumbMeanOfNonzero:+(sum/Math.max(1,nz)).toFixed(1),
      thumbMeanAll:+(sum/cntPx).toFixed(2), expectedMeanAll:+(255*r.edgeFraction).toFixed(2)});
  }
  // 6 timings (median of 7, Node, single-threaded Wasm)
  out.timings=[];
  for(const [W,H] of [[512,512],[2048,1536],[4032,3024]]){
    const img=scene(W,H,{rad:20,pitch:64,sd:10,seed:4});
    for(const th of [true,false]){
      const runs=[];for(let i=0;i<7;i++)runs.push(P.edgeDetect(cv,img,{thumbnails:th}).timings);
      const row={size:`${W}x${H}`,thumbnails:th};for(const k of ['read','cvtColor','resize','blur','canny','thumbnails','total'])row[k]=+med(runs.map(r=>r[k])).toFixed(1);
      out.timings.push(row);}
  }
  console.log(JSON.stringify(out,null,1));
})();
