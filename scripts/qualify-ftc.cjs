'use strict';
const fs=require('node:fs');
const {qualifyFtcMatrix}=require('../runtime/apps/server/dist/live-flight/ftc-qualification.js');
try{
 const files=process.argv.slice(2);if(!files.length)throw Error('Usage: node scripts/qualify-ftc.cjs normal.json fault1.json [...]');
 const reports=files.map(p=>{if(fs.statSync(p).size>32*1024*1024)throw Error('Report exceeds limit');return JSON.parse(fs.readFileSync(p,'utf8'));});
 const r=qualifyFtcMatrix(reports);console.log(JSON.stringify(r,null,2));process.exitCode=r.status==='pass'?0:r.status==='fail'?1:2;
}catch(e){console.error(e.message);process.exitCode=2;}
