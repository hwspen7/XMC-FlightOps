'use strict';
// This is an offline evidence review, not proof that a supplied JSON originated
// from a real simulator. No simulator, replay, or flight execution is launched.
const fs=require('node:fs');
const defaultQualifier=()=>require('../runtime/apps/server/dist/live-flight/landing-rollout-evidence.js').qualifyLandingReport;
// Only a fresh local-data reviewer may supply changed-route terrain results.
async function prepareTerrainReviews(reports,root,terrainRoot=process.env.XMC_TERRAIN_ROOT){
 const map=new WeakMap();
 if(!terrainRoot)return map;
 const {prepareRecoveryTerrainReviews}=require(require('node:path').resolve(root,'recovery-terrain-evidence.js'));
 for(const r of reports)if(r&&typeof r==='object')map.set(r,await prepareRecoveryTerrainReviews(r,terrainRoot));
 return map;
}
function terrainReviewSummary(reports,map){return reports.flatMap(r=>{const v=map.get(r);return v?.size?[{session:r.session,attempts:[...v.values()]}]:[];});}
function review(r,qualifyLanding=defaultQualifier()){
 const failures=[],missing=[];
 if(r?.incident)failures.push('Incident flights excluded from normal-flight qualification');
 if(r?.gainTrial)failures.push('Experimental gain trials excluded from normal-flight qualification');
 const requireTrue=(v,label)=>{if(v===false)failures.push(label);else if(v!==true)missing.push(label);};
 const q=r?.flightQuality,d=r?.feedbackDiagnostics;
 if(q?.landingControlRevision!=='flare-response-29')missing.push('Current landing-control revision unavailable');
 if(q?.landingRolloutEvidence?.revision!=='ld12-2')missing.push('Current full native capture continuity evidence unavailable');
 if(['gate-to-gate','gate-to-runway','runway-to-gate','runway-to-exit','runway-to-pilot'].includes(r?.surfaceMode)&&q?.groundMotionEvidence?.revision!=='ground-motion-2')missing.push('Current independent ground capture continuity evidence unavailable');
 if(!Number.isSafeInteger(r?.session)||r.session<=0)missing.push('Distinct session identity unavailable');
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
  // Recompute the recovery verdict; a supplied report may contain a stale
  // cached PASS from a different reviewer or a previously reviewed archive.
  delete q.recoveryFlightQualification;
  delete q.contactPredictionCalibration;
  try{
   const verdict=qualifyLanding(r);
   if(!verdict||!Array.isArray(verdict.failures)||!Array.isArray(verdict.missing)||![...verdict.failures,...verdict.missing].every(x=>typeof x==='string'&&x.trim()))missing.push('Malformed independent landing verdict');
   else{
    failures.push(...verdict.failures);missing.push(...verdict.missing);
    if(verdict.status==='fail')failures.push('Independent landing reviewer failed');
    else if(verdict.status!=='pass')missing.push('Independent landing reviewer did not pass');
   }
  }catch{missing.push('Malformed landing evidence');}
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
// A stricter coverage audit of a supplied simulator campaign, not a claim
// that a simulator has run. Thresholds are project test-diversity targets,
// not aircraft limits or operating guidance. Keep legacy suite unchanged.
function physicalMatrix(reports,qualifyLanding=defaultQualifier()){
 const base=suite(reports,qualifyLanding),missing=[],eligible=[];
 const finite=Number.isFinite,span=a=>a.length?Math.max(...a)-Math.min(...a):0;
 const median=a=>{const s=[...a].sort((x,y)=>x-y);return s[Math.floor(s.length/2)];};
 for(let i=0;i<reports.length;i++){
  const r=reports[i],verdict=base.results[i];
  if(verdict.status!=='PASS')continue;
  const q=r.flightQuality,runway=r.manualHandover?.runway,attempt=r.normalRecovery?.attempts??0;
  if(r.surfaceMode!=='runway-to-pilot'||!runway||typeof runway.name!=='string'||!runway.name.trim()||!finite(runway.length)||runway.length<=0||!Number.isSafeInteger(attempt)||attempt<0||attempt>4){missing.push('Session '+r.session+': terminal runway or attempt context unavailable');continue;}
  const raw=q?.landingRolloutEvidence?.samples;
  if(!Array.isArray(raw)){missing.push('Session '+r.session+': raw flare evidence unavailable');continue;}
  const flare=raw.filter(s=>s?.stage==='Flare'&&s.attempt===attempt&&s.ground===0);
  if(flare.length<20||!flare.every(s=>finite(s.clock)&&finite(s.flareContext?.massKg)&&s.flareContext.massKg>0&&finite(s.flareContext?.cgMac))||flare.at(-1).clock-flare[0].clock<1){missing.push('Session '+r.session+': measured terminal flare mass/CG coverage unavailable');continue;}
  const identity=r.runtimeIdentity;
  const validHash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
  if(!identity?.start||!identity.end||identity.start.sourceCommit!==r.sourceCommit||identity.end.sourceCommit!==r.sourceCommit||identity.start.protocol!==7||identity.end.protocol!==7||!validHash(identity.start.manifestSha256)||!validHash(identity.start.installedPluginSha256)||identity.start.manifestSha256!==identity.end.manifestSha256||identity.start.installedPluginSha256!==identity.end.installedPluginSha256){missing.push('Session '+r.session+': matching runtime file identity unavailable');continue;}
  // A fresh raw landing review must produce both forecast residual streams.
  // This gate measures coverage only; it does not declare confidence bounds
  // or alter the simulator's control and go-around criteria.
  const calibration=q.contactPredictionCalibration;
  const residual=v=>v&&Number.isSafeInteger(v.samples)&&v.samples>0&&[v.meanErrorM,v.meanAbsoluteErrorM,v.maxAbsoluteErrorM,v.meanTimeErrorSeconds].every(finite)&&v.meanAbsoluteErrorM>=0&&v.maxAbsoluteErrorM>=0&&Math.abs(v.meanErrorM)<=v.meanAbsoluteErrorM+1e-8&&v.meanAbsoluteErrorM<=v.maxAbsoluteErrorM+1e-8;
  if(calibration?.status!=='measured'||calibration.attempt!==attempt||!finite(calibration.actualClock)||!finite(calibration.actualStationM)||calibration.actualStationM<0||calibration.actualStationM>runway.length||!finite(calibration.contactBracketSeconds)||calibration.contactBracketSeconds<=0||calibration.contactBracketSeconds>.3+1e-8||!residual(calibration.constant)||!residual(calibration.trend)){
   missing.push('Session '+r.session+': fresh matched constant and observed-trend contact residuals required');continue;
  }
  const decisions=Array.isArray(r.normalRecovery?.decisions)?r.normalRecovery.decisions:[];
  const recovery=q.recoveryFlightQualification;
  const recovered=attempt>0&&recovery?.status==='pass'&&Array.isArray(recovery.failures)&&recovery.failures.length===0&&Array.isArray(recovery.missing)&&recovery.missing.length===0;
  if(attempt>0&&!recovered)missing.push('Session '+r.session+': freshly qualified recovery required');
  eligible.push({session:r.session,runway:runway.name,lengthM:runway.length,massKg:median(flare.map(s=>s.flareContext.massKg)),cgMac:median(flare.map(s=>s.flareContext.cgMac)),attempt,forecastSamples:{constant:calibration.constant.samples,trend:calibration.trend.samples},recovered,changed:recovered&&decisions.some(d=>d.action==='Runway change'||d.action==='Divert'),sameRunway:recovered&&decisions.length===attempt&&decisions.every(d=>d?.action==='Retry'),manifest:identity.start.manifestSha256,plugin:identity.start.installedPluginSha256});
 }
 const coverage={sessions:eligible.length,airports:[...new Set(eligible.map(x=>x.runway.split(' ')[0]))],runwayLengthSpanM:span(eligible.map(x=>x.lengthM)),massSpanKg:span(eligible.map(x=>x.massKg)),cgSpanPercentMac:span(eligible.map(x=>x.cgMac)),sameRunwayRecoverySessions:eligible.filter(x=>x.sameRunway).length,changedRouteRecoverySessions:eligible.filter(x=>x.changed).length};
 if(base.status!=='PASS')missing.push('Base normal landing and wind matrix not passed');
 if(eligible.length!==reports.length||eligible.length<5)missing.push('Complete distinct physical sessions required');
 if(new Set(eligible.map(x=>x.manifest+':'+x.plugin)).size!==1)missing.push('One matching runtime binary identity required');
 if(coverage.airports.length<2)missing.push('At least two observed arrival airports required');
 if(coverage.runwayLengthSpanM<600)missing.push('Runway-length diversity target not met');
 if(coverage.massSpanKg<5000)missing.push('Measured mass diversity target not met');
 if(coverage.cgSpanPercentMac<3)missing.push('Measured CG diversity target not met');
 if(!coverage.sameRunwayRecoverySessions)missing.push('Qualified same-runway recovery session required');
 if(!coverage.changedRouteRecoverySessions)missing.push('Qualified changed-route recovery session required');
 return {status:base.status==='FAIL'?'FAIL':missing.length?'UNVERIFIED':'PASS',base,coverage,eligible,missing,scope:'Offline supplied-report coverage only; source origin, aircraft dynamics and simulator execution are not independently authenticated'};
}
// One nonconformity score per complete landing, never one per correlated
// frame. The maximum covers both models and every matched forecast together.
// Coverage assumes exchangeable simulator sessions within this build.
function predictionConfidence(reports,qualifyLanding=defaultQualifier()){
 const matrix=physicalMatrix(reports,qualifyLanding);
 const missing=[],rows=[],seen=new Set();
 for(const entry of matrix.eligible){
  const r=reports.find(v=>v.session===entry.session);
  const q=r.flightQuality,c=q.contactPredictionCalibration;
  const trace=q.landingRolloutEvidence.samples.filter(v=>v.attempt===entry.attempt&&v.stage==='Flare'&&v.ground===0);
  const observed=trace.map(v=>[v.clock,v.latitude,v.longitude,v.speedKt,v.sinkFpm,v.pitchDeg,v.bankDeg]);
  if(!observed.length||observed.some(row=>!row.every(Number.isFinite))){
   missing.push('Missing raw prediction motion in session '+r.session);continue;
  }
  const fingerprint=require('node:crypto').createHash('sha256').update(JSON.stringify(observed)).digest('hex');
  if(seen.has(fingerprint)){missing.push('Duplicate terminal flare observations');continue;}
  seen.add(fingerprint);
  rows.push({session:r.session,constant:c.constant.maxAbsoluteErrorM,trend:c.trend.maxAbsoluteErrorM});
 }
 rows.sort((a,b)=>a.session-b.session);
 const n=Math.floor(rows.length/2),rank=Math.ceil((n+1)*.9);
 const fit=rows.slice(0,n),heldOut=rows.slice(n);
 if(matrix.status!=='PASS')missing.push('Qualified physical campaign required');
 if(rows.length!==reports.length||n<9||heldOut.length<10)missing.push('At least 9 calibration and 10 independent validation landings required');
 const summary={target:.9,calibration:fit.map(v=>v.session),validation:heldOut.map(v=>v.session),missing,
  scope:'Offline simultaneous absolute station error in metres across matched forecasts. Chronological split by session ID. Requires exchangeable flights. No simulator control authority.'};
 if(missing.length)return {...summary,status:matrix.status==='FAIL'?'FAIL':'UNVERIFIED',radiusM:null,observedCoverage:null};
 const score=row=>Math.max(row.constant,row.trend);
 const radiusM=fit.map(score).sort((a,b)=>a-b)[rank-1];
 const misses=heldOut.filter(x=>score(x)>radiusM).map(x=>x.session);
 const observedCoverage=(heldOut.length-misses.length)/heldOut.length;
 return {...summary,status:observedCoverage>=summary.target?'PASS':'FAIL',radiusM,observedCoverage,misses};
}
// Include interrupted normal runs. Automatic events need independent review
// before anyone can label them unnecessary.
function goAroundAudit(reports){
 const sessions=new Set(),rows=[],issues=[];
 const first=reports[0]?.sourceCommit;
 if(!/^[a-f0-9]{40}$/.test(first)||reports.some(r=>r?.sourceCommit!==first))issues.push('Single source build required');
 for(const r of reports){
  const id=r?.session,q=r?.flightQuality,a=q?.landingTransitionEvidence;
  if(!Number.isSafeInteger(id)||id<=0||sessions.has(id)){issues.push('Invalid or duplicate session '+id);continue;}
  sessions.add(id);
  if(r.incident||r.gainTrial||r.surfaceMode!=='runway-to-pilot'||q?.landingControlRevision!=='flare-response-29'||typeof r.completed!=='boolean')issues.push('Incompatible session '+id);
  const raw=Array.isArray(a?.samples)?a.samples:[];
  const events=raw.filter(s=>s?.decision?.outcome==='go-around');
  const n=r.normalRecovery?.attempts;
  if(!raw.length||a.overflow!==false||a.revision!=='ld-r12-18-1'||!Number.isInteger(n)||n<0||n>4||events.length!==n||
    !raw.some(s=>['Final approach','Flare','Go-around'].includes(s?.stage)))issues.push('Incomplete approach history '+id);
  const triggers=events.map(({stage,decision:d,clock},i)=>{
   const reasons=Array.isArray(d.reasons)?d.reasons:[];
   if(d.attempt!==i||stage!=='Go-around'||!Number.isFinite(clock)||i&&clock<=events[i-1].clock||
     !reasons.length||reasons.some(v=>typeof v!=='string'||!v.trim()))issues.push('Ambiguous trigger '+id+' attempt '+(i+1));
   const automatic=reasons.filter(v=>v!=='Console request');
   return {attempt:i+1,clock,requested:reasons.includes('Console request'),automatic,
     heightM:d.aglM,projectedReserveM:d.projectedReserveM,trendReserveM:d.performance?.trendReserveM,
     forecast:d.performance?.forecastAssessment?.mode,disagreement:d.performance?.forecastAssessment?.disagreement};
  });
  const automatic=triggers.filter(t=>t.automatic.length);
  const repeated=[...new Set(automatic.flatMap(t=>t.automatic))].filter(v=>automatic.filter(t=>t.automatic.includes(v)).length>1);
  rows.push({session:id,source:r.sourceCommit,completed:r.completed,triggers,repeated,
    rejected:a?.rejected?.decision?.outcome==='go-around'?a.rejected.decision.reasons:null});
 }
 const affected=rows.filter(r=>r.triggers.some(t=>t.automatic.length)).length;
 const valid=!issues.length&&rows.length>0;
 return {status:valid?'OBSERVED':'UNVERIFIED',sessions:rows.length,interrupted:rows.filter(r=>r.completed===false).length,
  automaticSessions:affected,automaticSessionFraction:valid?affected/rows.length:null,repeatedSessions:rows.filter(r=>r.repeated.length).length,
  issues,rows,scope:'Supplied sessions only. Includes completed and interrupted runs. Automatic triggers do not establish false go-arounds.'};
}
module.exports={goAroundAudit,predictionConfidence,review,suite,physicalMatrix,prepareTerrainReviews,terrainReviewSummary};
async function main(args){
 const audit=args[0]==='--go-around-audit';
 const confidence=args[0]==='--prediction-confidence';
 const physical=args[0]==='--physical-matrix';if(physical||confidence||audit)args.shift();
 if(!args.length)throw Error('Usage: node scripts/qualify-actual-flight.cjs [--physical-matrix|--prediction-confidence|--go-around-audit] <flight-report.json> [more reports...]');
 const reports=args.map(x=>JSON.parse(fs.readFileSync(x,'utf8'))),root=require('node:path').resolve(__dirname,'../runtime/apps/server/dist/live-flight');
 if(audit){
  const result=goAroundAudit(reports);console.log(JSON.stringify(result,null,2));process.exitCode=result.status==='OBSERVED'?0:2;return;
 }
 const terrain=await prepareTerrainReviews(reports,root),qualify=defaultQualifier();
 const result=(confidence?predictionConfidence:physical?physicalMatrix:suite)(reports,r=>qualify(r,terrain.get(r)));
 console.log(JSON.stringify({...result,recoveryTerrainReviews:terrainReviewSummary(reports,terrain)},null,2));process.exitCode=result.status==='PASS'?0:result.status==='FAIL'?1:2;
}
if(require.main===module)main(process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=2;});
