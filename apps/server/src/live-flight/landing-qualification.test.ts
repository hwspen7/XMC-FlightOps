import {describe,expect,it} from 'vitest';
import type {FlightQuality} from '@xplane/shared';
import {qualifyLanding,landingCompletionMessage} from './landing-qualification';

function fixture():FlightQuality {
  const phase={samples:100,seconds:10,continuityBreaks:0};
  return {touchdown:{sinkFpm:-180,pitchDeg:3,bankDeg:1,headingErrorDeg:2,normalG:1.2},
    phases:{'Final approach':{...phase},Flare:{...phase},Rollout:{...phase}},
    derotationSource:'wheel contact',derotationSeconds:2,
    gearEvidence:{layout:{nose:0,left:1,right:2},bounces:0,continuityBreaks:0,noseFirst:false,mainContactSeconds:100,bothMainContactSeconds:100.1,noseContactSeconds:102},
    warnings:[]} as FlightQuality;
}
describe('QA-01 landing evidence qualification',()=>{
  it('accepts a complete synthetic fixture',()=>expect(qualifyLanding(fixture(),true).status).toBe('pass'));
  it('rejects hard touchdown',()=>{
    const q=fixture();q.touchdown!.sinkFpm=-361;
    expect(qualifyLanding(q,true).status).toBe('fail');
  });
  it('rejects bounce',()=>{
    const q=fixture();q.gearEvidence!.bounces=1;
    expect(qualifyLanding(q,true).status).toBe('fail');
  });
  it('rejects nonexistent wheel array index',()=>{
    const q=fixture();q.gearEvidence!.layout.nose=10;
    expect(qualifyLanding(q,true).status).toBe('unverified');
  });
  it('requires phase evidence',()=>{
    const q=fixture();delete (q as Partial<FlightQuality>).phases;
    expect(qualifyLanding(q,true).status).toBe('unverified');
  });
  it('rejects reversed wheel sequence',()=>{
    const q=fixture();q.gearEvidence!.noseContactSeconds=99;
    expect(qualifyLanding(q,true).status).toBe('fail');
  });
});

it('QA-01 never represents a completed route as an unqualified landing success',()=>{
  const msg='Route complete. Aircraft stopped.';
  expect(landingCompletionMessage(msg,true,qualifyLanding(fixture(),true))).toContain('Landing quality: PASS');
  const hard=fixture();hard.touchdown!.sinkFpm=-500;
  expect(landingCompletionMessage(msg,true,qualifyLanding(hard,true))).toContain('Landing quality: FAIL');
  expect(landingCompletionMessage(msg,true)).toContain('Landing quality: UNVERIFIED');
  expect(landingCompletionMessage('Interrupted',false)).toBe('Interrupted');
});

it('rejects the measured Shenzhen impact even when sink rate alone passes',()=>{
 const q=fixture();q.touchdown!.normalG=1.629844;
 expect(qualifyLanding(q,true).failures).toContain('Touchdown normal load exceeds project limit 1.5 G');
});
it('rejects the measured rollout load and rapid nose rotation',()=>{
 const q=fixture();Object.assign(q.phases.Rollout,{maxNormalG:1.868689,maxPitchRate:7.427186});
 expect(qualifyLanding(q,true).failures).toEqual(expect.arrayContaining(['Rollout pitch rate exceeds project limit 5 deg/s','Rollout normal load exceeds project limit 1.5 G']));
});
