import {createRequire} from 'module'; const require=createRequire(import.meta.url);
const fs=require('fs'); const P=require('/home/user/CVFinalExam/js/vision/pipeline.js');
const cv=await require('/home/user/CVFinalExam/knowledge/_shared/load-opencv.cjs')();
const meta=JSON.parse(fs.readFileSync('raw/meta.json'));
const pct=(a,q)=>{const s=Float64Array.from(a).sort();return s[Math.floor(q*(s.length-1))];};
function solve(A,b){const n=b.length;for(let i=0;i<n;i++){let m=i;for(let r=i+1;r<n;r++)if(Math.abs(A[r][i])>Math.abs(A[m][i]))m=r;[A[i],A[m]]=[A[m],A[i]];[b[i],b[m]]=[b[m],b[i]];
 if(Math.abs(A[i][i])<1e-12)return null;for(let r=i+1;r<n;r++){const f=A[r][i]/A[i][i];for(let c=i;c<n;c++)A[r][c]-=f*A[i][c];b[r]-=f*b[i];}}
 const x=new Array(n).fill(0);for(let i=n-1;i>=0;i--){let s=b[i];for(let c=i+1;c<n;c++)s-=A[i][c]*x[c];x[i]=s/A[i][i];}return x;}
const feat=(u,v)=>[1,u,v,u*u,u*v,v*v];
function surfaceNU(pts){ // pts: [u,v,val,weight] with u,v in [-1,1]
 if(pts.length<8) return null; const A=Array.from({length:6},()=>new Array(6).fill(0)), b=new Array(6).fill(0);
 for(const [u,v,y,w] of pts){const f=feat(u,v);for(let i=0;i<6;i++){b[i]+=w*f[i]*y;for(let j=0;j<6;j++)A[i][j]+=w*f[i]*f[j];}}
 const c=solve(A,b); if(!c) return null; let mn=Infinity,mx=-Infinity;
 let sw=0,sy=0;for(const [u,v,y,w] of pts){sw+=w;sy+=w*y;} const ym=sy/sw; let ssT=0,ssR=0;
 for(const [u,v,y,w] of pts){const f=feat(u,v);let s=0;for(let k=0;k<6;k++)s+=c[k]*f[k];ssT+=w*(y-ym)**2;ssR+=w*(y-s)**2;}
 const F=ssR>0?((ssT-ssR)/5)/(ssR/Math.max(1,pts.length-6)):Infinity;
 for(let i=0;i<=32;i++)for(let j=0;j<=32;j++){const f=feat(-1+i/16,-1+j/16);let s=0;for(let k=0;k<6;k++)s+=c[k]*f[k];mn=Math.min(mn,s);mx=Math.max(mx,s);}
 return mx>0?{nu:1-Math.max(mn,0)/mx,F}:null; }
function metrics(img,lab,W,H){const T=[];const t=m=>(T.push(m),m);
 try{const rgba=t(cv.matFromImageData(img)),g=t(new cv.Mat());cv.cvtColor(rgba,g,cv.COLOR_RGBA2GRAY);
  const k=t(cv.getStructuringElement(cv.MORPH_ELLIPSE,new cv.Size(51,51)));
  const op=t(new cv.Mat());cv.morphologyEx(g,op,cv.MORPH_OPEN,k);
  const th=t(new cv.Mat());cv.subtract(g,op,th);
  const sm=t(new cv.Mat());cv.GaussianBlur(th,sm,new cv.Size(0,0),1,1,cv.BORDER_REFLECT);
  const bin=t(new cv.Mat());cv.threshold(sm,bin,0,255,cv.THRESH_BINARY|cv.THRESH_OTSU);
  const bgs=t(new cv.Mat());cv.GaussianBlur(op,bgs,new cv.Size(0,0),16,16,cv.BORDER_REFLECT);
  const gd=g.data,td=th.data,bd=bin.data,bs=bgs.data;
  // M1
  const M1=(pct(bs,0.95)-pct(bs,0.05))/Math.max(1,pct(gd,0.99)-pct(gd,0.5));
  // M2: 8x8 tiles, median top-hat over self-mask px, need >=30 px
  const G=8,tw=W/G,ptsT=[];
  for(let ty=0;ty<G;ty++)for(let tx=0;tx<G;tx++){const v=[];for(let y=ty*tw;y<(ty+1)*tw;y++)for(let x=tx*tw;x<(tx+1)*tw;x++){const p=y*W+x;if(bd[p])v.push(td[p]);}
   if(v.length>=30) ptsT.push([((tx+0.5)*tw/W)*2-1,((ty+0.5)*tw/H)*2-1,pct(v,0.5),1,pct(v,0.9)]);}
  const r2=surfaceNU(ptsT), r9=surfaceNU(ptsT.map(p=>[p[0],p[1],p[4],1]));
  const M2=r2&&r2.nu, M2F=r2&&r2.F, M9=r9&&r9.nu, M9F=r9&&r9.F;
  // M3 oracle: per GT object median top-hat at object pixels
  const per=new Map();for(let p=0;p<W*H;p++){const l=lab[p];if(!l)continue;let o=per.get(l);if(!o)per.set(l,o={sx:0,sy:0,v:[]});const x=p%W,y=(p-x)/W;o.sx+=x;o.sy+=y;o.v.push(td[p]);}
  const ptsO=[];for(const o of per.values()){const n=o.v.length;if(n<30)continue;ptsO.push([o.sx/n/W*2-1,o.sy/n/H*2-1,pct(o.v,0.5),1]);}
  const r3=surfaceNU(ptsO); const M3=r3&&r3.nu;
  return {M1,M2,M2F,M9,M9F,M3,tiles:ptsT.length};
 } finally{T.forEach(m=>m.delete());}}
