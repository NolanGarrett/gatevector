import {airportCode,coord,directoryDate,runwaySegments} from './airports.js';
import {detailCounts} from './pack-maps.js';
const tidy=(s,n)=>s.length>n?`${s.slice(0,n-1)}…`:s;
const groupName={gate:'Gate',terminal:'Terminal',lounge:'Lounge',transit:'Transit',service:'Service'};
export const namedPoint=p=>p.kind==='gate'?`Gate ${p.name}`:p.name;
export const bucketFix=(a,f)=>f?{p:coord(a,f.lat,f.lon).map(n=>Math.round(n/25)*25),accuracy:Math.ceil(f.accuracy/10)*10+18}:null;
export function viewAirport(pack,{stage,match,fix,focus,notice,verified}){
  const swipe='UP / DOWN Details | TAP Flight';
  if(!pack)return {lines:['GATEVECTOR / DISCOVERY','NO AIRPORT PACK',notice,'TAP Flight'],p:null};
  const {airport:a,detail,runways}=pack, code=airportCode(a), counts=detailCounts(detail);
  const community=Boolean(detail?.points.length||detail?.zones.length);
  const baseSource=community?'© OpenStreetMap · ODbL':'OurAirports / Public domain';
  const point=focus || (match?.gate&&!match.arrival?detail?.points.find(p=>p.kind==='gate'&&p.name.toUpperCase()===match.gate.toUpperCase()):null);
  const countsLine=[[counts.terminal,'terminal'],[counts.gate,'gate'],[counts.lounge,'lounge']].filter(([n])=>n).map(([n,k])=>`${n} ${k}${n===1?'':'s'}`).join(' / ');
  const nearby=fix&&detail?.points.map(p=>({...p,d:Math.round(Math.hypot(p.p[0]-fix.p[0],p.p[1]-fix.p[1]))})).filter(p=>p.d+fix.accuracy<240).sort((x,y)=>x.d-y.d)[0];
  const headings=community?'OSM landmarks · Partial':'Basic profile · Offline';
  const pages=[{title:`${code} AIRPORT PACK`,body:[tidy(a.name,48),headings,match?`${match.number} · ${match.arrival?'arrival':'departure'}${point?.kind==='gate'?' · '+namedPoint(point):''}`:`${runways.length} runway records`]},
    {title:`${code} COVERAGE`,body:[countsLine?tidy(`${countsLine} mapped`,44):'No passenger points mapped',community?'No indoor routes or floor fix':`OurAirports ${directoryDate}`,baseSource]},
    {title:`${code} ${point?'LANDMARK':'VICINITY'}`,body:point?[tidy(namedPoint(point),43),`${groupName[point.kind]} from public map`,verified?'Sign confirmed · No route':'Confirm sign / floor on site']:
      [fix?`Phone fix ~±${fix.accuracy} m`:'Position not verified',nearby?tidy(`Near ${namedPoint(nearby)}`,43):'Use signage and official boards','Not indoor navigation']},
    ...['terminal','gate','lounge','transit','service'].flatMap(kind=>{
      const items=detail?.points.filter(p=>p.kind===kind)||[];
      if(!items.length)return [];
      const primary=kind==='gate';
      const grouped=[];const step=primary?12:3;
      for(let i=0;i<items.length;i+=step){
        const group=items.slice(i,i+step);
        const body=primary?[0,4,8].map(j=>group.slice(j,j+4).map(p=>p.name).join(' ')).filter(Boolean):group.map(p=>tidy(p.name,40));
        grouped.push({title:`${code} ${groupName[kind].toUpperCase()}S ${Math.floor(i/step)+1}/${Math.ceil(items.length/step)}`,body});
      }
      return grouped;
    }),
    {title:`${code} RUNWAYS`,body:[...runways.slice(0,3).map(([ref,len])=>`${ref||'Unknown ref'} · ${len.toLocaleString('en-US')} ft`),...(runways.length?'':['No runway data'])]}];
  const i=(stage%pages.length+pages.length)%pages.length;
  return {lines:[`${code} / ${baseSource}`,pages[i].title,pages[i].body.join('\n'),swipe],p:point};
}
export function drawAirport(canvas,pack,fix,focus){
  const g=canvas.getContext('2d');if(!g)return false;
  const {airport,detail}=pack, runways=runwaySegments(airport), zones=detail?.zones||[], points=detail?.points||[];
  if(!(runways.length||zones.length||points.length))return false;
  let minX=0,minY=0,maxX=1,maxY=1;
  const include=([x,y])=>{minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);};
  for(const l of runways){include(l.p);include(l.q);}
  for(const z of zones)for(const r of z.rings)for(const p of r)include(p);
  for(const {p} of points)include(p);
  const scale=Math.min(260/Math.max(100,maxX-minX),76/Math.max(100,maxY-minY));
  const px=([x,y])=>[144+(x-(minX+maxX)/2)*scale,48-(y-(minY+maxY)/2)*scale];
  function line(seq,color,width,fill){
    g.beginPath();g.moveTo(...px(seq[0]));for(const p of seq.slice(1))g.lineTo(...px(p));g.strokeStyle=color;g.lineWidth=width;g.stroke();
    if(fill){g.fillStyle=fill;g.fill();}
  }
  g.fillStyle='black';g.fillRect(0,0,288,106);
  for(const z of zones)for(const r of z.rings)line(r,z.kind==='terminal'?'#c0c0c0':'#525252',1);
  for(const l of runways)line([l.p,l.q],'#a0a0a0',2);
  for(const {p,kind} of points){const [x,y]=px(p);g.fillStyle=kind==='gate'?'#888':'#e0e0e0';const size=kind==='lounge'||kind==='terminal'?4:2;g.fillRect(x-size/2,y-size/2,size,size);}
  if(focus){const [x,y]=px(focus.p);g.strokeStyle='#fff';g.strokeRect(x-4,y-4,8,8);}
  if(fix){const [x,y]=px(fix.p);if(x>12&&x<276&&y>8&&y<88){g.strokeStyle='white';g.lineWidth=1;g.beginPath();g.arc(x,y,Math.max(4,fix.accuracy*scale),0,Math.PI*2);g.stroke();g.fillStyle='white';g.fillRect(x-1,y-1,2,2);}}
  g.fillStyle='#ddd';g.font='10px monospace';g.fillText('N ↑   OVERVIEW / NOT A ROUTE',6,101);
  return true;
}
