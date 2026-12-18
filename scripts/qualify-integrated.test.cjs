'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const {GATES,ROLES,integrated,ciEvidence,loadReviewers,readbacks,health,mass,runwayGate}=require('./qualify-integrated.cjs');
const revision='a'.repeat(40),release={status:'MATCHED',sourceCommit:revision,manifestSha256:'b'.repeat(64),installedPluginSha256:'c'.repeat(64)};
const identity={sourceCommit:revision,manifestSha256:release.manifestSha256,installedPluginSha256:release.installedPluginSha256,protocol:7};
const run=(name,id)=>({name,id,head_sha:revision,repository:{full_name:'hwspen7/XMC-FlightOps'},status:'completed',conclusion:'success'});
const makeCI=()=>({run:run('Quality Checks',10),publication:run('Publish Windows adaptive flight-control runtime',11),jobs:{total_count:4,jobs:['validate','Native core (windows-latest)','Native core (macos-latest)','Native core (ubuntu-latest)'].map(name=>({name,run_id:10,head_sha:revision,status:'completed',conclusion:'success'}))}});
const ok=()=>({status:'pass',missing:[],failures:[]}),fit={status:'validated'};
const names={systems:['battery'],controls:['pitch'],healthFlags:['Zero measured fuel']};
const phase={seconds:10,samples:100,measuredSamples:100,missingReadback:0,violations:[]};
const counts={requested:20,matched:20,mismatched:0,unavailable:0};
const ratio={pitchP:1.2,pitchD:1,rollP:1.2,rollD:1};
const profile={regime:'clean/180-250/60-72t',sourceCommit:revision,ratio,trainingSessions:[1,2,3],validationSessions:[4,5]};
function report(session){return {session,sourceCommit:revision,runtimeIdentity:{start:{...identity},end:{...identity}},playerModel:'Laminar Research 737-800',stopConfirmed:true,completed:true,gaps:[],flightQuality:{landingQualification:ok(),weatherQuality:{verdict:ok()},handling:{verdict:ok(),invalidSamples:0,continuityBreaks:0,phases:Object.fromEntries(['Rotation','Initial climb','Final approach','Flare','Rollout'].map(k=>[k,{...phase}]))},subsystemManagement:{samples:20,invalidSamples:0,channels:{battery:{...counts}}},controlReadback:{samples:20,invalidSamples:0,channels:{pitch:{...counts}}},healthContinuity:{samples:100,gaps:0,massMeasured:100,massFallback:0,massRejected:0,massViolations:0,channels:{'Zero measured fuel':{confirmed:1,missingWhileConfirmed:5,lostLatch:0,recoveredAfterMissing:1}}}}};}
function fixture(){
 const reports=Array.from({length:9},(_,i)=>report(i+1));
 reports[6].gainTrial={profile:structuredClone(profile)};
 reports[7].incident={release:true,events:[]};
 const roles={normal:[1,2,3,4,5],weather:[1,2,3,4,5,6],systems:[1],health:[8],ftc:[8],performanceTrain:[1,2,3],performanceHoldout:[4,5],fuelTrain:[1,2,3],fuelHoldout:[4,5],gainTrain:[1,2,3],gainHoldout:[4,5],gainBaseline:[6],gainTrial:[7],mission:[9]};
 // Deliberate stubs test orchestration only; real reviewers are separately
 // exercised by source tests and the real integration negative tests below.
 const api={...names,landing:ok,landingMatrix:ok,weather:ok,ftc:ok,mission:ok,trial:ok,fuel:()=>fit,performance:()=>({cgTrim:fit,thrust:fit,runway:{'takeoff/1':fit,'landing/1':fit,'takeoff/2':fit,'landing/2':fit}}),coupled:()=>({regimes:[{...profile,status:'validated-candidate'}]})};
 const campaign={version:1,sourceCommit:revision,roles};
 return {campaign,reports,api,release:{...release},ci:makeCI()};
}
const evaluate=x=>integrated(x.campaign,x.reports,x.release,x.ci,x.api);
test('all nineteen gates are conjunctive and the full orchestration positive fixture can pass',()=>{
 const f=fixture(),r=evaluate(f);assert.equal(r.status,'PASS');assert.equal(r.passed,19);assert.deepEqual(Object.keys(r.gates).sort(),[...GATES,'QA-02'].sort());assert.equal(ROLES.length,14);
});
test('each independent reviewer failure prevents integrated success',()=>{
 for(const key of ['landing','landingMatrix','weather','ftc','mission','trial','fuel']){
  const f=fixture();f.api[key]=()=>({status:'fail',failures:['injected test failure']});assert.equal(evaluate(f).status,'FAIL',key);
 }
});
test('missing, rejected, mixed or duplicate evidence cannot be promoted',()=>{
 for(const mutate of [
  f=>delete f.campaign.roles.weather,
  f=>f.campaign.roles.normal.push(99),
  f=>f.reports.push(structuredClone(f.reports[0])),
  f=>f.reports.push(report(99)),
  f=>f.reports[0].runtimeIdentity.end.manifestSha256='d'.repeat(64),
  f=>f.reports[0].sourceCommit='d'.repeat(40),
  f=>f.campaign.roles.gainHoldout=[1,5],
  f=>f.reports[6].gainTrial.profile.ratio.pitchP=1.1,
  f=>f.reports[6].gainTrial.profile.trainingSessions=[1,1,2],
  f=>f.campaign.roles.gainBaseline=[1],
  f=>f.campaign.roles.gainTrial=[7,5],
  f=>f.api.weather=()=>({status:'pass',missing:null,failures:[]}),
  f=>f.api.weather=()=>({status:'pass',missing:[],failures:null}),
  f=>f.api.mission=()=>({status:'pass'}),
  f=>f.api.landingMatrix=()=>({status:'pass',missing:[null]}),
  f=>f.release.status='UNVERIFIED',
  f=>f.ci.run.head_sha='d'.repeat(40),
  f=>f.ci.jobs.jobs.pop(),
  f=>f.ci.publication.status='in_progress',
  f=>f.api.performance=()=>({cgTrim:fit,thrust:fit,runway:{}}),
  f=>f.api.mission=()=>({status:'unverified'}),
 ]){const f=fixture();mutate(f);assert.notEqual(evaluate(f).status,'PASS');}
});
test('failures dominate unverified evidence; missing roles cannot hide failed reports',()=>{
 const f=fixture();delete f.campaign.roles.weather;f.reports[7].incident.release=false;assert.equal(evaluate(f).status,'FAIL');
 const g=fixture();g.reports[0].flightQuality.landingQualification.status='fail';assert.equal(evaluate(g).status,'FAIL');
});
test('CI requires all exact-source jobs and successful publication',()=>{
 assert.equal(ciEvidence(makeCI(),revision).status,'PASS');
 const c=makeCI();c.jobs.jobs[0].conclusion='failure';assert.equal(ciEvidence(c,revision).status,'FAIL');
 const d=makeCI();d.jobs.jobs[0].run_id=99;assert.equal(ciEvidence(d,revision).status,'UNVERIFIED');
});
test('independent readback and latch gates reject inconsistencies',()=>{
 const r=report(1);assert.equal(readbacks([r],'controlReadback',names.controls).status,'PASS');
 r.flightQuality.controlReadback.channels.pitch.matched=19;assert.equal(readbacks([r],'controlReadback',names.controls).status,'UNVERIFIED');
 r.flightQuality.controlReadback.channels.pitch.mismatched=1;assert.equal(readbacks([r],'controlReadback',names.controls).status,'FAIL');
 assert.equal(health([r],names.healthFlags).status,'PASS');r.flightQuality.healthContinuity.channels['Zero measured fuel'].lostLatch=1;assert.equal(health([r],names.healthFlags).status,'FAIL');
 assert.equal(mass([r]).status,'PASS');r.flightQuality.healthContinuity.massViolations=1;assert.equal(mass([r]).status,'FAIL');
 assert.equal(runwayGate({'takeoff/1':fit,'landing/1':fit}).status,'UNVERIFIED');
});
test('loads actual built source reviewers and refuses synthetic labels without measured evidence',()=>{
 const f=fixture();f.api=loadReviewers(path.resolve(__dirname,'../apps/server/dist/live-flight'));
 const r=evaluate(f);assert.notEqual(r.status,'PASS');assert.notEqual(r.gates['FC-01'].status,'PASS');assert.notEqual(r.gates['FTC-01'].status,'PASS');assert.notEqual(r.gates['MIS-01'].status,'PASS');
});

