'use strict';
// X-Plane simulation reports only. Explicitly separate training and holdout.
const fs=require('node:fs'),path=require('node:path');
const {calibratePerformance}=require('../runtime/apps/server/dist/live-flight/performance-calibration.js');
try{
 const args=process.argv.slice(2),split=args.indexOf('--validate');
 if(args[0]!=='--train'||split<2||split===args.length-1)throw Error('Usage: node scripts/calibrate-performance.cjs --train report1.json report2.json ... --validate report4.json report5.json ...');
 const read=p=>{const s=fs.statSync(p);if(!s.isFile()||s.size>32*1024*1024)throw Error('Invalid report file: '+path.basename(p));return JSON.parse(fs.readFileSync(p,'utf8'));};
 const result=calibratePerformance(args.slice(1,split).map(read),args.slice(split+1).map(read));
 console.log(JSON.stringify(result,null,2));
 process.exitCode=result.cgTrim.status==='validated'&&result.thrust.status==='validated'&&Object.values(result.fuel).every(x=>x.status==='validated')&&Object.keys(result.runway).length>0&&Object.values(result.runway).every(x=>x.status==='validated')?0:2;
}catch(e){console.error(e.message);process.exitCode=2;}
