import {HealthContinuityAudit} from './health-continuity';
import { screenResponse } from './gain-screening';
import { ControlReadbackAudit } from './control-readback';
import { HandlingAudit } from './handling-audit';
import { WeatherAudit } from './weather-audit';
import { SubsystemAudit } from './subsystem-audit';
import { PerformanceRecorder } from './performance-model';
import { FuelMissionAudit } from './fuel-mission';
import { MissionExecutionAudit } from './mission-execution';
import { RunwayAudit } from './runway-audit';
import { CoupledIdentifier } from './coupled-identification';
import { recordLandingRollout, qualifyLandingReport, recordLandingTransition } from './landing-rollout-evidence';
import {recordRecoveryFlight} from './recovery-flight-evidence';
import {recordGroundMotion} from './ground-motion-evidence';
import { ResponseIdentifier } from './response-identification';
import { gearContact } from './gear-evidence';
import { runwayExitClearance } from './surface';
import {manualHandoverReady,onHandoverRunway} from './manual-handover';
import { mkdir, writeFile } from 'node:fs/promises';
import {mkdirSync,writeFileSync,renameSync} from 'node:fs';
import { settings } from '../configuration/settings';
import { resolve } from 'node:path';
import type { FlightEvidence, FlightTelemetry, RouteProgress, SimulatorStatus, FlightQualityPhase } from '@xplane/shared';
import type { RouteExecution } from './execution';
import { offset } from './route';

