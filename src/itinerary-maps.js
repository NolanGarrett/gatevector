import {airportByCode,basicPack} from './airports.js';
import {drawAirport,namedPoint,viewAirport} from './airport-display.js';
import {freshness,tripKey} from './flight.js';

// Planned airports come exclusively from saved legs. Never write them as detected arrivals.
export function itineraryMaps($,detailFor,onChange){
  const picker=$('itinerary-airport'),landmarks=$('itinerary-landmark'),canvas=$('itinerary-map');
  let packs=new Map(),signature=null,legKey=null,code='',detail=null,mapKey=null,image=null;
  function select(value){code=value;landmarks.value='';detail=null;mapKey=null;onChange();}
  picker.onchange=()=>select(picker.value);landmarks.onchange=onChange;
  function sync(legs,state){
    const codes=[...new Set(legs.flatMap(l=>[l.trip.origin,l.snapshot.destination]).filter(Boolean))];
    const key=codes.join('/');
    if(signature!==key){signature=key;packs=new Map(codes.map(c=>{const a=airportByCode(c);return [c,a?{...basicPack(a),detail:detailFor(a.id)}:null];}));picker.replaceChildren(...codes.map(c=>new Option(`${c} · ${packs.get(c)?.airport.name||'No offline map'}`,c)));}
    const leg=state&&tripKey(state.trip);
    if(leg!==legKey||!packs.has(code)){code=state?.trip.origin||codes[0]||'';legKey=leg;landmarks.value='';detail=null;mapKey=null;}
    picker.value=code;return code;
  }
  function step(n){const keys=[...packs.keys()];if(keys.length)select(keys[(keys.indexOf(code)+n+keys.length)%keys.length]);}
  function render(state,next){
    const pack=packs.get(code);const footer=`UP/DOWN Airports | TAP ${next}`;
    if(!pack){canvas.hidden=true;landmarks.replaceChildren();landmarks.disabled=true;$('itinerary-coverage').textContent=code?'No bundled map for this airport. Check the airport’s own map.':'Save a flight to prepare its airport maps.';return {lines:['ITINERARY MAPS',code||'NO FLIGHTS',$('itinerary-coverage').textContent,footer],image:null,id:''};}
    const data=detailFor(pack.airport.id);pack.detail=data;
    if(detail!==data||mapKey===null){detail=data;landmarks.replaceChildren(new Option('Airport overview',''),...(data?.points||[]).map((p,i)=>new Option(namedPoint(p),String(i))));}
    landmarks.disabled=!data?.points?.length;
    const from=state?.trip.origin===code, match=from||state?.snapshot.destination===code?{number:state.trip.number,arrival:!from,gate:from&&['entered','checked'].includes(freshness(state))?state.snapshot.gate:null}:null;
    const focus=landmarks.value===''?null:data?.points[Number(landmarks.value)];
    const {lines,p}=viewAirport(pack,{stage:focus?2:0,match,focus,fix:null,verified:false});
    const key=JSON.stringify([code,p?.p,p?.name,data?.asOf,data?.zones.length]);
    if(mapKey!==key){mapKey=key;image=drawAirport(canvas,pack,null,p)?canvas.toDataURL('image/png').split(',')[1]:null;}
    canvas.hidden=!image;$('itinerary-coverage').textContent=`${code} · ${data?.points.length||0} mapped landmarks. ${data?'© OpenStreetMap contributors (ODbL).':'OurAirports basic profile.'} Airport overview, not indoor walking directions.`;
    lines[3]=footer;return {lines,image,id:`planned:${key}`};
  }
  return {sync,step,render};
}
