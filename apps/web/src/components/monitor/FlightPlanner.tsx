import {PlaneTakeoff, PlaneLanding, Route, ArrowRight} from 'lucide-react';
import type {FlightLeg} from '@xplane/shared';

export const emptyPlan = {
  origin:'', departureRunway:'', destination:'', arrivalRunway:'', alternate:'', alternateRunway:'',
  navigationMode:'procedure' as 'procedure'|'airway'|'geometry', cruiseAltitude:'18000', terrain:false,
  procedures:{sid:'',sidTransition:'',star:'',starTransition:'',approach:'',approachTransition:'',enroute:''},
};
export type PlanDraft=typeof emptyPlan;
const modes={
  procedure:['Published procedures + airways','Uses local SID, airway, STAR and approach data. Unsupported procedures stop planning.'],
  airway:['Airways + synthetic terminals','Uses local airways with generated departure and arrival paths.'],
  geometry:['Synthetic geometry','Generates the entire path without airway or procedure checks.'],
};
export function planIssue(d:PlanDraft){
  const airport=/^[A-Z0-9]{4}$/,runway=/^(0[1-9]|[12][0-9]|3[0-6])[LCR]?$/;
  if(!airport.test(d.origin)||!airport.test(d.destination))return 'Enter both four-character ICAO codes.';
  if(d.origin===d.destination)return 'Choose different departure and arrival airports.';
  if(!runway.test(d.departureRunway)||!runway.test(d.arrivalRunway))return 'Use runway 01–36 with an optional L, C or R.';
  if((d.alternate||d.alternateRunway)&&(!airport.test(d.alternate)||!runway.test(d.alternateRunway)||d.alternate===d.destination))
    return 'Enter a different alternate airport and its runway, or clear both.';
  if(d.navigationMode!=='geometry'&&(!/^\d+$/.test(d.cruiseAltitude)||Number(d.cruiseAltitude)<8000||Number(d.cruiseAltitude)>34000))
    return 'Enter a cruise altitude from 8,000 to 34,000 ft.';
  return '';
}
export function missionRequest({navigationMode,cruiseAltitude,terrain,procedures,...fields}:PlanDraft){
  return {...fields,navigationMode,terrainMode:terrain?'required':'preview',
    ...(navigationMode==='geometry'?{}:{cruiseAltitudeFt:Number(cruiseAltitude)}),
    ...(navigationMode==='procedure'?{procedures:{...procedures,enroute:procedures.enroute.trim()}}:{})};
}
export function matchesPlan(d:PlanDraft,leg?:FlightLeg){
  const p=leg?.plan, nav=p?.navigation;
  return !!(leg?.plannedMission&&p&&p.departure.name===d.origin+' '+d.departureRunway&&
    p.arrival.name===d.destination+' '+d.arrivalRunway&&
    (leg.missionAlternate?.runway??'')===(d.alternate?d.alternate+' '+d.alternateRunway:'')&&
    (nav?.procedures?'procedure':nav?'airway':'geometry')===d.navigationMode&&
    (!nav||nav.cruiseAltitudeFt===Number(d.cruiseAltitude))&&(!d.terrain||p.terrain));
}
type Props={draft:PlanDraft;change:(next:PlanDraft)=>void;generate:()=>void;busy:boolean;pending:boolean;
  paired:boolean;connected:boolean;error:string;ready:boolean};
