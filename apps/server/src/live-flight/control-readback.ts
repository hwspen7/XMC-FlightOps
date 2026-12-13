import type {ControlReadbackEvidence,FlightTelemetry} from '@xplane/shared';

// Bit order is the native RouteControls request-register layout.
// AP-owned requests are not counted; missing or invalid data is never a match.
export const requestNames=['roll','pitch','yaw','throttle','leftBrake','rightBrake','parkingBrake','flapHandle','speedbrake','gearHandle','navigationLight','beaconLight','strobeLight','landingLight','taxiLight'] as const;
const mask=(v:unknown):v is number=>typeof v==='number'&&Number.isInteger(v)&&v>=0&&v<=32767;
export class ControlReadbackAudit {
  readonly report:ControlReadbackEvidence={
    samples:0,missingSamples:0,invalidSamples:0,firstClock:null,lastClock:null,
    channels:Object.fromEntries(requestNames.map(name=>[name,{requested:0,matched:0,mismatched:0,unavailable:0}]))
  };
  private clock?:number;
  observe(t:FlightTelemetry){
    const r=this.report,c=t.routeSimTimeSec,e=t.routeControlExpected,m=t.routeControlMatched,f=t.routeControlMismatch;
    if(t.routeActive!==1||t.routeHold===1||typeof c!=='number'||!Number.isFinite(c)||c<0){r.missingSamples++;return;}
    if(this.clock!==undefined&&c<=this.clock){
      if(c<this.clock)r.invalidSamples++;
      return;
    }
    this.clock=c;
    if(e==null||m==null||f==null){r.missingSamples++;return;}
    if(!mask(e)||!mask(m)||!mask(f)||(m&f)!==0||((m|f)&~e)!==0){r.invalidSamples++;return;}
    // Zero masks are not evidence of a successful control write.
    if(!e){r.missingSamples++;return;}
    r.samples++;r.firstClock??=c;r.lastClock=c;
    requestNames.forEach((name,i)=>{
      const bit=1<<i;if(!(e&bit))return;
      const ch=r.channels[name];ch.requested++;
      if(m&bit)ch.matched++;else if(f&bit)ch.mismatched++;else ch.unavailable++;
    });
  }
}
