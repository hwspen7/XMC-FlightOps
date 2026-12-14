'use strict';
const fs=require('node:fs');
const {qualifyIndependentMission}=require('../runtime/apps/server/dist/live-flight/mission-execution.js');
try{const a=process.argv.slice(2);if(!a.length)throw Error('Usage: node scripts/qualify-independent-mission.cjs flight.json [...]');const results=a.map(p=>{if(fs.statSync(p).size>32*1024*1024)throw Error('Report exceeds limit');return qualifyIndependentMission(JSON.parse(fs.readFileSync(p,'utf8')));});console.log(JSON.stringify(results,null,2));process.exitCode=results.every(x=>x.status==='pass')?0:2;}catch(e){console.error(e.message);process.exitCode=2;}
