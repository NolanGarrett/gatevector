import {freshness,tripKey} from './flight.js';

const DAY=86_400_000;
const local=(day,time)=>Date.parse(`${day}T${time||'00:00'}:00Z`); // wall-clock ordering at one airport, not UTC flight times
const cancel=new Set(['cancelled','diverted']);
const pair=(leg,cache,now)=>{
  const state=cache.get(tripKey(leg.trip));
  return {manual:leg.snapshot,provider:state?.snapshot,fresh:freshness(state,now)==='checked'};
};
export const destinationOf=(leg,cache)=>leg?.snapshot.destination||(leg&&cache.get(tripKey(leg.trip))?.snapshot.destination)||null;

function gateAt(leg,code,role,cache,now){
  const {manual,provider,fresh}=pair(leg,cache,now);
  const field=role==='arrival'?'arrivalGate':'gate';
  const cancelled=fresh&&cancel.has(provider?.status);
  const checked=provider&&(role==='departure'||provider.destination===code)?provider[field]:null;
  const entered=role==='departure'||manual.destination===code?manual[field]:null;
  const chosen=cancelled?null:(fresh&&checked)||entered||null;
  return {number:leg.trip.number,code:chosen,source:!chosen?'unknown':fresh&&checked?'checked':'entered',last:!fresh&&checked&&checked!==chosen?checked:null};
}

function after(inbound,legs,cache,now){
  const to=destinationOf(inbound,cache), {manual,provider,fresh}=pair(inbound,cache,now);
  if(fresh&&cancel.has(provider?.status))return {kind:'unavailable'};
  if(manual.journey==='end')return {kind:'final'};
  const arrivalDay=manual.arrivalDay||provider?.arrivalDay||inbound.trip.day;
  const arrivalTime=manual.arrivalDay?manual.arrivalTime:provider?.arrivalTime;
  const earliest=local(arrivalDay,arrivalTime);
  const candidates=legs.filter(leg=>leg!==inbound&&leg.trip.origin===to).flatMap(leg=>{
    const {manual:m,provider:p,fresh:f}=pair(leg,cache,now);
    if(f&&cancel.has(p?.status))return [];
    // A local clock time and its day must come from the same observation.
    const [day,time]=f&&p.actualDay&&p.actualTime?[p.actualDay,p.actualTime]:
      f&&p.estimateDay&&p.estimateTime?[p.estimateDay,p.estimateTime]:
      m.estimateDay&&m.estimateTime?[m.estimateDay,m.estimateTime]:
      [leg.trip.day,(f&&p.localTime)||m.localTime];
    const start=local(day,time),end=time?start:start+DAY-1;
    if(end<earliest)return [];
    // More than one local day after arrival is a separate trip by default.
    if(manual.journey!=='connect'&&start-earliest>=DAY&&
       (arrivalTime||local(day)-local(arrivalDay)>DAY))return [];
    return [{leg,start,end,uncertain:day!==arrivalDay&&(!arrivalTime||!time)}];
  }).sort((a,b)=>a.start-b.start);
  const [first,next]=candidates;
  if(!first)return {kind:manual.journey==='connect'?'ambiguous':'final'};
  if((first.uncertain&&manual.journey!=='connect')||next&&next.start<=first.end)return {kind:'ambiguous'};
  return {kind:'connection',onward:first.leg};
}

export function airportContext(legs,active,code,cache=new Map(),now=Date.now()){
  // Evaluate all roles against one clock; an expired cached gate is never usable as a pin.
  const result={kind:'overview',arrival:null,departure:null};
  if(!active||!code)return result;
  if(destinationOf(active,cache)===code){
    const {kind,onward}=after(active,legs,cache,now);
    return {kind,arrival:gateAt(active,code,'arrival',cache,now),departure:onward?gateAt(onward,code,'departure',cache,now):null};
  }
  if(active.trip.origin===code){
    const incoming=legs.filter(leg=>destinationOf(leg,cache)===code&&after(leg,legs,cache,now).onward===active);
    return {kind:incoming.length===1?'connection':incoming.length?'ambiguous':'departure',arrival:incoming.length===1?gateAt(incoming[0],code,'arrival',cache,now):null,departure:gateAt(active,code,'departure',cache,now)};
  }
  return result;
}
