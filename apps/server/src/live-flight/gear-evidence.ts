import type { FlightTelemetry, IndexedSignal } from '@xplane/shared';
const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
export function gearObservation(t:FlightTelemetry){
 const read=(key:string)=>Array.from({length:10},(_,i)=>{const v=t[(key+i) as IndexedSignal];return finite(v)?v:null;});
 const radius=read('wheelRadius'),tireX=read('wheelX'),attachX=read('wheelAttachX'),deploy=read('wheelDeploy'),ground=read('wheelGround');
 const raw={radius,tireX,attachX,deploy,ground};
 const reject=(reason:string)=>({reason,source:null,raw,contact:null});
 if(radius.some(v=>v===null||v<0))return reject('radius-unavailable');
 const ids=radius.flatMap((v,i)=>v!==null&&v>.05?[i]:[]);
 if(ids.length!==3)return reject('unsupported-wheel-count');
 if(ids.some(i=>deploy[i]===null||deploy[i]!<.95||deploy[i]!>1.01))return reject('gear-not-fully-deployed');
 if(ids.some(i=>ground[i]!==0&&ground[i]!==1))return reject('contact-unavailable');
 const classify=(x:(number|null)[])=>{
  if(ids.some(i=>x[i]===null))return null;
  const nose=ids.filter(i=>Math.abs(x[i]!)<.3),left=ids.filter(i=>x[i]!<-1),right=ids.filter(i=>x[i]!>1);
  if(nose.length!==1||left.length!==1||right.length!==1||Math.abs(x[left[0]]!+x[right[0]]!)>.2*Math.max(Math.abs(x[left[0]]!),Math.abs(x[right[0]]!)))return null;
  return {nose:nose[0],left:left[0],right:right[0]};
 };
 const a=classify(tireX),b=classify(attachX);
 if(a&&b&&(a.nose!==b.nose||a.left!==b.left||a.right!==b.right))return reject('geometry-conflict');
 const layout=a??b;
 if(!layout)return reject('lateral-geometry-unavailable');
 return {reason:'verified',source:a?'tire':'attachment',raw,contact:{layout,nose:ground[layout.nose]===1,left:ground[layout.left]===1,right:ground[layout.right]===1}};
}
export function gearContact(t:FlightTelemetry){return gearObservation(t).contact??undefined;}


// Independent native contact evidence; never infer wheel state from altitude.
export function landingContactObservation(t:FlightTelemetry){
 const wheels=gearContact(t);
 if(!wheels||!(t.onGround===0||t.onGround===1))return {status:'unavailable' as const,wheels};
 const any=wheels.nose||wheels.left||wheels.right;
 if(any!==(t.onGround===1))return {status:'contradictory' as const,wheels};
 return {status:'verified' as const,wheels};
}
export function wheelForceObservation(t:FlightTelemetry){
 return Array.from({length:10},(_,i)=>{const v=t[('wheelForce'+i) as IndexedSignal];return finite(v)?v:null;});
}
