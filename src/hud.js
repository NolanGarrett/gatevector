import { CreateStartUpPageContainer, RebuildPageContainer, TextContainerProperty, TextContainerUpgrade, ImageContainerProperty, ImageRawDataUpdate, OsEventTypeList } from '@evenrealities/even_hub_sdk';
import { freshness } from './flight.js';
import { seaDiagram } from './wayfinding.js';

const names={scheduled:'Scheduled',cancelled:'Cancelled',departed:'Departed',landed:'Landed',diverted:'Diverted',unknown:'Status unknown'};
const stamp=(time,day,initial)=>time ? `${time}${day && day !== initial ? ` (${day.slice(5)})` : ''}` : '';

export function flightHud(state,now=Date.now()) {
  if (!state) return ['GATEVECTOR / DEPARTURES','Add a flight','Open GateVector in the Even App.\nAdd a Delta flight or copy it from Delta My Trips.','TAP  Wayfinding'];
  const {trip,snapshot:s,notice}=state;
  const f=freshness(state,now);
  const source=f==='checked' || f==='stale' ? `${f.toUpperCase()} / AIRLABS${s.checkedAt ? ` / ${Math.max(0,Math.floor((now-s.checkedAt)/60000))}m ago` : ''}` : f==='entered' ? 'TRAVELER ENTERED' : 'UNAVAILABLE';
  const headline=notice ? `GATE CHANGE: ${notice.from} > ${notice.to}` : s?.gate ? `GATE ${s.gate}` : (f==='entered'?'NO GATE IN ITINERARY':'GATE NOT REPORTED');
  const estimate=s?.estimateTime ? `  Updated ${stamp(s.estimateTime,s.estimateDay,trip.day)}` : '';
  const actual=s?.actualTime ? `  Actual ${stamp(s.actualTime,s.actualDay,trip.day)}` : '';
  const time=s?.localTime ? `${f==='entered'?'Scheduled':'Dep'} ${s.localTime}${actual || estimate} local` : 'Departure time unknown';
  const delay=s?.delayMinutes > 0 ? `Delay +${s.delayMinutes} min` : '';
  const status=[f==='entered'?'Live status not checked':names[s?.status || 'unknown'],delay].filter(Boolean).join(' / ');
  const body=[time,status,source,notice && s?.gate !== notice.to ? 'Last change; current gate unconfirmed' : ''].filter(Boolean).join('\n');
  return [`${trip.number} / ${trip.origin}${s?.destination ? ` > ${s.destination}` : ''} / ${trip.day}`,headline,body,notice ? 'TAP  Acknowledge   |   UP  Check' : 'TAP  Wayfinding   |   UP  Check'];
}

export function routeHud(state,route,step,why,hasPack=false) {
  const next=hasPack?'Airports':'Flight';
  if (!route) return [state?.trip.origin === 'SEA' ? 'SEA / AIRSIDE WAYFINDING' : 'GATEVECTOR / WAYFINDING','ROUTE NOT READY',why,`TAP  ${next}`];
  return ['SEA / DEPARTURES / CONFIRMED START',`TO ${route.target.toUpperCase()}`,`STEP ${step+1}/${route.steps.length}  ${route.steps[step]}`,`UP / DOWN  Steps   |   TAP  ${next}`];
}

export function drawMap(canvas,path) {
  const g=canvas.getContext('2d'); if (!g) return;
  const {nodes,edges}=seaDiagram;
  g.fillStyle='#000'; g.fillRect(0,0,288,106);
  const line=(a,b,color,width)=>{ g.strokeStyle=color; g.lineWidth=width; g.beginPath(); g.moveTo(nodes[a].x,nodes[a].y); g.lineTo(nodes[b].x,nodes[b].y); g.stroke(); };
  for (const [a,b] of edges) line(a,b,'#5f5f5f',2);
  for(let i=1;i<path.length;i++) line(path[i-1],path[i],'#fff',3);
  g.font='bold 11px monospace'; g.fillStyle='#bbb'; g.fillText('B PIER',15,15); g.fillText('A PIER',182,49); g.fillText('A/B',125,77);
  g.font='10px monospace'; g.fillStyle='#eee'; g.fillText('SCHEMATIC  /  NOT TO SCALE',6,99);
  path.slice(0,1).concat(path.slice(-1)).forEach((id,i)=>{
    const {x,y}=nodes[id];g.fillStyle='white';g.fillRect(x-4,y-4,8,8);g.fillStyle=i ? 'white' : 'black';g.fillRect(x-2,y-2,4,4);
  });
}

