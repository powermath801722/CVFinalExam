// raw RGBA+label data: produce with nu/gen_nu.py + nu/decode_nu.py (cwd = scratch dir), then run with LUMEN_RAW=<scratch>/raw
const fs=require('fs'), path=require('path');
const D=process.env.LUMEN_RAW||(__dirname+'/raw'); const meta=JSON.parse(fs.readFileSync(D+'/meta.json'));
function load(name){const m=meta[name];const data=new Uint8ClampedArray(fs.readFileSync(`${D}/${name}.rgba`));
 const lb=fs.readFileSync(`${D}/${name}.lab`);const lab=new Int32Array(lb.buffer,lb.byteOffset,lb.length/4);
 return {img:{data,width:m.w,height:m.h},lab,n:m.n};}
module.exports={meta,load};
