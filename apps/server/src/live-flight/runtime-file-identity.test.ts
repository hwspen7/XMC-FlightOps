import {it,expect} from 'vitest';
import {runtimeFileIdentity} from './runtime-file-identity';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
it('binds the manifest and installed plugin bytes, and rejects mismatches',()=>{
 const root=mkdtempSync(join(tmpdir(),'xmc-id-')),sim=join(root,'sim'),rev='a'.repeat(40),plugin=join(sim,'Resources/plugins/XPlaneMotionController/64/win.xpl');
 try{mkdirSync(dirname(plugin),{recursive:true});writeFileSync(plugin,'plugin');
 const hash=createHash('sha256').update('plugin').digest('hex');
 const m={sourceCommit:rev,serverSourceCommit:rev,webSourceCommit:rev,nativeSourceCommit:rev,feedbackProtocol:7,requiredFeedbackProtocol:7,files:[{path:'plugin/64/win.xpl',sha256:hash}]};
 writeFileSync(join(root,'BUILD-MANIFEST.json'),JSON.stringify(m));
 expect(runtimeFileIdentity(root,sim)).toMatchObject({sourceCommit:rev,installedPluginSha256:hash,protocol:7});
 writeFileSync(plugin,'changed');expect(runtimeFileIdentity(root,sim)).toBeNull();expect(runtimeFileIdentity(root,undefined)).toBeNull();
 }finally{rmSync(root,{recursive:true,force:true});}
});