test('CLI rejects an absent campaign with structured UNVERIFIED result and exit 2',()=>{const {spawnSync}=require('node:child_process');const p=spawnSync(process.execPath,[path.resolve(__dirname,'qualify-integrated.cjs'),'missing-campaign.json','missing-sim'],{encoding:'utf8'});assert.equal(p.status,2);assert.equal(JSON.parse(p.stdout).status,'UNVERIFIED');});

test('current flight reviewer requires the new landing controller revision, not a historical label',()=>{
 const {review}=require('./qualify-actual-flight.cjs'),r=report(1);
 r.flightQuality.landingControlRevision='flare-response-3';
 assert.ok(review(r,ok).missing.includes('Current landing-control revision unavailable'));
 r.flightQuality.landingControlRevision='flare-response-4';
 assert.ok(review(r,ok).missing.includes('Current landing-control revision unavailable'));
 r.flightQuality.landingControlRevision='flare-response-5';
 assert.ok(review(r,ok).missing.includes('Current landing-control revision unavailable'));
 r.flightQuality.landingControlRevision='flare-response-6';
 assert.ok(review(r,ok).missing.includes('Current landing-control revision unavailable'));
 r.flightQuality.landingControlRevision='flare-response-7';
 assert.ok(review(r,ok).missing.includes('Current landing-control revision unavailable'));
 r.flightQuality.landingControlRevision='flare-response-8';
 assert.ok(review(r,ok).missing.includes('Current landing-control revision unavailable'));
 r.flightQuality.landingControlRevision='flare-response-9';
 assert.ok(review(r,ok).missing.includes('Current landing-control revision unavailable'));
 r.flightQuality.landingControlRevision='flare-response-11';
 assert.ok(review(r,ok).missing.includes('Current landing-control revision unavailable'));
 r.flightQuality.landingControlRevision='flare-response-12';
 assert.ok(review(r,ok).missing.includes('Current landing-control revision unavailable'));
 r.flightQuality.landingControlRevision='flare-response-13';
 assert.ok(review(r,ok).missing.includes('Current landing-control revision unavailable'));
 r.flightQuality.landingControlRevision='flare-response-14';
 assert.ok(review(r,ok).missing.includes('Current landing-control revision unavailable'));
 r.flightQuality.landingControlRevision='flare-response-15';
 assert.ok(review(r,ok).missing.includes('Current landing-control revision unavailable'));
 r.flightQuality.landingControlRevision='flare-response-16';
 assert.ok(review(r,ok).missing.includes('Current landing-control revision unavailable'));
 r.flightQuality.landingControlRevision='flare-response-17';
 assert.ok(review(r,ok).missing.includes('Current landing-control revision unavailable'));
 r.flightQuality.landingControlRevision='flare-response-18';
 assert.ok(review(r,ok).missing.includes('Current landing-control revision unavailable'));
 r.flightQuality.landingControlRevision='flare-response-19';
 assert.ok(review(r,ok).missing.includes('Current landing-control revision unavailable'));
 r.flightQuality.landingControlRevision='flare-response-20';
 assert.ok(review(r,ok).missing.includes('Current landing-control revision unavailable'));
 r.flightQuality.landingControlRevision='flare-response-21';
 assert.ok(review(r,ok).missing.includes('Current landing-control revision unavailable'));
 r.flightQuality.landingControlRevision='flare-response-22';
 assert.ok(review(r,ok).missing.includes('Current landing-control revision unavailable'));
 r.flightQuality.landingControlRevision='flare-response-23';
 assert.ok(review(r,ok).missing.includes('Current landing-control revision unavailable'));
 r.flightQuality.landingControlRevision='flare-response-24';
 assert.ok(review(r,ok).missing.includes('Current landing-control revision unavailable'));
 r.flightQuality.landingControlRevision='flare-response-25';
 assert.ok(review(r,ok).missing.includes('Current landing-control revision unavailable'));
 r.flightQuality.landingControlRevision='flare-response-27';
 assert.ok(!review(r,ok).missing.includes('Current landing-control revision unavailable'));
});

