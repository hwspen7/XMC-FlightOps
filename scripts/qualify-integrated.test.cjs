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
 r.flightQuality.landingControlRevision='flare-response-10';
 assert.ok(!review(r,ok).missing.includes('Current landing-control revision unavailable'));
});