const rows=[];
for(const [name,e] of Object.entries(meta)){ if(!/^f\d\d_[a-z0-9]+$/.test(e.cond||'')||e.cond.endsWith('x')) continue;
 const data=new Uint8ClampedArray(fs.readFileSync(`raw/${name}.rgba`)); const lb=fs.readFileSync(`raw/${name}.lab`); const lab=new Int32Array(lb.buffer,lb.byteOffset,lb.length/4);
 const img={data,width:e.w,height:e.h}; const q=P.qualityMetrics(cv,img,{});
 const m=metrics(img,lab,e.w,e.h); const [f,v]=e.cond.split('_');
 rows.push({f:+f.slice(1)/100,variant:v,seed:e.seed,M0:q.backgroundCV,...m});}
fs.writeFileSync('nu_rows.json',JSON.stringify(rows));

const fmt=x=>x==null?' null':x.toFixed(2);
console.log('SYNTHETIC, tuning seeds 21-23. per variant x falloff: M9 (p90 tile surface NU) mean [min-max]; F mean');
const vars=[...new Set(rows.map(r=>r.variant))];
for(const v of vars){const line=[v.padEnd(8)];for(const f of [0,0.15,0.3,0.45,0.6]){const rs=rows.filter(r=>r.variant===v&&r.f===f);
 const a=rs.map(r=>r.M9);line.push(`f${f}: ${fmt(a.reduce((x,y)=>x+y,0)/a.length)} [${fmt(Math.min(...a))}-${fmt(Math.max(...a))}] F${(rs.reduce((x,r)=>x+r.M9F,0)/rs.length).toFixed(0)}`);} console.log(line.join(' '));}
for(const k of ['M2','M9']) for(const f of [0,0.15,0.3,0.45,0.6]){const rs=rows.filter(r=>r.f===f);const v=rs.map(r=>r[k]);const F=rs.map(r=>r[k+'F']);
 console.log(k,'f',f,'NU min',Math.min(...v).toFixed(3),'max',Math.max(...v).toFixed(3),'| F min',Math.min(...F).toFixed(1),'max',Math.max(...F).toFixed(1),'| tiles min',Math.min(...rs.map(r=>r.tiles)));}
// decision rule sweep: warn iff NU>a && F>b
for(const k of ['M2','M9']) for(const a of [0.25,0.3,0.35]) for(const b of [0,5,10,20]){
 const fire=r=>r[k]>a&&r[k+'F']>b; const fp=rows.filter(r=>r.f===0&&fire(r)).length, n0=rows.filter(r=>r.f===0).length;
 const det=f=>rows.filter(r=>r.f===f&&fire(r)).length+'/'+rows.filter(r=>r.f===f).length;
 console.log(k,'NU>',a,'F>',b,'| false alarms f0:',fp+'/'+n0,'| hits f0.15',det(0.15),'f0.3',det(0.3),'f0.45',det(0.45),'f0.6',det(0.6));}
