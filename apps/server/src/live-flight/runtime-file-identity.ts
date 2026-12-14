import {readFileSync,statSync} from 'node:fs';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import type {RuntimeFileIdentity} from '@xplane/shared';
const sha=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
const read=(p:string,max:number)=>{const s=statSync(p);if(!s.isFile()||s.size>max)throw Error('Invalid runtime file');return readFileSync(p);};
// A disk observation at mission start/stop, not loaded-binary attestation.
export function runtimeFileIdentity(root:string,simRoot:string|undefined):RuntimeFileIdentity|null{
 try{
  if(!simRoot)return null;
  const b=Buffer.from(read(resolve(root,'BUILD-MANIFEST.json'),4*1024*1024).toString('utf8').replace(/\r\n/g,'\n'));
  const m=JSON.parse(b.toString('utf8')),r=m.sourceCommit;
  if(typeof r!=='string'||!/^[a-f0-9]{40}$/.test(r)||['serverSourceCommit','webSourceCommit','nativeSourceCommit'].some(k=>m[k]!==r)||m.feedbackProtocol!==7||m.requiredFeedbackProtocol!==7)return null;
  const entries=m.files?.filter((e:{path:string})=>e.path==='plugin/64/win.xpl');if(entries?.length!==1)return null;
  const hash=sha(read(resolve(simRoot,'Resources/plugins/XPlaneMotionController/64/win.xpl'),64*1024*1024));
  if(hash!==entries[0].sha256)return null;
  return {sourceCommit:r,manifestSha256:sha(b),installedPluginSha256:hash,protocol:7};
 }catch{return null;}
}
