'use strict';
// Offline cross-session evidence gate. It does not install or activate gains.
const fs=require('node:fs');
const {review,suite}=require('./qualify-actual-flight.cjs');
const {screenResponse}=require('../runtime/apps/server/dist/live-flight/gain-screening.js');
const version='adaptive-7-nonlinear-1';
const finite=(x)=>typeof x==='number'&&Number.isFinite(x);
const cleanRegime=/^clean\/(120-180|180-250|250-350)\/(42-60t|60-72t|72-82t)$/;
function validModel(m){
 return m?.status==='observed-fit'&&m.trainSamples>=1500&&m.validationSamples>=400&&m.trainSeconds>=75&&m.validationSeconds>=20&&finite(m.minPivot)&&m.minPivot>=.003&&Array.isArray(m.validation)&&m.validation.length===6&&m.validation.every(x=>finite(x.r2)&&x.r2>=.8&&finite(x.rmse)&&x.rmse>=0)&&Array.isArray(m.coefficients)&&m.coefficients.length===6&&m.coefficients.every(row=>Array.isArray(row)&&row.length===15&&row.every(x=>finite(x)&&Math.abs(x)<=500));
}
function analyze(reports){
 const groups=new Map(),rejected=[],recovery=[];
 const seen=new Set();
 for(const r of reports){
  const q=r?.flightQuality,id=r?.session,model=r?.playerModel;
  if(!finite(id)||id<=0||seen.has(id)){rejected.push({session:id??null,reason:'Missing or duplicate session identity'});continue;}
  seen.add(id);
  if(q?.controllerEvidenceVersion!==version||typeof model!=='string'||!model.trim()){rejected.push({session:id,reason:'Controller evidence version or aircraft missing'});continue;}
  const result=review(r);
  const e=q.disturbanceRecovery;
  if(e)recovery.push({session:id,model,observedRejoin:e.rejoined===true,continuous:finite(e.continuityBreaks)&&e.continuityBreaks===0,positiveClimbSeconds:e.positiveClimbSeconds??null,minAglFt:e.minAglFt??null,status:'OBSERVED ONLY'});
  if(result.status!=='PASS'){rejected.push({session:id,reason:'Normal flight evidence not qualified'});continue;}
  const ri=q.responseIdentification;
  if(!ri?.regimes||!ri?.coupled?.regimes){rejected.push({session:id,reason:'Missing response models'});continue;}
  let screening;try{screening=screenResponse(ri);}catch{rejected.push({session:id,reason:'Malformed response models'});continue;}
  for(const [regime,fit] of Object.entries(ri.coupled.regimes)){
   if(!cleanRegime.test(regime)||!validModel(fit?.nonlinear))continue;
   const key=model+' | '+regime;
   if(!groups.has(key))groups.set(key,[]);
   groups.get(key).push({id,fit:fit.nonlinear,screen:screening[regime]});
  }
 }
 const regimes=[];
 for(const [key,rows] of groups){
  const axes={};
  for(const axis of ['pitch','roll']){
   const records=rows.map(x=>x.screen?.[axis]);
   const first=records[0];
   const same=first?.status==='candidate'&&records.every(x=>x?.status==='candidate'&&x.candidateScore?.passed===true&&['p','d'].every(k=>finite(x.candidate?.[k])&&finite(x.baseline?.[k])&&x.baseline[k]>0&&x.candidate[k]/x.baseline[k]>=.8-1e-8&&x.candidate[k]/x.baseline[k]<=1.2+1e-8&&Math.abs(x.candidate[k]/x.baseline[k]-first.candidate[k]/first.baseline[k])<=.05));
   axes[axis]={status:rows.length>=3&&same?'CONSISTENT CANDIDATE':'UNVERIFIED',sessions:rows.length,candidateRatio:rows.length>=3&&same?{p:first.candidate.p/first.baseline.p,d:first.candidate.d/first.baseline.d}:null};
  }
  regimes.push({key,sessions:rows.map(x=>x.id),nonlinearFitCoverage:rows.length>=3?'REPEATED OBSERVATIONAL FIT':'UNVERIFIED',axes});
 }
 return {normalLandingMatrix:suite(reports),regimes,disturbanceRecovery:recovery,rejected,activation:'BLOCKED',reason:'Cross-session agreement is not independently qualified coupled closed-loop deployment. Simulator provenance, build identity and actual candidate flight tests are still required.'};
}
module.exports={analyze,validModel};
if(require.main===module){
 try{const paths=process.argv.slice(2);if(!paths.length)throw Error('Usage: node scripts/qualify-controller.cjs <flight-report.json> [more reports...]');console.log(JSON.stringify(analyze(paths.map(p=>JSON.parse(fs.readFileSync(p,'utf8')))),null,2));process.exitCode=2;}catch(e){console.error(e.message);process.exitCode=2;}
}