export class FlightAudit {
  readonly report: FlightEvidence;
  private previous?: { at: number; air: boolean; sink: number; native: boolean };
  private lastStage = '';
  private disturbanceClock?:number;
  private readonly responseIdentifier=new ResponseIdentifier();
  private readonly controlReadback=new ControlReadbackAudit();
  private readonly handling=new HandlingAudit();
  private readonly weatherAudit=new WeatherAudit();
  private readonly subsystemAudit=new SubsystemAudit();
  private readonly performance=new PerformanceRecorder();
  private readonly healthContinuity=new HealthContinuityAudit();
  private readonly fuelMission=new FuelMissionAudit();
  private readonly missionAudit:MissionExecutionAudit|undefined;
  private readonly runwayAudit=new RunwayAudit();
  private readonly coupledIdentifier=new CoupledIdentifier();
  private qualityPrev: { clock:number; stage:string; rates:number[]; g:number|null; axes:number[]; air:boolean; sink:number|null } | undefined;
  private contactClock?:number;
  private landingSummaryAttempt=0;
  private wheelPrev?:{clock:number;contact:NonNullable<ReturnType<typeof gearContact>>};
  private wheelMainClock?:number;
  constructor(
    private pilot: RouteExecution,
    callsign: string,
    started: number,
  ) {
    const { departure, arrival } = pilot.flight.plan;
    this.missionAudit=pilot.flight.plan.missionEvidence?new MissionExecutionAudit(pilot.flight.plan.missionEvidence):undefined;
    this.report = {
      session: started,
      callsign,
      departure: departure.name,
      arrival: arrival.name,
      started,
      ended: 0,
      message: '',
      completed: false,
      ground: !!pilot.surface,
      runwayExit:pilot.exitOnly&&pilot.exitPlan?{guidanceRevision:'exit-profile-1',runways:pilot.exitPlan.runways}:undefined,
      manualHandover:pilot.manualHandover?{runway:arrival}:undefined,
      surfaceMode: pilot.manualHandover?'runway-to-pilot':pilot.exitOnly?'runway-to-exit':pilot.surface?.outbound ? (pilot.surface.inbound ? 'gate-to-gate' : 'gate-to-runway') : (pilot.surface?.inbound ? 'runway-to-gate' : 'runway-to-runway'),
      parking: false,
      flightQuality: {phases:{},warnings:[],controllerEvidenceVersion:'adaptive-7-nonlinear-1',landingControlRevision:'flare-response-29',ftcRevision:'observed-ftc-1'},
      fmsExpected: pilot.fms.length,
      verified: false,
      nativeRequested: pilot.flight.managed,
      nativeSeconds: 0,
      approachCount: 0,
      samples: 0,
      maxAckMs: 0,
      terrainSamples: 0,
      stages: [],
      gaps: [],
      stopConfirmed: false,
    };
  }
  private flag(reason: string) {
    if (!this.report.gaps.includes(reason)) this.report.gaps.push(reason);
  }
  record(t: FlightTelemetry, p: RouteProgress, now: number, issued: number, reverseAck?:{reverse:number;attempt:number}) {
    const r = this.report,
      prev = this.previous;
    const native =
      p.guidance === 'Native autopilot' &&
      t.routeDirector === 2 &&
      t.routeNavBits === 7 &&
      t.autopilotServosOn === 1 &&
      t.autothrottleOn === 1;
    r.samples++;
    this.responseIdentifier.observe(t);
    this.coupledIdentifier.observe(t);
    const quality=r.flightQuality!;
    if((p.flareController?.fallbackSeconds??0)>.5){
      const warning='Sustained flare motion fallback';
      if(!quality.warnings.includes(warning))quality.warnings.push(warning);
    }
    // Preserve abandoned-attempt summaries; isolate the terminal landing
    // metrics without deleting the original raw archive or global hazards.
    if(this.pilot.manualHandover&&p.attempts!=null&&p.attempts>this.landingSummaryAttempt){
      const phases:Record<string,FlightQualityPhase>={};
      for(const stage of ['Final approach','Flare','Rollout','Landing bounce'])if(quality.phases[stage]){phases[stage]=quality.phases[stage];delete quality.phases[stage];}
      (quality.abandonedLandingSummaries??=[]).push({attempt:this.landingSummaryAttempt,phases,touchdown:quality.touchdown,gearEvidence:quality.gearEvidence,routeTouchdown:r.touchdown,derotationSeconds:quality.derotationSeconds,derotationSource:quality.derotationSource});
      delete r.touchdown;delete quality.touchdown;delete quality.gearEvidence;delete quality.derotationSeconds;delete quality.derotationSource;
      this.contactClock=this.wheelMainClock=undefined;this.wheelPrev=this.qualityPrev=undefined;
      this.landingSummaryAttempt=p.attempts;
    }
    this.handling.observe(t,p);
    this.weatherAudit.observe(t,p,this.pilot.flight.plan.arrival.course);
    this.subsystemAudit.observe(t);
    quality.subsystemManagement=this.subsystemAudit.report;
    this.performance.observe(t,p);
    this.missionAudit?.observe(t,p,this.pilot.flight.plan);
    this.runwayAudit.observe(t,p,this.pilot.flight.plan.departure,this.pilot.flight.plan.arrival);
    if(p.fuelPlan){
      this.fuelMission.observe(t,p,p.fuelPlan);
      const m=quality.fuelPlan??={initial:p.fuelPlan,latest:p.fuelPlan,observedBurnKg:null};
      m.latest=p.fuelPlan;m.observedBurnKg=p.fuelUsed??null;
    }
    if(t.routeCockpitAxisMask!=null||t.routeLandingSwitchCount!=null||t.routeTillerOwned!=null){
      const v=quality.cockpitIntegration??={samples:0,axisMask:null,linkedYokeSamples:0,maxLinkedYokeRoll:0,maxLinkedYokePitch:0,landingArraySamples:0,landingArrayMatchedSamples:0,brightnessSamples:0,maxLandingBrightness:0,tillerOwnedSamples:0,tillerConflictSamples:0,maxTillerDemandDeg:0};
      v.samples++;v.axisMask=t.routeCockpitAxisMask??null;
      if(Number.isFinite(t.routeLinkedYokeRoll)&&Number.isFinite(t.routeLinkedYokePitch)){v.linkedYokeSamples++;v.maxLinkedYokeRoll=Math.max(v.maxLinkedYokeRoll,Math.abs(t.routeLinkedYokeRoll!));v.maxLinkedYokePitch=Math.max(v.maxLinkedYokePitch,Math.abs(t.routeLinkedYokePitch!));}
      if((t.routeLandingSwitchCount??0)>0){v.landingArraySamples++;if(t.routeLandingSwitchCount===t.routeLandingSwitchMatched)v.landingArrayMatchedSamples++;}
      if(Number.isFinite(t.routeLandingBrightness)){v.brightnessSamples++;v.maxLandingBrightness=Math.max(v.maxLandingBrightness,t.routeLandingBrightness!);}
      if(t.routeTillerOwned===1)v.tillerOwnedSamples++;if(t.routeTillerConflict===1)v.tillerConflictSamples++;
      if(Number.isFinite(t.routeTillerDemand))v.maxTillerDemandDeg=Math.max(v.maxTillerDemandDeg,Math.abs(t.routeTillerDemand!));
      if(Number.isFinite(t.routeTillerActual)){v.actualTillerSamples=(v.actualTillerSamples??0)+1;v.maxActualTillerDeg=Math.max(v.maxActualTillerDeg??0,Math.abs(t.routeTillerActual!));}
    }
    this.controlReadback.observe(t);
    quality.controlReadback=this.controlReadback.report;
    if(p.rolloutControl){
      const q=p.rolloutControl,a=quality.rolloutAudit??={samples:0,reverseRequestedSamples:0,bothDeployedSamples:0,reverseInhibitedSamples:0,minStopMarginM:q.stopMarginM,peakDecelMps2:0,stationaryVerified:false,lastReverseState:null,lastReverseStowed:null};
      a.samples++;if((p.inputs.reverse??0)>0)a.reverseRequestedSamples++;
      if((t.routeReverseLeft??-1)>=.9&&(t.routeReverseRight??-1)>=.9)a.bothDeployedSamples++;
      if(t.routeReverseState===3||t.routeReverseState===5)a.reverseInhibitedSamples++;
      if(q.stopMarginM!=null)a.minStopMarginM=a.minStopMarginM==null?q.stopMarginM:Math.min(a.minStopMarginM,q.stopMarginM);a.peakDecelMps2=Math.max(a.peakDecelMps2,q.decelMps2);
      a.stationaryVerified ||= q.stopped;a.lastReverseState=t.routeReverseState??null;a.lastReverseStowed=t.routeReverseStowed??null;
    }
    if(r.runwayExit&&p.exitGuidance){r.runwayExit.exit=p.exitGuidance.name;r.runwayExit.path=this.pilot.selectedExitPath;}
    const clock=t.routeSimTimeSec, air=!p.actual.ground;
    const arrival=this.pilot.flight.plan.arrival;
    recordLandingRollout(quality,t,p,p.stage.startsWith('Rollout')?arrival.length-offset(arrival,p.actual,arrival.course).along:null,reverseAck);
    if(this.pilot.manualHandover)recordRecoveryFlight(quality,t,p,reverseAck,arrival);
    recordGroundMotion(quality,t,p,this.pilot.ops);
    if(p.landingDecision&&(!p.stage.startsWith('Rollout')||p.landingDecision.outcome==='touchdown'))recordLandingTransition(quality,t,p.stage,p.recovery??null,p.landingDecision);
    if(clock!=null&&Number.isFinite(clock)&&(['Final approach','Flare','Landing bounce'].includes(p.stage)||p.stage.startsWith('Rollout'))&&(air||this.contactClock==null||clock-this.contactClock<=6)){
      const trace=quality.landingTrace??=[];
      const last=trace.at(-1);
      if(last==null||clock>last.clock){
        const value=(v:number|null|undefined)=>v!=null&&Number.isFinite(v)?v:null;
        trace.push({clock,stage:p.stage,aglFt:value(t.aglFeet),sinkFpm:value(t.verticalSpeedFpm),iasKt:value(t.indicatedAirspeedKnots),pitchDeg:value(t.pitchDegrees),pitchRate:value(t.pitchRateDegreesPerSecond),angleOfAttack:value(t.angleOfAttackDegrees),targetPitch:value(p.targetPitch),targetSinkFpm:value(p.targetVerticalFpm),pitchCommand:value(p.inputs.pitch),pitchReadback:value(t.simJoystickPitchRatio),throttleCommand:value(p.inputs.throttle),throttleReadback:value(t.throttleRatio),normalG:value(t.normalLoadG),ground:!air,...(p.flareController?{flareController:{...p.flareController}}:{})});
        if(trace.length>2400)trace.splice(0,trace.length-2400);
      }
    }
    if(clock!=null&&Number.isFinite(clock)&&p.faultControl){
      const v=p.faultControl,m=quality.faultControl??={latest:v,samples:0,modeSeconds:{},events:[]};
      if(!m.samples||m.latest.mode!==v.mode||m.latest.reasons.join('|')!==v.reasons.join('|')){
       if(m.events.length<300)m.events.push({clock,mode:v.mode,reasons:v.reasons});
      }
      m.latest=v;m.samples++;m.modeSeconds={...this.pilot.flight.faultController.modeSeconds};
    }
    if(clock!=null&&Number.isFinite(clock)&&p.controlAuthority){
      const value=p.controlAuthority,m=quality.controlAuthority??={latest:value,samples:0,events:[]};
      for(const axis of ['pitch','roll','yaw'] as const)if((!m.samples||m.latest.axes[axis].status!==value.axes[axis].status||m.latest.axes[axis].confidence!==value.axes[axis].confidence)&&m.events.length<300){const a=value.axes[axis];m.events.push({clock,axis,status:a.status,ratio:a.ratio,confidence:a.confidence,surfaceRatio:a.surfaceRatio,angularRatio:a.angularRatio,baselineSamples:a.baselineSamples,samples:a.samples});}
      m.latest=value;m.samples++;
    }
    if(clock!=null&&Number.isFinite(clock)&&p.airData){
      const a=p.airData,m=quality.airData??={samples:0,armedSamples:0,isolatedSamples:0,ambiguousSamples:0,latest:a,events:[]};
      if(m.samples===0||m.latest.state!==a.state||m.latest.isolated.join('|')!==a.isolated.join('|')){
        if(m.events.length<200)m.events.push({clock,state:a.state,isolated:[...a.isolated]});
      }
      const s=quality.sensorIntegrity??={samples:0,airborneSamples:0,armedSamples:0,events:[]};
      const event={clock,ias:a.state,isolated:[...a.isolated],confirmed:[...(a.confirmed??[])],commonMode:a.commonMode===true,altitude:a.altitude?.state??'unavailable',altitudeConfirmed:[...(a.altitude?.confirmed??[])],altitudeIsolated:[...(a.altitude?.isolated??[])],attitude:a.attitude?.state??'unavailable'};
      const last=s.events.at(-1);if(s.events.length<400&&(!last||JSON.stringify({...last,clock:0})!==JSON.stringify({...event,clock:0})))s.events.push(event);
      s.samples++;if(air)s.airborneSamples++;if(a.armed&&air)s.armedSamples++;
      m.samples++;if(a.armed)m.armedSamples++;if(a.state==='isolated')m.isolatedSamples++;if(a.state==='ambiguous')m.ambiguousSamples++;m.latest=a;
    }
    if(clock!=null&&Number.isFinite(clock)&&p.aircraftHealth){
      const health=p.aircraftHealth;
      this.healthContinuity.observe(t,health,p.actual.ground);
      quality.healthContinuity=this.healthContinuity.report;
      const m=quality.aircraftHealth??={latest:health,samples:0,observedSamples:0,events:[]};
      const previous=m.samples?m.latest.flags.join('|'):'';
      m.samples++;if(health.coverage>0)m.observedSamples++;
      if(previous!==health.flags.join('|')&&m.events.length<200)m.events.push({clock,flags:health.flags});
      m.latest=health;
    }
    if(clock!=null && Number.isFinite(clock) && air && (p.recovery?.includes('Observed rapid wind / airspeed loss')||p.recovery?.includes('Observed abnormal approach descent'))){
      const measured=(v:number|null|undefined)=>v!=null&&Number.isFinite(v)?v:null;
      const agl=measured(t.aglFeet),ias=measured(t.indicatedAirspeedKnots),climb=measured(t.verticalSpeedFpm);
      if(p.stage==='Go-around'&&!quality.disturbanceRecovery)quality.disturbanceRecovery={triggerClock:clock,triggerAglFt:agl,minAglFt:agl,minIasKt:ias,maxClimbFpm:climb,positiveClimbSeconds:0,continuousSeconds:0,continuityBreaks:0,rejoined:false};
      const m=quality.disturbanceRecovery;
      if(m&&!m.rejoined){
        if(p.stage==='Final approach'){m.rejoined=true;this.disturbanceClock=undefined;}
        else {
          if(agl!=null)m.minAglFt=Math.min(m.minAglFt??agl,agl);
          if(ias!=null)m.minIasKt=Math.min(m.minIasKt??ias,ias);
          if(climb!=null)m.maxClimbFpm=Math.max(m.maxClimbFpm??climb,climb);
          if(this.disturbanceClock!=null){const step=clock-this.disturbanceClock;if(step>0&&step<=.3&&agl!=null&&ias!=null&&climb!=null){m.continuousSeconds+=step;if(climb>0)m.positiveClimbSeconds+=step;}else if(step!==0)m.continuityBreaks++;}
          this.disturbanceClock=clock;
        }
      }
    }else if(quality.disturbanceRecovery&&!quality.disturbanceRecovery.rejoined&&this.disturbanceClock!=null){quality.disturbanceRecovery.continuityBreaks++;this.disturbanceClock=undefined;}
    if(air&&['Final approach','Flare'].includes(p.stage)&&t.windSpeedKnots!=null&&t.windFromTrueDegrees!=null&&Number.isFinite(t.windSpeedKnots+t.windFromTrueDegrees)&&t.windSpeedKnots>=0){
      const angle=(t.windFromTrueDegrees-this.pilot.flight.plan.arrival.course)*Math.PI/180;
      const cross=t.windSpeedKnots*Math.sin(angle),head=t.windSpeedKnots*Math.cos(angle);
      const m=quality.observedEnvironment??={finalSamples:0,minCrosswindKt:cross,maxCrosswindKt:cross,minHeadwindKt:head,maxHeadwindKt:head,minWeightKg:null,maxWeightKg:null};
      m.finalSamples++;m.minCrosswindKt=Math.min(m.minCrosswindKt,cross);m.maxCrosswindKt=Math.max(m.maxCrosswindKt,cross);
      m.minHeadwindKt=Math.min(m.minHeadwindKt,head);m.maxHeadwindKt=Math.max(m.maxHeadwindKt,head);
      if(t.grossWeightKg!=null&&Number.isFinite(t.grossWeightKg)&&t.grossWeightKg>0){m.minWeightKg=Math.min(m.minWeightKg??t.grossWeightKg,t.grossWeightKg);m.maxWeightKg=Math.max(m.maxWeightKg??t.grossWeightKg,t.grossWeightKg);}
    }
    if(p.recovery?.startsWith('Sustained bounce'))quality.bounceRecovery=true;
    const rates=[t.pitchRateDegreesPerSecond,t.rollRateDegreesPerSecond,t.yawRateDegreesPerSecond];
    const g=t.normalLoadG, axes=[p.inputs.pitch,p.inputs.roll,p.inputs.yaw];
    const trim=t.elevatorTrimRatio;
    if(trim!=null && Number.isFinite(trim) && Math.abs(trim)<=1){
      const m=quality.trim??={samples:0,minRatio:trim,maxRatio:trim,verifiedWrites:0,fault:false};
      m.samples++;m.minRatio=Math.min(m.minRatio,trim);m.maxRatio=Math.max(m.maxRatio,trim);
      m.verifiedWrites=Math.max(m.verifiedWrites,t.routeTrimWrites??0);m.fault ||= t.routeTrimState===4;
    }
    // Collect contact evidence only near arrival, never during departure or taxi.
    if(clock!=null && Number.isFinite(clock) && (['Final approach','Flare','Landing bounce'].includes(p.stage)||p.stage.startsWith('Rollout'))){
      const contact=gearContact(t), prevWheel=this.wheelPrev;
      if(contact){
        const m=quality.gearEvidence??={layout:contact.layout,bounces:0,continuityBreaks:0,noseFirst:false};
        const same=(a:typeof contact.layout,b:typeof contact.layout)=>a.nose===b.nose&&a.left===b.left&&a.right===b.right;
        if(!same(m.layout,contact.layout)){m.continuityBreaks++;this.wheelPrev=undefined;this.wheelMainClock=undefined;}
        else {
          if(prevWheel && same(prevWheel.contact.layout,contact.layout)){
            const dt=clock-prevWheel.clock, before=prevWheel.contact, main=contact.left||contact.right, oldMain=before.left||before.right;
            if(dt>0&&dt<=.3){
              if(!oldMain&&main){
                if(m.mainContactSeconds==null){m.mainContactSeconds=clock;m.bracketMs=dt*1000;}
                this.wheelMainClock=clock;
                if(contact.nose)m.noseFirst=true;
              }
              if(!(before.left&&before.right)&&contact.left&&contact.right&&m.bothMainContactSeconds==null)m.bothMainContactSeconds=clock;
              if(oldMain&&!main){m.bounces++;this.wheelMainClock=undefined;}
              if(!before.nose&&contact.nose){
                if(m.noseContactSeconds==null){
                  m.noseContactSeconds=clock;
                  if(this.wheelMainClock!=null&&m.mainContactSeconds!=null&&main&&!m.noseFirst){
                    quality.derotationSeconds=clock-m.mainContactSeconds;quality.derotationSource='wheel contact';
                  }else if(!main)m.noseFirst=true;
                }else m.noseRecontacts=(m.noseRecontacts??0)+1;
              }
            }else if(dt!==0){m.continuityBreaks++;this.wheelMainClock=undefined;}
          }
          this.wheelPrev={clock,contact};
        }
      }else {if(this.wheelPrev&&quality.gearEvidence)quality.gearEvidence.continuityBreaks++;this.wheelPrev=undefined;this.wheelMainClock=undefined;}
    }else {this.wheelPrev=undefined;this.wheelMainClock=undefined;}
    if (clock!=null && Number.isFinite(clock) && rates.every(v=>v!=null && Number.isFinite(v))) {
      const stage=p.stage.startsWith('Rollout')?'Rollout':p.stage;
      const m:FlightQualityPhase=quality.phases[stage] ??= {samples:0,seconds:0,maxPitchRate:0,maxRollRate:0,maxYawRate:0,maxAngularAcceleration:0,maxNormalG:null,maxNormalJerkGPerSec:null,maxPitchTrackingError:0,maxBankTrackingError:0,maxIasError:0,maxGlideErrorM:null,maxLateralM:null,controlReversals:0,continuityBreaks:0};
      const rr=rates as number[];
      const previous=this.qualityPrev;
      m.samples++;
      m.maxPitchRate=Math.max(m.maxPitchRate,Math.abs(rr[0]));m.maxRollRate=Math.max(m.maxRollRate,Math.abs(rr[1]));m.maxYawRate=Math.max(m.maxYawRate,Math.abs(rr[2]));
      m.maxPitchTrackingError=Math.max(m.maxPitchTrackingError,Math.abs(p.targetPitch-(p.actual.pitch??0)));
      m.maxBankTrackingError=Math.max(m.maxBankTrackingError,Math.abs(p.targetBank-(p.actual.roll??0)));
      if (air && t.indicatedAirspeedKnots!=null) m.maxIasError=Math.max(m.maxIasError,Math.abs(p.targetKt-t.indicatedAirspeedKnots));
      if (g!=null && Number.isFinite(g)) m.maxNormalG=Math.max(m.maxNormalG??-Infinity,g);
      if (stage==='Final approach' || stage==='Flare') {
        m.maxGlideErrorM=Math.max(m.maxGlideErrorM??0,Math.abs(p.verticalM));
        m.maxLateralM=Math.max(m.maxLateralM??0,Math.abs(p.lateralM));
      }
      if(previous) {
        const dt=clock-previous.clock;
        if(dt>0 && dt<=0.3) {
          if(stage===previous.stage) {
            m.seconds+=dt;
            m.maxAngularAcceleration=Math.max(m.maxAngularAcceleration,...rr.map((v,i)=>Math.abs(v-previous.rates[i])/dt));
            if(g!=null && previous.g!=null && Number.isFinite(g)) m.maxNormalJerkGPerSec=Math.max(m.maxNormalJerkGPerSec??0,Math.abs(g-previous.g)/dt);
            m.controlReversals+=axes.filter((v,i)=>v*previous.axes[i]<0 && Math.abs(v)>0.04 && Math.abs(previous.axes[i])>0.04).length;
          }
          if(previous.air && !air && stage==='Rollout' && !quality.touchdown && previous.sink!=null && Number.isFinite(previous.sink) && [p.actual.pitch,p.actual.roll,p.actual.heading].every(v=>typeof v==='number'&&Number.isFinite(v))) {
            quality.touchdown={pitchDeg:p.actual.pitch!,bankDeg:p.actual.roll!,headingErrorDeg:Math.abs(((p.actual.heading!)-this.pilot.flight.plan.arrival.course+540)%360-180),sinkFpm:previous.sink,normalG:g!=null && Number.isFinite(g)?g:null};
            this.contactClock=clock;
          }
        } else if(dt!==0) m.continuityBreaks++;
      }
      if(this.contactClock!=null && quality.derotationSeconds==null && !air && Math.abs(p.actual.pitch??0)<=1.5) {
        quality.derotationSeconds=clock-this.contactClock;quality.derotationSource='pitch proxy';
      }
      if(air && this.contactClock!=null && quality.derotationSeconds==null)this.contactClock=undefined;
      this.qualityPrev={clock,stage,rates:rr,g:g!=null && Number.isFinite(g)?g:null,axes,air,sink:t.verticalSpeedFpm!=null&&Number.isFinite(t.verticalSpeedFpm)?t.verticalSpeedFpm:null};
    } else {
      const phase=quality.phases[p.stage.startsWith('Rollout')?'Rollout':p.stage];
      if(phase)phase.continuityBreaks++;
      this.qualityPrev=undefined;
    }
    r.maxAckMs = Math.max(r.maxAckMs, now - issued);
    if (p.stage !== this.lastStage) {
      if (r.stages.length < 256) r.stages.push({ name: p.stage, time: now - r.started });
      else this.flag('Stage timeline truncated');
      if (p.stage === 'Final approach') r.approachCount++;
      this.lastStage = p.stage;
    }
    if (!r.normalRecovery?.fmsOriginalOnly && t.routeLoaded === r.fmsExpected && r.fmsExpected > 0 && (t.routeChecks ?? 0) & 2) r.verified = true;
    if (p.releaseReason) r.nativeRelease = p.releaseReason;
    if (['Taxi in','Docking','Verifying parking brake','Parked'].includes(p.stage)) {
      r.taxiSamples = (r.taxiSamples ?? 0) + 1;
      r.maxTaxiSpeedKt = Math.max(r.maxTaxiSpeedKt ?? 0, t.groundSpeedKnots ?? 0);
      r.arrivalGate = p.gate ?? r.arrivalGate;
    }
    if ((p.stage === 'Parked'||p.stage==='Runway vacated') && t.onGround === 1 && (t.routeChecks ?? 0) & 4) r.parking = true;
    if (!p.actual.ground && p.clearanceM != null) {
      r.terrainSamples++;
      if ((t.aglFeet ?? 0) > 200) r.minProjectedM = Math.min(r.minProjectedM ?? Infinity, p.clearanceM);
    }
    if (prev) {
      const intervalMs = now - prev.at;
      if (intervalMs > 300 || intervalMs <= 0) this.flag('Telemetry continuity break');
      else {
        if (native && prev.native) r.nativeSeconds += intervalMs / 1000;
        if (prev.air && p.actual.ground && !r.touchdown && p.stage.startsWith('Rollout')) {
          const a = this.pilot.flight.plan.arrival,
            d = offset(a, p.actual, a.course);
          r.touchdown = { ...d, intervalMs, sinkFpm: prev.sink };
        }
      }
    }
    this.previous = { at: now, air: !p.actual.ground, sink: t.verticalSpeedFpm!, native };
  }
  recordRejectedUpdate(t:FlightTelemetry,reason:string){
    const decision=this.pilot.flight.latestLandingDecision;
    const flight=this.pilot.flight;
    if(flight.recoveryAttempts||decision?.outcome==='go-around'){
      const finite=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)?v:null;
      const perf=flight.progress?.aircraftHealth?.performance;
      this.report.recoveryInterruption={leg:flight.recoveryCircuit,attempt:flight.recoveryAttempts,
        fuelKg:finite(t.fuelWeightKg),flowKgS:finite(perf?.fuelFlowKgS),limitSeconds:1150,
        epoch:finite(t.routeReverseAttempt),fmsEpoch:finite(t.routeFmsEpoch),fmsStaging:finite(t.routeFmsStaging),fmsReceived:finite(t.routeFmsReceived),cause:reason};
    }
    this.report.terminalInterruption={category:decision?.outcome==='go-around'?'recovery-unavailable':decision?.outcome==='rejected-contact'?'rejected-contact':reason.startsWith('Physics feedback lost')?'feedback-loss':reason.startsWith('Simulator fault-control stop')?'control-fault':'other',stage:this.pilot.progress?.stage??'Unknown',attempt:this.pilot.flight.recoveryAttempts,reason};
    recordLandingTransition(this.report.flightQuality!,t,this.pilot.progress?.stage??'Unknown',reason,decision??null,true);
  }
  end(now: number, message: string) {
    const r = this.report;
    r.message = message;
    r.ended = now;
    r.completed = this.pilot.finished;
    if(this.pilot.manualHandover&&this.pilot.flight.recoveryAttempts>0){
      r.normalRecovery??={revision:'normal-recovery-1',attempts:0,decisions:[],fmsOriginalOnly:false};
      r.normalRecovery.attempts=this.pilot.flight.recoveryAttempts;
    }
    if(this.missionAudit)r.missionExecution=this.missionAudit.finish(r.completed,r.surfaceMode==='gate-to-gate'||r.surfaceMode==='runway-to-gate',r.parking);
    if(this.pilot.flight.gainTrial)r.gainTrial=this.pilot.flight.gainTrial.report;
    const finalFault=this.pilot.flight.faultController.latest;
    if(finalFault&&r.flightQuality){const q=r.flightQuality;const f=q.faultControl??={latest:finalFault,samples:0,modeSeconds:{},events:[]};f.latest=finalFault;f.terminalClock=this.pilot.flight.latestFaultClock;f.modeSeconds={...this.pilot.flight.faultController.modeSeconds};if(this.pilot.flight.latestAirData){const v=this.pilot.flight.latestAirData;const a=q.airData??={samples:0,armedSamples:0,isolatedSamples:0,ambiguousSamples:0,latest:v,events:[]};a.latest=v;}if(this.pilot.flight.latestAuthority){const v=this.pilot.flight.latestAuthority;const a=q.controlAuthority??={latest:v,samples:0,events:[]};a.latest=v;}}
    r.nativeSeconds = Math.round(r.nativeSeconds * 100) / 100;
    if (!r.completed) this.flag('Flight interrupted');
    if (!r.touchdown) this.flag('Touchdown bracket unavailable');
    if (this.pilot.surface?.inbound && !r.parking) this.flag('Parking unconfirmed');
    if (r.nativeRequested && r.nativeSeconds === 0) this.flag('No sustained native capture');
    if (r.fmsExpected && !r.verified) this.flag('FMS unverified');
    if (!r.terrainSamples) this.flag('No airborne scenery probes');
    if (!r.approachCount) this.flag('No observed final approach');
    if (!r.stages.some((s) => s.name === 'Takeoff roll')) this.flag('No observed takeoff roll');
    if(r.flightQuality) {
      const quality=r.flightQuality;
    
      quality.responseIdentification=this.responseIdentifier.report();
      quality.responseIdentification.coupled=this.coupledIdentifier.report();
      quality.responseIdentification.gainScreening=screenResponse(quality.responseIdentification);
      quality.performanceTrace=this.performance.report;
      quality.fuelMission=this.fuelMission.finish(r.completed);
      quality.runwayPerformance=this.runwayAudit.report;
      quality.weatherQuality=this.weatherAudit.finish(r.completed);
      quality.handling=this.handling.finish(r.completed);
      quality.landingQualification=qualifyLandingReport(r);
      if(!quality.touchdown)quality.warnings.push('No continuous touchdown quality bracket');
      if(quality.touchdown && Math.abs(quality.touchdown.sinkFpm)>360)quality.warnings.push('Touchdown sink exceeded project target (360 fpm)');
      if(quality.touchdown?.normalG!=null && quality.touchdown.normalG>1.5)quality.warnings.push('Touchdown normal load exceeded project target (1.5 G)');
      if((quality.phases.Rollout?.maxPitchRate??0)>5)quality.warnings.push('Rollout pitch rate exceeded project target (5 deg/s)');
      if(quality.touchdown && Math.abs(quality.touchdown.bankDeg)>5)quality.warnings.push('Touchdown bank exceeded project target (5 deg)');
      if(quality.touchdown && quality.derotationSource!=='wheel contact')quality.warnings.push('Independent nose-wheel contact not verified');
      if(quality.trim?.fault)quality.warnings.push('Trim readback or external trim conflict; trim inhibited');
      if(quality.gearEvidence?.noseFirst)quality.warnings.push('Nose contact observed before or with first main contact');
      if(Object.values(quality.phases).some(m=>m.continuityBreaks>0))quality.warnings.push('Quality metrics contain sampling gaps');
    }
    return r;
  }
}
export function pauseAndReleaseObserved(r: FlightEvidence, sim: SimulatorStatus) {
  const t = sim.telemetry;
  return (
    sim.telemetryFresh &&
    sim.livePlugin?.session === r.session &&
    ['stopped', 'failed'].includes(sim.livePlugin.state) &&
    sim.simPaused === true &&
    t.routeActive === 0 &&
    ((t.routeChecks ?? 0) & 25) === 17 &&
    t.autopilotServosOn === 0 &&
    t.autothrottleOn === 0
  );
}
export function reverseStowObserved(sim:SimulatorStatus):boolean|undefined{
  const t=sim.telemetry;
  if(t.routeReverseReady!==1)return undefined;
  return sim.telemetryFresh&&t.routeReverseStowed===1&&t.routeReverseLeft!=null&&t.routeReverseRight!=null&&t.routeReverseLeft>=0&&t.routeReverseRight>=0&&t.routeReverseLeft<=.02&&t.routeReverseRight<=.02&&t.routeReverseHandle!=null&&Math.abs(t.routeReverseHandle)<=.025;
}
// Retry only a release of an already stationary, independently verified
// same-session runway-exit hold. Never re-arm, resume or drive the aircraft.
export function handoverRetryAllowed(r:FlightEvidence,sim:SimulatorStatus){
 const q=r.runwayExit,t=sim.telemetry,w=gearContact(t);
 if(r.surfaceMode==='runway-to-pilot'){const m=r.manualHandover;return !!m?.handoverRequested&&!!m.position&&sim.telemetryFresh&&sim.livePlugin?.session===r.session&&sim.livePlugin.state==='tracking'&&sim.simPaused===false&&onHandoverRunway(m.runway,m.position)&&manualHandoverReady(m.runway,t);}
 return r.surfaceMode==='runway-to-exit'&&!!q?.handoverRequested&&!!q.position&&sim.telemetryFresh&&sim.livePlugin?.session===r.session&&sim.livePlugin.state==='tracking'&&sim.simPaused===false&&t.routeActive===1&&((t.routeChecks??0)&29)===13&&t.routeFault===0&&t.autopilotServosOn===0&&t.autothrottleOn===0&&t.onGround===1&&!!w?.nose&&w.left&&w.right&&reverseStowObserved(sim)===true&&t.routeReverseDemand===0&&Number.isFinite(t.groundSpeedKnots)&&t.groundSpeedKnots!>=0&&t.groundSpeedKnots!<.35*1.94384449&&Number.isFinite(t.leftBrakeRatio)&&t.leftBrakeRatio!>=.95&&Number.isFinite(t.rightBrakeRatio)&&t.rightBrakeRatio!>=.95&&Number.isFinite(t.throttleRatio)&&t.throttleRatio!>=0&&t.throttleRatio!<=.025&&Number.isFinite(t.speedbrakeRatio)&&t.speedbrakeRatio!>=0&&t.speedbrakeRatio!<=.05&&runwayExitClearance(q.runways,q.position)>=0&&runwayExitClearance(q.runways,{lat:t.latitudeDegrees??NaN,lon:t.longitudeDegrees??NaN})>=0;
}
export function stopped(r: FlightEvidence, sim: SimulatorStatus) {
  const t=sim.telemetry;
  if(r.surfaceMode==='runway-to-pilot'&&r.manualHandover?.handoverRequested){
    const m=r.manualHandover,w=gearContact(t);
    return sim.telemetryFresh&&sim.livePlugin?.session===r.session&&sim.livePlugin.state==='stopped'&&sim.simPaused===false&&t.routeActive===0&&((t.routeChecks??0)&25)===17&&t.autopilotServosOn===0&&t.autothrottleOn===0&&t.routeFault===0&&t.onGround===1&&t.groundSpeedKnots!=null&&Number.isFinite(t.groundSpeedKnots)&&t.groundSpeedKnots>=0&&t.groundSpeedKnots<=15&&!!w?.nose&&w.left&&w.right&&reverseStowObserved(sim)===true&&!!m.position&&onHandoverRunway(m.runway,m.position)&&onHandoverRunway(m.runway,{lat:t.latitudeDegrees??NaN,lon:t.longitudeDegrees??NaN});
  }
  if(r.surfaceMode==='runway-to-exit'&&r.runwayExit?.handoverRequested){
    const w=gearContact(t),q=r.runwayExit;
    return sim.telemetryFresh&&sim.livePlugin?.session===r.session&&sim.livePlugin.state==='stopped'&&sim.simPaused===false&&t.routeActive===0&&((t.routeChecks??0)&29)===21&&t.autopilotServosOn===0&&t.autothrottleOn===0&&t.routeFault===0&&t.onGround===1&&Number.isFinite(t.groundSpeedKnots)&&t.groundSpeedKnots!>=0&&t.groundSpeedKnots!<.35*1.94384449&&!!w?.nose&&w.left&&w.right&&reverseStowObserved(sim)===true&&!!q.position&&runwayExitClearance(q.runways,q.position)>=0&&runwayExitClearance(q.runways,{lat:t.latitudeDegrees??NaN,lon:t.longitudeDegrees??NaN})>=0;
  }
  if(!pauseAndReleaseObserved(r,sim)||(t.routeReverseReady===1&&t.routeReverseStowed!==1))return false;
  if(!r.completed)return true;
  if(['flare-response-11','flare-response-12','flare-response-13','flare-response-14','flare-response-15','flare-response-16','flare-response-17','flare-response-18','flare-response-19','flare-response-20','flare-response-21','flare-response-22','flare-response-23','flare-response-24','flare-response-25','flare-response-26','flare-response-27','flare-response-28','flare-response-29'].includes(r.flightQuality?.landingControlRevision??'')&&t.routeReverseReady===1){
    const w=gearContact(t);
    if(reverseStowObserved(sim)!==true||!w?.nose||!w.left||!w.right||sim.livePlugin?.state!=='stopped')return false;
  }
  return t.onGround===1&&(t.groundSpeedKnots??Infinity)<2;
}
export async function saveEvidence(r: FlightEvidence) {
  const dir = resolve(
    settings.projectRoot,
    process.env.XMC_FLIGHT_ARCHIVE_DIR || 'flight-archives',
    'route-reports',
  );
  await mkdir(dir, { recursive: true });
  await writeFile(resolve(dir, 'flight-' + r.session + '.json'), JSON.stringify(r, null, 2) + '\n', {
    flag: 'wx',
  });
}


