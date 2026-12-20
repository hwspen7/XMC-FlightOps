import { describe, expect, it } from 'vitest';
import { encodeRoute, encodeNativeAction, encodeNativeControl, encodeNativeResume, encodeNativeSuspend, encodeNativePedal, parseNativeTelemetry } from './native-protocol';

const TOKEN = 'A_ValidPrivateToken123';

describe('native transport protocol', () => {
  it('validates native rudder, brakes and ground-only reverse protocol', () => {
    expect(encodeNativePedal(TOKEN, 'rudder', -0.5).toString()).toContain('RUDDER|-0.5');
    expect(encodeNativePedal(TOKEN, 'brakes', 1).toString()).toContain('BRAKES|1');
    expect(encodeNativePedal(TOKEN, 'reverse', 0.35).toString()).toContain('REVERSE|0.35');
    expect(() => encodeNativePedal(TOKEN, 'reverse', -0.2)).toThrow();
    expect(() => encodeNativePedal(TOKEN, 'rudder', 1.2)).toThrow();
    expect(parseNativeTelemetry(Buffer.from(`XMT1|${TOKEN}|armed=1|armError=none|rudderRatio=-0.2|onGround=1|mouseYokeHideAvailable=0`), TOKEN)?.values)
      .toMatchObject({ rudderRatio: -0.2, onGround: 1, mouseYokeHideAvailable: 0 });
    expect(parseNativeTelemetry(Buffer.from(`XMT1|${TOKEN}|armed=1|onGround=7`), TOKEN)).toBeNull();
  });
  it('parses the configured aircraft and separates flap handle from physical deployment', () => {
    const packet = Buffer.from(`XMT1|${TOKEN}|armed=1|aircraftIcao=B738|flapDetentCount=9|flapHandleRatio=0.375|flapDeployRatio=0.22`);
    expect(parseNativeTelemetry(packet, TOKEN)?.values).toEqual({ aircraftIcao: 'B738', flapDetentCount: 9, flapHandleRatio: 0.375, flapDeployRatio: 0.22 });
    expect(parseNativeTelemetry(Buffer.from(`XMT1|${TOKEN}|armed=1|aircraftIcao=B738|aircraftIcao=B789`), TOKEN)).toBeNull();
    expect(parseNativeTelemetry(Buffer.from(`XMT1|${TOKEN}|armed=1|aircraftIcao=B7\|38`), TOKEN)).toBeNull();
    expect(parseNativeTelemetry(Buffer.from(`XMT1|${TOKEN}|armed=1|flapDetentCount=100`), TOKEN)).toBeNull();
  });
  it('validates actual landing gear deployment measurements separately from handle commands', () => {
    const packet = Buffer.from(`XMT1|${TOKEN}|armed=1|gearHandleDown=0|gearDeploy0Ratio=0|gearDeploy1Ratio=0.5|gearDeploy2Ratio=1`);
    expect(parseNativeTelemetry(packet, TOKEN)?.values).toMatchObject({ gearHandleDown: 0, gearDeploy0Ratio: 0, gearDeploy1Ratio: 0.5, gearDeploy2Ratio: 1 });
    expect(parseNativeTelemetry(Buffer.from(`XMT1|${TOKEN}|armed=1|gearDeploy1Ratio=2`), TOKEN)).toBeNull();
  });
  it('accepts aircraft-sourced V-speeds and selected altitude without inventing limits', () => {
    const packet = Buffer.from(`XMT1|${TOKEN}|armed=1|speedVsoKnots=45|speedVsKnots=52|speedVfeKnots=105|speedVnoKnots=140|speedVneKnots=170|selectedAltitudeFeet=6000`);
    expect(parseNativeTelemetry(packet, TOKEN)?.values).toMatchObject({ speedVsoKnots:45, speedVsKnots:52, speedVfeKnots:105, speedVnoKnots:140, speedVneKnots:170, selectedAltitudeFeet:6000 });
  });
  it('accepts powerplant, environment and flight-load telemetry when present', () => {
    const packet = Buffer.from(`XMT1|${TOKEN}|armed=1|normalLoadG=1.12|outsideAirTempC=-8.2|egtLeftC=650|fuelFlowLeftKgS=0.44`);
    expect(parseNativeTelemetry(packet, TOKEN)?.values).toMatchObject({normalLoadG:1.12,outsideAirTempC:-8.2,egtLeftC:650,fuelFlowLeftKgS:0.44});
    expect(parseNativeTelemetry(Buffer.from(`XMT1|${TOKEN}|armed=1|egtLeftC=NaN`), TOKEN)).toBeNull();
  });
  it('decodes authenticated flight data', () => {
    expect(parseNativeTelemetry(Buffer.from(`XMT1|${TOKEN}|armed=1|rollDegrees=12.5|altitudeFeet=4800`), TOKEN))
      .toEqual({ armed: true, armError: null, values: { rollDegrees: 12.5, altitudeFeet: 4800 } });
  });
  it('decodes native ARM rejection without treating it as flight telemetry', () => {
    expect(parseNativeTelemetry(Buffer.from(`XMT1|${TOKEN}|armed=0|rollDegrees=1|armError=roll-override-busy`), TOKEN))
      .toEqual({ armed: false, armError: 'roll-override-busy', values: { rollDegrees: 1 } });
    expect(parseNativeTelemetry(Buffer.from(`XMT1|${TOKEN}|armed=1|armError=none`), TOKEN))
      .toEqual({ armed: true, armError: 'none', values: {} });
  });
  it('rejects stale, malformed, and unauthorized input', () => {
    expect(parseNativeTelemetry(Buffer.from(`XMT1|invalid|armed=0|rollDegrees=0`), TOKEN)).toBeNull();
    expect(parseNativeTelemetry(Buffer.from(`XMT1|${TOKEN}|armed=0|unknown=22`), TOKEN)).toBeNull();
    expect(parseNativeTelemetry(Buffer.from(`XMT1|${TOKEN}|armed=0|rollDegrees=NaN`), TOKEN)).toBeNull();
    expect(parseNativeTelemetry(Buffer.from(`XMT1|${TOKEN}|armed=0|armError=secret-leak`), TOKEN)).toBeNull();
    expect(parseNativeTelemetry(Buffer.from(`XMT1|${TOKEN}|armed=1|armError=roll-override-busy`), TOKEN)).toBeNull();
  });
  it('validates outbound limits and action whitelist', () => {
    expect(encodeNativeControl(TOKEN, 8, -0.3, 0.5).toString()).toContain('|CTRL|8|-0.3|0.5');
    expect(() => encodeNativeControl(TOKEN, 8, 2, 0)).toThrow();
    expect(() => encodeNativeAction(TOKEN, 'unknown')).toThrow();
    expect(encodeNativeAction(TOKEN, 'view-left').toString()).toContain('|ACTION|view-left');
    expect(encodeNativeAction(TOKEN, 'view-center').toString()).toContain('|ACTION|view-center');
    expect(() => encodeNativeAction(TOKEN, 'sim/operation/quit')).toThrow();
  });
  it('validates interruption state and emits authenticated suspend/resume controls', () => {
    expect(encodeNativeSuspend(TOKEN).toString()).toBe(`XMC1|${TOKEN}|SUSPEND`);
    expect(encodeNativeResume(TOKEN).toString()).toBe(`XMC1|${TOKEN}|RESUME`);
    expect(parseNativeTelemetry(Buffer.from(`XMT1|${TOKEN}|armed=0|simPaused=1|nativeInterrupted=1|pauseOwned=1`), TOKEN)).toEqual({
      armed: false, armError: null, values: {}, pause: { simPaused: true, nativeInterrupted: true, pauseOwned: true },
    });
    expect(parseNativeTelemetry(Buffer.from(`XMT1|${TOKEN}|armed=0|simPaused=0`), TOKEN)).toBeNull();
    expect(parseNativeTelemetry(Buffer.from(`XMT1|${TOKEN}|armed=0|simPaused=2|nativeInterrupted=1|pauseOwned=0`), TOKEN)).toBeNull();
    expect(parseNativeTelemetry(Buffer.from(`XMT1|${TOKEN}|armed=0|simPaused=0|nativeInterrupted=1|pauseOwned=1`), TOKEN)).toBeNull();
  });

  it('decodes separate phone command, simulator input, cockpit and effective controls', () => {
    const packet = Buffer.from(`XMT1|${TOKEN}|armed=1|nativeCommandRollRatio=0.23|nativeCommandPitchRatio=-0.14|simJoystickRollRatio=0.23|simJoystickPitchRatio=-0.14|cockpitYokeRollRatio=0.2|cockpitYokePitchRatio=-0.1|effectiveRollRatio=0.3|effectivePitchRatio=0.4|rollOverrideState=1|pitchOverrideState=1`);
    const decoded = parseNativeTelemetry(packet, TOKEN);
    expect(decoded?.values).toMatchObject({
      nativeCommandRollRatio: 0.23, simJoystickRollRatio: 0.23,
      cockpitYokeRollRatio: 0.2, effectiveRollRatio: 0.3,
      rollOverrideState: 1, pitchOverrideState: 1,
    });
    expect(parseNativeTelemetry(Buffer.from(`XMT1|${TOKEN}|armed=1|simJoystickRollRatio=4`), TOKEN)).toBeNull();
    expect(parseNativeTelemetry(Buffer.from(`XMT1|${TOKEN}|armed=1|rollOverrideState=3`), TOKEN)).toBeNull();
  });

  it('parses native flight-loop counters separately from aircraft telemetry', () => {
    const packet = Buffer.from(`XMT1|${TOKEN}|armed=1|rollDegrees=3|armError=none|nativeLoopHz=60|nativeAppliedFrames=120|nativeSkippedSeq=2|nativeMaxGapMs=34|nativeMaxApplyUs=180|nativeControlAgeMs=5|nativeAckSeq=125`);
    expect(parseNativeTelemetry(packet, TOKEN)).toEqual({
      armed: true, armError: 'none', values: { rollDegrees: 3 },
      metrics: { loopHz: 60, appliedFrames: 120, skippedSequences: 2,
        maximumInputGapMs: 34, maximumApplyUs: 180, controlAgeMs: 5, lastAckSequence: 125 },
    });
    expect(parseNativeTelemetry(Buffer.from(`XMT1|${TOKEN}|armed=1|nativeLoopHz=60|nativeLoopHz=70`), TOKEN)).toBeNull();
    expect(parseNativeTelemetry(Buffer.from(`XMT1|${TOKEN}|armed=1|nativeAckSeq=-1`), TOKEN)).toBeNull();
    expect(parseNativeTelemetry(Buffer.from(`XMT1|${TOKEN}|armed=1|nativeAckSeq=1.5`), TOKEN)).toBeNull();
    expect(parseNativeTelemetry(Buffer.from(`XMT1|${TOKEN}|armed=1|nativeAckSeq=9007199254740992`), TOKEN)).toBeNull();
  });
});

