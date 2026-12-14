'use strict';
// This is an offline evidence review, not proof that a supplied JSON originated
// from a real simulator. No simulator, replay, or flight execution is launched.
const fs=require('node:fs');
const defaultQualifier=()=>require('../runtime/apps/server/dist/live-flight/landing-rollout-evidence.js').qualifyLandingReport;
function review(r,qualifyLanding=defaultQualifier()){
 const failures=[],missing=[];
 if(r?.incident)failures.push('Incident flights excluded from normal-flight qualification');
 if(r?.gainTrial)failures.push('Experimental gain trials excluded from normal-flight qualification');
 const requireTrue=(v,label)=>{if(v===false)failures.push(label);else if(v!==true)missing.push(label);};
 const q=r?.flightQuality,d=r?.feedbackDiagnostics;
 if(q?.landingControlRevision!=='flare-response-11')missing.push('Current landing-control revision unavailable');
 if(q?.landingRolloutEvidence?.revision!=='ld12-2')missing.push('Current full native capture continuity evidence unavailable');
 if(['gate-to-gate','gate-to-runway','runway-to-gate','runway-to-exit','runway-to-pilot'].includes(r?.surfaceMode)&&q?.groundMotionEvidence?.revision!=='ground-motion-2')missing.push('Current independent ground capture continuity evidence unavailable');
 if(!Number.isFinite(r?.session)||r.session<=0)missing.push('Distinct session identity unavailable');
 requireTrue(r?.completed,'Flight completion');
 requireTrue(r?.stopConfirmed,'Verified simulator stop');
 if(['runway-to-exit','runway-to-pilot'].includes(r?.surfaceMode))requireTrue(r.pilotHandoverConfirmed,'Verified unpaused pilot handover');
 if(!Array.isArray(r?.gaps))missing.push('Route evidence gaps unavailable');else if(r.gaps.length)failures.push(...r.gaps.map(x=>'Route evidence: '+x));
 if(!Number.isFinite(r?.terrainSamples)||r.terrainSamples<=0)missing.push('Airborne scenery probes');
 if(['gate-to-gate','runway-to-gate'].includes(r?.surfaceMode))requireTrue(r.parking,'Arrival parking');
 if(!d)missing.push('Native feedback evidence');
 else{
  for(const k of ['finalSimRateSet','finalGroundRateSet']){if(d[k]==null)missing.push(k);else if(d[k]!==1)failures.push(k+' not 1');}
  if(Number.isFinite(d.maxFmsLegPendingSeconds)&&d.maxFmsLegPendingSeconds>2)failures.push('Sustained FMS active-leg display disagreement');
  if(d.finalNativeFault==null)missing.push('Final native fault state');else if(d.finalNativeFault!=='none')failures.push('Native fault: '+d.finalNativeFault);
 }
 if(!q||!q.phases||!Array.isArray(q.warnings))missing.push('Flight quality evidence');
 else {
  try{const verdict=qualifyLanding(r);failures.push(...verdict.failures);missing.push(...verdict.missing);}catch{missing.push('Malformed landing evidence');}
 }
 const env=q?.observedEnvironment,wind=[];
 if(env&&Number.isFinite(env.finalSamples)&&env.finalSamples>=100&&['minCrosswindKt','maxCrosswindKt','minHeadwindKt','maxHeadwindKt'].every(k=>Number.isFinite(env[k]))&&env.minCrosswindKt<=env.maxCrosswindKt&&env.minHeadwindKt<=env.maxHeadwindKt){
  if(Math.max(Math.abs(env.minCrosswindKt),Math.abs(env.maxCrosswindKt),Math.abs(env.minHeadwindKt),Math.abs(env.maxHeadwindKt))<=5)wind.push('calm');
  if(env.minCrosswindKt>=8)wind.push('crosswind-positive');
  if(env.maxCrosswindKt<=-8)wind.push('crosswind-negative');
  if(env.minHeadwindKt>=8)wind.push('headwind');
  if(env.maxHeadwindKt<=-3)wind.push('tailwind');
 }else missing.push('Measured final-approach wind coverage');
 if(typeof r?.playerModel!=='string'||!r.playerModel.trim())missing.push('Aircraft model identity');
 return {session:r?.session,model:r?.playerModel??null,status:failures.length?'FAIL':missing.length?'UNVERIFIED':'PASS',failures,missing,wind,source:'Supplied flight report; origin not independently authenticated'};
}
function suite(reports,qualifyLanding=defaultQualifier()){
 const counts=new Map();
 const revision=reports[0]?.sourceCommit;
 const sameBuild=typeof revision==='string'&&/^[a-f0-9]{40}$/.test(revision)&&reports.every(r=>r?.sourceCommit===revision);
 for(const r of reports)counts.set(r?.session,(counts.get(r?.session)??0)+1);
 const results=reports.map(r=>{const x=review(r,qualifyLanding);if(counts.get(x.session)>1){x.missing.push('Duplicate session');if(x.status==='PASS')x.status='UNVERIFIED';}return x;}),eligible=results.filter(x=>x.status==='PASS'),models=[...new Set(eligible.map(x=>x.model))];
 const required=['calm','crosswind-positive','crosswind-negative','headwind','tailwind'];
 const modelCoverage=models.map(model=>{const group=eligible.filter(x=>x.model===model);const covered=[...new Set(group.flatMap(x=>x.wind))];return {model,covered,missing:required.filter(x=>!covered.includes(x)),sessions:new Set(group.map(x=>x.session)).size};});
 return {sourceCommit:sameBuild?revision:null,buildEvidence:sameBuild?'MATCHED LABELS':'UNVERIFIED',status:results.some(x=>x.status==='FAIL')?'FAIL':sameBuild&&results.length>=5&&results.every(x=>x.status==='PASS')&&models.length===1&&modelCoverage.some(x=>x.missing.length===0&&x.sessions>=5)?'PASS':'UNVERIFIED',results,modelCoverage,scope:'Normal landing evidence matrix only. No nonlinear model, windshear escape, gain deployment or certification verdict.'};
}
module.exports={review,suite};
if(require.main===module){
 const args=process.argv.slice(2);if(!args.length){console.error('Usage: node scripts/qualify-actual-flight.cjs <flight-report.json> [more reports...]');process.exitCode=2;}
 else {try{const result=suite(args.map(x=>JSON.parse(fs.readFileSync(x,'utf8'))));console.log(JSON.stringify(result,null,2));process.exitCode=result.status==='PASS'?0:result.status==='FAIL'?1:2;}catch(e){console.error(e.message);process.exitCode=2;}}
}
