import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs/promises';
const { chromium } = createRequire(import.meta.url)('playwright');
import { fileURLToPath } from 'node:url';
import nodePath from 'node:path';
const ROOT = nodePath.resolve(fileURLToPath(new URL('../../', import.meta.url)));
const server = http.createServer(async (req,res)=>{const u=new URL(req.url,'http://l');
 if(u.pathname==='/p.html'){res.setHeader('content-type','text/html');res.end('<!doctype html><title>p</title>');return;}
 try{const b=await fs.readFile(ROOT+u.pathname);res.setHeader('content-type','text/javascript');res.end(b);}catch{res.statusCode=404;res.end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await chromium.launch(); const ctx=await browser.newContext(); const P=await ctx.newPage();
P.on('pageerror',e=>console.log('pageerror',e.message)); await P.goto(`http://127.0.0.1:${server.address().port}/p.html`);
const r = await P.evaluate(async()=>{
 const db=await import('/js/db.js'); const R={};
 // metadata-as-string shape
 const PV=await import('/js/provenance.js');
 const bytes=new Uint8Array([1,2,3]); const sha=await PV.sha256Hex(new Blob([bytes]));
 const pk=m=>JSON.stringify({format:'msrl',schemaVersion:2,project:{id:'p',name:'n'},images:[{id:'i',sha256:sha,original:{base64:btoa('\x01\x02\x03')},metadata:m}]});
 const before=(await db.listProjects()).length;
 for(const [k,m] of [['string','abc'],['array',[1]],['number',5],['umPerPixel -1',{umPerPixel:-1}],['group empty',{group:' '}]]){
  try{await db.importProject(pk(m));R['metadata '+k]='ACCEPTED (regression)';}catch(e){R['metadata '+k]=e.name+(e.name==='ImportError'?' (ok)':' (UNEXPECTED)');}}
 R.noPartialProjectAfterRejections=(await db.listProjects()).length===before;
 await db.importProject(pk({notes:'ok'})); R.validMetadataImports=true;
 // history getAll cost in export of a tiny project
 const small=await db.createProject({name:'small'});
 const mk=n=>JSON.stringify({format:'msrl',schemaVersion:2,project:{id:'h',name:'hist'},images:[],history:Array.from({length:n},(_,i)=>({ts:'t',action:'a',entity:'e',detail:{i}}))});
 await db.importProject(mk(100000));
 let t=performance.now(); await db.exportProject(small.id); R.exportTinyProjectWith100kForeignHistory_ms=Math.round(performance.now()-t);
 // big export boundary
 const p=await db.createProject({name:'big'}); const chunk=new Uint8Array(5*1024*1024);
 for(let n=0;n<100;n++){crypto.getRandomValues(chunk.subarray(0,65536));chunk[chunk.length-1]=n;await db.addImage({projectId:p.id,blob:new Blob([chunk.slice()]),name:'b'+n});}
 t=performance.now();
 try{const b=await db.exportProject(p.id);R.export500MB={ok:true,MB:Math.round(b.size/1048576),ms:Math.round(performance.now()-t)};}
 catch(e){R.export500MB={err:e.name+': '+e.message.slice(0,120),named:e.name!=='Error'&&e.name!=='RangeError',ms:Math.round(performance.now()-t)};}
 R.historyAfterFailedExport=(await db.listHistory(3)).map(x=>x.action).join(',');
 R.dbStillUsable=(await db.listProjects()).length;
 return R;});
console.log(JSON.stringify(r,null,1)); await browser.close(); server.close();
