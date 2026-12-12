import {it, expect} from 'vitest';
import {filterFlights} from './LiveFlight';
it('filters live flights by callsign, address or registration',()=>{
  const flight={hex:'a111aa',registration:'N123XY',callsign:'XMC123',lat:1,lon:2,track:90,at:1,mslM:5000,speedMps:250,climbMps:0};
  for(const key of ['xmc',' A111','123xy','']) expect(filterFlights([flight],key)).toEqual([flight]);
  expect(filterFlights([flight],'B789')).toEqual([]);
});
