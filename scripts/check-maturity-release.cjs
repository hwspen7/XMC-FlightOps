'use strict';
// Offline integrity check only. Never launches X-Plane or qualifies flight quality.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const canonical=(p,b)=>/\.(js|json|html|css|txt|md)$/.test(p)?Buffer.from(b.toString('utf8').replace(/\r\n/g,'\n')):b;
const required=['apps/server/dist/main.js','apps/web/dist/index.html','vendor/xplane-shared/dist/index.js','plugin/64/win.xpl','plugin/BUILD-REVISION.txt','plugin/FEEDBACK-PROTOCOL.txt'];
// The Windows packager hashes these two files with checkout newlines.
// Accept a uniform LF checkout only if converting line endings reproduces
// both the exact packaged byte count and SHA-256. Never rewrite local files.
function matchesPackage(p,b,e,digest){
 const matches=data=>data.length===e.bytes&&digest(data)===e.sha256;
 if(matches(b))return true;
 if(p!=='LICENSE'&&p!=='scripts/install-live-flight.cjs')return false;
 if(!Buffer.isBuffer(b)||b.includes(13)||!b.includes(10))return false;
 return matches(Buffer.from(b.toString('latin1').replace(/\n/g,'\r\n'),'latin1'));
}
function check(root,simRoot,io={read:fs.readFileSync,digest:hash,normalize:canonical}){
 const issues=[],result={status:'UNVERIFIED',issues,scope:'On-disk package and installed-file comparison; loaded plugin, CI and simulator provenance not authenticated'};
 const read=p=>io.read(path.join(root,p));
 try{
  const manifest=io.normalize('BUILD-MANIFEST.json',read('BUILD-MANIFEST.json')),m=JSON.parse(manifest.toString('utf8'));
  result.manifestSha256=io.digest(manifest);
  result.sourceCommit=m.sourceCommit;
  if(typeof m.sourceCommit!=='string'||!/^[a-f0-9]{40}$/.test(m.sourceCommit)||['serverSourceCommit','webSourceCommit','nativeSourceCommit'].some(k=>m[k]!==m.sourceCommit))issues.push('Components do not share one published source revision');
  if(m.feedbackProtocol!==7||m.requiredFeedbackProtocol!==7)issues.push('Protocol mismatch');
  if(!Array.isArray(m.files)||!m.files.length||m.files.length>2000)throw Error('Invalid manifest file list');
  const seen=new Set();let plugin;
  for(const e of m.files){
   const p=e?.path;
   if(typeof p!=='string'||!/^[A-Za-z0-9_.\/-]+$/.test(p)||p.startsWith('/')||p.split('/').some(x=>!x||x==='.'||x==='..')||seen.has(p)){issues.push('Invalid or duplicate manifest path');continue;}
   seen.add(p);
   if(typeof e.sha256!=='string'||!/^[a-f0-9]{64}$/.test(e.sha256)){issues.push('Missing SHA-256: '+p);continue;}
   try{
    const b=io.normalize(p,read(p));
    if(!matchesPackage(p,b,e,io.digest)){issues.push('Package mismatch: '+p);continue;}
    if(p==='plugin/64/win.xpl')plugin=e.sha256;
    if(p.startsWith('vendor/xplane-shared/dist/')){
     const installed=io.normalize(p,read('apps/server/node_modules/@xplane/shared/dist/'+p.slice('vendor/xplane-shared/dist/'.length)));
     if(io.digest(installed)!==e.sha256)issues.push('Installed shared package differs: '+p);
    }
   }catch{issues.push('Missing package or installed file: '+p);}
  }
  for(const p of required)if(!seen.has(p))issues.push('Missing required manifest entry: '+p);
  if(read('plugin/BUILD-REVISION.txt').toString('utf8').trim()!==m.sourceCommit)issues.push('Plugin build label differs');
  if(read('plugin/FEEDBACK-PROTOCOL.txt').toString('utf8').trim()!=='7')issues.push('Plugin protocol label differs');
  if(!simRoot||!plugin)issues.push('Installed simulator plugin identity unavailable');
  else{
   try{result.installedPluginSha256=io.digest(io.read(path.join(simRoot,'Resources/plugins/XPlaneMotionController/64/win.xpl')));if(result.installedPluginSha256!==plugin)issues.push('Installed simulator plugin differs from published package');}
   catch{issues.push('Installed simulator plugin unavailable');}
  }
  if(!issues.length)result.status='MATCHED';
 }catch(e){issues.push(e.message);}
 return result;
}
function selfTest(){
 const assert=require('node:assert/strict'),os=require('node:os'),root=fs.mkdtempSync(path.join(os.tmpdir(),'xmc-maturity-')),sim=path.join(root,'sim'),rev='a'.repeat(40);
 const put=(p,v)=>{fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,v);};
 try{
  const values=Object.fromEntries(required.map(p=>[p,p.endsWith('BUILD-REVISION.txt')?rev:p.endsWith('FEEDBACK-PROTOCOL.txt')?'7':p]));
  values.LICENSE='first\r\nsecond\r\n';
  values['scripts/install-live-flight.cjs']='const a=1;\r\nconst b=2;\r\n';
  const files=Object.entries(values).map(([p,v])=>{put(path.join(root,p),v);return {path:p,bytes:Buffer.byteLength(v),sha256:hash(v)};});
  put(path.join(root,'apps/server/node_modules/@xplane/shared/dist/index.js'),values['vendor/xplane-shared/dist/index.js']);
  const installed=path.join(sim,'Resources/plugins/XPlaneMotionController/64/win.xpl');put(installed,values['plugin/64/win.xpl']);
  const m={sourceCommit:rev,serverSourceCommit:rev,webSourceCommit:rev,nativeSourceCommit:rev,feedbackProtocol:7,requiredFeedbackProtocol:7,files};
  put(path.join(root,'BUILD-MANIFEST.json'),JSON.stringify(m));
  assert.equal(check(root,sim).status,'MATCHED');
  for(const p of ['LICENSE','scripts/install-live-flight.cjs']){
   const file=path.join(root,p),lf=values[p].replace(/\r\n/g,'\n');
   put(file,lf);
   assert.equal(check(root,sim).status,'MATCHED');
   assert.equal(fs.readFileSync(file,'utf8'),lf);
   for(const bad of ['!'+lf.slice(1),lf.replace('\n','\r\n'),lf.slice(0,-1)]){
    put(file,bad);assert.equal(check(root,sim).status,'UNVERIFIED');
   }
   put(file,lf);
  }
  assert.equal(matchesPackage('plugin/64/win.xpl',Buffer.from('x\n'),{bytes:3,sha256:hash('x\r\n')},hash),false);
  put(installed,'different');assert.equal(check(root,sim).status,'UNVERIFIED');
  put(installed,values['plugin/64/win.xpl']);put(path.join(root,'apps/web/dist/index.html'),'changed');assert.equal(check(root,sim).status,'UNVERIFIED');
  put(path.join(root,'apps/web/dist/index.html'),values['apps/web/dist/index.html']);assert.equal(check(root).status,'UNVERIFIED');
  put(path.join(root,'BUILD-MANIFEST.json'),JSON.stringify({...m,webSourceCommit:'b'.repeat(40)}));assert.equal(check(root,sim).status,'UNVERIFIED');
  console.log('Release identity self-test: PASS');
 }finally{fs.rmSync(root,{recursive:true,force:true});}
}
module.exports={check,selfTest};
if(require.main===module){
 if(process.argv[2]==='--self-test')selfTest();
 else{
  const sim=process.argv[2]||process.env.XMC_SIM_ROOT,root=path.resolve(__dirname,'../runtime');
  const result=check(root,sim);console.log(JSON.stringify(result,null,2));
  process.exitCode=result.status==='MATCHED'?0:2;
 }
}
