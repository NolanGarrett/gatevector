import {airportGuides} from './airport-guides.js';
import {gateCode} from './flight.js';
import {runwaySegments} from './airports.js';

const clubName=/^Delta(?: Air Lines)? Sky\s*Club\b/i;
const titles={connection:'CONNECTION',final:'FINAL ARRIVAL',departure:'DEPARTURE',overview:'AIRPORT OVERVIEW',ambiguous:'CHECK JOURNEY',unavailable:'FLIGHT UNAVAILABLE'};
const pin=(points,code)=>{
  const hits=points.filter(p=>p.kind==='gate'&&gateCode(p.name)===code);
  return hits.length&&hits.every(p=>Math.hypot(p.p[0]-hits[0].p[0],p.p[1]-hits[0].p[1])<=35)?hits[0].p:null;
};
const gateLine=(label,g,p)=>g?`${label} ${g.code||'?'} / ${g.code?(p?g.source.toUpperCase():'NOT MAPPED'):g.last?`STALE ${g.last}`:'NOT REPORTED'}`:null;
function wrap(text,width=24){
  const lines=[];let line='';
  for(const word of text.split(/\s+/)){
    if(line&&line.length+1+word.length>width){lines.push(line);line='';}
    line=line?`${line} ${word}`:word;
  }
  if(line)lines.push(line);return lines;
}
export function tripMap(code,pack,context,focus,next){
  const {kind,arrival,departure}=context, guide=airportGuides[code], points=pack?.detail?.points||[];
  const arr=arrival?.code?pin(points,arrival.code):null, dep=departure?.code?pin(points,departure.code):null;
  const guidance=[],markers=[];
  if(arr)markers.push({p:arr,mark:'A'});
  if(dep)markers.push({p:dep,mark:'D'});
  if(focus)markers.push({p:focus.p,mark:'+'});
  // Near-gate club marks are expressly gate anchors, not claimed entrances.
  if(guide?.clubs){
    for(const c of guide.clubs){
      const p=c.gate&&pin(points,c.gate);
      if(p)markers.push({p,mark:'C'});
      guidance.push({type:'club',title:`Delta Sky Club — ${c.label}`,head:'SKY CLUB',text:`${c.directions}${p?' Map marks nearby gate.':''}`,source:c.source,short:c.label});
    }
  }else{
    const mapped=points.filter(p=>p.kind==='lounge'&&clubName.test(p.name));
    if(mapped.length){
      for(const p of mapped)markers.push({p:p.p,mark:'C'});
      guidance.push({type:'club',title:'Delta Sky Club — community map',head:'SKY CLUB',text:`${mapped.length} community-mapped ${mapped.length===1?'point':'points'}. Verify entrances on signs.`,source:'https://www.openstreetmap.org/copyright'});
    }
  }
  if(!guidance.length)guidance.push({type:'gap',title:'No Delta Sky Club verified',head:'SKY CLUB COVERAGE',text:'None verified in the offline data. Check airport signs or Delta’s directory.',source:guide?.clubSource||'https://www.delta.com/us/en/delta-sky-club/locations'});
  if(kind==='final'){
    for(const g of guide?.ground||[])guidance.push({type:'ground',title:g.label,head:g.label.toUpperCase(),text:g.directions,source:g.source});
    if(!guide?.ground)guidance.push({type:'ground',title:'Ground pickup not verified',head:'GROUND COVERAGE',text:'No verified offline rideshare or rental directions. Follow airport ground transport signs.'});
  }
  const labels=[gateLine('ARR',arrival,arr),gateLine('DEP',departure,dep),
    kind==='ambiguous'?'SET JOURNEY IN APP':null,
    guidance.some(c=>c.type==='club')?`SKY CLUBS: ${guidance.filter(c=>c.type==='club').length===1&&guide?.clubs?.length===1?'CONC A':guide?.clubs?.length||'MAPPED'}`:'NO CLUB VERIFIED',
    kind==='final'?(guide?.ground?'UBER/LYFT / RENTALS':'GROUND NOT VERIFIED'):null].filter(Boolean);
  if(!arrival&&!departure&&!focus)labels.unshift('NO MATCHED FLIGHT HERE');
  const flight=[arrival?.number,departure?.number].filter(Boolean).join(' > ');
  const header=`${code} / ${flight||'OFFLINE MAP'}`;
  // Preserve the two gate lines on the overview. Details are paged rather than clipped.
  const pages=[[header,`${code} ${focus?'LANDMARK':titles[kind]}`,focus?wrap(focus.kind==='gate'?`Gate ${focus.name}`:focus.name).slice(0,4).join('\n'):labels.slice(0,4).join('\n')]];
  for(const item of guidance){
    const lines=wrap(item.text);
    for(let i=0;i<lines.length;i+=4)pages.push([header,`${code} ${item.head}${lines.length>4?` ${i/4+1}/${Math.ceil(lines.length/4)}`:''}`,lines.slice(i,i+4).join('\n')]);
  }
  for(const page of pages)page.push(`UP/DOWN Cards | TAP ${next}`);
  const legend=[arr?`ARR ${arrival.code}`:null,dep?`DEP ${departure.code}`:null,markers.some(p=>p.mark==='C')?'CLUB VICINITY':null].filter(Boolean).join('  ');
  const ground=kind==='final'?(guide?.ground?'UBER/LYFT + RENTALS: TEXT':'GROUND: NO OFFLINE DETAIL'):null;
  const club=guide?.clubs?.length?`SKY CLUB: ${code==='ATL'?'T A B C D E F':guide.clubs.map(c=>c.short||c.label).join(' / ')}`:null;
  return {pages,guidance,markers,legend,ground,club};
}

