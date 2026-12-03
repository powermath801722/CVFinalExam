// Euler probe 6: D9/D10 values from the current pipeline. SYNTHETIC.
const ROOT=require('path').resolve(__dirname,'..','..','..');const load=require(ROOT+'/knowledge/_shared/load-opencv.cjs');const P=require(ROOT+'/js/vision/pipeline.js');
const plain={background:{method:'none'},denoise:{method:'none'},threshold:{method:'global',value:127},morphology:{openRadius:0,closeRadius:0,fillHoles:false,minArea:0,removeBorder:false},instance:{method:'cc'}};
const img=(cv,W,H,draw)=>{const m=new cv.Mat(H,W,cv.CV_8UC1,new cv.Scalar(0));draw(m);const d=new Uint8ClampedArray(W*H*4);for(let i=0;i<W*H;i++){d[4*i]=d[4*i+1]=d[4*i+2]=m.data[i];d[4*i+3]=255;}m.delete();return{data:d,width:W,height:H};};
(async()=>{const cv=await load();const o=im=>P.analyze(cv,im,plain).objects[0];const S=()=>new cv.Scalar(255);
 for(const r of [3,5,10,20,50]){const s=2*r+21;console.log('disc',r,o(img(cv,s,s,m=>cv.circle(m,new cv.Point(r+10,r+10),r,S(),-1))).solidity.toFixed(3));}
 console.log('ring',o(img(cv,100,100,m=>{cv.circle(m,new cv.Point(50,50),30,S(),-1);cv.circle(m,new cv.Point(50,50),15,new cv.Scalar(0),-1);})).solidity.toFixed(3));
 console.log('L1',o(img(cv,40,40,m=>{cv.line(m,new cv.Point(5,30),new cv.Point(30,30),S(),1);cv.line(m,new cv.Point(5,5),new cv.Point(5,30),S(),1);})).solidity.toFixed(3));
 console.log('L6',o(img(cv,40,40,m=>{cv.rectangle(m,new cv.Point(5,25),new cv.Point(30,30),S(),-1);cv.rectangle(m,new cv.Point(5,5),new cv.Point(10,30),S(),-1);})).solidity.toFixed(3));
 const e=o(img(cv,200,200,m=>cv.ellipse(m,new cv.Point(100,100),new cv.Size(60,30),30,0,360,S(),-1)));console.log('ellipse major',e.majorAxis.toFixed(2),'minor',e.minorAxis.toFixed(2),'sol',e.solidity.toFixed(3));
})();
