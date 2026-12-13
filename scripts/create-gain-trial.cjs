'use strict';
// Prepares a local opt-in profile; does not start or enable a flight.
const fs=require('node:fs'),path=require('node:path');
const {parseTrialProfile,runtimeSource}=require('../runtime/apps/server/dist/live-flight/gain-trial.js');
try{
 const [input,regime,output]=process.argv.slice(2);
 if(!input||!regime||!output)throw Error('Usage: node scripts/create-gain-trial.cjs calibration.json clean/180-250/60-72t trial.json');
 const source=runtimeSource(path.resolve(__dirname,'../runtime'));if(!source)throw Error('Matching published runtime unavailable');
 if(fs.statSync(input).size>16*1024*1024)throw Error('Calibration result exceeds limit');
 const result=JSON.parse(fs.readFileSync(input,'utf8'));if(result.sourceCommit!==source)throw Error('Calibration and runtime source revisions differ');const r=result.regimes?.find(x=>x.regime===regime&&x.status==='validated-candidate');
 if(!r)throw Error('No independently screened nonbaseline candidate for selected regime');
 const profile=parseTrialProfile({kind:'xplane12-gain-trial-v1',sourceCommit:source,regime,ratio:r.ratio,trainingSessions:r.trainingSessions,validationSessions:r.validationSessions},source);
 fs.writeFileSync(output,JSON.stringify(profile,null,2)+'\n',{flag:'wx'});console.log('Trial profile saved. No gain activated. Local explicit simulator-only confirmation required.');
}catch(e){console.error(e.message);process.exitCode=2;}
