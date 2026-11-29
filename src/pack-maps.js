import {VectorTile} from '@mapbox/vector-tile';
import Pbf from 'pbf';
import {airportCode,coord,runwaySegments,segmentDistance,validCoord,zoneMargin} from './airports.js';

export const TILEJSON='https://tiles.openfreemap.org/planet';
export const QLEVER='https://qlever.dev/api/osm-planet';
const Z=14,N=2**Z;
export function selectTileTemplate(data){
  const s=data?.tiles?.[0];
  return typeof s==='string' && /^https:\/\/tiles\.openfreemap\.org\/(?:backup_)?planet\/\d{8}_\d{6}_pt\/\{z\}\/\{x\}\/\{y\}\.pbf$/.test(s)?s:null;
}
export function tileNeighborhood(a){
  if(Math.abs(a.lat)>=85)return [];
  const x=Math.floor((a.lon+180)*N/360), rad=a.lat*Math.PI/180;
  const y=Math.floor((1-Math.asinh(Math.tan(rad))/Math.PI)*N/2);
  return [-1,0,1].flatMap(dy=>[-1,0,1].map(dx=>[Z,(x+dx+N)%N,y+dy]).filter(([, ,row])=>row>=0&&row<N));
}
export const tileURL=(template,[z,x,y])=>template.replace('{z}',z).replace('{x}',x).replace('{y}',y);
const clean=value=>typeof value==='string'?value.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,'').trim().slice(0,72):'';
const gateRef=s=>/^[\p{L}\p{N}][\p{L}\p{N} /.–-]{0,11}$/u.test(s)?s:'';
const loungeName=/\b(sky\s*club|admirals club|united club|admiral’s club|united polaris|centurion lounge|maple leaf lounge|sakura lounge|airline lounge|business lounge|first class lounge|vip lounge|airport lounge|club aspire|capital one lounge|priority pass lounge|[\p{L}]+ airlines? lounge)\b/iu;
const transit=['halt','station','subway','bus_stop'];
export function classifyTileFeature(layer,p,type){
  const name=clean(p['name:en']||p.name), ref=clean(p.ref), cls=p.class;
  if(layer==='aeroway'){
    if(cls==='gate' && type===1 && gateRef(ref))return ['gate',ref];
    if(cls==='terminal')return ['terminal',name||ref||'Mapped terminal'];
    if(cls==='aerodrome' && type===3)return ['aerodrome',ref];
  }else if(layer==='poi' && type===1){
    if(name&&loungeName.test(name))return ['lounge',name];
    if(p.subclass==='terminal'||cls==='terminal')return ['terminal',name||'Mapped terminal'];
    if(name && (transit.includes(p.subclass)||transit.includes(cls)))return ['transit',name];
    if(name && ['information','ticket'].some(k=>k===p.subclass||k===cls))return ['service',name];
  }
  return null;
}
const codeMatch=(a,code)=>Boolean(code && [a.id,a.icao,a.iata].some(x=>x && x.toUpperCase()===code.toUpperCase()));
function validRing(r){return Array.isArray(r) && r.length>=4 && r.length<=1500 && r.every(validPoint) && r[0][0]===r.at(-1)[0] && r[0][1]===r.at(-1)[1];}
const validPoint=p=>Array.isArray(p)&&p.length===2&&p.every(x=>Number.isFinite(x)&&Math.abs(x)<=13_000);
const centerOf=r=>{const sample=r.slice(0,-1);return [0,1].map(j=>Math.round((Math.min(...sample.map(p=>p[j]))+Math.max(...sample.map(p=>p[j])))/2));};
export function tileItems(airport,{bytes,z,x,y}){
  const tile=new VectorTile(new Pbf(bytes));const points=[],zones=[],labelIds=new Set();
  const labels=tile.layers.aerodrome_label;
  for(let i=0;i<(labels?.length||0);i++){
    const f=labels.feature(i);if(codeMatch(airport,f.properties.iata)||codeMatch(airport,f.properties.icao))labelIds.add(f.id);
  }
  for(const layer of ['aeroway','poi']){
    const l=tile.layers[layer];
    for(let i=0;i<(l?.length||0);i++){
      const f=l.feature(i), classification=classifyTileFeature(layer,f.properties,f.type);if(!classification)continue;
      const [kind,name]=classification,shape=f.toGeoJSON(x,y,z).geometry;
      const project=([lon,lat])=>coord(airport,lat,lon>180?lon-360:lon<-180?lon+360:lon);
      if(shape.type==='Point')points.push({kind,name,p:project(shape.coordinates)});
      else if(shape.type==='Polygon'||shape.type==='MultiPolygon'){
        const polys=shape.type==='Polygon'?[shape.coordinates]:shape.coordinates;
        for(const poly of polys){
          const rings=poly.map(r=>r.map(project));
          if(!rings.length||!rings.every(validRing))continue;
          const center=zoneMargin([0,0],rings)>0;
          // A mapped label or coded footprint is preferable. An uncoded shape must contain the public reference point.
          if(kind==='aerodrome' && !(codeMatch(airport,name)||f.id!==undefined&&labelIds.has(f.id)||!name&&center))continue;
          zones.push({kind,rings});
          if(kind==='terminal')points.push({kind,name,p:centerOf(rings[0])});
        }
      }
    }
  }
  return {points,zones};
}
const pointKinds=['gate','terminal','lounge','transit','service'];
export function airportDetail(airport,items,source,asOf=null){
  const zones=items.flatMap(x=>x.zones).filter(z=>['aerodrome','terminal'].includes(z.kind)&&z.rings.length<=12&&z.rings.every(validRing)).slice(0,28);
  const fields=zones.filter(z=>z.kind==='aerodrome');
  const lines=runwaySegments(airport);
  const belongs=p=>{
    if(Math.hypot(...p)>6200)return false;
    // Buffer is for clipping and edge tolerance only; it isn't an arrival footprint.
    if(fields.some(z=>zoneMargin(p,z.rings)>-120))return true;
    return fields.length===0 && (Math.hypot(...p)<1250 || lines.some(({p:a,q:b})=>segmentDistance(p,a,b)<650));
  };
  const points=[];
  for(const q of items.flatMap(x=>x.points)){
    if(!pointKinds.includes(q.kind)|| !q.name || !validPoint(q.p) || !belongs(q.p))continue;
    if(points.some(x=>x.kind===q.kind&&x.name.toUpperCase()===q.name.toUpperCase()&&Math.hypot(x.p[0]-q.p[0],x.p[1]-q.p[1])<65))continue;
    points.push(q);
  }
  const retained=pointKinds.flatMap(kind=>points.filter(p=>p.kind===kind).sort((a,b)=>a.name.localeCompare(b.name,'en',{numeric:true})).slice(0,kind==='gate'?240:kind==='service'?15:30));
  return {source,asOf,points:retained,zones};
}
function groups(s){
  const result=[];let depth=0,start=0;
  for(let i=0;i<s.length;i++){
    if(s[i]==='('){if(depth++===0)start=i+1;}
    else if(s[i]===')'){if(--depth<0)return [];if(depth===0)result.push(s.slice(start,i));}
    else if(depth===0&&!/[,\s]/.test(s[i]))return [];
  }
  return depth===0?result:[];
}
export function boundaryFromWkt(airport,wkt){
  if(typeof wkt!=='string'||wkt.length>160_000)return [];
  const match=wkt.match(/^(POLYGON|MULTIPOLYGON)\s*\(([^a-zA-Z]+)\)\s*$/);
  if(!match)return [];
  const polys=match[1]==='POLYGON'?[match[2]]:groups(match[2]);
  return polys.slice(0,16).flatMap(poly=>{
    const rings=groups(poly).map(r=>r.split(',').map(pair=>{
      const [lon,lat,...other]=pair.trim().split(/\s+/).map(Number);
      return !other.length&&validCoord(lat,lon)?coord(airport,lat,lon):null;
    }));
    return rings.length&&rings.length<=12&&rings.every(validRing)?[{kind:'aerodrome',rings}]:[];
  });
}
export function boundaryURL(airport){
  const iata=/^[A-Z]{3}$/.test(airport.iata||'')?airport.iata:null;
  const icao=/^[A-Z0-9]{4}$/.test(airport.icao||'')?airport.icao:null;
  if(!iata&&!icao)return null;
  const key=iata?'iata':'icao',code=iata||icao;
  const query=`PREFIX k: <https://www.openstreetmap.org/wiki/Key:> PREFIX geo: <http://www.opengis.net/ont/geosparql#> SELECT ?wkt WHERE { ?field k:${key} "${code}"; k:aeroway "aerodrome"; geo:hasGeometry/geo:asWKT ?wkt . } LIMIT 8`;
  return `${QLEVER}?query=${encodeURIComponent(query)}`;
}
export async function fetchBoundary(airport,{signal,fetcher=fetch}={}){
  const url=boundaryURL(airport);if(!url)return [];
  const res=await fetcher(url,{headers:{Accept:'application/sparql-results+json'},credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal});
  if(!res.ok)throw Error('Airport map source unavailable');
  const reader=res.body?.getReader();if(!reader)throw Error('No airport map response');
  const decoder=new TextDecoder();let text='',bytes=0;
  try{
    while(true){const {done,value}=await reader.read();if(done)break;
      bytes+=value.byteLength;if(bytes>600_000){await reader.cancel();throw Error('Airport map response too large');}
      text+=decoder.decode(value,{stream:true});
    }
  }finally{reader.releaseLock();}
  const rows=JSON.parse(text+decoder.decode())?.results?.bindings;
  if(!Array.isArray(rows)||rows.length>=8)throw Error('Incomplete airport map response');
  const lines=runwaySegments(airport);
  return rows.flatMap(r=>boundaryFromWkt(airport,r?.wkt?.value)).filter(z=>
    zoneMargin([0,0],z.rings)>-450 || lines.some(({p,q})=>zoneMargin(p,z.rings)>0||zoneMargin(q,z.rings)>0)).slice(0,16);
}

// Persist only normalized public map data. Reject malformed cache entries independently of the trip store.
export function validDetail(detail){
  return detail && ['OpenFreeMap / OpenStreetMap','QLever / OpenStreetMap'].includes(detail.source) &&
    (!detail.asOf||typeof detail.asOf==='string'&&detail.asOf.length<40) &&
    Array.isArray(detail.points)&&detail.points.length<=360&&detail.points.every(p=>p&&pointKinds.includes(p.kind)&&p.name===clean(p.name)&&validPoint(p.p)) &&
    Array.isArray(detail.zones)&&detail.zones.length<=28&&detail.zones.every(z=>z&&['aerodrome','terminal'].includes(z.kind)&&Array.isArray(z.rings)&&z.rings.length>0&&z.rings.length<=12&&z.rings.every(validRing));
}
export const detailCounts=d=>Object.fromEntries(pointKinds.map(k=>[k,d?.points.filter(p=>p.kind===k).length||0]));
export const packLabel=a=>`${airportCode(a)} · ${a.name}`;