test('physical simulator matrix requires actual raw terminal contexts rather than five wind labels',()=>{
 const {physicalMatrix}=require('./qualify-actual-flight.cjs');
 const reports=Array.from({length:5},(_,i)=>report(i+1));
 for(const [i,r] of reports.entries()){
  r.surfaceMode='runway-to-pilot';r.pilotHandoverConfirmed=true;r.terrainSamples=100;
  r.feedbackDiagnostics={finalSimRateSet:1,finalGroundRateSet:1,finalNativeFault:'none'};
  const q=r.flightQuality;
  q.landingControlRevision='flare-response-27';q.landingRolloutEvidence={revision:'ld12-2',samples:[]};q.groundMotionEvidence={revision:'ground-motion-2'};q.phases={};q.warnings=[];
  const winds=[[0,0],[10,0],[-10,0],[0,10],[0,-5]],w=winds[i];q.observedEnvironment={finalSamples:100,minCrosswindKt:w[0],maxCrosswindKt:w[0],minHeadwindKt:w[1],maxHeadwindKt:w[1]};
 }
 assert.equal(physicalMatrix(reports,ok).status,'UNVERIFIED');
 for(const [i,r] of reports.entries()){
  r.manualHandover={runway:{name:i===0?'TEST 36':'TEST2 36',length:2200+i*200}};
  r.normalRecovery={attempts:i>=3?1:0,decisions:i>=3?[{action:i===3?'Retry':'Divert'}]:[]};
  r.flightQuality.landingRolloutEvidence.samples=Array.from({length:21},(_,j)=>({clock:j*.1,stage:'Flare',attempt:r.normalRecovery.attempts,ground:0,flareContext:{massKg:60000+i*1500,cgMac:22+i}}));
 }
 // Stub the reviewer only to exercise coverage bookkeeping; this fixture
 // is intentionally NOT evidence of a real or qualified physical flight.
 const residual={samples:3,meanErrorM:2,meanAbsoluteErrorM:3,maxAbsoluteErrorM:5,meanTimeErrorSeconds:.1};
 const stub=r=>{if(r.normalRecovery.attempts)r.flightQuality.recoveryFlightQualification=ok();r.flightQuality.contactPredictionCalibration={status:'measured',attempt:r.normalRecovery.attempts,actualClock:2.1,actualStationM:300,contactBracketSeconds:.1,constant:{...residual},trend:{...residual}};return ok();};
 assert.equal(physicalMatrix(reports,stub).status,'PASS');
 const mixed=structuredClone(reports);
 mixed[3].normalRecovery.decisions=[{action:'Retry'},{action:'Divert'}];
 assert.equal(physicalMatrix(mixed,stub).coverage.sameRunwayRecoverySessions,0);
 assert.equal(physicalMatrix(reports,ok).status,'UNVERIFIED');
 assert.equal(physicalMatrix(reports,stub).status,'PASS');
 const {predictionConfidence}=require('./qualify-actual-flight.cjs');
 assert.equal(predictionConfidence(reports,stub).radiusM,null);
 const campaign=Array.from({length:19},(_,i)=>{
  const r=structuredClone(reports[i%5]);r.session=i+1;
  for(const sample of r.flightQuality.landingRolloutEvidence.samples)Object.assign(sample,{latitude:i,longitude:0,speedKt:155,sinkFpm:-200,pitchDeg:3,bankDeg:0});
  return r;
 });
 const score=r=>{stub(r);r.flightQuality.contactPredictionCalibration.trend.maxAbsoluteErrorM=r.session<=9?5+r.session:10;return ok();};
 const result=predictionConfidence(campaign.slice().reverse(),score);
 assert.equal(result.status,'PASS');assert.equal(result.radiusM,14);assert.equal(result.observedCoverage,1);
 const bad=r=>{score(r);if(r.session>=18)r.flightQuality.contactPredictionCalibration.constant.maxAbsoluteErrorM=100;return ok();};
 const drift=predictionConfidence(campaign,bad);
 assert.equal(drift.radiusM,14);assert.equal(drift.status,'FAIL');assert.equal(drift.observedCoverage,.8);
 campaign[18].flightQuality.landingRolloutEvidence=structuredClone(campaign[0].flightQuality.landingRolloutEvidence);
 campaign[18].normalRecovery=structuredClone(campaign[0].normalRecovery);
 assert.equal(predictionConfidence(campaign,score).status,'UNVERIFIED');
 const invalid=r=>{stub(r);r.flightQuality.contactPredictionCalibration.trend.samples=0;return ok();};
 assert.equal(physicalMatrix(reports,invalid).status,'UNVERIFIED');
 const inconsistent=r=>{stub(r);r.flightQuality.contactPredictionCalibration.constant.meanErrorM=99;return ok();};
 assert.equal(physicalMatrix(reports,inconsistent).status,'UNVERIFIED');
 const wrongAttempt=r=>{stub(r);r.flightQuality.contactPredictionCalibration.attempt=4;return ok();};
 assert.equal(physicalMatrix(reports,wrongAttempt).status,'UNVERIFIED');
 reports[4].runtimeIdentity.end.protocol=6;assert.equal(physicalMatrix(reports,stub).status,'UNVERIFIED');reports[4].runtimeIdentity.end.protocol=7;
 reports[4].flightQuality.landingRolloutEvidence.samples=[];assert.equal(physicalMatrix(reports,stub).status,'UNVERIFIED');
 reports[4].session=reports[3].session;assert.equal(physicalMatrix(reports,stub).status,'UNVERIFIED');
});

