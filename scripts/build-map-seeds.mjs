// Build-time only. Each requested airport is an independent <=9 tile area, fetched with an identifying User-Agent.
import {readFile,writeFile} from 'node:fs/promises';
import {airportByCode} from '../src/airports.js';
import {TILEJSON,selectTileTemplate,tileNeighborhood,tileURL,tileItems,airportDetail,validDetail} from '../src/pack-maps.js';

const argv=process.argv.slice(2);
const output=argv[0], codes=argv.slice(1);
if(!output || !codes.length)throw Error('Usage: node scripts/build-map-seeds.mjs OUTPUT APT [APT ...]');
const headers={'User-Agent':'GateVector-MapSeed/0.2 (https://github.com/NolanGarrett/gatevector)'};
const get=async url=>{
  const res=await fetch(url,{headers,redirect:'error',signal:AbortSignal.timeout(16000)});
  if(!res.ok)throw Error(`${res.status} from ${url}`);
  return res;
};
const template=selectTileTemplate(await (await get(TILEJSON)).json());
if(!template)throw Error('Unexpected TileJSON URL');
const snapshot=template.match(/\d{8}_\d{6}/)[0];
const out=JSON.parse(await readFile(output,'utf8').catch(err=>{if(err.code==='ENOENT')return '{}';throw err;}));
const tiles=new Map();
for(const code of codes){
  const a=airportByCode(code);if(!a)throw Error(`Unknown airport ${code}`);
  const jobs=tileNeighborhood(a), items=[];let size=0;
  for(let i=0;i<jobs.length;i+=3){
    items.push(...await Promise.all(jobs.slice(i,i+3).map(async c=>{
      const [z,x,y]=c;const url=tileURL(template,c);
      let bytes=tiles.get(url);
      if(!bytes){bytes=new Uint8Array(await (await get(url)).arrayBuffer());tiles.set(url,bytes);}
      size+=bytes.length;if(size>10_000_000)throw Error('Map seed exceeded download cap');
      return tileItems(a,{bytes,z,x,y});
    })));
  }
  const detail=airportDetail(a,items,'OpenFreeMap / OpenStreetMap',snapshot);
  if(!validDetail(detail)||!(detail.points.length||detail.zones.length))throw Error(`Empty or invalid airport detail: ${code}`);
  out[a.id]=detail;
  console.log(code,a.id,`${size} bytes`,detail.points.reduce((n,p)=>(n[p.kind]=(n[p.kind]||0)+1,n),{}),`${detail.zones.length} mapped areas`);
  await writeFile(output,JSON.stringify(out)+'\n');
}
