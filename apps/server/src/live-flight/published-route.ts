import {createHash} from 'node:crypto';
import type {MissionNavigation,ProcedureFix,PublishedProcedures,RouteRunway} from '@xplane/shared';
import {delta,offset,station} from './route';
import {shortest} from './trajectory';
import {planAirway,moraFor,type NavData,type NavNode} from './nav-data';

type Kind='SID'|'STAR'|'APPCH';
type Branch={kind:Kind;name:string;type:string;transition:string;rows:string[][]};
type Path={finalCaptureM?:number;name:string;transition:string;fixes:ProcedureFix[]};
const runwayCode=(r:RouteRunway)=>'RW'+r.name.split(' ')[1];
const ident=(s:string)=>/^[A-Z0-9][A-Z0-9-]{0,7}$/.test(s);
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');

function branches(text:string):Branch[]{
 const groups=new Map<string,Branch>();
 for(const raw of text.split(/\r?\n/)){
  const line=raw.trim();
  if(!/^(SID|STAR|APPCH):/.test(line))continue;
  const kind=line.slice(0,line.indexOf(':')) as Kind;
  if(!line.endsWith(';'))throw Error('Truncated CIFP procedure');
  const row=line.slice(line.indexOf(':')+1).split(';')[0].split(',');
  const [,type,name,transition]=row.map(v=>v.trim());
  if(row.length<29||!/^\d{3}$/.test(row[0].trim())||!ident(name)||!/^[A-Z0-9]$/.test(type))throw Error('Invalid CIFP procedure record');
  const k=[kind,name,type,transition].join('|');
  const b=groups.get(k)??{kind,name,type,transition,rows:[]};
  b.rows.push(row);groups.set(k,b);
 }
 return [...groups.values()];
}
function altitude(s:string):number|undefined{
 s=s.trim();if(!s)return undefined;
 if(!/^(FL\d{3}|-?\d{1,5})$/.test(s))throw Error('Unsupported altitude coding');
 const n=s.startsWith('FL')?Number(s.slice(2))*100:Number(s);
 if(n< -2000||n>51000)throw Error('Invalid procedure altitude');
 return n;
}
function merge(a:ProcedureFix,b:ProcedureFix):ProcedureFix{
 const minFt=Math.max(a.minFt??-2000,b.minFt??-2000),maxFt=Math.min(a.maxFt??51000,b.maxFt??51000);
 if(minFt>maxFt)throw Error('Conflicting procedure altitude restrictions');
 if(a.interceptFt!==undefined&&b.interceptFt!==undefined&&a.interceptFt!==b.interceptFt)throw Error('Conflicting glideslope intercepts');
 return {...a,interceptFt:a.interceptFt??b.interceptFt,minFt,maxFt,maxKt:Math.min(a.maxKt??340,b.maxKt??340)};
}
function resolve(d:NavData,airport:string,row:string[],r:RouteRunway):ProcedureFix{
 const [, , , ,id,region,section,subsection]=row.map(x=>x.trim());
 if(id===runwayCode(r)&&section==='P'&&subsection==='G')return {id,key:airport+':'+id,lat:r.lat,lon:r.lon};
 const type=section==='E'&&subsection==='A'||section==='P'&&subsection==='C'?'11':section==='D'&&subsection===''?'3':section==='D'&&subsection==='B'||section==='P'&&subsection==='N'?'2':null;
 if(!type)throw Error('Unsupported procedure fix reference');
 const global=type+':'+region+':'+id,local=airport+':'+global;
 const node=section==='P'?d.terminalNodes?.get(local):d.nodes.get(global);
 if(!node)throw Error('Unresolved procedure fix '+id+' '+region);
 return {...node};
}
function decode(d:NavData,airport:string,b:Branch,r:RouteRunway,prior:ProcedureFix[]):ProcedureFix[]{
 const result:ProcedureFix[]=[];let last=-1;
 for(const row of b.rows){
  const seq=Number(row[0]),leg=row[11].trim(),desc=row[8]??'';
  if(seq<=last)throw Error('Unordered CIFP legs');last=seq;
  if(b.kind==='APPCH'&&desc[2]==='M')break;
  const previous=result.at(-1)??prior.at(-1);
  if(leg==='CA'||leg==='VA'){
   const coded=row[20].trim(),target=altitude(row[23]);
   if(b.kind!=='SID'||[...prior,...result].some(f=>f.id!==runwayCode(r))||
      row[4].trim()||row[9].trim()||row[21].trim()||row[24].trim()||row[26].trim()||row[27].trim()||
      !['','@','+'].includes(row[22].trim())||target===undefined||
      !/^\d{4}$/.test(coded)||Number(coded)>3600||
      Math.abs(shortest(Number(coded)/10-Number(runwayCode(r).slice(2,4))*10))>6)
    throw Error('Unsupported initial '+leg+' at '+seq);
   const rise=target*.3048-r.elevation;
   if(rise<90||rise>450)throw Error('Initial '+leg+' outside climb envelope');
   // Position for profile/terrain preview only. The guidance gate uses
   // measured altitude and magnetic heading, never this nominal station.
   const nominalDistanceM=1400+rise/.08;
   result.push({...station(r,nominalDistanceM),id:leg+target,key:airport+':gate:'+seq,
    climbGate:{kind:leg,magneticDeg:Number(coded)/10,altitudeFt:target,nominalDistanceM}});
   continue;
  }
  if(previous?.climbGate&&leg!=='DF')throw Error('Initial climb requires direct-to-fix termination');
  if(!['IF','TF','DF'].includes(leg)&&!(leg==='CF'&&b.kind==='APPCH'&&b.type!=='A'&&previous)||
     leg==='IF'&&result.length||leg==='DF'&&!previous&&b.kind!=='SID')throw Error('Unsupported procedure leg '+leg+' at '+seq);
  const f=resolve(d,airport,row,r);
  if(leg==='DF'){
   const from=previous??r,turn=row[9].trim(),inbound=result.at(-2)??prior.at(result.length?-1:-2);
   const incoming=previous?.climbGate||!inbound?r.course:delta(inbound,from).course;
   const change=shortest(delta(from,f).course-incoming);
   if(turn&&!['L','R'].includes(turn)||turn==='L'&&change>0||turn==='R'&&change<0||Math.abs(change)>95)
    throw Error('Unsupported DF turn at '+seq);
  }
  if(leg==='CF'){
   const from=previous!,a=offset(r,from,r.course),z=offset(r,f,r.course);
   // Published magnetic final course must agree with the runway designator
   // and the independently resolved true-centerline segment.
   const coded=row[20].trim(),mag=Number(runwayCode(r).slice(2,4))*10;
   if(!/^\d{4}$/.test(coded)||Number(coded)>3600||Math.abs(shortest(Number(coded)/10-mag))>6||
      a.along>=z.along||Math.abs(a.lateral)>Math.max(25,-a.along*.01)||Math.abs(z.lateral)>Math.max(25,-z.along*.01))
     throw Error('Unsupported course-to-fix geometry');
  }
  if((desc[1]==='Y'||desc[2]==='Y')&&f.id!==runwayCode(r))throw Error('Unsupported fly-over restriction');
  const code=row[22].trim(),a=altitude(row[23]),z=altitude(row[24]);
  const angle=row[28].trim();
  if(b.kind==='APPCH'&&angle&&angle!=='-300'&&angle!=='0000')throw Error('Unsupported approach vertical angle');
  if(code==='C'&&z!==undefined){
   f.minFt=z;
  }else if(code==='I'||code==='J'){
   // Altitude 2 is the intercept, not an additional crossing altitude.
   if(b.kind!=='APPCH'||b.type==='A'||a===undefined||z===undefined||z<a)
    throw Error('Invalid glideslope intercept restriction');
   f.minFt=a;if(code==='I')f.maxFt=a;
   f.interceptFt=z;
  }else if(['G','H','V','X','Y'].includes(code)){
   // ARINC 424 section 5.29, dual-altitude final records. Intercept
   // records I/J are distinct and cannot be substituted for a fix.
   if(b.kind!=='APPCH'||b.type==='A'||a===undefined||z===undefined)throw Error('Incomplete vertical path restriction');
   const pos=offset(r,f,r.course),pathFt=(r.elevation+15.24-Math.min(0,pos.along)*Math.tan(Math.PI/60))/.3048;
   if(pos.along>1||pos.along< -17000||Math.abs(pos.lateral)>Math.max(25,-pos.along*.01)||
      Math.abs(pathFt-z)>100||((code==='G'||code==='X')&&a!==z)||
      (code==='Y'?z>a:z<a))throw Error('Conflicting approach path altitude');
   f.minFt=Math.max(z-100,code==='Y'?-2000:a);
   f.maxFt=Math.min(z+100,code==='H'||code==='V'?51000:a);
  }else if(a!==undefined){
   if(code==='+'||code==='B')f.minFt=code==='B'?z:a;
   if(code==='-'||code==='B')f.maxFt=a;
   if(code===''||code==='@'){f.minFt=a;f.maxFt=a;}
   if(!['','@','+','-','B'].includes(code)||code==='B'&&(z===undefined||z>a)||code!=='B'&&z!==undefined)throw Error('Unsupported procedure altitude restriction');
  }else if(code||z!==undefined)throw Error('Incomplete altitude restriction');
  const speed=row[27].trim(),speedCode=row[26].trim();
  if(speed){const n=Number(speed);if(!/^\d{3}$/.test(speed)||n<140||n>340||!['','-'].includes(speedCode))throw Error('Unsupported speed restriction');f.maxKt=n;}
  else if(speedCode)throw Error('Incomplete speed restriction');
  // Runway point is the terminus. Subsequent missed legs remain outside
  // this planner and the independent fail-safe recovery has its own scope.
  result.push(f);
  if(b.kind==='APPCH'&&f.id===runwayCode(r))break;
 }
 if(!result.length)throw Error('Empty procedure branch');
 return result;
}
function join(paths:ProcedureFix[][]){
 const out:ProcedureFix[]=[];
 for(const p of paths){
  if(!p.length)continue;
  if(out.length){
   const left=out[out.length-1],right=p[0];
   if(left.key!==right.key||delta(left,right).distance>20)throw Error('Disconnected procedure transition');
   out[out.length-1]=merge(left,right);out.push(...p.slice(1));
  }else out.push(...p);
 }
 return out;
}
class Rejections {
 private examples=new Map<string,{name:string;count:number}>();
 record(name:string,reason:string){
  const item=this.examples.get(reason)??{name,count:0};
  item.count++;this.examples.set(reason,item);
 }
 describe(){
  return [...this.examples].sort((a,b)=>b[1].count-a[1].count).slice(0,3)
   .map(([reason,x])=>x.name+' '+reason+' ×'+x.count).join(', ')||'no matching runway branch or selection';
 }
}
function tryPath(d:NavData,airport:string,bs:Branch[],r:RouteRunway,errors:Rejections){
 let out:ProcedureFix[]=[];
 for(const b of bs){
  try{
   const part=decode(d,airport,b,r,out);
   // Only a coded continuation within one named procedure can start
   // with a new fix. A new IF always requires the same typed identity.
   const leg=b.rows[0][11].trim();
   if(out.length&&out.at(-1)!.key!==part[0].key&&['TF','DF','CF'].includes(leg))out.push(...part);
   else out=join([out,part]);
  }catch(e){errors.record(b.name+(b.transition?'/'+b.transition:''),(e as Error).message);return null;}
 }
 return out;
}
function terminal(d:NavData,airport:string,b:Branch[],r:RouteRunway,kind:'SID'|'STAR',errors:Rejections):Path[]{
 const out:Path[]=[];
 const types=kind==='SID'?['14F','25M','36S']:['36S','25M','14F'];
 const groups=b.filter(x=>x.kind===kind);
 for(const name of new Set(groups.map(x=>x.name))){
  const rows=groups.filter(x=>x.name===name);
  const run=rows.filter(x=>types[0].includes(x.type)),common=rows.filter(x=>types[1].includes(x.type));
  const trans=rows.filter(x=>types[2].includes(x.type));
  // A common-only route may apply to all runways; a published runway
  // transition takes precedence and must explicitly match this runway.
  const rw=runwayCode(r);
  const applies=(t:string)=>t===rw||t==='ALL'||(/^RW[0-9]{2}[LR]$/.test(rw)&&t===rw.slice(0,4)+'B');
  const rs=run.length?run.filter(x=>applies(x.transition)):[undefined];
  const cs=common.length?common.filter(x=>!x.transition||applies(x.transition)):[undefined];
  for(const rw of rs)for(const c of cs)for(const en of trans.length?trans:[undefined]){
   const list=(kind==='SID'?[rw,c,en]:[en,c,rw]).filter((x):x is Branch=>!!x);
   if(!list.length)continue;
   const fixes=tryPath(d,airport,list,r,errors);
   if(fixes&&(fixes.length<2||fixes.at(-1)?.climbGate)){errors.record(name,'incomplete procedure');continue;}
   if(fixes)out.push({name,transition:en?.transition??'',fixes});
  }
 }
 return out;
}
function finalCapture(fixes:ProcedureFix[],r:RouteRunway){
 if(fixes.length<2||fixes.at(-1)?.id!==runwayCode(r))throw Error('missing runway terminus');
 // Walk backwards from the threshold. A base leg inside the 17 km
 // capture radius is not itself part of the straight final.
 let straight=0,intercept:number|undefined;
 for(let i=fixes.length-2;i>=0;i--){
  const f=fixes[i],a=offset(r,f,r.course),distance=-a.along;
  if(distance<=straight||Math.abs(a.lateral)>Math.max(25,distance*.01)){
   if(fixes.slice(0,i+1).some(x=>x.interceptFt!==undefined))throw Error('off-axis intercept');
   break;
  }
  if(f.interceptFt!==undefined){
   if(intercept!==undefined)throw Error('multiple glideslope intercepts');
   intercept=(f.interceptFt*.3048-r.elevation-15.24)/Math.tan(Math.PI/60);
   if(intercept<distance-1||intercept>17000)throw Error('intercept outside supported final');
  }
  const h=(r.elevation+15.24+distance*Math.tan(Math.PI/60))/.3048;
  if(distance<=17000&&distance<=(intercept??17000)&&(h<(f.minFt??-2000)-100||h>(f.maxFt??51000)+100))
   throw Error('3 degree path conflicts at '+f.id);
  straight=distance;
 }
 if(intercept!==undefined&&intercept>straight+1)throw Error('insufficient aligned intercept leg');
 const capture=Math.min(17000,intercept??straight);
 if(capture<6000)throw Error('straight final shorter than 6 km');
 return capture;
}
function approaches(d:NavData,airport:string,b:Branch[],r:RouteRunway,errors:Rejections):Path[]{
 const out:Path[]=[];
 const rw=runwayCode(r).slice(2);
 // An unsuffixed runway 09 must never select the parallel 09L/R/C.
 const suffix=rw.length===2?'(?:-[A-Z]|(?![LRC])[A-Z])?':'(?:-?[A-Z])?';
 for(const final of b.filter(x=>x.kind==='APPCH'&&['I','R','L','J','P'].includes(x.type)&&new RegExp('^[IRLJP]'+rw+suffix+'$').test(x.name))){
  const transitions=b.filter(x=>x.kind==='APPCH'&&x.type==='A'&&x.name===final.name);
  for(const tr of [undefined,...transitions]){
   const fixes=tryPath(d,airport,tr?[tr,final]:[final],r,errors);
   if(!fixes)continue;
   try{out.push({name:final.name,transition:tr?.transition??'',fixes,finalCaptureM:finalCapture(fixes,r)});}
   catch(e){errors.record(final.name,(e as Error).message);}
  }
 }
 return out;
}
export type ProcedureSelection={sid?:string;star?:string;approach?:string;sidTransition?:string;starTransition?:string;approachTransition?:string;enroute?:string};
function selected(p:Path,name?:string,transition?:string){return (!name||p.name===name)&&(!transition||p.transition===transition);}
const length=(points:{lat:number;lon:number}[])=>points.slice(1).reduce((n,p,i)=>n+delta(points[i],p).distance,0);
function importAirway(d:NavData,dep:RouteRunway,arr:RouteRunway,alt:number,start:NavNode,end:NavNode,text:string):MissionNavigation{
 // Explicit expanded list: FIX AIRWAY FIX ... . No coordinates, no DCT
 // substitution, no implicit branch of an airway with ident ambiguity.
 const tokens=text.trim().toUpperCase().split(/\s+/);
 if(tokens.length<3||tokens.length>119||tokens.length%2!==1||tokens.some(x=>!ident(x)))throw Error('Enter expanded FIX AIRWAY FIX sequence');
 if(tokens[0]!==start.id.split(' ')[0]||tokens.at(-1)!==end.id.split(' ')[0])throw Error('Imported route must meet procedure endpoints');
 const fixes=[start],airways:string[]=[];let min=0,max=60000,moraMax=0;
 for(let i=1;i<tokens.length;i+=2){
  const last=fixes.at(-1)!;
  const candidates=(d.edges.get(last.key)??[]).filter(e=>e.name.split('-').includes(tokens[i])&&alt>=e.min&&alt<=e.max&&d.nodes.get(e.to)?.id.split(' ')[0]===tokens[i+1]);
  const keys=new Set(candidates.map(e=>e.to));if(keys.size!==1)throw Error('Missing or ambiguous imported airway edge: '+tokens[i]+' '+tokens[i+1]);
  const edge=candidates[0],next=d.nodes.get(edge.to)!,m=moraFor(d,last,next);
  if(m===null||m>alt||fixes.some(f=>f.key===next.key))throw Error('Imported route fails MORA or continuity');
  fixes.push(next);airways.push(tokens[i]);min=Math.max(min,edge.min);max=Math.min(max,edge.max);moraMax=Math.max(moraMax,m);
 }
 if(fixes.at(-1)?.key!==end.key||length(fixes)>delta(dep,arr).distance*2.5)throw Error('Imported route endpoint or distance invalid');
 return {cycle:d.cycle,source:d.source,cruiseAltitudeFt:alt,fixes,airways,minAltitudeFt:min,maxAltitudeFt:max,moraMaxFt:moraMax,terminalClearance:'unverified',importedRoute:tokens.join(' ')};
}
export function publishedCandidates(d:NavData,dep:RouteRunway,arr:RouteRunway,alt:number,selection:ProcedureSelection={}):MissionNavigation[]{
 const origin=dep.name.split(' ')[0],destination=arr.name.split(' ')[0],rawDep=d.procedures?.get(origin),rawArr=d.procedures?.get(destination);
 if(!rawDep||!rawArr)throw Error('Local CIFP procedures unavailable for selected airports');
 if(!Number.isInteger(alt)||alt<8000||alt>34000)throw Error('Select cruise altitude from 8000 to 34000 ft');
 const imported=selection.enroute&&/^\s*[IA]\s*\r?\n/.test(selection.enroute)?parseNamedFms(selection.enroute,d,dep,arr,alt):undefined;
 if(imported){
  for(const key of ['sid','star','approach','sidTransition','starTransition','approachTransition'] as const)
   if(selection[key]&&imported.selection[key]&&selection[key]!==imported.selection[key])throw Error('FMS procedure selection conflict');
  selection={...selection,...Object.fromEntries(Object.entries(imported.selection).filter(([,v])=>v!==undefined))};
 }
 const db=branches(rawDep),ab=branches(rawArr);
 const sidErrors=new Rejections(),starErrors=new Rejections(),appErrors=new Rejections();
 const sids=terminal(d,origin,db,dep,'SID',sidErrors).filter(p=>selected(p,selection.sid,selection.sidTransition));
 const stars=terminal(d,destination,ab,arr,'STAR',starErrors).filter(p=>selected(p,selection.star,selection.starTransition));
 const apps=approaches(d,destination,ab,arr,appErrors).filter(p=>selected(p,selection.approach,selection.approachTransition));
 if(!sids.length||!stars.length||!apps.length)throw Error(
  'No compatible procedure chain. '+dep.name+' SID: '+sids.length+' · '+arr.name+' STAR: '+stars.length+' · straight final: '+apps.length+
  (!sids.length?' · SID — '+sidErrors.describe():'')+(!stars.length?' · STAR — '+starErrors.describe():'')+
  (!apps.length?' · APP — '+appErrors.describe():''));
 const choices:{sid:Path;star:Path;app:Path;start:NavNode;end:NavNode;cost:number}[]=[];
 for(const sid of sids)for(const star of stars)for(const app of apps){
  const start=d.nodes.get(sid.fixes.at(-1)!.key),end=d.nodes.get(star.fixes[0].key);
  if(!start||!end||start.key===end.key||star.fixes.at(-1)?.key!==app.fixes[0].key)continue;
  if(Math.abs(shortest(delta(dep,sid.fixes.find(f=>delta(dep,f).distance>10)??dep).course-dep.course))>40)continue;
  choices.push({sid,star,app,start,end,cost:length([dep,...sid.fixes])+delta(start,end).distance+length([...star.fixes,...app.fixes,arr])});
  if(choices.length>2048)throw Error('Published procedure combination budget exceeded; select procedure names');
 }
 choices.sort((a,b)=>a.cost-b.cost);
 const out:MissionNavigation[]=[];let reason='No shared procedure/airway endpoints';
 for(const {sid,star,app,start,end} of choices.slice(0,32)){
  try{
   join([star.fixes,app.fixes]); // constraints on shared fix must agree
   const n=selection.enroute?importAirway(d,dep,arr,alt,start,end,selection.enroute):planAirway(d,dep,arr,alt,{start,end});
   if(imported&&n.fixes.some((f,i)=>f.key!==imported.keys[i]))continue;
   const procedures:PublishedProcedures={sid:sid.name,sidTransition:sid.transition,star:star.name,starTransition:star.transition,approach:app.name,approachTransition:app.transition,
    finalCaptureM:app.finalCaptureM,departure:sid.fixes,arrival:star.fixes,approachFixes:app.fixes,source:'local-cifp',airportDigests:[hash(rawDep),hash(rawArr)]};
   out.push({...n,procedures});
  }catch(e){reason=(e as Error).message;}
  if(out.length>=16)break;
 }
 if(!out.length)throw Error('No connected published procedure and directed airway chain at selected altitude: '+reason);
 return out;
}

