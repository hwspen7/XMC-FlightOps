import {describe,it,expect} from 'vitest';
import {FaultController} from './fault-control';
import {AircraftMonitor} from './aircraft-health';
import {emptyTelemetry} from '../xplane/telemetry';
import type {AirDataState,AxisAuthority,ControlAuthority} from '@xplane/shared';
const air:AirDataState={state:'consistent',armed:true,selectedKt:220,isolated:[],unavailable:[],readings:{},physicsReferenceKt:220};
const a:AxisAuthority={status:'nominal',regime:'test',ratio:1,surfaceRatio:1,angularRatio:1,baselineSamples:360,samples:180,confidence:'observed',reason:'fixture'};
const authority:ControlAuthority={axes:{pitch:a,roll:a,yaw:a},acceptedSamples:500,rejectedSamples:0,gaps:0};
const health=new AircraftMonitor().observe(emptyTelemetry(),.1);
describe('FTC-03 bounded simulator fault-control reconfiguration',()=>{
 it('keeps normal control unchanged with no measured fault',()=>{const f=new FaultController();expect(f.update(air,authority,health,.1,false)).toMatchObject({mode:'normal',bankScale:1,pitchGain:1,releaseAP:false});});
 it('switches to sensor-degraded mode with a valid majority and stops on ambiguous IAS',()=>{const f=new FaultController();expect(f.update({...air,state:'isolated',isolated:['pilot']},authority,health,.1,false)).toMatchObject({mode:'sensor-degraded',bankScale:.7,releaseAP:true,freezeIntegrators:true});expect(f.update({...air,state:'ambiguous',selectedKt:null},authority,health,.1,false).mode).toBe('stop-required');expect(f.update(air,authority,health,.1,false).mode).toBe('stop-required');});
 it.each(['pitch','roll','yaw'] as const)('limits envelope and ramps only measured partial axis %s',axis=>{const f=new FaultController(),q={...authority,axes:{...authority.axes,[axis]:{...a,status:'reduced' as const,ratio:.4}}};let s=f.update(air,q,health,.1,false);expect(s.mode).toBe('limited-control');expect(s.bankScale).toBe(.5);const gain=axis==='pitch'?'pitchGain':axis==='roll'?'rollGain':'yawGain';expect(s[gain]).toBeCloseTo(1.01);for(let i=0;i<30;i++)s=f.update(air,q,health,.1,false);expect(s[gain]).toBeCloseTo(1.2);for(const k of ['pitchGain','rollGain','yawGain'] as const)if(k!==gain)expect(s[k]).toBe(1);});
 it('does not boost unverified authority; retains degraded envelope until measured recovery',()=>{const f=new FaultController(),q={...authority,axes:{...authority.axes,pitch:{...a,status:'reduced' as const,confidence:'unverified' as const,ratio:.4}}};expect(f.update(air,q,health,.1,false)).toMatchObject({mode:'limited-control',pitchGain:1,bankScale:.5});for(let i=0;i<49;i++)expect(f.update(air,authority,health,.1,false).mode).toBe('limited-control');expect(f.update(air,authority,health,.1,false).mode).toBe('limited-control');expect(f.update(air,authority,health,.1,false).mode).toBe('normal');});
 it('stops rather than inventing replacement effectors for confirmed zero response',()=>{const f=new FaultController(),q={...authority,axes:{...authority.axes,yaw:{...a,status:'lost' as const,ratio:0}}};expect(f.update(air,q,health,.1,false).mode).toBe('stop-required');});
});
