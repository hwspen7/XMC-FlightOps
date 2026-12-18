import {it, expect} from 'vitest';
import {filterFlights} from './LiveFlight';
it('filters live flights by callsign, address or registration',()=>{
  const flight={hex:'a111aa',registration:'N123XY',callsign:'XMC123',lat:1,lon:2,track:90,at:1,mslM:5000,speedMps:250,climbMps:0};
  for(const key of ['xmc',' A111','123xy','']) expect(filterFlights([flight],key)).toEqual([flight]);
  expect(filterFlights([flight],'B789')).toEqual([]);
});

import {withFlightReport} from '../../network/useControlSocket';
import type {ServerStatus} from '@xplane/shared';
it('retains a delivered report only for the same stopped paired flight',()=>{
 const frame=(extra:object)=>({liveFlight:{paired:true,phase:'stopped',evidenceSession:55,...extra}} as ServerStatus);
 const previous=frame({evidence:{session:55}});
 expect(withFlightReport(previous,frame({})).liveFlight?.evidence).toBe(previous.liveFlight?.evidence);
 for(const change of [{paired:false},{phase:'tracking'},{evidenceSession:56},{evidenceSession:undefined}])
  expect(withFlightReport(previous,frame(change)).liveFlight?.evidence).toBeUndefined();
 const fresh=frame({evidence:{session:55,completed:true}});
 expect(withFlightReport(previous,fresh)).toBe(fresh);
});
