// Extra probes (SYNTHETIC): contact-boundary recall, closed-region count, localisation, L2gradient, auto-sigma check.
const {fs,DIR,loadOpenCV,decodePng,labelsOf,boundary,distTo,canny,score}=require('./lib.cjs');
(async()=>{const cv=await loadOpenCV();
const ld=c=>{const p=decodePng(fs.readFileSync(DIR+c+'_s1.png'));const L=labelsOf(decodePng(fs.readFileSync(DIR+c+'_s1_labels.png')));return{g:p.data,L,w:p.w,h:p.h}};
function contact(L,w,h){const C=new Uint8Array(w*h);for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){const i=y*w+x,l=L[i];if(!l)continue;for(const j of[i-1,i+1,i-w,i+w])if(L[j]&&L[j]!==l)C[i]=1;}return C}
function regions(cv,E,w,h){// closed regions = connected components of non-edge pixels (4-conn) not touching border
 const m=new cv.Mat(h,w,cv.CV_8UC1),lab=new cv.Mat();try{for(let i=0;i<w*h;i++)m.data[i]=E[i]?0:255;const n=cv.connectedComponents(m,lab,4,cv.CV_32S);const d=lab.data32S,border=new Set();for(let x=0;x<w;x++){border.add(d[x]);border.add(d[(h-1)*w+x])}for(let y=0;y<h;y++){border.add(d[y*w]);border.add(d[y*w+w-1])}
 const area=new Map();for(let i=0;i<w*h;i++)if(d[i]&&!border.has(d[i]))area.set(d[i],(area.get(d[i])||0)+1);return [...area.values()].filter(a=>a>=50).length}finally{m.delete();lab.delete()}}
for(const c of ['baseline','touching','dense','noisy','very-noisy']){const {g,L,w,h}=ld(c);const C=contact(L,w,h);const nC=C.reduce((a,b)=>a+b,0);const nObj=new Set(L).size-1;const B=boundary(L,w,h),dB=distTo(cv,B,w,h);
 for(const [k,lo,hi,l2] of [[5,50,150,false],[7,50,150,false],[7,75,150,false],[5,50,150,true],[7,50,150,true]]){const {edges}=canny(cv,g,w,h,k,lo,hi,l2);const dE=distTo(cv,edges,w,h);let hit=0;for(let i=0;i<w*h;i++)if(C[i]&&dE[i]<=2)hit++;
  let s=0,n=0;for(let i=0;i<w*h;i++)if(edges[i]){s+=dB[i];n++}
  const sc=score(edges,dB,dE,B);
  console.log(c,`k${k} ${lo}/${hi}${l2?' L2':''}`,'objects',nObj,'closedRegions>=50px',regions(cv,edges,w,h),'contactPx',nC,'contactRecall2',nC?(hit/nC).toFixed(3):'-','meanDistToGT',(s/n).toFixed(2),'ef%',(100*sc.ef).toFixed(2),'F2',sc.F.toFixed(3));}}
// auto sigma check: GaussianBlur(k, 0) vs explicit sigma = 0.3*((k-1)*0.5-1)+0.8
const {g,w,h}=ld('noisy');for(const k of [3,5,7,9]){const s=0.3*((k-1)*0.5-1)+0.8;const a=cv.matFromArray(h,w,cv.CV_8UC1,g),b=new cv.Mat(),c2=new cv.Mat();try{cv.GaussianBlur(a,b,new cv.Size(k,k),0,0);cv.GaussianBlur(a,c2,new cv.Size(k,k),s,s);let diff=0;for(let i=0;i<w*h;i++)diff=Math.max(diff,Math.abs(b.data[i]-c2.data[i]));console.log('k',k,'auto sigma formula',s.toFixed(2),'max abs diff',diff)}finally{a.delete();b.delete();c2.delete()}}
})();
