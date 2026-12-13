import {describe,it,expect} from 'vitest';
import {WeatherAudit,weatherMatrix} from './weather-audit';
import {emptyTelemetry} from '../xplane/telemetry';
import {initialInputs} from './route';
import type {FlightEvidence,RouteProgress} from '@xplane/shared';
const t={...emptyTelemetry(),windSpeedKnots:15,windFromTrueDegrees:90,indicatedAirspeedKnots:150,verticalSpeedFpm:-600,aglFeet:400};
const p:RouteProgress={stage:'Final approach',elapsed:0,distanceM:0,remainingM:100,lateralM:0,verticalM:0,targetKt:150,targetBank:0,targetPitch:3,inputs:initialInputs(),actual:{at:0,lat:0,lon:0,mslM:100,track:0,speedMps:75,climbMps:-3,ground:false}};
function observe(w:number,from:number){const a=new WeatherAudit();for(let i=0;i<110;i++)a.observe({...t,windSpeedKnots:w,windFromTrueDegrees:from,routeSimTimeSec:i*.1},p,0);return a;}
describe('FC-03 simulator weather qualification',()=>{
 it('measures signed crosswind with continuous unique samples',()=>{const a=observe(15,90);const w=a.finish(true);expect(w.verdict.status).toBe('pass');expect(w.minCrosswindKt).toBeCloseTo(15);expect(w.seconds).toBeCloseTo(10.9);a.observe({...t,routeSimTimeSec:10.9},p,0);expect(a.finish(true).samples).toBe(110);});
 it('rejects missing observations and discontinuous clocks',()=>{const a=observe(15,270);a.observe({...t,routeSimTimeSec:12},p,0);a.observe({...t,routeSimTimeSec:12.1,windSpeedKnots:null},p,0);expect(a.finish(true).verdict.status).toBe('unverified');});
 it('does not treat wind heading wrap as a gust',()=>{const a=new WeatherAudit();a.observe({...t,routeSimTimeSec:1,windFromTrueDegrees:359},p,0);a.observe({...t,routeSimTimeSec:1.1,windFromTrueDegrees:1},p,0);expect(a.finish(false).maxWindVectorRateKtS).toBeLessThan(6);});
 it('requires continuous positive climb and rejoin after disturbance',()=>{const a=observe(0,0),q={...p,stage:'Go-around',recovery:'Observed abnormal approach descent'};for(let i=0;i<40;i++)a.observe({...t,routeSimTimeSec:11+i*.1,verticalSpeedFpm:1000},q,0);a.observe({...t,routeSimTimeSec:15},p,0);const r=a.finish(true);expect(r.disturbance?.rejoined).toBe(true);expect(r.verdict.status).toBe('pass');});
 it('requires six distinct qualified sessions and never counts incomplete recovery',()=>{const winds=[[0,0],[15,90],[15,270],[15,0],[5,180],[0,0]];const reports=winds.map(([w,f],i)=>({session:i+1,sourceCommit:'a'.repeat(40),playerModel:'Laminar Research 737-800',completed:true,stopConfirmed:true,flightQuality:{landingQualification:{status:'pass'},weatherQuality:observe(w,f).finish(true)}} as FlightEvidence));expect(weatherMatrix(reports).status).toBe('unverified');reports[5].flightQuality!.weatherQuality!.disturbance={triggerClock:1,minAglFt:300,positiveClimbSeconds:5,rejoined:true,continuousSeconds:10,gaps:0};expect(weatherMatrix(reports).status).toBe('pass');reports[5].session=1;expect(weatherMatrix(reports).status).toBe('unverified');});
});