it('validates optional native source clock and sequence',()=>{
 const p=(s:string)=>parseNativeTelemetry(Buffer.from('XMT1|'+TOKEN+'|armed=0|'+s),TOKEN);
 expect(p('nativeSampleTimeUs=123456789|nativeSampleSequence=42')?.values).toMatchObject({nativeSampleTimeUs:123456789,nativeSampleSequence:42});
 expect(p('nativeSampleSequence=-1')).toBeNull();expect(p('nativeSampleTimeUs=1.5')).toBeNull();
});

it('decodes retained FMS and ownership subcauses and rejects out-of-range fields',()=>{
 const packet=(s:string)=>parseNativeTelemetry(Buffer.from('XMT1|'+TOKEN+'|armed=0|'+s),TOKEN);
 expect(packet('routeFault=9|routeControlFault=2|routeFmsFaultDetail=2|routeFmsFaultIndex=4|routeFmsFaultCount=10|routeFmsFaultDestination=4|routeFmsFaultFields=1|routeOwnershipFault=0')?.values).toMatchObject({routeFmsFaultDetail:2,routeFmsFaultIndex:4,routeFmsFaultFields:1,routeOwnershipFault:0});
 expect(packet('routeFmsEpoch=1|routeFmsStaging=2|routeFmsReceived=12')?.values).toMatchObject({routeFmsEpoch:1,routeFmsStaging:2,routeFmsReceived:12});
 for(const s of ['routeFmsEpoch=5','routeFmsReceived=97','routeFmsStaging=-1','routeFmsRequestedLeg=97','routeFmsFaultDetail=10','routeFmsFaultIndex=-2','routeFmsFaultFields=8','routeOwnershipFault=512'])expect(packet(s)).toBeNull();
});

