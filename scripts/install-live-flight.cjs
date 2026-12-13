// Same-computer Windows installation. Run with X-Plane and the server closed.
const fs = require('node:fs');
const path = require('node:path');
const {randomBytes} = require('node:crypto');
const {createInterface} = require('node:readline/promises');
const {execFileSync} = require('node:child_process');

function install(root, simulator, binary) {
  const plugins = path.join(simulator, 'Resources', 'plugins');
  if (!fs.existsSync(path.join(simulator,'X-Plane.exe')) || !fs.existsSync(plugins))
    throw new Error('Select the X-Plane 12 folder containing X-Plane.exe.');
  if (!fs.existsSync(binary)) throw new Error('Build or supply the updated win.xpl first.');
  if (process.platform === 'win32' && /X-Plane\.exe/i.test(execFileSync('tasklist.exe',
    ['/FI','IMAGENAME eq X-Plane.exe','/NH'],{encoding:'utf8'}))) throw new Error('Close X-Plane first.');
  const folder = path.join(plugins,'XPlaneMotionController');
  const plugin = path.join(folder,'64','win.xpl');
  const conf = path.join(folder,'controller.conf');
  const env = path.join(root,'.env');
  const previous = fs.existsSync(env) ? fs.readFileSync(env,'utf8') : '';
  const token = randomBytes(32).toString('hex');
  const values = { XMC_SIM_ROOT:JSON.stringify(simulator.replaceAll('\\','/')), HOST:'127.0.0.1',PORT:'3000',TLS_CERT_FILE:'',TLS_KEY_FILE:'',
    XPLANE_HOST:'127.0.0.1', XPLANE_TRANSPORT:'native',XPLANE_OUTPUT_ENABLED:'true',
    NATIVE_LISTEN_HOST:'127.0.0.1',NATIVE_LISTEN_PORT:'49052',NATIVE_PLUGIN_PORT:'49051',
    NATIVE_SHARED_TOKEN:token };
  const keep = previous.split(/\r?\n/).filter(line=>{
    const key = /^\s*(?:export\s+)?(\w+)\s*=/.exec(line)?.[1];
    return !Object.hasOwn(values,key);
  });
  const content = [...keep,...Object.entries(values).map(([key,v])=>key+'='+v),''].join('\r\n');
  const backup = path.join(root,'live-flight-backups',String(Date.now()));
  fs.mkdirSync(backup,{recursive:true});
  fs.mkdirSync(path.dirname(plugin),{recursive:true});
  const items = [plugin,conf,env].map(file=>({file,copy:path.join(backup,path.basename(file)),exists:fs.existsSync(file)}));
  for (const item of items) if (item.exists) fs.copyFileSync(item.file,item.copy,fs.constants.COPYFILE_EXCL);
  fs.writeFileSync(path.join(backup,'restore.json'),JSON.stringify(items,null,2));
  const touched = [];
  try {
    for (const [item,data] of [[items[0],fs.readFileSync(binary)],[items[1],'token='+token+'\r\nbind_address=127.0.0.1\r\npeer_address=127.0.0.1\r\nlisten_port=49051\r\ntelemetry_port=49052\r\n'],[items[2],content]]) {
      touched.push(item);
      fs.writeFileSync(item.file,data);
      if (!fs.readFileSync(item.file).equals(Buffer.from(data))) throw new Error('Write verification failed.');
    }
  } catch (error) {
    for (const item of touched.reverse()) {
      try {
        if(item.exists) fs.copyFileSync(item.copy,item.file);
        else fs.rmSync(item.file,{force:true});
      } catch { console.error('Restore manually from',backup); }
    }
    throw error;
  }
  console.log('Installed',plugin,'\nBackup and restore manifest:',backup);
  console.log('Local native output is enabled. Flight Analytics accepts X-Plane aircraft telemetry. Live and historical path control require a Laminar Research or Zibo Boeing 737-800.');
}

async function main() {
  const root=path.resolve(__dirname,'..');
  const ui=createInterface({input:process.stdin,output:process.stdout});
  try {
    console.log('Local setup enables simulator output, sets loopback HTTP port 3000 and replaces the XMC plugin and bridge settings. Existing files are backed up.');
    const simulator=(process.argv[2] || await ui.question('Path to the X-Plane 12 folder: ')).trim().replace(/^"|"$/g,'');
    if(!simulator) throw new Error('No simulator folder selected.');
    install(root,path.resolve(simulator),path.resolve(process.argv[3] || path.join(root,'plugin','64','win.xpl')));
  } finally {ui.close();}
}
if(require.main===module) main().catch(error=>{console.error(error.message);process.exitCode=1;});
module.exports={install};
