import {describe,it,expect} from 'vitest';
import {reviewFtc,qualifyFtcMatrix} from './ftc-qualification';
import type {FlightEvidence} from '@xplane/shared';
const sourceCommit='a'.repeat(40);
const verdict={status:'pass'};
function base(session=1){return {session,sourceCommit,playerModel:'Laminar Research 737-800',completed:true,stopConfirmed:true,gaps:[],flightQuality:{ftcRevision:'observed-ftc-1',landingQualification:verdict,handling:{verdict},sensorIntegrity:{armedSamples:100,events:[{clock:1,ias:'consistent',isolated:[],confirmed:[],commonMode:false,altitude:'consistent',altitudeConfirmed:[],altitudeIsolated:[],attitude:'consistent'}]},faultControl:{latest:{mode:'normal',reasons:[]},events:[{clock:1,mode:'normal',reasons:[]}] }}} as unknown as FlightEvidence;}
function sensor(session=2){const r=base(session),q=r.flightQuality!;r.incident={mode:'scheduled',startClock:10,events:[{selector:'rel_pitot',requested:{seconds:3},confirmed:{seconds:4},response:{seconds:5},signalLabel:'IAS residual'}]} as unknown as FlightEvidence['incident'];q.sensorIntegrity!.events=[{clock:16,ias:'isolated',isolated:['pilot'],confirmed:['pilot'],commonMode:false,altitude:'consistent',altitudeConfirmed:[],altitudeIsolated:[],attitude:'consistent'}];q.faultControl!.events=[{clock:16,mode:'sensor-degraded',reasons:['Measured instrument disagreement']}];return r;}
describe('Independent simulator FTC evidence gate',()=>{
 it('credits only independent diagnosis and qualified outcome after confirmation',()=>{expect(reviewFtc(sensor())).toMatchObject({status:'pass',covered:['rel_pitot']});const r=sensor();r.flightQuality!.sensorIntegrity!.events[0].clock=12;expect(reviewFtc(r).status).toBe('unverified');});
 it('rejects incorrect diagnosis and does not count a selector acknowledgement as success',()=>{const r=sensor();r.flightQuality!.sensorIntegrity!.events[0].confirmed.push('copilot');expect(reviewFtc(r).status).toBe('fail');const s=sensor();s.incident!.events[0].response=undefined;expect(reviewFtc(s).status).toBe('unverified');});
 it('requires a qualified completed outcome and reports missing matrix cases',()=>{const r=sensor();r.completed=false;expect(reviewFtc(r).status).toBe('unverified');const m=qualifyFtcMatrix([base(),sensor()]);expect(m.status).toBe('unverified');expect(m.covered).toContain('normal');expect(m.missing).toContain('rel_ail_L');});
 it('rejects mixed revision and duplicate sessions, and false positives on normal flight',()=>{expect(qualifyFtcMatrix([base(),{...sensor(),sourceCommit:'b'.repeat(40),session:1}]).missing).toContain('One recorded runtime revision required');const r=base();r.flightQuality!.sensorIntegrity!.events=sensor().flightQuality!.sensorIntegrity!.events;expect(reviewFtc(r).status).toBe('fail');});
});

it('requires post-injection, independently qualified partial authority and matching law',()=>{
 const r=sensor(),q=r.flightQuality!;
 r.incident!.events[0].selector='rel_elv_U';
 q.controlAuthority={samples:100,events:[{clock:20,axis:'pitch',status:'reduced',ratio:.4,surfaceRatio:.4,angularRatio:.45,confidence:'observed',baselineSamples:360,samples:180}]} as NonNullable<typeof q.controlAuthority>;
 q.faultControl!.events=[{clock:20,mode:'limited-control',reasons:['pitch local authority reduced']}];
 expect(reviewFtc(r)).toMatchObject({status:'pass',covered:['rel_elv_U']});
 q.controlAuthority.events[0].confidence='unverified';expect(reviewFtc(r).status).toBe('unverified');
});
it('requires a confirmed stop after fault acknowledgement for an unrecoverable sensor case',()=>{
 const r=sensor(),q=r.flightQuality!;r.completed=false;
 r.incident!.events.push({...r.incident!.events[0],selector:'rel_pitot2'});
 q.airData={latest:{state:'ambiguous',selectedKt:null}} as NonNullable<typeof q.airData>;
 q.faultControl!.latest={...q.faultControl!.latest,mode:'stop-required',reasons:['Simulator instrument airspeed consensus lost']};
 q.faultControl!.terminalClock=20;expect(reviewFtc(r)).toMatchObject({status:'pass',covered:['no-consensus']});
 q.faultControl!.terminalClock=12;expect(reviewFtc(r).status).toBe('unverified');
});
