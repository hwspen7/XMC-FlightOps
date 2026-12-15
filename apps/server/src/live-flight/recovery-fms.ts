import {nativeReverseFeedbackValid} from './guidance-shaping';
import type {FlightTelemetry, RouteFix, RouteOperations} from '@xplane/shared';

// The original plan remains active during staging. Even for a replacement
// of identical length, the previous loaded count cannot acknowledge it.
export class RecoveryFms {
 private received=0;
 private lastElapsed?:number;
 constructor(readonly attempt:number,private readonly previous:number,readonly started:number,
             private readonly count:number,private readonly oldCount:number){
  if(!Number.isSafeInteger(attempt)||attempt<1||attempt>4||!Number.isSafeInteger(previous)||previous<0||previous>=attempt||
    !Number.isFinite(started)||![oldCount,count].every(n=>Number.isInteger(n)&&n>=2&&n<=96))throw Error('Invalid recovery FMS identity.');
 }
 step(t:FlightTelemetry,elapsed:number,ops:RouteOperations,fixes:RouteFix[]){
  if(!Number.isFinite(elapsed)||elapsed<(this.lastElapsed??this.started)||elapsed-this.started>20)throw Error('Recovery FMS transfer timed out.');
  if(ops.engage||ops.count!==this.count||fixes.length!==this.count||t.onGround!==0||t.routeActive!==1||
    t.routeDirector!==0&&t.routeDirector!==3||t.autopilotServosOn!==0||t.autothrottleOn!==0||
    !Number.isInteger(t.routeChecks)||((t.routeChecks??0)&27)!==11||t.routeReverseAttempt!==this.attempt||
    !t.routeCapability||t.routeHold!==0||t.routeFault!==0||t.routeControlFault!==0||
    !Number.isFinite(t.aglFeet)||t.aglFeet!*.3048<400||!Number.isFinite(t.routeClearance)||t.routeClearance!<12||
    t.routeReverseReady!==1||t.routeReverseState!==0||t.routeReverseStowed!==1||t.routeReverseDemand!==0||
    !nativeReverseFeedbackValid({state:t.routeReverseState,demand:t.routeReverseDemand,handle:t.routeReverseHandle,left:t.routeReverseLeft,right:t.routeReverseRight,stowed:true}))throw Error('Recovery FMS authority lost.');
  const n=t.routeFmsReceived;
  if(t.routeFmsEpoch===this.attempt){
   if(this.received!==this.count-1||t.routeLoaded!==this.count||t.routeFmsStaging!==0||n!==0||t.routeLeg!==2)
    throw Error('Recovery FMS destination or commit acknowledgement contradicted.');
   delete ops.replan;
   return true;
  }
  if(t.routeFmsEpoch!==this.previous||t.routeLoaded!==this.oldCount||n==null||!Number.isInteger(n)||n<this.received||n>this.received+1||n>=this.count||
     t.routeFmsStaging!==(n===0?0:this.attempt))throw Error('Recovery FMS transfer acknowledgement contradicted.');
  this.lastElapsed=elapsed;this.received=n;ops.replan=this.attempt;ops.index=n;ops.fix=fixes[n];
  return false;
 }
}
