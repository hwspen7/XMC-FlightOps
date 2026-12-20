import {climbLimit} from './climb-profile';
import {readFile,stat} from 'node:fs/promises';
import {join} from 'node:path';
import type {RouteRunway,MissionNavigation} from '@xplane/shared';
import {delta,offset,station} from './route';
import {routeSceneryTiles} from './surface';
import {shortest} from './trajectory';
type Pos={lat:number;lon:number};
export type NavNode=Pos&{id:string;key:string};
type Node=NavNode;
type Edge={to:string;name:string;min:number;max:number};
export interface NavData{cycle:string;source:'default'|'custom';nodes:Map<string,Node>;edges:Map<string,Edge[]>;mora:Map<string,number>;unresolved:number;diagnostics?:NavDiagnostics;terminalNodes?:Map<string,NavNode>;procedures?:Map<string,string>;}
const key=(id:string,region:string,type:string)=>type+':'+region+':'+id;
const valid=(x:number,a:number,b:number)=>Number.isFinite(x)&&x>=a&&x<=b;
type NavDiagnostics={rejected:number;examples:string[]};
function rows(s:string,versions:number[],file:string){
 const lines=s.replace(/^\uFEFF/,'').split(/\r\n?|\n/);
 let last=lines.length-1;
 while(last>=0&&!lines[last].trim())last--;
 const h=lines.findIndex(l=>!!l.trim()),version=lines.findIndex((l,i)=>i>h&&!!l.trim());
 const m=/^(\d+) Version\s*-\s*data cycle (\d{4})\b/i.exec(lines[version]?.trim()??'');
 if(!['I','A'].includes(lines[h]?.trim())||!m||!versions.includes(Number(m[1]))||lines[last]?.trim()!=='99')
   throw Error(file+': invalid or unsupported X-Plane navdata header or terminator');
 // Keep actual line numbers and avoid tokenizing all four world files at once.
 function* records(){
  for(let i=version+1;i<last;i++){
   const row=lines[i].trim();
   if(row)yield {x:row.split(/\s+/),at:file+':'+(i+1)};
  }
 }
 return {cycle:m[2],records};
}
const coordinate=(v:string)=>/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(v)?Number(v):NaN;
const nodeId=(v:string)=>/^[A-Z0-9]{1,5}$/.test(v);
const regionCode=(v:string)=>/^[A-Z0-9]{2}$/.test(v)&&v!=='ZZ';
// Parse enroute nodes and directed airway edges without modifying simulator data.
export function parseNavData(fix:string,nav:string,awy:string,mora:string,source:NavData['source']='default',terminalAirports?:ReadonlySet<string>):NavData{
 const f=rows(fix,[1101,1200],'earth_fix.dat'),n=rows(nav,[1150,1200],'earth_nav.dat');
 const a=rows(awy,[1100,1101],'earth_awy.dat'),m=rows(mora,[1150],'earth_mora.dat');
 if(new Set([f.cycle,n.cycle,a.cycle,m.cycle]).size!==1)throw Error('Mixed AIRAC cycles are not supported');
 const nodes=new Map<string,Node>(),edges=new Map<string,Edge[]>(),grid=new Map<string,number>(),terminalNodes=new Map<string,NavNode>();let unresolved=0;
 const diagnostics:NavDiagnostics={rejected:0,examples:[]};
 const blocked=new Set<string>(),ambiguousCells=new Set<string>();
 const examples=new Map<string,{index:number;count:number;sample:string}>();
 const reject=(at:string,reason:string,value='')=>{
  diagnostics.rejected++;
  const category=at.split(':')[0]+reason;
  let example=examples.get(category);
  if(!example){
   if(examples.size>=10)return;
   const suffix=value?' ['+value.replace(/[^A-Za-z0-9.+/-]/g,'?').slice(0,20)+']':'';
   example={index:examples.size,count:0,sample:at+' '+reason+suffix};
   examples.set(category,example);
  }
  diagnostics.examples[example.index]=example.sample+' ×'+(++example.count);
 };
 const wanted=(area:string)=>area==='ENRT'||/^[A-Z0-9]{4}$/.test(area)&&(!terminalAirports||terminalAirports.has(area));
 const add=(at:string,id:string,region:string,type:string,lat:number,lon:number,area:string)=>{
  if(!nodeId(id))return reject(at,'unsupported identifier');
  if(!regionCode(region))return reject(at,'invalid region',region);
  const k=area==='ENRT'?key(id,region,type):area+':'+key(id,region,type),map=area==='ENRT'?nodes:terminalNodes;
  if(blocked.has(k))return;
  const old=map.get(k);
  if(!valid(lat,-90,90)||!valid(lon,-180,180)||old&&delta(old,{lat,lon}).distance>20){
   // Never choose between competing coordinates or revive a bad key later.
   map.delete(k);blocked.add(k);
   return reject(at,valid(lat,-90,90)&&valid(lon,-180,180)?'conflicting coordinates':'invalid coordinates');
  }
  if(!old)map.set(k,{id:id+' '+region,key:k,lat,lon});
 };
 for(const {x,at} of f.records()){
  if(x.length<5){reject(at,'incomplete fix');continue;}
  if(wanted(x[3]))add(at,x[2],x[4],'11',coordinate(x[0]),coordinate(x[1]),x[3]);
 }
 const dmes:{at:string;x:string[]}[]=[];
 for(const {x,at} of n.records()){
  if(!['2','3','13'].includes(x[0]))continue;
  if(x.length<10){reject(at,'incomplete navaid');continue;}
  if(x[0]==='13'){if(x[8]==='ENRT')dmes.push({at,x});continue;}
  if(wanted(x[8]))add(at,x[7],x[9],x[0],coordinate(x[1]),coordinate(x[2]),x[8]);
 }
 const vorKeys=new Set([...nodes.keys()].filter(k=>k.startsWith('3:')));
 for(const {x,at} of dmes)if(!vorKeys.has(key(x[7],x[9],'3')))add(at,x[7],x[9],'3',coordinate(x[1]),coordinate(x[2]),x[8]);
 for(const {x,at} of a.records()){
  if(x.length!==11||!['N','F','B'].includes(x[6])||!['1','2'].includes(x[7])||!/^([A-Z0-9]{1,5})(-[A-Z0-9]{1,5})*$/.test(x[10])){
   reject(at,'invalid airway segment');continue;
  }
  const min=Number(x[8])*100,max=Number(x[9])*100;
  if(!/^\d+$/.test(x[8])||!/^\d+$/.test(x[9])||!valid(min,0,60000)||!valid(max,min,60000)){
   reject(at,'invalid airway altitude',x[8]+'/'+x[9]);continue;
  }
  const one=key(x[0],x[1],x[2]),two=key(x[3],x[4],x[5]);if(!nodes.has(one)||!nodes.has(two)){unresolved++;continue;}
  const addEdge=(from:string,to:string)=>{const list=edges.get(from)??[];list.push({to,name:x[10],min,max});edges.set(from,list);};
  if(x[6]!=='B')addEdge(one,two);if(x[6]!=='F')addEdge(two,one);
 }
 for(const {x,at} of m.records()){
  const lat=coordinate(x[0]),lon=coordinate(x[1]);
  if(x.length!==32||!Number.isInteger(lat)||!Number.isInteger(lon)||!valid(lat,-90,89)||!valid(lon,-180,150)){
   reject(at,'invalid MORA grid row');continue;
  }
  for(let i=0;i<30;i++){
   const raw=x[i+2];if(!/^\d{3}$/.test(raw)||Number(raw)>600||raw==='000')continue;
   const k=lat+','+(lon+i),v=Number(raw)*100;
   if(ambiguousCells.has(k))continue;
   if(grid.has(k)&&grid.get(k)!==v){
    grid.delete(k);ambiguousCells.add(k);reject(at,'conflicting MORA cell');continue;
   }
   grid.set(k,v);
  }
 }
 if(!nodes.size||!edges.size||!grid.size)throw Error('Incomplete enroute navigation data. '+nodes.size+' nodes, '+edges.size+' airway origins, '+grid.size+' MORA cells, '+unresolved+' unresolved segments. '+diagnostics.examples.join(' · '));
 return {cycle:f.cycle,source,nodes,edges,mora:grid,unresolved,terminalNodes,diagnostics};
}
export async function loadNavData(root:string|undefined,airports:string[]=[]):Promise<NavData>{
 if(!root)throw Error('Configure the X-Plane installation folder before requesting local airway routing');
 const names=['earth_fix.dat','earth_nav.dat','earth_awy.dat','earth_mora.dat'];
 const custom=join(root,'Custom Data'),base=join(root,'Resources','default data');
 const present=async(p:string)=>!!(await stat(p).catch(()=>null))?.isFile();
 if(await present(join(custom,'earth_424.dat')))throw Error('Global ARINC 424 override is not supported by this text navdata reader');
 const files=await Promise.all(names.map(n=>present(join(custom,n))));
 if(files.some(Boolean)&&!files.every(Boolean))throw Error('Custom enroute navigation files must be a complete same-cycle set');
 const source=files.every(Boolean)?'custom':'default',dir=source==='custom'?custom:base;
 const data=await Promise.all(names.map(async n=>{const p=join(dir,n),s=await stat(p);if(!s.isFile()||s.size>64*1024*1024)throw Error('Invalid navdata file: '+n);return readFile(p,'utf8');}));
 const result=parseNavData(data[0],data[1],data[2],data[3],source,new Set(airports));
 if(airports.length){
  // Do not mix the FAA per-airport override with the global CIFP layer.
  if(await present(join(custom,'FAACIFP18')))throw Error('FAA CIFP override is not supported by the local procedure reader');
  result.procedures=new Map();
  for(const airport of new Set(airports)){
   if(!/^[A-Z0-9]{4}$/.test(airport))throw Error('Invalid procedure airport');
   const path=join(dir,'CIFP',airport+'.dat'),info=await stat(path).catch(()=>null);
   if(!info?.isFile()||info.size>8*1024*1024)throw Error('Local same-layer procedures unavailable: '+airport);
   result.procedures.set(airport,await readFile(path,'utf8'));
  }
 }
 return result;
}
export function moraFor(d:NavData,a:Pos,b:Pos):number|null{
 const t=routeSceneryTiles([a,b]);if(t.invalidPoints||!t.tiles.length)return null;
 let result=0;for(const v of t.tiles){const m=d.mora.get(v.lat+','+v.lon);if(m===undefined)return null;result=Math.max(result,m);}return result;
}
export function planAirway(d:NavData,departure:RouteRunway,arrival:RouteRunway,alt:number,exact?:{start:NavNode;end:NavNode}):MissionNavigation{
 if(!Number.isInteger(alt)||!valid(alt,8000,34000))throw Error('Invalid enroute cruise altitude');
 const direct=delta(departure,arrival).distance,start=station(departure,10000),end=station(arrival,-22000),height=alt*.3048;
 const connected=new Set(exact?[]:[...d.edges.keys(),...[...d.edges.values()].flatMap(es=>es.map(e=>e.to))]);
 const candidates=exact?[]:[...d.nodes.values()].filter(n=>connected.has(n.key)&&delta(departure,n).distance+delta(n,arrival).distance<=direct*2.4);
 // Do not bypass missing grid cells by choosing a farther synthetic
 // entry. This is a coverage check, not terminal terrain clearance.
 const covered=(a:Pos,b:Pos)=>(moraFor(d,a,b)??Infinity)<=alt;
 const starts=exact?[exact.start]:candidates.filter(n=>{const a=offset(departure,n,departure.course);return a.along>10000&&Math.abs(shortest(delta(start,n).course-departure.course))<=75&&climbLimit(departure.elevation,10000+delta(start,n).distance-1500)>=height&&covered(departure,n);});
 const ends=exact?new Map([[exact.end.key,0]]):new Map(candidates.filter(n=>delta(n,end).distance<=180000&&delta(n,arrival).distance>=(height-arrival.elevation)/.0524+350&&covered(n,arrival)).map(n=>[n.key,delta(n,end).distance+22000]));
 if(!starts.length||!ends.size)throw Error('No reachable enroute entry or exit at the selected altitude');
 const dist=new Map<string,number>(),prev=new Map<string,{from:string;edge:Edge;mora:number}>(),queue=new Map<string,number>();
 // A fix can be both a synthetic entry and the end of a directed edge.
 // Keep entry costs separate until at least one real edge has been flown.
 const entryKey=(key:string)=>'@'+key;
 const nodeKey=(key:string)=>key.startsWith('@')?key.slice(1):key;
 for(const n of starts){
  const v=exact?0:delta(start,n).distance+10000,k=entryKey(n.key);
  dist.set(k,v);queue.set(k,v);
 }
 let best:string|undefined,cost=Infinity,visited=0;
 while(queue.size){
  let id='',v=Infinity;for(const [k,n] of queue)if(n<v){id=k;v=n;}queue.delete(id);
  if(v>=cost||v>direct*2.5)break;
  if(++visited>12000)throw Error('Enroute search budget exhausted');
  const finish=ends.get(id);if(finish!==undefined&&prev.has(id)&&v+finish<cost){best=id;cost=v+finish;}
  for(const e of d.edges.get(nodeKey(id))??[]){
   if(alt<e.min||alt>e.max||e.to===nodeKey(id))continue;
   const a=d.nodes.get(nodeKey(id))!,b=d.nodes.get(e.to)!;
   if(delta(departure,b).distance+delta(b,arrival).distance>direct*2.4)continue;
   const m=moraFor(d,a,b);if(m===null||alt<m)continue;
   const next=v+delta(a,b).distance;if(next>=(dist.get(e.to)??Infinity))continue;
   dist.set(e.to,next);queue.set(e.to,next);prev.set(e.to,{from:id,edge:e,mora:m});
  }
 }
 if(!best)throw Error('No directed airway route with complete MORA and altitude coverage');
 const fixes:MissionNavigation['fixes']=[],airways:string[]=[];let min=0,max=60000,moraMax=0,k=best;
 while(true){const n=d.nodes.get(nodeKey(k))!;fixes.unshift({id:n.id,...(exact?{key:n.key}:{}),lat:n.lat,lon:n.lon});const p=prev.get(k);if(!p)break;airways.unshift(p.edge.name);min=Math.max(min,p.edge.min);max=Math.min(max,p.edge.max);moraMax=Math.max(moraMax,p.mora);k=p.from;if(fixes.length>60)throw Error('Enroute waypoint limit exceeded');}
 return {cycle:d.cycle,source:d.source,cruiseAltitudeFt:alt,fixes,airways,minAltitudeFt:min,maxAltitudeFt:max,moraMaxFt:moraMax,terminalClearance:'unverified'};
}