it('parses observed FMS altitude divergence separately from a terminal control fault',()=>{
 const p=(s:string)=>parseNativeTelemetry(Buffer.from('XMT1|'+TOKEN+'|armed=0|'+s),TOKEN);
 expect(p('routeFault=0|routeFmsAltitudeEvents=1|routeFmsAltitudeMismatchCount=1|routeFmsVerticalBlocked=1|routeFmsAltitudeIndex=4|routeFmsAltitudeExpected=10500|routeFmsAltitudeActual=0|routeFmsAltitudeDelta=-10500')?.values).toMatchObject({routeFault:0,routeFmsAltitudeIndex:4,routeFmsAltitudeActual:0,routeFmsAltitudeDelta:-10500,routeFmsVerticalBlocked:1});
 for(const s of ['routeFmsVerticalBlocked=2','routeFmsAltitudeIndex=96','routeFmsAltitudeEvents=-1','routeFmsAltitudeExpected=52000','routeFmsAltitudeDelta=1.5'])expect(p(s)).toBeNull();
});

it('parses separate native reverser deployment and rejects invalid telemetry',()=>{
 const p=(s:string)=>parseNativeTelemetry(Buffer.from('XMT1|'+TOKEN+'|armed=0|'+s),TOKEN);
 expect(p('routeReverseReady=1|routeReverseState=2|routeReverseDemand=0.5|routeReverseStowed=0|routeReverseLeft=1|routeReverseRight=1')?.values).toMatchObject({routeReverseState:2,routeReverseLeft:1,routeReverseRight:1});
 for(const s of ['routeReverseState=6','routeReverseReady=2','routeReverseLeft=-.1','routeReverseRight=1.1'])expect(p(s)).toBeNull();
});

