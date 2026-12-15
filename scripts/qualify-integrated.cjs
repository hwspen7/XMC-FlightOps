'use strict';
// Offline simulator evidence review. No aircraft operation, gain activation,
// simulator launch, network access, or attestation of report provenance.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {check}=require('./check-maturity-release.cjs');
const {review,physicalMatrix,prepareTerrainReviews,terrainReviewSummary}=require('./qualify-actual-flight.cjs');
const GATES=['FC-01','FC-02','FC-03','FC-04','SYS-01','SYS-02','SYS-03','FTC-01','FTC-02','FTC-03','PERF-01','PERF-02','PERF-03','PERF-04','PERF-05','MIS-01','MIS-02','QA-01'];
const ROLES=['normal','weather','systems','health','ftc','performanceTrain','performanceHoldout','fuelTrain','fuelHoldout','gainTrain','gainHoldout','gainBaseline','gainTrial','mission'];
const sha=(s,n=40)=>typeof s==='string'&&s.length===n&&/^[a-f0-9]+$/.test(s);
const valid=(v,a,b)=>typeof v==='number'&&Number.isFinite(v)&&v>=a&&v<=b;
const count=v=>Number.isSafeInteger(v)&&v>=0;
const digest=b=>crypto.createHash('sha256').update(b).digest('hex');
const status=(missing,failures)=>failures.length?'FAIL':missing.length?'UNVERIFIED':'PASS';
const gate=(missing=[],failures=[],details={})=>({status:status(missing,failures),missing,failures,details});
const from=(r,aggregate=false)=>{
 const s=typeof r?.status==='string'?r.status.toLowerCase():'';
 const validList=x=>Array.isArray(x)&&x.every(v=>typeof v==='string'&&v.trim().length>0);
 const missing=validList(r?.missing)?[...r.missing]:[];
 const failures=validList(r?.failures)?[...r.failures]:[];
 // Some matrix reviewers intentionally expose child results instead of a
 // top-level failure list. Every reviewer must still supply its missing list.
 if(!validList(r?.missing)||(!validList(r?.failures)&&!(aggregate&&r?.failures===undefined)))missing.push('Malformed independent reviewer verdict');
 if(s==='fail')failures.push('Independent reviewer failed');
 else if(s!=='pass')missing.push('Independent reviewer did not pass');
 return gate(missing,failures,{review:r});
};
const safe=(f)=>{try{return f();}catch(e){return gate(['Malformed or insufficient reviewer input: '+e.message]);}};
const combine=(rows)=>gate(rows.flatMap(r=>r.missing),rows.flatMap(r=>r.failures),{reviews:rows.map(r=>r.details)});
function loadReviewers(root,terrainReviews=new WeakMap()){
 const get=(file)=>require(path.resolve(root,file+'.js'));
 const qualify=get('landing-rollout-evidence').qualifyLandingReport;
 const landing=r=>qualify(r,terrainReviews.get(r));
 return {landing:r=>review(r,landing),landingMatrix:r=>physicalMatrix(r,landing),weather:get('weather-audit').weatherMatrix,ftc:get('ftc-qualification').qualifyFtcMatrix,
  performance:get('performance-calibration').calibratePerformance,fuel:get('fuel-mission').calibrateMissionFuel,coupled:get('coupled-screening').qualifyCoupledCandidates,
  trial:get('gain-trial').reviewGainTrial,mission:get('mission-execution').qualifyMissionMatrix,
  controls:get('control-readback').requestNames,systems:get('subsystem-audit').subsystemNames,healthFlags:get('health-continuity').healthFlags};
}
function ciEvidence(ci,revision){
 const missing=[],failures=[];
 const run=ci?.run,jobs=ci?.jobs?.jobs,pub=ci?.publication;
 const repo='hwspen7/XMC-FlightOps';
 if(run?.head_sha!==revision||run?.repository?.full_name!==repo||run?.name!=='Quality Checks'||!count(run?.id)||run.id===0||run?.status!=='completed')missing.push('Completed exact-source Quality Checks run required');
 else if(run.conclusion!=='success')failures.push('Quality Checks did not succeed');
 const names=['validate','Native core (windows-latest)','Native core (macos-latest)','Native core (ubuntu-latest)'];
 if(!Array.isArray(jobs)||ci.jobs.total_count!==jobs.length||jobs.length!==names.length)missing.push('Complete Quality Checks job list required');
 else for(const n of names){
  const j=jobs.filter(x=>x.name===n);
  if(j.length!==1||j[0].run_id!==run?.id||j[0].head_sha!==revision||j[0].status!=='completed')missing.push('Exact-source completed CI job: '+n);
  else if(j[0].conclusion!=='success')failures.push('Failed CI job: '+n);
 }
 if(pub?.head_sha!==revision||pub?.repository?.full_name!==repo||pub?.name!=='Publish Windows adaptive flight-control runtime'||pub?.status!=='completed'||!count(pub?.id)||pub.id===0)missing.push('Completed exact-source Windows publication required');
 else if(pub.conclusion!=='success')failures.push('Windows runtime publication did not succeed');
 return gate(missing,failures,{qualityRun:run?.id??null,publicationRun:pub?.id??null,scope:'Supplied GitHub API records; offline provenance not authenticated'});
}
function identity(r,release){
 const expected={sourceCommit:release.sourceCommit,manifestSha256:release.manifestSha256,installedPluginSha256:release.installedPluginSha256,protocol:7};
 const eq=x=>x&&Object.keys(expected).every(k=>x[k]===expected[k]);
 return r?.sourceCommit===expected.sourceCommit&&eq(r.runtimeIdentity?.start)&&eq(r.runtimeIdentity?.end);
}
function readbacks(reports,field,names){
 const missing=[],failures=[],totals=Object.fromEntries(names.map(k=>[k,0]));
 if(!reports.length)missing.push('No readback sessions');
 for(const r of reports){
  const q=r.flightQuality?.[field],id=r.session;
  if(!q||!count(q.samples)||q.samples<20||q.invalidSamples!==0||!q.channels){missing.push('Insufficient valid '+field+' samples '+id);continue;}
  for(const n of names){
   const c=q.channels[n];
   if(!c||!['requested','matched','mismatched','unavailable'].every(k=>count(c[k]))||c.requested!==c.matched+c.mismatched+c.unavailable||c.requested>q.samples){missing.push('Invalid channel '+n+' session '+id);continue;}
   if(c.mismatched>0)failures.push('Measured mismatch '+n+' session '+id);
   if(c.unavailable>0)missing.push('Requested readback unavailable '+n+' session '+id);
   totals[n]+=c.matched;
  }
 }
 for(const n of names)if(totals[n]<2)missing.push('No independent requested/readback coverage: '+n);
 return gate(missing,failures,{matched:totals});
}
function health(reports,names){
 const missing=[],failures=[],covered=new Set();
 for(const r of reports){
  const e=r.flightQuality?.healthContinuity;
  if(!e||!count(e.samples)||e.samples<20||e.gaps!==0||!e.channels){missing.push('Continuous channel retention evidence missing '+r.session);continue;}
  for(const n of names){
   const v=e.channels[n];
   if(!v||!['confirmed','missingWhileConfirmed','lostLatch','recoveredAfterMissing'].every(k=>count(v[k]))||v.recoveredAfterMissing>v.confirmed||v.missingWhileConfirmed>e.samples){missing.push('Malformed retention channel '+n);continue;}
   if(v.lostLatch)failures.push('Confirmed fault cleared without valid recovery: '+n+' session '+r.session);
   if(v.confirmed&&v.missingWhileConfirmed&&v.recoveredAfterMissing)covered.add(n);
  }
 }
 for(const n of names)if(!covered.has(n))missing.push('Missing observed fault, channel loss and recovery episode: '+n);
 return gate(missing,failures,{covered:[...covered]});
}
function mass(reports){
 const missing=[],failures=[];
 if(!reports.length)missing.push('No normal mass sessions');
 for(const r of reports){
  const e=r.flightQuality?.healthContinuity;
  if(!e||!['samples','gaps','massMeasured','massFallback','massRejected','massViolations'].every(k=>count(e[k]))||e.samples<100||e.massMeasured+e.massFallback!==e.samples||e.massRejected>e.massFallback||e.gaps||e.massMeasured/e.samples<.95)missing.push('Insufficient continuous measured mass provenance '+r.session);
  if(e?.massViolations>0)failures.push('Mass continuity/provenance violation '+r.session);
 }
 return gate(missing,failures);
}
function handling(reports){
 if(!reports.length)return gate(['No normal handling sessions']);
 return combine(reports.map(r=>{
  const q=r.flightQuality?.handling,m=[],f=[];
  if(!q||q.verdict?.status!=='pass'||q.invalidSamples!==0||q.continuityBreaks!==0||!q.phases)m.push('Handling evidence insufficient '+r.session);
  if(q?.verdict?.status==='fail')f.push('Handling failure '+r.session);
  for(const [name,seconds] of [['Rotation',.2],['Initial climb',2],['Final approach',5],['Flare',.5],['Rollout',1]]){
   const p=q?.phases?.[name];
   if(!p||!valid(p.seconds,seconds,1e7)||!valid(p.samples,2,1e8)||!Array.isArray(p.violations))m.push('Missing handling phase '+name+' '+r.session);
   else if(p.violations.length)f.push(name+': '+p.violations.join('; '));
   if(p&&['Rotation','Flare','Rollout'].includes(name)&&(!valid(p.measuredSamples,2,p.samples)||p.missingReadback!==0))m.push('Missing direct-control observations '+name+' '+r.session);
  }
  return gate(m,f);
 }));
}
function modelGate(m,label){
 if(m?.status==='validated')return gate([],[],{model:m});
 return gate([label+' independent model not validated'],['rejected','fail','FAIL'].includes(m?.status)?[label+' held-out prediction rejected']:[],{model:m});
}
function runwayGate(models){
 const m=[],f=[],entries=Object.entries(models??{});
 const codes=new Set(entries.map(([k])=>k.split('/')[1]));
 if(codes.size<2)m.push('Two distinct observed runway condition codes required');
 for(const code of codes)for(const phase of ['takeoff','landing']){
  const x=models[phase+'/'+code];if(x?.status!=='validated')m.push('Independent '+phase+' model missing for condition '+code);if(x?.status==='rejected')f.push('Rejected runway condition '+phase+'/'+code);
 }
 return gate(m,f,{models});
}
function integrated(campaign,reports,release,ci,api){
 const globalMissing=[],globalFailures=[],map=new Map(),used=new Set();
 const revision=release?.sourceCommit;
 if(release?.status!=='MATCHED'||!sha(revision)||!sha(release?.manifestSha256,64)||!sha(release?.installedPluginSha256,64))globalMissing.push('Matching on-disk runtime and installed simulator plugin required');
 if(campaign?.version!==1||campaign?.sourceCommit!==revision)globalMissing.push('Campaign version or exact source mismatch');
 if(!Array.isArray(reports)||!reports.length||reports.length>200)globalMissing.push('1–200 distinct actual-report inputs required');
 for(const r of Array.isArray(reports)?reports:[]){
  if(!valid(r?.session,1,1e15)||!Number.isSafeInteger(r.session)||map.has(r.session)){globalMissing.push('Duplicate or invalid report session');continue;}
  map.set(r.session,r);
  if(!identity(r,release??{}))globalMissing.push('Report runtime identity mismatch '+r.session);
  if(r.playerModel!=='Laminar Research 737-800'||r.stopConfirmed!==true)globalMissing.push('Native stock B738 and confirmed stop required '+r.session);
  if(r.incident&&r.incident.release!==true)globalFailures.push('Incident cleanup not confirmed '+r.session);
 }
 const groups={};
 for(const key of ROLES){
  const ids=campaign?.roles?.[key];
  if(!Array.isArray(ids)||!ids.length||new Set(ids).size!==ids.length){globalMissing.push('Missing or duplicate role '+key);groups[key]=[];continue;}
  groups[key]=ids.flatMap(id=>{const r=map.get(id);if(!r){globalMissing.push('Unknown session '+id+' in '+key);return [];}used.add(id);return [r];});
 }
 for(const k of Object.keys(campaign?.roles??{}))if(!ROLES.includes(k))globalMissing.push('Unknown evidence role '+k);
 for(const id of map.keys())if(!used.has(id))globalMissing.push('Unassigned supplied report '+id);
 const normalKeys=['normal','systems','performanceTrain','performanceHoldout','fuelTrain','fuelHoldout','gainTrain','gainHoldout','gainBaseline','mission'];
 const normalReports=[...new Map(normalKeys.flatMap(k=>groups[k]).map(r=>[r.session,r])).values()];
 for(const r of normalReports){
  if(r.incident||r.gainTrial||r.completed!==true||!Array.isArray(r.gaps)||r.gaps.length)globalFailures.push('Normal evidence role contains interrupted or experimental flight '+r.session);
  if(r.flightQuality?.landingQualification?.status==='fail'||r.flightQuality?.handling?.verdict?.status==='fail'||r.flightQuality?.weatherQuality?.verdict?.status==='fail')globalFailures.push('Failed normal flight quality '+r.session);
 }
 for(const [a,b] of [['performanceTrain','performanceHoldout'],['fuelTrain','fuelHoldout'],['gainTrain','gainHoldout'],['gainBaseline','gainTrial'],['gainTrain','gainBaseline'],['gainHoldout','gainBaseline'],['gainTrain','gainTrial'],['gainHoldout','gainTrial']]){
  const ids=new Set(groups[a].map(r=>r.session));if(groups[b].some(r=>ids.has(r.session)))globalMissing.push('Overlapping independent roles '+a+'/'+b);
 }
 for(const r of groups.weather){if(r.gainTrial||r.incident&&(!Array.isArray(r.incident.events)||!r.incident.events.length||r.incident.events.some(e=>e.selector!=='rel_wind_shear')))globalMissing.push('Weather role contains unrelated fault '+r.session);}
 const ciResult=ciEvidence(ci,revision);
 const gates={};
 const run=(id,fn)=>gates[id]=safe(fn);
 run('FC-01',()=>from(api.landingMatrix(groups.normal),true));
 run('FC-02',()=>{
  const model=api.coupled(groups.gainTrain,groups.gainHoldout),m=[],f=[],reviews=[];
  if(groups.gainBaseline.length!==1||groups.gainTrial.length!==1)m.push('One independent baseline and candidate trial pair required');
  else{
   const baseline=groups.gainBaseline[0],trial=groups.gainTrial[0],p=trial.gainTrial?.profile;
   const candidate=model.regimes?.find(x=>x.regime===p?.regime&&x.status==='validated-candidate');
   const sameIds=(a,b)=>Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every(x=>Number.isSafeInteger(x)&&x>0)&&b.every(x=>Number.isSafeInteger(x)&&x>0)&&new Set(a).size===a.length&&new Set(b).size===b.length&&a.every(x=>b.includes(x));
   if(!candidate||!p||p.sourceCommit!==revision||!sameIds(candidate.trainingSessions,p.trainingSessions)||!sameIds(candidate.validationSessions,p.validationSessions)||!['pitchP','pitchD','rollP','rollD'].every(k=>valid(p.ratio?.[k],.8,1.2)&&p.ratio[k]===candidate.ratio?.[k]))m.push('Trial must match the independently screened candidate and its training/holdout sessions');
   const v=from(api.trial(baseline,trial));m.push(...v.missing);f.push(...v.failures);reviews.push(v.details);
  }
  if(model.regimes?.some(x=>x.status==='rejected'))f.push('Rejected independent coupled model');
  return gate(m,f,{model,reviews});
 });
 run('FC-03',()=>from(api.weather(groups.weather)));
 run('FC-04',()=>handling(normalReports));
 run('SYS-01',()=>readbacks(groups.systems,'subsystemManagement',api.systems));
 run('SYS-02',()=>readbacks(groups.systems,'controlReadback',api.controls));
 run('SYS-03',()=>health(groups.health,api.healthFlags));
 const ftc=safe(()=>from(api.ftc(groups.ftc),true));for(const id of ['FTC-01','FTC-02','FTC-03'])gates[id]={...ftc,details:{...ftc.details,scope:'Conjunctive representative FTC matrix; isolation, authority and law/outcome all required'}};
 run('PERF-01',()=>mass(normalReports));
 let perf,perfError;try{perf=api.performance(groups.performanceTrain,groups.performanceHoldout);}catch(e){perfError=e.message;}
 for(const [id,key] of [['PERF-02','cgTrim'],['PERF-03','thrust']])run(id,()=>perfError?gate([perfError]):modelGate(perf?.[key],key));
 run('PERF-04',()=>{const x=api.fuel(groups.fuelTrain,groups.fuelHoldout);return modelGate(x,'Whole-mission fuel');});
 run('PERF-05',()=>perfError?gate([perfError]):runwayGate(perf?.runway));
 const mission=safe(()=>from(api.mission(groups.mission),true));gates['MIS-01']=mission;gates['MIS-02']=mission;
 run('QA-01',()=>combine([gates['FC-01'],...normalReports.map(r=>from(api.landing(r)))]));
 const missing=[...globalMissing,...ciResult.missing],failures=[...globalFailures,...ciResult.failures];
 for(const id of GATES){if(gates[id].status==='FAIL')failures.push(id+' failed');else if(gates[id].status!=='PASS')missing.push(id+' not qualified');}
 gates['QA-02']=gate(missing,failures,{release,ci:ciResult});
 return {version:1,sourceCommit:revision??null,status:gates['QA-02'].status,passed:Object.values(gates).filter(g=>g.status==='PASS').length,total:19,gates,scope:'Offline review of supplied native simulator evidence and on-disk release identity only; no provenance authentication, loaded-plugin attestation, actual aviation or gain activation'};
}
function readJson(file,max){const s=fs.statSync(file);if(!s.isFile()||s.size>max)throw Error('Invalid or oversized input '+path.basename(file));const b=fs.readFileSync(file);return {value:JSON.parse(b.toString('utf8')),sha256:digest(b)};}
async function main(args){
 if(args.length!==2)throw Error('Usage: node scripts/qualify-integrated.cjs campaign.json "X-Plane installation path"');
 const file=path.resolve(args[0]),dir=path.dirname(file),c=readJson(file,1024*1024),campaign=c.value;
 const root=path.resolve(__dirname,'../runtime');
 if(!Array.isArray(campaign.reports)||!campaign.reports.length||campaign.reports.length>200||campaign.reports.some(p=>typeof p!=='string')||new Set(campaign.reports).size!==campaign.reports.length)throw Error('Invalid report file list');
 let bytes=0;const reports=campaign.reports.map(p=>{const file=path.resolve(dir,p);bytes+=fs.statSync(file).size;if(bytes>256*1024*1024)throw Error('Combined report input exceeds 256 MiB');return readJson(file,32*1024*1024);});
 const ciFiles={run:readJson(path.resolve(dir,campaign.ci.run),2*1024*1024),jobs:readJson(path.resolve(dir,campaign.ci.jobs),4*1024*1024),publication:readJson(path.resolve(dir,campaign.ci.publication),2*1024*1024)};
 const ci=Object.fromEntries(Object.entries(ciFiles).map(([k,x])=>[k,x.value]));
 const values=reports.map(x=>x.value),reviewerRoot=path.join(root,'apps/server/dist/live-flight'),terrain=await prepareTerrainReviews(values,reviewerRoot);
 const r=integrated(campaign,values,check(root,args[1]),ci,loadReviewers(reviewerRoot,terrain));
 return {...r,recoveryTerrainReviews:terrainReviewSummary(values,terrain),campaignSha256:c.sha256,ciSha256:Object.fromEntries(Object.entries(ciFiles).map(([k,x])=>[k,x.sha256])),reports:reports.map(x=>({session:x.value.session,sha256:x.sha256}))};
}
module.exports={GATES,ROLES,integrated,ciEvidence,loadReviewers,readbacks,health,mass,runwayGate};
if(require.main===module)main(process.argv.slice(2)).then(r=>{console.log(JSON.stringify(r,null,2));process.exitCode=r.status==='PASS'?0:r.status==='FAIL'?1:2;}).catch(e=>{console.log(JSON.stringify({status:'UNVERIFIED',error:e.message}));process.exitCode=2;});
