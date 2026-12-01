import {airportByCode,basicPack} from './airports.js';
import {namedPoint} from './airport-display.js';
import {tripKey} from './flight.js';
import {airportContext,destinationOf} from './journey.js';
import {drawTripMap,tripMap} from './journey-map.js';

// The itinerary view never requests a phone fix or a network map.
export function itineraryMaps($,detailFor,onChange){
  const picker=$('itinerary-airport'),landmarks=$('itinerary-landmark'),canvas=document.createElement('canvas');
  canvas.width=288;canvas.height=106;
  let codes=[],legKey=null,code='',extra='',data=null,stage=0,pageCount=1,mapKey=null,image=null,guidanceKey='';
  function select(value,page=0){code=value;landmarks.value='';data=null;stage=page;onChange();}
  picker.onchange=()=>select(picker.value);
  landmarks.onchange=()=>{stage=0;onChange();};
  $('itinerary-airport-form').onsubmit=e=>{
    e.preventDefault();
    const a=airportByCode($('itinerary-airport-code').value);
    $('itinerary-form-status').textContent=a?'':'Airport not in the offline directory. Try an IATA or ICAO code.';
    if(a){extra=a.iata||a.icao||a.id;select(extra);}
  };
  function sync(legs,active,runtime){
    const nextCodes=[...new Set([...legs.flatMap(l=>[l.trip.origin,destinationOf(l,runtime)]),extra].filter(Boolean))];
    const key=active&&tripKey(active.trip), to=destinationOf(active,runtime);
    if(key!==legKey||!nextCodes.includes(code)){
      code=(active?.trip.origin==='SEA'?'SEA':to||active?.trip.origin)||nextCodes[0]||'';
      legKey=key;landmarks.value='';data=null;stage=0;
    }
    if(codes.join('/')!==nextCodes.join('/')){
      codes=nextCodes;picker.replaceChildren(...codes.map(c=>new Option(`${c} · ${airportByCode(c)?.name||'No bundled geometry'}`,c)));
    }
    picker.value=code;
    return code;
  }
  function step(n){
    if(!codes.length)return;
    const target=stage+n;
    if(target<0||target>=pageCount)select(codes[(codes.indexOf(code)+n+codes.length)%codes.length],target<0?Infinity:0);
    else {stage=target;onChange();}
  }
  $('itinerary-prev').onclick=()=>step(-1);
  $('itinerary-next').onclick=()=>step(1);
  function render(legs,active,runtime,next){
    const a=airportByCode(code),detail=a?detailFor(a.id):null;
    const pack=a?{...basicPack(a),detail}:null;
    if(data!==detail||!landmarks.options.length){
      data=detail;landmarks.replaceChildren(new Option('Airport overview',''),...(data?.points||[]).map((p,i)=>new Option(namedPoint(p),String(i))));
    }
    landmarks.disabled=!data?.points?.length;
    const focus=landmarks.value===''?null:data?.points[Number(landmarks.value)];
    if(!code){
      $('itinerary-coverage').textContent='Save a flight or enter an airport code to open a map.';
      $('itinerary-guidance').replaceChildren();guidanceKey='';pageCount=1;
      return {lines:['ITINERARY MAPS','NO AIRPORT SELECTED','Save a flight or enter an airport code.','TAP Flight'],image:null,id:''};
    }
    const chart=tripMap(code,pack,airportContext(legs,active,code,runtime),focus,next);
    const {pages,guidance,markers,legend,ground,club}=chart;
    if(mapKey?.detail!==detail||mapKey?.id!==JSON.stringify([code,markers,legend,ground,club])){
      mapKey={detail,id:JSON.stringify([code,markers,legend,ground,club])};
      image=drawTripMap(canvas,pack,chart)?canvas.toDataURL('image/png').split(',')[1]:null;
    }
    const gKey=JSON.stringify(guidance);
    if(guidanceKey!==gKey){
      guidanceKey=gKey;
      $('itinerary-guidance').replaceChildren(...guidance.map(item=>{
        const li=document.createElement('li'), title=document.createElement(item.source?'a':'strong');
        if(item.source){title.href=item.source;title.target='_blank';title.rel='noopener noreferrer';}
        title.textContent=item.title;li.append(title,document.createTextNode(`: ${item.text}`));return li;
      }));
    }
    pageCount=pages.length;stage=Math.min(stage,pageCount-1);
    $('itinerary-card-status').textContent=`Card ${stage+1} of ${pageCount} · ${code}`;
    $('itinerary-coverage').textContent=`${code} · ${detail?.points.length||0} mapped landmarks. ${detail?'© OpenStreetMap contributors (ODbL).':a?'OurAirports basic profile.':'Airport not in bundled directory.'} Gate markers: filled circle = arrival; square = departure; diamond = club vicinity. Not indoor directions.`;
    // The revision changes even when an offline pack is replaced with new geometry for the same airport.
    return {lines:pages[stage],image,id:`planned:${image}`};
  }
  return {sync,step,render};
}