// Import the supported, explicit part of X-Plane v11/12 FMS format.
// Each enroute coordinate must match a unique local typed fix. Flight plans
// with airway shortcuts, unnamed coordinates or extra DCT legs are rejected.
export function parseNamedFms(text:string,d:NavData,dep:RouteRunway,arr:RouteRunway,alt:number){
 const lines=text.replace(/^\uFEFF/,'').split(/\r?\n/).map(l=>l.trim()).filter(Boolean);
 if(!['I','A'].includes(lines[0])||lines[1]!=='1100 Version')throw Error('Expected X-Plane 1100 FMS format');
 const headers=new Map<string,string>();let i=2;
 const permitted=['CYCLE','ADEP','DEPRWY','SID','SIDTRANS','ADES','DESRWY','STAR','STARTRANS','APP','APPTRANS','NUMENR'];
 for(;i<lines.length;i++){
  const [key,value,...extra]=lines[i].split(/\s+/);
  if(!permitted.includes(key)||!value||extra.length||headers.has(key))throw Error('Unsupported FMS header '+key);
  headers.set(key,value);if(key==='NUMENR'){i++;break;}
 }
 if(headers.get('CYCLE')!==d.cycle||headers.get('ADEP')!==dep.name.split(' ')[0]||headers.get('ADES')!==arr.name.split(' ')[0]||
    headers.get('DEPRWY')!==runwayCode(dep)||headers.get('DESRWY')!==runwayCode(arr))throw Error('FMS cycle, airport or runway mismatch');
 const count=Number(headers.get('NUMENR'));
 if(!Number.isInteger(count)||count<2||count>62||lines.length-i!==count)throw Error('Invalid FMS waypoint count');
 const nodes:NavNode[]=[],tokens:string[]=[];
 for(let j=i;j<lines.length;j++){
  const x=lines[j].split(/\s+/);
  if(x.length!==6||!x.slice(3).every(v=>/^-?\d+(?:\.\d+)?$/.test(v)))throw Error('Malformed FMS waypoint');
  const [type,id,via,feet,lat,lon]=x;
  const pos={lat:Number(lat),lon:Number(lon)};
  if(Math.abs(pos.lat)>90||Math.abs(pos.lon)>180)throw Error('Invalid FMS waypoint coordinate');
  if(type==='1'){
   if(j===i&&via==='ADEP'&&id===headers.get('ADEP')&&delta(pos,dep).distance<15000||
      j===lines.length-1&&via==='ADES'&&id===headers.get('ADES')&&delta(pos,arr).distance<15000)continue;
   throw Error('Unexpected FMS airport row');
  }
  if(!['2','3','11'].includes(type)||!ident(id)||Number(feet)!==0&&Math.abs(Number(feet)-alt)>1)throw Error('Unsupported FMS waypoint or altitude');
  const matches=[...d.nodes.values()].filter(n=>n.key.startsWith(type+':')&&n.id.split(' ')[0]===id&&delta(n,pos).distance<=50);
  if(matches.length!==1)throw Error('FMS waypoint absent or ambiguous in local AIRAC: '+id);
  if(nodes.length){if(!ident(via)||via==='DRCT')throw Error('FMS enroute direct leg unsupported');tokens.push(via);}
  else if(via!=='DRCT')throw Error('Initial FMS waypoint must identify the departure airway entry');
  nodes.push(matches[0]);tokens.push(id);
 }
 if(nodes.length<2)throw Error('FMS enroute chain required');
 return {selection:{sid:headers.get('SID'),star:headers.get('STAR'),approach:headers.get('APP'),sidTransition:headers.get('SIDTRANS'),
  starTransition:headers.get('STARTRANS'),approachTransition:headers.get('APPTRANS'),enroute:tokens.join(' ')},keys:nodes.map(n=>n.key)};
}
