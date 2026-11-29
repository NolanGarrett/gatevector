// Normalize a build-time QLever SPARQL TSV result; no traveler or network inputs.
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {airportByCode,coord} from '../src/airports.js';
const [tsv,loungeTsv,date,output='src/data/world-gates.json']=process.argv.slice(2);
if(!tsv || !loungeTsv || !/^\d{4}-\d{2}-\d{2}$/.test(date||''))throw Error('Usage: node scripts/build-world-gates.mjs GATES.tsv LOUNGES.tsv YYYY-MM-DD [OUTPUT.json]');
const source=await readFile(tsv);
const [header,...rows]=source.toString('utf8').trimEnd().split(/\r?\n/);
if(header!=='?ref\t?iata\t?pt'||rows.length>=50_000)throw Error('Wrong columns or query hit its limit');
const groups=new Map();
for(const line of rows){
  const [ref,code,wkt]=line.split('\t');let name,iata;
  try{name=JSON.parse(ref).trim().toUpperCase();iata=JSON.parse(code);}catch{continue;}
  const match=wkt?.match(/^POINT\((-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)\)$/);
  if(!match||!/^[\p{L}\p{N}][\p{L}\p{N} /.–-]{0,11}$/u.test(name)||!/^[A-Z]{3}$/.test(iata))continue;
  const a=airportByCode(iata),lon=Number(match[1]),lat=Number(match[2]);
  if(a?.iata!==iata||Math.abs(lat)>90||Math.abs(lon)>180)continue;
  const p=coord(a,lat,lon);if(Math.hypot(...p)>6200)continue;
  if(!groups.has(a.id))groups.set(a.id,[]);
  const known=groups.get(a.id);
  if(!known.some(([ref,x,y])=>ref===name&&Math.hypot(x-p[0],y-p[1])<32))known.push([name,...p]);
}
const data=Object.fromEntries([...groups].sort(([a],[b])=>a.localeCompare(b,'en')).map(([a,items])=>[a,items.sort((x,y)=>x[0].localeCompare(y[0],'en',{numeric:true})||x[1]-y[1]||x[2]-y[2]).slice(0,300)]));
const total=Object.values(data).reduce((n,v)=>n+v.length,0);
const rawSha256=createHash('sha256').update(source).digest('hex');
const loungeRaw=await readFile(loungeTsv);
const [loungeHeader,...loungeRows]=loungeRaw.toString('utf8').trimEnd().split(/\r?\n/);
if(loungeHeader!=='?name\t?iata\t?pt'||loungeRows.length>=10_000)throw Error('Wrong lounge columns or query hit its limit');
const lounges={};
for(const line of loungeRows){
  const [ref,code,wkt]=line.split('\t');let name,iata;
  try{name=JSON.parse(ref).replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,'').trim().slice(0,72);iata=JSON.parse(code);}catch{continue;}
  const m=wkt?.match(/^POINT\((-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)\)$/);
  const a=airportByCode(iata);if(!m||!name||!a||a.iata!==iata)continue;
  const lon=Number(m[1]),lat=Number(m[2]);if(Math.abs(lat)>90||Math.abs(lon)>180)continue;
  const p=coord(a,lat,lon);if(Math.hypot(...p)>6200)continue;
  const known=lounges[a.id]??=[];
  if(known.length<30&&!known.some(([n,x,y])=>n===name&&Math.hypot(x-p[0],y-p[1])<45))known.push([name,...p]);
}
const loungeSha256=createHash('sha256').update(loungeRaw).digest('hex');
await writeFile(output,JSON.stringify({retrieved:date,rawSha256,loungeSha256,data,lounges})+'\n');
console.log(`${rows.length} source rows; ${total} mapped gate points at ${groups.size} airports; ${Object.values(lounges).flat().length} mapped lounge points at ${Object.keys(lounges).length} airports`);
