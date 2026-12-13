import {readFileSync,statSync} from 'node:fs';
import {resolve} from 'node:path';
import type {FlightTelemetry,GainTrialProfile,GainTrialEvidence,GainTrialRatio} from '@xplane/shared';
const neutral:GainTrialRatio={pitchP:1,pitchD:1,rollP:1,rollD:1};
const keys=['pitchP','pitchD','rollP','rollD'] as const;
const valid=(x:unknown,a:number,b:number):x is number=>typeof x==='number'&&Number.isFinite(x)&&x>=a&&x<=b;
const sha=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
const regime=/^clean\/(120-180|180-250|250-350)\/(42-60t|60-72t|72-82t)$/;
export function parseTrialProfile(input:unknown,sourceCommit:string):GainTrialProfile{
 const p=input as GainTrialProfile;
 if(!p||p.kind!=='xplane12-gain-trial-v1'||!sha(sourceCommit)||p.sourceCommit!==sourceCommit||!regime.test(p.regime)||!p.ratio||!keys.every(k=>valid(p.ratio[k],.8,1.2))||keys.every(k=>p.ratio[k]===1))throw Error('Invalid, mismatched or baseline-only simulator gain trial profile.');
 if(!Array.isArray(p.trainingSessions)||!Array.isArray(p.validationSessions)||p.trainingSessions.length<3||p.validationSessions.length<2||p.trainingSessions.length+p.validationSessions.length>200)throw Error('Independent gain-trial session coverage unavailable.');
 const all=[...p.trainingSessions,...p.validationSessions];
 if(all.some(x=>!valid(x,1,1e15))||new Set(all).size!==all.length)throw Error('Duplicate or invalid gain-trial session identity.');
 return {kind:p.kind,sourceCommit:p.sourceCommit,regime:p.regime,ratio:{...p.ratio},trainingSessions:[...p.trainingSessions],validationSessions:[...p.validationSessions]};
}
export function runtimeSource(root:string):string|null{
 try{
  const p=resolve(root,'BUILD-MANIFEST.json');if(statSync(p).size>4*1024*1024)return null;
  const m=JSON.parse(readFileSync(p,'utf8'));
  return sha(m.sourceCommit)&&['serverSourceCommit','webSourceCommit','nativeSourceCommit'].every(k=>m[k]===m.sourceCommit)?m.sourceCommit:null;
 }catch{return null;}
}
export function loadGainTrial(root:string,env:NodeJS.ProcessEnv):GainTrial|undefined{
 const path=env.XMC_SIM_GAIN_TRIAL_PROFILE;if(!path)return undefined;
 if(env.XMC_SIM_GAIN_TRIAL_CONFIRM!=='XPLANE12_SIMULATOR_ONLY')throw Error('Gain trial is disabled until explicitly confirmed locally.');
 const source=runtimeSource(root);if(!source)throw Error('Gain trial requires a matching published simulator runtime manifest.');
 const file=resolve(path);if(statSync(file).size>65536)throw Error('Gain trial profile exceeds limit.');
 return new GainTrial(parseTrialProfile(JSON.parse(readFileSync(file,'utf8')),source));
}
type Context={allowed:boolean;hazard:boolean;massKg:number;pitchError:number;bankError:number;iasError:number};
export class GainTrial{
 readonly report:GainTrialEvidence;
 private ratios={...neutral};
 private dwell=0;
 private active=false;
 constructor(profile:GainTrialProfile){this.report={profile,activeSeconds:0,eligibleSeconds:0,transitions:0,status:'not-exercised',maxPitchError:0,maxBankError:0,maxIasError:0,maxBodyRate:0};}
 private reset(){if(this.active)this.report.transitions++;this.active=false;this.dwell=0;this.ratios={...neutral};return {...neutral};}
 step(t:FlightTelemetry,c:Context,dt:number):GainTrialRatio{
  const r=this.report;
  if(r.status==='aborted')return this.reset();
  const rates=[t.pitchRateDegreesPerSecond,t.rollRateDegreesPerSecond,t.yawRateDegreesPerSecond];
  const ias=t.indicatedAirspeedKnots,flap=t.flapDeployRatio,gears=[t.gearDeploy0Ratio,t.gearDeploy1Ratio,t.gearDeploy2Ratio];
  const finite=valid(ias,120,350)&&valid(c.massKg,42000,82000)&&valid(flap,0,1)&&gears.every(v=>valid(v,0,1))&&rates.every(v=>valid(v,-100,100))&&[c.pitchError,c.bankError,c.iasError].every(Number.isFinite);
  if(this.active&&(!finite||!valid(dt,0,.2)||c.hazard||Math.abs(c.pitchError)>12||Math.abs(c.bankError)>18||Math.abs(c.iasError)>25||rates.some(v=>Math.abs(v!)>18))){
   r.status='aborted';r.abortReason='Measured simulator trial response outside local experiment envelope';return this.reset();
  }
  if(!finite||!valid(dt,0,.2)||!c.allowed||c.hazard||t.onGround!==0||t.routeActive!==1||((t.routeChecks??0)&8)===0||t.autopilotServosOn!==0||t.autothrottleOn!==0||flap!>=.04||gears.some(v=>v!>=.05))return this.reset();
  const actual='clean/'+(ias!<180?'120-180':ias!<250?'180-250':'250-350')+'/'+(c.massKg<60000?'42-60t':c.massKg<72000?'60-72t':'72-82t');
  if(actual!==r.profile.regime)return this.reset();
  this.dwell+=dt;r.eligibleSeconds+=dt;
  if(this.dwell<10)return {...neutral};
  if(!this.active){r.transitions++;this.active=true;}
  for(const k of keys){const d=r.profile.ratio[k]-this.ratios[k];this.ratios[k]+=Math.max(-.05*dt,Math.min(.05*dt,d));}
  r.activeSeconds+=dt;r.maxPitchError=Math.max(r.maxPitchError,Math.abs(c.pitchError));r.maxBankError=Math.max(r.maxBankError,Math.abs(c.bankError));r.maxIasError=Math.max(r.maxIasError,Math.abs(c.iasError));r.maxBodyRate=Math.max(r.maxBodyRate,...rates.map(v=>Math.abs(v!)));
  if(r.activeSeconds>=30)r.status='exercised';
  return {...this.ratios};
 }
}
