import {airportById} from './airports.js';
import {validDetail} from './pack-maps.js';

export const AIRPORT_STORE='gatevector.airports.v1';
const LIMIT=12, BLOCK=32_000, MAX_BLOCKS=8;
export const MAX_PACKS=LIMIT;
const empty=()=>({auto:false,downloads:true,selected:null,packs:[]});
export function decodeAirportStore(raw){
  try{
    const s=JSON.parse(raw);if(!s||s.version!==1||!Array.isArray(s.packs))return null;
    const seen=new Set(), packs=[];
    for(const row of s.packs.slice(0,LIMIT)){
      if(!row||!airportById(row.id)||seen.has(row.id))continue;
      seen.add(row.id);
      packs.push({id:row.id,blocks:Number.isInteger(row.blocks)&&row.blocks>0&&row.blocks<=MAX_BLOCKS?row.blocks:0,
        mappedAt:Number.isFinite(row.mappedAt)&&row.mappedAt>0&&row.mappedAt<=8.64e15?row.mappedAt:0});
    }
    return {auto:s.auto===true,downloads:s.downloads!==false,selected:seen.has(s.selected)?s.selected:null,packs};
  }catch{return null;}
}
const encode=s=>JSON.stringify({version:1,...s});
const partKey=(id,i)=>`${AIRPORT_STORE}.${id}.${i}`;
export function airportStorage(getBridge,onFailure){
  const localGet=k=>{try{return localStorage.getItem(k);}catch{return null;}};
  const localSet=(k,v)=>{try{v?localStorage.setItem(k,v):localStorage.removeItem(k);return true;}catch{return false;}};
  let pipe=Promise.resolve();
  const native=async(k,v)=>{const b=getBridge();if(!b||!await b.setLocalStorage(k,v))throw Error();};
  const enqueue=fn=>{pipe=pipe.then(fn).catch(()=>onFailure());return pipe;};
  return {
    initial:()=>decodeAirportStore(localGet(AIRPORT_STORE))||empty(),
    async restore(){const b=getBridge();if(!b)return null;return decodeAirportStore(await b.getLocalStorage(AIRPORT_STORE));},
    save(state){const value=encode(state);if(!localSet(AIRPORT_STORE,value)&&!getBridge())onFailure();if(getBridge())enqueue(()=>native(AIRPORT_STORE,value));},
    async read(row){
      const parse=parts=>{try{const d=JSON.parse(parts.join(''));return validDetail(d)?d:null;}catch{return null;}};
      if(!row.blocks)return null;
      const keys=Array.from({length:row.blocks},(_,i)=>partKey(row.id,i));
      const local=parse(keys.map(localGet));if(local)return local;
      const b=getBridge();if(!b)return null;
      const parts=await Promise.all(keys.map(k=>b.getLocalStorage(k)));
      const result=parse(parts);if(result)keys.forEach((k,i)=>localSet(k,parts[i]));
      return result;
    },
    // Put map chunks ahead of the index write in the same bridge queue.
    stage(row,detail){
      const value=JSON.stringify(detail), blocks=Math.ceil(value.length/BLOCK);
      if(!blocks||blocks>MAX_BLOCKS||!validDetail(detail))return null;
      for(let i=0;i<Math.max(blocks,row.blocks);i++){
        const k=partKey(row.id,i),v=value.slice(i*BLOCK,(i+1)*BLOCK);
        if(!localSet(k,v)&&!getBridge())onFailure();
        if(getBridge())enqueue(()=>native(k,v));
      }
      return {id:row.id,blocks,mappedAt:Date.now()};
    },
    drop(row){for(let i=0;i<row.blocks;i++){
      const k=partKey(row.id,i);localSet(k,'');if(getBridge())enqueue(()=>native(k,''));
    }}
  };
}