export function drawTripMap(canvas,pack,{markers,legend,ground,club}){
  const g=canvas.getContext('2d');if(!g)return false;
  const points=pack?.detail?.points||[], rings=(pack?.detail?.zones||[]).filter(z=>z.kind==='terminal').flatMap(z=>z.rings);
  const gates=points.filter(p=>p.kind==='gate'||p.kind==='terminal');
  const useRunways=!gates.length&&!rings.length;
  const runways=useRunways&&pack?runwaySegments(pack.airport):[];
  const area=[...gates.map(p=>p.p),...rings.flat(),...markers.map(m=>m.p),...runways.flatMap(r=>[r.p,r.q])];
  g.fillStyle='#000';g.fillRect(0,0,288,106);
  const hasSecond=Boolean(ground&&club), visualBottom=hasSecond?70:82;
  if(area.length){
    const [minX,minY,maxX,maxY]=[Math.min(...area.map(p=>p[0])),Math.min(...area.map(p=>p[1])),Math.max(...area.map(p=>p[0])),Math.max(...area.map(p=>p[1]))];
    const scale=Math.min(251/Math.max(100,maxX-minX),(visualBottom-24)/Math.max(100,maxY-minY));
    const project=([x,y])=>[144+(x-(minX+maxX)/2)*scale,(visualBottom+11)/2-(y-(minY+maxY)/2)*scale];
    const line=(ps,color,width)=>{g.beginPath();g.moveTo(...project(ps[0]));for(const p of ps.slice(1))g.lineTo(...project(p));g.strokeStyle=color;g.lineWidth=width;g.stroke();};
    for(const ring of rings)line(ring,'#777',1);
    for(const r of runways)line([r.p,r.q],'#888',2);
    for(const p of gates){const [x,y]=project(p.p);g.fillStyle='#777';g.fillRect(x-1,y-1,2,2);}
    // Symbols stay distinguishable on a monochrome display even at one shared point.
    for(const mark of ['C','+','A','D'])for(const m of markers.filter(m=>m.mark===mark)){
      const [x,y]=project(m.p);g.lineWidth=1.5;g.strokeStyle='#fff';g.fillStyle='#fff';g.beginPath();
      if(mark==='A'){g.arc(x,y,4,0,Math.PI*2);g.fill();}
      else if(mark==='D'){g.strokeRect(x-5,y-5,10,10);}
      else if(mark==='C'){g.moveTo(x,y-8);g.lineTo(x+8,y);g.lineTo(x,y+8);g.lineTo(x-8,y);g.closePath();g.stroke();}
      else {g.moveTo(x-6,y);g.lineTo(x+6,y);g.moveTo(x,y-6);g.lineTo(x,y+6);g.stroke();}
    }
  }else{g.fillStyle='#fff';g.font='bold 13px monospace';g.fillText('NO MAPPED GEOMETRY',66,46);}
  g.strokeStyle='#666';g.strokeRect(.5,.5,287,105);
  g.font='bold 10px monospace';g.fillStyle='#eee';g.fillText('N UP / NOT A WALKING ROUTE',6,12);
  if(legend){g.textAlign='right';g.fillText(legend,282,visualBottom);g.textAlign='left';}
  if(hasSecond)g.fillText(club,6,86);
  g.fillText(ground||club||'LOCAL OVERVIEW / PARTIAL COVERAGE',6,100);
  return true;
}