test('offline review rejects an empty unverified verdict or a failed verdict without enumerated reasons',()=>{
 const {review}=require('./qualify-actual-flight.cjs'),r=report(1);
 r.flightQuality.phases={};r.flightQuality.warnings=[];
 assert.equal(review(r,()=>({status:'fail',missing:[],failures:[]})).status,'FAIL');
 assert.ok(review(r,()=>({status:'unverified',missing:[],failures:[]})).missing.includes('Independent landing reviewer did not pass'));
 assert.ok(review(r,()=>({status:'pass',missing:null,failures:[]})).missing.includes('Malformed independent landing verdict'));
 r.flightQuality.phases={};r.flightQuality.warnings=[];
 r.flightQuality.recoveryFlightQualification=ok();
 r.flightQuality.contactPredictionCalibration={status:'measured'};
 review(r,ok);
 assert.equal(r.flightQuality.recoveryFlightQualification,undefined);
 assert.equal(r.flightQuality.contactPredictionCalibration,undefined);
});

test('go-around frequency includes interruptions and distinguishes console, mixed, and rejected requests',()=>{
 const {goAroundAudit}=require('./qualify-actual-flight.cjs');
 const make=(session,causes)=>({session,sourceCommit:revision,surfaceMode:'runway-to-pilot',completed:session!==2,
  normalRecovery:{attempts:causes.length},flightQuality:{landingControlRevision:'flare-response-27',landingTransitionEvidence:{
   revision:'ld-r12-18-1',overflow:false,samples:[{stage:'Final approach'},...causes.map((reasons,attempt)=>({
    stage:'Go-around',clock:100+attempt,decision:{outcome:'go-around',attempt,reasons}}))]}}});
 const rows=[make(1,[]),make(2,[['Speed'],['Speed','Console request']]),make(3,[['Console request']])];
 rows[1].flightQuality.landingTransitionEvidence.rejected={decision:{outcome:'go-around',reasons:['Gear']}};
 const result=goAroundAudit(rows);
 assert.equal(result.automaticSessionFraction,1/3);assert.equal(result.interrupted,1);assert.equal(result.repeatedSessions,1);
 assert.deepEqual(result.rows[1].rejected,['Gear']);assert.deepEqual(result.rows[1].repeated,['Speed']);
 assert.equal(goAroundAudit([...rows,rows[0]]).automaticSessionFraction,null);
 for(const mutate of [r=>r.normalRecovery.attempts++,r=>r.flightQuality.landingTransitionEvidence.overflow=true,
   r=>r.sourceCommit='b'.repeat(40),r=>r.flightQuality.landingTransitionEvidence.samples[1].decision.attempt=2]){
  const input=structuredClone(rows);mutate(input[1]);assert.equal(goAroundAudit(input).automaticSessionFraction,null);
 }
});
