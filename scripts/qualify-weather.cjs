'use strict';
const fs=require('node:fs');
const {weatherMatrix}=require('../runtime/apps/server/dist/live-flight/weather-audit.js');
const {review}=require('./qualify-actual-flight.cjs');
try{
 const args=process.argv.slice(2);if(!args.length)throw Error('Usage: node scripts/qualify-weather.cjs <flight-report.json> [...]');
 const reports=args.map(p=>{if(fs.statSync(p).size>32*1024*1024)throw Error('Report exceeds limit');const r=JSON.parse(fs.readFileSync(p,'utf8'));if(review(r).status!=='PASS')throw Error('Flight report unqualified: '+p);return r;});
 const result=weatherMatrix(reports);console.log(JSON.stringify({...result,scope:'Offline weather evidence; source authenticity and build identity require independent verification'},null,2));process.exitCode=result.status==='pass'?0:2;
}catch(e){console.error(e.message);process.exitCode=2;}
