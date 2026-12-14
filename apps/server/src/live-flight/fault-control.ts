import type {AirDataState,AircraftHealth,ControlAuthority,FaultControlState} from '@xplane/shared';
const axes=['pitch','roll','yaw'] as const;
const neutral:FaultControlState={mode:'normal',reasons:[],bankScale:1,climbScale:1,pitchGain:1,rollGain:1,yawGain:1,freezeIntegrators:false,releaseAP:false,transitions:0};
const clamp=(x:number,a:number,b:number)=>Math.max(a,Math.min(b,x));
// Local experimental X-Plane reconfiguration; never assume an unmeasured
// replacement effector or claim flight capability from failure-selector state.
export class FaultController{
 latest:FaultControlState={...neutral,reasons:[]};
 readonly modeSeconds:Record<string,number>={};
 private clearSeconds=0;
 stop(reason:string){
  this.latest={...this.latest,mode:'stop-required',reasons:[reason],freezeIntegrators:true,releaseAP:true,transitions:this.latest.transitions+(this.latest.mode==='stop-required'?0:1)};
  return this.latest;
 }
 update(air:AirDataState,authority:ControlAuthority,health:AircraftHealth,dt:number,ground:boolean):FaultControlState{
  const prev=this.latest,step=Number.isFinite(dt)&&dt>0&&dt<=.2?dt:0;
  if(prev.mode==='stop-required')return prev;
  if(!ground&&(air.armed||air.instrumented)&&air.selectedKt===null)return this.stop('No independent instrument airspeed consensus');
  const reasons:string[]=[];
  const severe=axes.filter(k=>authority.axes[k].status==='lost');
  if(!ground&&severe.length)return this.stop('No observed residual '+severe.join('/')+' control authority');
  const reduced=axes.filter(k=>authority.axes[k].status==='reduced');
  const systemLimited=health.flags.some(v=>v==='Both hydraulic indications low'||v==='Low measured electrical bus');
  const sensorLimited=(air.armed||air.instrumented)&&air.state!=='consistent'||!!air.altitude?.confirmed.length||air.altitude?.state==='isolated'||air.altitude?.state==='ambiguous'||air.attitude?.state==='ambiguous';
  if(sensorLimited)reasons.push('Measured instrument disagreement or isolation');
  if(systemLimited)reasons.push('Measured system degradation');
  for(const axis of reduced)reasons.push(axis+' local authority reduced'+(authority.axes[axis].confidence==='unverified'?' (current response unverified)':''));
  const mode:FaultControlState['mode']=systemLimited||reduced.length?'limited-control':sensorLimited?'sensor-degraded':'normal';
  if(mode==='normal'&&prev.mode!=='normal'){
   const clear=air.state==='consistent'&&(!air.confirmed||!air.confirmed.length)&&health.flags.length===0&&
     axes.every(k=>authority.axes[k].status!=='lost'&&authority.axes[k].status!=='reduced')&&air.altitude?.confirmed.length!==1&&air.altitude?.confirmed.length!==2&&air.altitude?.confirmed.length!==3;
   this.clearSeconds=clear?this.clearSeconds+step:0;
   if(this.clearSeconds<5){
    this.modeSeconds[prev.mode]=(this.modeSeconds[prev.mode]??0)+step;
    return prev;
   }
  }else this.clearSeconds=0;
  const ratio=(k:typeof axes[number])=>{
   const a=authority.axes[k];
   return a.status==='reduced'&&a.confidence==='observed'&&typeof a.ratio==='number'&&Number.isFinite(a.ratio)&&a.ratio>=.15&&a.ratio<.65?a.ratio:null;
  };
  // Reconfigure measured partial response only; keep unknown axes nominal
  // and restrict the overall guidance envelope. Do not boost a lost axis.
  const gain=(k:typeof axes[number])=>{const r=ratio(k);return r===null?1:clamp(1/Math.sqrt(r),1,1.2);};
  const target=mode==='limited-control'?{bankScale:.5,climbScale:.5,pitchGain:gain('pitch'),rollGain:gain('roll'),yawGain:gain('yaw')}:
   mode==='sensor-degraded'?{bankScale:.7,climbScale:.7,pitchGain:1,rollGain:1,yawGain:1}:{bankScale:1,climbScale:1,pitchGain:1,rollGain:1,yawGain:1};
  // Envelope reductions take effect immediately. Expansion and gain changes
  // are rate bounded; downstream pilot commands retain their existing slew.
  const ramp=(old:number,next:number)=>old+clamp(next-old,-.1*step,.1*step);
  this.latest={mode,reasons,bankScale:Math.min(target.bankScale,ramp(prev.bankScale,target.bankScale)),climbScale:Math.min(target.climbScale,ramp(prev.climbScale,target.climbScale)),
   pitchGain:ramp(prev.pitchGain,target.pitchGain),rollGain:ramp(prev.rollGain,target.rollGain),yawGain:ramp(prev.yawGain,target.yawGain),freezeIntegrators:mode!=='normal',releaseAP:mode!=='normal',transitions:prev.transitions+Number(mode!==prev.mode)};
  this.modeSeconds[mode]=(this.modeSeconds[mode]??0)+step;
  return this.latest;
 }
}
