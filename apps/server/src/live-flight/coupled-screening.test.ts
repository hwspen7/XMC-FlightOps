import {describe,it,expect} from 'vitest';
import {qualifyCoupledCandidates,scoreCoupled} from './coupled-screening';
import type {CoupledFit,FlightEvidence} from '@xplane/shared';
const regime='clean/180-250/60-72t',ratio={pitchP:1,pitchD:1,rollP:1,rollD:1};
function model(reverse=false):CoupledFit{
 const c=Array.from({length:6},()=>Array(15).fill(0) as number[]);
 c[0][1]=-25;c[1][2]=-10;c[2][3]=-10;c[3][4]=-12;c[4][5]=-14;c[5][6]=-12;c[3][8]=reverse?-15:15;c[4][7]=reverse?-16:16;c[5][9]=10;
 c[3][13]=1;c[4][14]=2;c[3][6]=.5;c[5][4]=.5;
 return {status:'observed-fit',trainSamples:2000,validationSamples:600,trainSeconds:100,validationSeconds:30,minPivot:.1,validation:['u_dot','v_dot','w_dot','p_dot','q_dot','r_dot'].map(axis=>({axis,r2:.95,rmse:.1})),coefficients:c,reference:[1,2,0,0,0,0,0,0,0,0,.5,0,0,0,0],predictorMin:[1,1,-2,-2,-3,-3,-3,-.85,-.85,-.85,0,-2,-2,-1,-1],predictorMax:[1,3,2,2,3,3,3,.85,.85,.85,1,2,2,1,1]};
}
function report(id:number,reverse=false):FlightEvidence{return {session:id,sourceCommit:'a'.repeat(40),playerModel:'Laminar Research 737-800',completed:true,stopConfirmed:true,gaps:[],flightQuality:{controllerEvidenceVersion:'adaptive-7-nonlinear-1',responseIdentification:{coupled:{regimes:{[regime]:{...model(reverse),nonlinear:{...model(reverse),predictors:[]}}}}}}} as unknown as FlightEvidence;}
describe('FC-02 independent coupled simulator gain comparison',()=>{
 it('evaluates both coupled axes and nonlinear terms on bounded measured ranges',()=>{const s=scoreCoupled(model(),regime,ratio);expect(s.cases).toBe(12);expect(s.passed).toBe(true);expect(s.peakRate).toBeGreaterThan(0);});
 it('rejects missing model reference or extrapolation instead of inventing an equilibrium',()=>{const m=model();expect(scoreCoupled({...m,reference:undefined},regime,ratio).passed).toBe(false);m.predictorMax![12]=.01;expect(scoreCoupled(m,regime,ratio).passed).toBe(false);});
 it('separates selection and validation sessions and never activates gains',()=>{const m=qualifyCoupledCandidates([report(1),report(2),report(3)],[report(4),report(5)]);expect(m.activation).toBe('BLOCKED');expect(['validated-candidate','retain-baseline']).toContain(m.regimes[0].status);expect(m.regimes[0].validationSessions).toEqual([4,5]);});
 it('rejects an independently unstable model without reselection',()=>{const m=qualifyCoupledCandidates([report(1),report(2),report(3)],[report(4,true),report(5,true)]);expect(m.regimes[0].status).toBe('rejected');});
 it('requires distinct sessions and coverage',()=>{expect(()=>qualifyCoupledCandidates([report(1)],[report(1)])).toThrow(/distinct/);expect(qualifyCoupledCandidates([report(1)],[report(2)]).regimes[0].status).toBe('unverified');});
});

it('rejects cross-build training and holdout models',()=>expect(()=>qualifyCoupledCandidates([report(1),report(2),report(3)],[{...report(4),sourceCommit:'b'.repeat(40)},report(5)])).toThrow(/source revision/));
