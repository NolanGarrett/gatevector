import directory from './data/airports.json' with {type:'json'};

export const directoryDate=directory.date;
export const airportCode=a=>a.iata || a.icao || a.id;
const airports=directory.rows.map(([id,iata,icao,name,city,country,lat,lon,elevation,kind,scheduled,runways])=>
  ({id,iata,icao,name,city,country,lat,lon,elevation,kind,scheduled,runways}));
const ids=new Map(airports.map(a=>[a.id,a]));
const codes=new Map();
for(const a of [...airports].sort((a,b)=>b.kind-a.kind || Number(b.scheduled)-Number(a.scheduled))) {
  for(const code of [a.iata,a.icao]) if(code && !codes.has(code)) codes.set(code,a);
}
export const airportById=id=>ids.get(id);
export const airportByCode=code=>{const key=String(code??'').trim().toUpperCase();return codes.get(key)||ids.get(key);};
export const basicPack=airport=>({airport,runways:airport.runways,detail:null});
const wrap=n=>((n+540)%360)-180;
export const xy=(a,lat,lon)=>[wrap(lon-a.lon)*111_195*Math.cos(a.lat*Math.PI/180),(lat-a.lat)*111_195];
export const distance=(a,b)=>Math.hypot(...xy(a,b.lat,b.lon));
export const coord=(a,lat,lon)=>xy(a,lat,lon).map(Math.round);
const cells=new Map();
const key=(y,x)=>`${y}/${(x+360)%360}`;
for(const a of airports){const k=key(Math.floor(a.lat),Math.floor(a.lon));if(!cells.has(k))cells.set(k,[]);cells.get(k).push(a);}
function near({lat,lon}){
  const y=Math.floor(lat),x=Math.floor(lon);
  const width=Math.min(180,Math.ceil(.085/Math.max(.0001,Math.cos(lat*Math.PI/180))));
  const results=[];
  for(let j=y-1;j<=y+1;j++)for(let i=x-width;i<=x+width;i++)for(const a of cells.get(key(j,i)) || []){
    if(distance(a,{lat,lon})<8000)results.push(a);
  }
  return results;
}