export function decodeGesture(event) {
  const e=OsEventTypeList;
  if (event?.sysEvent) {
    const type=event.sysEvent.eventType ?? 0;
    if(type===e.CLICK_EVENT) return 'tap';
    if(type===e.DOUBLE_CLICK_EVENT) return 'exit';
    if(type===e.SCROLL_TOP_EVENT) return 'up';
    if(type===e.SCROLL_BOTTOM_EVENT) return 'down';
    return null;
  }
  if(event?.textEvent?.eventType===e.SCROLL_TOP_EVENT) return 'up';
  if(event?.textEvent?.eventType===e.SCROLL_BOTTOM_EVENT) return 'down';
  return null;
}

export function glassRenderer(bridge, onError) {
  const positioned = (content,index,hasMap)=>{
    const [x,y,width,height] = [[12,10,552,33],[12,45,552,42],hasMap ? [12,95,257,122] : [12,98,552,139],[12,236,552,42]][index];
    return new TextContainerProperty({xPosition:x,yPosition:y,width,height,containerID:index+1,containerName:`hud${index}`,paddingLength:4,borderWidth:index===1?1:0,borderColor:12,isEventCapture:index===2?1:0,content});
  };
  const layout=(lines,hasMap)=>{
    const page={containerTotalNum:hasMap?5:4,textObject:lines.map((line,i)=>positioned(line,i,hasMap))};
    if(hasMap)page.imageObject=[new ImageContainerProperty({xPosition:273,yPosition:99,width:288,height:106,containerID:5,containerName:'routeMap'})];
    return page;
  };
  let initialized=false, old=null, pending=null, busy=false, mapError=false;
  async function send({lines,image,id}) {
    const hasMap=Boolean(image);
    if (!initialized || hasMap!==Boolean(old?.image)) {
      const page=layout(lines,hasMap);
      if (!initialized) {
        if(await bridge.createStartUpPageContainer(new CreateStartUpPageContainer(page))!==0) throw Error('Glasses did not accept the startup page.');
        initialized=true;
      } else if(!await bridge.rebuildPageContainer(new RebuildPageContainer(page))) throw Error('Glasses did not accept the route page.');
    } else {
      for(const [i,content] of lines.entries()) {
        if(old?.lines[i]===content) continue;
        if(!await bridge.textContainerUpgrade(new TextContainerUpgrade({containerID:i+1,containerName:`hud${i}`,content,contentOffset:0,contentLength:0}))) throw Error('Glasses did not accept the update.');
      }
    }
    if(hasMap && (!old?.image || id!==old.id)) {
      let result;
      try {result=await bridge.updateImageRawData(new ImageRawDataUpdate({containerID:5,containerName:'routeMap',imageData:image}));}catch{/* clear any previous bitmap below */}
      if(result!=='success'){
        mapError=true;
        onError('Glasses map unavailable; use the text cards.');
        // A failed upload must not leave a previous airport or gate image next to new text.
        old=null;
        if(await bridge.rebuildPageContainer(new RebuildPageContainer(layout(lines,false))))old={lines,image:false,id:null};
        return;
      }
      if(mapError){mapError=false;onError(null);}
    }
    old={lines,image:hasMap,id};
  }
  async function flush() {
    if (busy) return;
    busy=true;
    while (pending) {
      const update=pending;pending=null;
      try {await send(update);} catch(e) { onError(e.message); }
    }
    busy=false;
  }
  return (next)=>{pending=next;void flush();};
}
