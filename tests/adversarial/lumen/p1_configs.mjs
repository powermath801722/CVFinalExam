import {createRequire} from 'module'; const require=createRequire(import.meta.url);
const P=require('/home/user/CVFinalExam/js/vision/pipeline.js'); const fs=require('fs');
const C=JSON.parse(fs.readFileSync('/home/user/CVFinalExam/benchmarks/configs.json'));
const canon=o=>Array.isArray(o)?'['+o.map(canon).join(',')+']':o&&typeof o==='object'?'{'+Object.keys(o).sort().map(k=>JSON.stringify(k)+':'+canon(o[k])).join(',')+'}':JSON.stringify(o);
const crypto=require('crypto');
for(const p of C.pipelines){const n=P.normalizeConfig(p.config);const same=canon(n)===canon(p.config);
 const h=crypto.createHash('sha256').update(canon(p.config)).digest('hex');
 console.log(p.id.padEnd(22),'unchanged:',same,'sha ok:',h===p.configSha256, n.threshold.method, n.instance.method);}
const inv=P.normalizeConfig({...C.pipelines[3].config,...C.preDeclaredVariants.brightfieldInverted}); console.log('+inv invert=',inv.invert);
