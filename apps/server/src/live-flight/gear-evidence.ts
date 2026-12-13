import type { FlightTelemetry, IndexedSignal } from '@xplane/shared';
// Identify only an unambiguous tricycle layout. Never assume array slot 0 is the nose.
export function gearContact(t:FlightTelemetry){
  const wheels=[];
  for(let i=0;i<10;i++){
    const radius=t[("wheelRadius"+i) as IndexedSignal];
    if(radius==null||!Number.isFinite(radius))return;
    if(radius<=.05)continue;
    const deploy=t[("wheelDeploy"+i) as IndexedSignal],x=t[("wheelX"+i) as IndexedSignal],ground=t[("wheelGround"+i) as IndexedSignal];
    if(deploy==null||x==null||!Number.isFinite(deploy)||!Number.isFinite(x)||!(ground===0||ground===1))return;
    if(deploy>=.95)wheels.push({i,x,ground:ground===1});
  }
  if(wheels.length!==3)return;
  const nose=wheels.find(w=>Math.abs(w.x)<.3),left=wheels.find(w=>w.x<-1),right=wheels.find(w=>w.x>1);
  if(!nose||!left||!right||Math.abs(left.x+right.x)>.2*Math.max(Math.abs(left.x),Math.abs(right.x)))return;
  return {layout:{nose:nose.i,left:left.i,right:right.i},nose:nose.ground,left:left.ground,right:right.ground};
}
