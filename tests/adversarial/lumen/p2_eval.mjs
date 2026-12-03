// usage: node p2_eval.mjs [variant: spec|global|nobfs|global_nobfs] [onlyDtws]
import {createRequire} from 'module'; const require=createRequire(import.meta.url);
const v=process.argv[2]||'spec'; globalThis.WS_GLOBAL=v.includes('global'); globalThis.WS_NOBFS=v.includes('nobfs'); globalThis.WS_RESCUE=v.includes('rescue'); globalThis.WS_MEYER=v.includes('meyer');
const P=require(v==='spec'?'/home/user/CVFinalExam/js/vision/pipeline.js':'./pipeline_v2.cjs');
const {evaluate}=await import('./validation.mjs'); const {meta,load}=require('./common.cjs');
const cv=await require('/home/user/CVFinalExam/knowledge/_shared/load-opencv.cjs')();
const C=JSON.parse(require('fs').readFileSync('/home/user/CVFinalExam/benchmarks/configs.json'));
const only=process.argv[3]; const pipes=C.pipelines.filter(p=>!only||p.id.includes(only));
const rows=[]; const agg={};
for(const name of Object.keys(meta)){const s=load(name);
 const variants=[[name,{}]]; if(name.startsWith('brightfield')) variants.push([name+'+inv',{invert:true}]);
 for(const [nm,extra] of variants) for(const p of pipes){
  const r=P.analyze(cv,s.img,{...p.config,...extra});
  const e=evaluate(r.labels,s.lab,{width:512,height:512});
  rows.push([nm,p.id,r.count,s.n,e.objF1.toFixed(3),e.dsb.toFixed(3),e.dice.toFixed(3),e.merges,e.splits,r.threshold]);
  (agg[p.id]??=[]).push(e.objF1);
 }}
for(const r of rows) console.log(r.join('\t'));
console.log('variant',v,'mean objF1 per pipeline over',Object.values(agg)[0].length,'images');
for(const [k,a] of Object.entries(agg)) console.log(k.padEnd(22),(a.reduce((x,y)=>x+y)/a.length).toFixed(3));