const upper=(v:string)=>v.trim().toUpperCase();
export function FlightPlanner({draft:d,change,generate,busy,pending,paired,connected,error,ready}:Props){
  const issue=!connected?'Connect to the server to plan a flight.':!paired?'Enter the server pairing code.':planIssue(d);
  const pair=(label:string,airport:'origin'|'destination'|'alternate',rwy:'departureRunway'|'arrivalRunway'|'alternateRunway')=>
    <div className="xplan-pair">
      <label>{label} ICAO<input value={d[airport]} maxLength={4} placeholder={airport==='origin'?'RJTT':airport==='destination'?'RJBB':'ICAO'}
        onChange={e=>change({...d,[airport]:upper(e.target.value)})}/></label>
      <label>Runway<input aria-label={label+' runway'} value={d[rwy]} maxLength={3} placeholder={airport==='origin'?'34R':airport==='destination'?'24L':'RWY'}
        onChange={e=>change({...d,[rwy]:upper(e.target.value)})}/></label>
    </div>;
  return <form className="xplan-form" onSubmit={e=>{e.preventDefault();if(!issue&&!busy)generate();}}>
    <fieldset disabled={busy}>
      {pair('Departure','origin','departureRunway')}
      {pair('Arrival','destination','arrivalRunway')}
      <details><summary>Alternate airport {d.alternate||d.alternateRunway?'· '+d.alternate+' '+d.alternateRunway:'(optional)'}</summary>
        {pair('Alternate','alternate','alternateRunway')}</details>
      <label>Navigation mode<select value={d.navigationMode} onChange={e=>change({...d,navigationMode:e.target.value as PlanDraft['navigationMode']})}>
        {Object.entries(modes).map(([value,[name]])=><option key={value} value={value}>{name}</option>)}
      </select></label>
      <p>{modes[d.navigationMode][1]}</p>
      {d.navigationMode!=='geometry'&&<label>Cruise altitude (ft)<input type="number" min={8000} max={34000} step={1} value={d.cruiseAltitude}
        onChange={e=>change({...d,cruiseAltitude:e.target.value})}/></label>}
      {d.navigationMode==='procedure'&&<details><summary>Procedures &amp; route import</summary>
        <p>Leave blank for automatic selection.</p>
        {(['sid','star','approach'] as const).map(key=>{
          const transition=(key+'Transition') as 'sidTransition'|'starTransition'|'approachTransition';
          const name=key==='approach'?'Approach':key.toUpperCase();
          return <div key={key} className="xplan-pair">
            <label>{name}<input placeholder="Auto" maxLength={8} value={d.procedures[key]}
              onChange={e=>change({...d,procedures:{...d.procedures,[key]:upper(e.target.value)}})}/></label>
            <label>Transition<input aria-label={name+' transition'} placeholder="Auto" maxLength={8} value={d.procedures[transition]}
              onChange={e=>change({...d,procedures:{...d.procedures,[transition]:upper(e.target.value)}})}/></label>
          </div>;
        })}
        <label>Enroute flight plan<textarea rows={4} maxLength={16384} placeholder="Paste .fms 1100 or FIX AIRWAY FIX …" value={d.procedures.enroute}
          onChange={e=>change({...d,procedures:{...d.procedures,enroute:e.target.value}})}/></label>
      </details>}
      <label className="xplan-check"><input type="checkbox" checked={d.terrain} onChange={e=>change({...d,terrain:e.target.checked})}/>Require local DEM terrain check</label>
      {d.terrain&&<p>Requires local HGT files in XMC_TERRAIN_ROOT.</p>}
    </fieldset>
    {error?<p role="alert">{error}</p>:issue&&!busy?<p role="status">{issue}</p>:null}
    <button type="submit" className="xlf-start" disabled={busy||!!issue}><Route size={16}/>{pending?'Generating route…':ready?'Regenerate route':'Generate route'}</button>
  </form>;
}
export function PlanPreview({draft:d,pending,error}:{draft:PlanDraft;pending:boolean;error:string}){
  return <div className="xlf-empty xplan-preview" role="status">
    <div><span><PlaneTakeoff size={22}/><b>{d.origin||'••••'}</b>{d.departureRunway||'Departure'}</span>
      <ArrowRight size={22}/><span><PlaneLanding size={22}/><b>{d.destination||'••••'}</b>{d.arrivalRunway||'Arrival'}</span></div>
    <b>{pending?'Generating route…':error?'Route unavailable':'Route preview'}</b>
    <span>{pending?'Checking the selected navigation data.':error?'Review the planning error and try again.':'Choose your runways and navigation mode, then generate a route to review it here.'}</span>
  </div>;
}