// Preserve an interrupted flight immediately, before waiting for native
// release acknowledgement. This is explicitly not a finalized report.
export function saveInterruptedEvidence(r:FlightEvidence){
 const dir=resolve(settings.projectRoot,process.env.XMC_FLIGHT_ARCHIVE_DIR||'flight-archives','route-reports');
 mkdirSync(dir,{recursive:true});
 const path=resolve(dir,'flight-'+r.session+'.interrupted.json');
 const pending=path+'.writing';
 writeFileSync(pending,JSON.stringify({...r,completed:false,stopConfirmed:false},null,2)+'\n',{flag:'w'});
 renameSync(pending,path);
}

// Independent terminal motion: stopping XMC is not stopping the aircraft.
export function terminalMotionObserved(r:FlightEvidence,sim:SimulatorStatus):NonNullable<FlightEvidence['terminalMotion']>{
 const t=sim.telemetry;
 const available=sim.telemetryFresh===true&&sim.livePlugin?.session===r.session;
 const speed=available&&typeof t.groundSpeedKnots==='number'&&Number.isFinite(t.groundSpeedKnots)&&t.groundSpeedKnots>=0?t.groundSpeedKnots:null;
 const state=!available?'unverified':t.onGround===0?'airborne':t.onGround!==1||speed===null?'unverified':speed<.35*1.94384449?'stationary-on-ground':'moving-on-ground';
 return {state,groundSpeedKt:speed,paused:available&&typeof sim.simPaused==='boolean'?sim.simPaused:null};
}