it('encodes optional simulator reverse suffix without changing the legacy packet',()=>{
 const base={start:{lat:0,lon:0,course:90,length:3000,width:45,elevation:0,name:'test'},initialize:false,inputs:{roll:0,pitch:0,yaw:0,throttle:0,brakes:.5,gear:1,flap:.875,spoiler:1,lights:15}};
 expect(encodeRoute(TOKEN,100,100,base).toString()).not.toContain('|REV|');
 expect(encodeRoute(TOKEN,100,100,{...base,inputs:{...base.inputs,reverse:.5}}).toString()).toContain('|REV|0.500000');
 expect(()=>encodeRoute(TOKEN,100,100,{...base,inputs:{...base.inputs,throttle:.2,reverse:.5}})).toThrow();
});


it('SYS-R01 rejects reverse during setup and accepts it only after setup retirement without weakening conflicts',()=>{
 const command={start:{lat:0,lon:0,course:90,name:'test',elevation:0,length:3000,width:45},initialize:true,
  inputs:{roll:0,pitch:0,yaw:0,throttle:0,brakes:0,gear:1,flap:.875,spoiler:1,lights:15,reverse:.3}};
 expect(()=>encodeRoute(TOKEN,1,2,command)).toThrow('Invalid simulator reverse request');
 command.initialize=false;
 expect(encodeRoute(TOKEN,1,3,command).toString()).toContain('|REV|0.300000');
 for(const invalid of [{throttle:.01},{gear:0},{reverse:NaN},{reverse:1.1}]){
  expect(()=>encodeRoute(TOKEN,1,4,{...command,inputs:{...command.inputs,...invalid}})).toThrow('Invalid simulator reverse request');
 }
});


it('LD-R43/44 decodes signed reverser handle without conflating it with forward throttle',()=>{
 const p=(s:string)=>parseNativeTelemetry(Buffer.from('XMT1|'+TOKEN+'|armed=0|'+s),TOKEN);
 expect(p('routeReverseHandle=-0.5|routeReverseDemand=0.5|routeReverseLeft=1|routeReverseRight=0.3')?.values).toMatchObject({routeReverseHandle:-.5,routeReverseDemand:.5,routeReverseLeft:1,routeReverseRight:.3});
 for(const x of ['NaN','2','-2','Infinity'])expect(p('routeReverseHandle='+x)).toBeNull();
});


