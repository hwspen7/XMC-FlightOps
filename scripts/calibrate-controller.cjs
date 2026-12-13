'use strict';
const fs=require('node:fs');
const {qualifyCoupledCandidates}=require('../runtime/apps/server/dist/live-flight/coupled-screening.js');
const {review}=require('./qualify-actual-flight.cjs');
try{
 const args=process.argv.slice(2),split=args.indexOf('--validate');
 if(args[0]!=='--train'||split<2||split===args.length-1)throw Error('Usage: node scripts/calibrate-controller.cjs --train report1.json report2.json report3.json --validate report4.json report5.json');
 const read=p=>{if(fs.statSync(p).size>32*1024*1024)throw Error('Report exceeds limit');const r=JSON.parse(fs.readFileSync(p,'utf8'));if(review(r).status!=='PASS')throw Error('Normal simulator flight evidence unqualified: '+p);return r;};
 const result=qualifyCoupledCandidates(args.slice(1,split).map(read),args.slice(split+1).map(read));
 console.log(JSON.stringify(result,null,2));
 process.exitCode=result.regimes.length&&result.regimes.every(x=>['validated-candidate','retain-baseline'].includes(x.status))?0:2;
}catch(e){console.error(e.message);process.exitCode=2;}
