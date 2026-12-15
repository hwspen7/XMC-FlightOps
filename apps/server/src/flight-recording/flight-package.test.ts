import { describe,expect,it } from 'vitest';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { gunzipSync } from 'node:zlib';
import { join } from 'node:path';
import { FlightPackageRecorder } from './flight-package';
import { emptyTelemetry } from '../xplane/telemetry';
import type { SimulatorStatus, ControlMonitor } from '@xplane/shared';
const control:ControlMonitor={framesAccepted:0,lastFrameAgeMs:null,timeoutMs:350,inputRoll:null,inputPitch:null,tiltRollDegrees:null,tiltPitchDegrees:null,sensorRateHz:null,inputRateHz:0,lastAction:null,lastActionAt:null,throttleCommand:null};
const sim=(at:number,onGround:number,gs:number):SimulatorStatus=>({reachable:true,telemetryFresh:true,outputEnabled:false,host:'127.0.0.1',port:49000,receivedFields:3,subscribedFields:3,lastHeartbeatAgeMs:0,simPaused:false,telemetry:{...emptyTelemetry(),receivedAt:at,onGround,groundSpeedKnots:gs,aircraftIcao:'TEST'}});
describe('streaming flight package recorder',()=>{
 it('includes bounded preflight, distinct samples and finalized footer without armed controller',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'xmc-flight-'));
  try{
   const recorder=new FlightPackageRecorder(dir,()=>{},false);
   recorder.capture(sim(1000,1,0),control,1000);recorder.capture(sim(1100,1,3),control,1100);
   recorder.capture(sim(1100,1,3),control,1150);recorder.capture(sim(1200,0,100),control,1200);recorder.finish('test');
   let name:string|undefined;
   for(let i=0;i<100&&!name;i++){await new Promise(r=>setTimeout(r,10));name=readdirSync(dir).find(n=>n.endsWith('.jsonl'));}
   expect(name).toBeDefined();const rows=readFileSync(join(dir,name!),'utf8').trim().split('\n').map(l=>JSON.parse(l));
   expect(rows[0].preflightSamples).toBe(1);expect(rows.filter(r=>r.type==='sample').map(r=>r.at)).toEqual([1000,1100,1200]);expect(rows.at(-1).samples).toBe(3);
  }finally{rmSync(dir,{recursive:true,force:true});}
 });
});
describe('compressed archives and source sequence accounting',()=>{
 it('keeps a single compressed finalized archive and does not count pause snapshots as loss',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'xmc-gzip-'));
  try{
   const recorder=new FlightPackageRecorder(dir,()=>{},true);
   const native=(seq:number,paused=false)=>({...sim(1000+seq*25,0,100),transport:'native' as const,simPaused:paused,telemetry:{...sim(1000+seq*25,0,100).telemetry,nativeSampleSequence:seq,nativeSampleTimeUs:100000+seq*25000}});
   recorder.capture(native(1),control,1025);
   recorder.capture(native(2,true),control,1050);
   recorder.capture(native(3,true),control,1075);
   recorder.capture(native(4),control,1100);
   recorder.capture(native(6),control,1150);
   recorder.finish('test');
   let name:string|undefined;
   for(let i=0;i<200&&!name;i++){await new Promise(r=>setTimeout(r,10));name=readdirSync(dir).find(n=>n.endsWith('.jsonl.gz'));}
   expect(name).toBeDefined();
   const rows=gunzipSync(readFileSync(join(dir,name!))).toString('utf8').trim().split('\n').map(l=>JSON.parse(l));
   expect(rows.filter(r=>r.type==='sample').length).toBe(3);
   expect(rows.at(-1)).toMatchObject({nativeMissingPackets:1,intentionallySkippedPausedPackets:2,samples:3});
   expect(readdirSync(dir).filter(n=>n.endsWith('.jsonl'))).toHaveLength(0);
  }finally{rmSync(dir,{recursive:true,force:true});}
 });
});