export const validCoord=(lat,lon)=>Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat)<=90 && Math.abs(lon)<=180;
export function normalizeFix(fix,now=Date.now()){
  if(!fix)return null;
  const {latitude:lat,longitude:lon,accuracy,timestamp,speed,altitude}=fix;
  if(!validCoord(lat,lon) || !Number.isFinite(accuracy) || accuracy<=0 || accuracy>80 ||
    !Number.isFinite(timestamp) || timestamp>now+3000 || now-timestamp>25_000)return null;
  return {lat,lon,accuracy,timestamp,speed:Number.isFinite(speed)&&speed>=0?speed:null,altitude:Number.isFinite(altitude)?altitude:null};
}
export function segmentDistance([px,py],[ax,ay],[bx,by]){
  const dx=bx-ax,dy=by-ay;
  const t=Math.max(0,Math.min(1,((px-ax)*dx+(py-ay)*dy)/(dx*dx+dy*dy||1)));
  return Math.hypot(px-ax-dx*t,py-ay-dy*t);
}
// A hit is only as good as the accuracy circle. Keep holes out of mapped footprints.
export function zoneMargin(point, rings){
  const [x,y]=point;let inside=false,edge=Infinity;
  for(const ring of rings){
    for(let i=1;i<ring.length;i++){
      const a=ring[i-1],b=ring[i];
      if((a[1]>y)!==(b[1]>y) && x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0])inside=!inside;
      edge=Math.min(edge,segmentDistance(point,a,b));
    }
  }
  return inside?edge:-edge;
}
export const runwaySegments=airport=>airport.runways.flatMap(([ref,length,surface,a,b,c,d])=>{
  if(!validCoord(a,b) || !validCoord(c,d))return [];
  const p=coord(airport,a,b),q=coord(airport,c,d),len=Math.hypot(p[0]-q[0],p[1]-q[1]);
  return len>120 && len<6500 && Math.max(Math.hypot(...p),Math.hypot(...q))<7000 ? [{ref,p,q}] : [];
});
function membership(a,f,detail){
  const p=xy(a,f.lat,f.lon), d=Math.hypot(...p);
  // SDK altitude (if supplied) is above sea level. Do not trust it for floor selection.
  if(f.altitude!==null && a.elevation!==null && f.altitude-a.elevation>300)return null;
  const zones=detail?.zones||[];
  const terminal=zones.filter(z=>z.kind==='terminal' && zoneMargin(p,z.rings)>f.accuracy+12);
  const field=zones.filter(z=>z.kind==='aerodrome');
  const margins=field.map(z=>zoneMargin(p,z.rings));
  const gateRanges=detail?.points.filter(q=>q.kind==='gate').map(q=>Math.hypot(q.p[0]-p[0],q.p[1]-p[1])).sort((x,y)=>x-y)||[];
  // A tight cluster of real aeroway gates covers tile seams and terminals lacking a polygon.
  const gateCluster=gateRanges[0]+f.accuracy<82 && gateRanges[1]+f.accuracy<175;
  if(terminal.length || gateCluster || margins.some(m=>m>f.accuracy+25))return {a,d,evidence:'mapped footprint'};
  if(margins.some(m=>m>=-f.accuracy-100))return {a,d,evidence:null};
  // Tile footprints can be incomplete. With mapped geometry in range but no hit, ask rather than auto-select.
  if(field.length)return d<1900?{a,d,evidence:null}:null;
  const radius=a.kind===2?555:a.kind===1?465:285;
  const rs=runwaySegments(a);
  const runway=Math.min(Infinity,...rs.map(({p:start,q:end})=>segmentDistance(p,start,end)));
  const center=rs.length?radius:Math.min(230,radius);
  const margin=Math.max(center-d,radius-runway);
  if(margin>f.accuracy+38)return {a,d,evidence:rs.length?'runway envelope':'reference-point envelope'};
  return margin>=-f.accuracy-570?{a,d,evidence:null}:null;
}

export function arrivalDetector({nearby=near,detailFor=()=>null}={}){
  let previous=null,dwell=null,locked=null;
  return {
    pause(){previous=dwell=null;},
    observe(raw,now=Date.now()){
      const f=normalizeFix(raw,now);
      if(!f){previous=dwell=null;return {status:'unreliable'};}
      if(previous && f.timestamp<=previous.timestamp)return {status:'duplicate'};
      const delta=previous?(f.timestamp-previous.timestamp)/1000:Infinity;
      const moving=previous && delta<=55 && distance(previous,f)>Math.max(150,9*delta+previous.accuracy+f.accuracy);
      if(!previous || delta>40 || delta>=3)previous=f;
      if(delta>40)dwell=null;
      if((f.speed!==null && f.speed>9) || moving){dwell=null;return {status:'moving'};}
      const hits=nearby(f).map(a=>membership(a,f,detailFor(a.id))).filter(Boolean).sort((a,b)=>a.d-b.d);
      if(hits.length!==1 || !hits[0].evidence){
        dwell=null;
        return {status:hits.length>1?'ambiguous':hits.length?'boundary':'outside',choices:hits.slice(0,4).map(h=>h.a),fix:f};
      }
      const {a,evidence}=hits[0];
      if(locked===a.id)return {status:'here',airport:a,fix:f};
      if(!dwell || dwell.id!==a.id || dwell.evidence!==evidence)dwell={id:a.id,evidence,start:f.timestamp,last:f.timestamp,count:1};
      else if(f.timestamp-dwell.last>=8500){dwell.last=f.timestamp;dwell.count++;}
      const mapped=evidence==='mapped footprint';
      if(dwell.count>=(mapped?4:5) && f.timestamp-dwell.start>=(mapped?32_000:44_000)){
        locked=a.id;dwell=null;
        return {status:'here',airport:a,arrived:a,evidence,fix:f};
      }
      return {status:'dwell',airport:a,fix:f};
    }
  };
}
