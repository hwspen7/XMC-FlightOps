import {it,expect} from 'vitest';
import {renderToStaticMarkup} from 'react-dom/server';
import {emptyPlan,matchesPlan,missionRequest,planIssue} from './FlightPlanner';
import {HistoricalFlight} from './HistoricalFlight';
import type {FlightLeg} from '@xplane/shared';
import type {useControlSocket} from '../../network/useControlSocket';

const tokyo={...emptyPlan,origin:'RJTT',departureRunway:'34R',destination:'RJBB',arrivalRunway:'24L',cruiseAltitude:'20000'};
it('validates the departure, arrival, alternate and altitude before generating',()=>{
 expect(planIssue(tokyo)).toBe('');
 for(const patch of [{arrivalRunway:'00'},{departureRunway:'37'},{origin:'RJBB'},{destination:'RJ'},{alternate:'RJAA'},
   {alternateRunway:'16L'},{cruiseAltitude:''},{cruiseAltitude:'34001'},{cruiseAltitude:'8000.5'}])
   expect(planIssue({...tokyo,...patch})).toBeTruthy();
 expect(planIssue({...tokyo,alternate:'RJAA',alternateRunway:'16L'})).toBe('');
});
it('omits hidden constraints and never demotes a selected navigation mode',()=>{
 const d={...tokyo,procedures:{...tokyo.procedures,sid:'TEST',enroute:' FIX V1 DEST '}};
 expect(missionRequest(d)).toMatchObject({navigationMode:'procedure',procedures:{sid:'TEST',enroute:'FIX V1 DEST'},cruiseAltitudeFt:20000});
 expect(missionRequest({...d,navigationMode:'airway'})).not.toHaveProperty('procedures');
 const geometry=missionRequest({...d,navigationMode:'geometry',terrain:true});
 expect(geometry).not.toHaveProperty('procedures');
 expect(geometry).not.toHaveProperty('cruiseAltitudeFt');
 expect(geometry.terrainMode).toBe('required');
});
it('rejects stale, downgraded and unscreened previews',()=>{
 const result={plannedMission:true,plan:{departure:{name:'RJTT 34R'},arrival:{name:'RJBB 24L'},
   navigation:{procedures:{},cruiseAltitudeFt:20000}}} as unknown as FlightLeg;
 expect(matchesPlan(tokyo,result)).toBe(true);
 for(const patch of [{departureRunway:'34L'},{destination:'RJAA'},{terrain:true},{cruiseAltitude:'19000'}])
   expect(matchesPlan({...tokyo,...patch},result)).toBe(false);
 expect(matchesPlan({...tokyo,navigationMode:'airway'},result)).toBe(false);
 expect(matchesPlan(tokyo,{...result,plannedMission:false})).toBe(false);
});
it('separates the planner from the archive and shows no replay actions for a draft',()=>{
 const socket={serverStatus:{liveFlight:{paired:true,phase:'idle'},simulator:{telemetry:{}}},connected:true} as unknown as ReturnType<typeof useControlSocket>;
 const render=(planning:boolean)=>renderToStaticMarkup(<HistoricalFlight planning={planning} initialHex="" tabs={null} checks={[]} socket={socket}/>);
 const draft=render(true),history=render(false);
 for(const label of ['Navigation mode','Cruise altitude (ft)','Require local DEM','Generate route']){
   expect(draft).toContain(label);expect(history).not.toContain(label);
 }
 expect(draft.indexOf('Generate route')).toBeGreaterThan(draft.indexOf('Require local DEM'));
 for(const label of ['Start replay','Choose a recorded segment','Load historical weather','Flight archive','UTC date']){
   expect(draft).not.toContain(label);expect(history).toContain(label);
 }
 expect(draft).not.toContain('Fly route');
});

import {PhysicsPanel} from './PhysicsPanel';
import {incidentCases,type SimulatorStatus} from '@xplane/shared';
it('keeps planned launches on simulator time and hides unavailable reconstruction modes',()=>{
 const leg={plannedMission:true,plan:{departure:{name:'RJTT 34R'},arrival:{name:'RJBB 24L'}}} as unknown as FlightLeg;
 const sim={telemetry:{routeChecks:17,routeCapability:2,routeFeatures:3}} as unknown as SimulatorStatus;
 const html=renderToStaticMarkup(<PhysicsPanel leg={leg} record={incidentCases[0]} sim={sim} ready={true} launch={()=>{}}/>);
 expect(html).toContain('Scheduled failures');
 expect(html).toContain('Waiting for protocol 7');
 expect(html).not.toContain('Historical reconstruction');
 expect(html).not.toContain('Historical departure');
});