it('LD-R42-B carries only a bounded monotonic attempt marker on simulator packets',()=>{
 const base={start:{lat:0,lon:0,course:90,length:3000,width:45,elevation:0,name:'test'},initialize:false,inputs:{roll:0,pitch:0,yaw:0,throttle:0,brakes:.5,gear:1,flap:.875,spoiler:1,lights:15,reverse:.5}};
 expect(encodeRoute(TOKEN,100,100,{...base,inputs:{...base.inputs,reverseAttempt:1}}).toString()).toContain('|REV|0.500000|RAT|1');
 expect(encodeRoute(TOKEN,100,100,{...base,inputs:{...base.inputs,reverseAttempt:4}}).toString()).toContain('|RAT|4');
  for(const reverseAttempt of [-1,5,1.5,NaN])expect(()=>encodeRoute(TOKEN,100,100,{...base,inputs:{...base.inputs,reverseAttempt}})).toThrow();
 const p=(s:string)=>parseNativeTelemetry(Buffer.from('XMT1|'+TOKEN+'|armed=0|'+s),TOKEN);
 expect(p('routeReverseAttempt=1|routeControlFault=11')?.values).toMatchObject({routeReverseAttempt:1,routeControlFault:11});expect(p('routeReverseAttempt=4')?.values.routeReverseAttempt).toBe(4);expect(p('routeReverseAttempt=5')).toBeNull();
});

it('keeps projected MSL and raw local-axis velocities distinct',()=>{
 const packet=Buffer.from(`XMT1|${TOKEN}|armed=1|localVy=-3.45|mslVelocityMps=-2.37`);
 expect(parseNativeTelemetry(packet,TOKEN)?.values).toMatchObject({localVy:-3.45,mslVelocityMps:-2.37});
});

it('accepts only bounded native callback-gap markers',()=>{
 const read=(n:number)=>parseNativeTelemetry(Buffer.from(`XMT1|${TOKEN}|armed=0|routeStallMs=${n}`),TOKEN);
 for(const ms of [0,300,964,1050])expect(read(ms)?.values.routeStallMs).toBe(ms);
 for(const ms of [-1,1,299,500.5,1051])expect(read(ms)).toBeNull();
});

it('accepts bounded callback delivery timing and native watchdog diagnostics',()=>{
 const read=(s:string)=>parseNativeTelemetry(Buffer.from('XMT1|'+TOKEN+'|armed=0|'+s),TOKEN);
 expect(read('routeWatchdogDetail=4|routeStallWaitMs=290|routeStallAgeMs=177')?.values)
  .toMatchObject({routeWatchdogDetail:4,routeStallWaitMs:290,routeStallAgeMs:177});
 for(const v of ['routeWatchdogDetail=8','routeStallWaitMs=-1','routeStallAgeMs=1501','routeStallWaitMs=1.2'])expect(read(v)).toBeNull();
});

it('parses the bounded consecutive callback window without changing legacy packets',()=>{
 const read=(n:number)=>parseNativeTelemetry(Buffer.from(`XMT1|${TOKEN}|armed=0|routeStallMs=414|routeStallWindowMs=${n}`),TOKEN);
 for(const ms of [201,636,750])expect(read(ms)?.values.routeStallWindowMs).toBe(ms);
 for(const ms of [-1,0,200,300.5,751])expect(read(ms)).toBeNull();
});

it('limits optional scenery notification ages to a recent ten-second interval',()=>{
 const read=(n:number)=>parseNativeTelemetry(Buffer.from(`XMT1|${TOKEN}|armed=0|routeSceneryLoadAgeMs=${n}`),TOKEN);
 for(const ms of [0,205,10000])expect(read(ms)?.values.routeSceneryLoadAgeMs).toBe(ms);
 for(const ms of [-1,1.1,10001])expect(read(ms)).toBeNull();
});