it('isolates a driven flight, stores only acknowledged references and closes on paused release',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'xmc-path-'));
 try{
  const recorder=new FlightPackageRecorder(dir,()=>{},false);
  const flight=sim(1000,0,100);
  const tracking={...sim(1100,0,100),livePlugin:{session:1000,state:'tracking' as const,stockB738:true}};
  tracking.telemetry.nativePathIssuedMs=1090;
  recorder.capture(flight,control,1000);
  recorder.capture(tracking,control,1100,{mode:'historical',session:1000,issued:1090,hex:'aa2222',callsign:'TEST123',
    target:{at:100,lat:0,lon:0,mslM:250,speedMps:0,climbMps:0,track:90}});
  tracking.telemetry.receivedAt=1150;
  recorder.capture(tracking,control,1150);
  recorder.capture({...sim(1200,1,0),simPaused:true},control,1200);
  for(let i=0;i<100&&readdirSync(dir).filter(x=>x.endsWith('.jsonl')).length!==2;i++)await new Promise(r=>setTimeout(r,10));
  const files=readdirSync(dir).sort().map(n=>readFileSync(join(dir,n),'utf8').trim().split('\n').map(x=>JSON.parse(x)));
  expect(files).toHaveLength(2);
  expect(files[0][1].mode).toBe('simulator');
  expect(files[1][1].reference.issued).toBe(1090);
  expect(files[1][2].mode).toBe('external');
  expect(files[1].at(-1).reason).toBe('external-path-end');
 }finally{rmSync(dir,{recursive:true,force:true});}
});

it('separates stock and unknown recordings even with identical ICAO codes',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'xmc-model-'));
 try{
  const recorder=new FlightPackageRecorder(dir,()=>{},false);
  for(const at of [1000,1100]){
   const s=sim(at,0,150);
   s.telemetry.aircraftIcao='B738';
   s.livePlugin={state:'ready',session:0,stockB738:at===1000};
   recorder.capture(s,control,at);
  }
  recorder.finish('test');
  for(let i=0;i<100&&readdirSync(dir).filter(x=>x.endsWith('.jsonl')).length!==2;i++)await new Promise(r=>setTimeout(r,10));
  const files=readdirSync(dir).sort().map(n=>readFileSync(join(dir,n),'utf8').trim().split('\n').map(x=>JSON.parse(x)));
  expect(files.map(rows=>rows[0].playerModel)).toEqual(['Laminar Research 737-800',undefined]);
  expect(files[0].at(-1).reason).toBe('aircraft-changed');
 }finally{rmSync(dir,{recursive:true,force:true});}
});

it('retains a same-session paused native failure snapshot in the original archive footer without inventing a physics sample',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'xmc-terminal-'));
 try{
  const recorder=new FlightPackageRecorder(dir,()=>{},false);
  const tracking={...sim(1000,0,150),livePlugin:{session:42,state:'tracking' as const,stockB738:true}};
  Object.assign(tracking.telemetry,{routeActive:1,routeFault:0,nativeSampleSequence:1,nativeSampleTimeUs:10000});
  recorder.capture(tracking,control,1000);
  const failed={...sim(1050,0,150),simPaused:true,livePlugin:{session:42,state:'failed' as const,stockB738:true}};
  Object.assign(failed.telemetry,{routeActive:0,routeFault:9,routeControlFault:2,nativeSampleSequence:2,nativeSampleTimeUs:60000});
  recorder.capture(failed,control,1050);
  for(let i=0;i<100&&!readdirSync(dir).some(n=>n.endsWith('.jsonl'));i++)await new Promise(r=>setTimeout(r,10));
  const file=readdirSync(dir).find(n=>n.endsWith('.jsonl'))!;
  const rows=readFileSync(join(dir,file),'utf8').trim().split('\n').map(l=>JSON.parse(l));
  expect(rows.filter(r=>r.type==='sample')).toHaveLength(1);
  expect(rows.at(-1)).toMatchObject({samples:1,terminal:{session:42,at:1050,paused:true,state:'failed',telemetry:{routeFault:9,routeControlFault:2}}});
 }finally{rmSync(dir,{recursive:true,force:true});}
});
it('does not attach another session terminal snapshot to a closing archive',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'xmc-terminal-other-'));
 try{
  const recorder=new FlightPackageRecorder(dir,()=>{},false);
  recorder.capture({...sim(1000,0,150),livePlugin:{session:42,state:'tracking',stockB738:true}},control,1000);
  recorder.capture({...sim(1050,0,150),simPaused:true,livePlugin:{session:43,state:'failed',stockB738:true}},control,1050);
  for(let i=0;i<100&&!readdirSync(dir).some(n=>n.endsWith('.jsonl'));i++)await new Promise(r=>setTimeout(r,10));
  const rows=readFileSync(join(dir,readdirSync(dir).find(n=>n.endsWith('.jsonl'))!),'utf8').trim().split('\n').map(l=>JSON.parse(l));
  expect(rows.at(-1).terminal).toBeUndefined();
 }finally{rmSync(dir,{recursive:true,force:true});}
});
