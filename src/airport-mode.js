import seeds from './data/map-seeds.json' with {type:'json'};
import world from './data/world-gates.json' with {type:'json'};
import {arrivalDetector,airportByCode,airportById,airportCode,basicPack} from './airports.js';
import {fetchBoundary} from './pack-maps.js';
import {airportStorage,MAX_PACKS} from './airport-store.js';
import {bucketFix,drawAirport,namedPoint,viewAirport} from './airport-display.js';
import {freshness} from './flight.js';

const DAY=86_400_000, MIN_RETRY=2*60*60*1000;
const sourceDate=s=>s&&/^\d{8}_\d{6}$/.test(s)?`${s.slice(0,4)}-${s.slice(4,6)}-${s.slice(6,8)}`:s?.slice(0,10);
const evidenceText={waiting:'Waiting for fresh phone fixes…',unavailable:'Location unavailable or permission denied. Check Even App permissions or open a pack manually.',
  outside:'No airport confirmed near this fix.',boundary:'Near an airport boundary. Keep GateVector open or confirm the airport below.',
  ambiguous:'More than one airport fits. Confirm the airport below.',unreliable:'No fresh precise fix. Approximate or stale location cannot confirm arrival.',
  moving:'Moving too quickly or airborne. Waiting for a settled fix.',dwell:'Airport candidate found. Checking independent fixes before switching.',here:'Airport detected. Pack available offline.'};
const isFresh=(row,detail,now=Date.now())=>{
  const date=row?.mappedAt||Date.parse(sourceDate(detail?.asOf)||'');
  return Number.isFinite(date)&&date>0&&now-date<30*DAY;
};
export function airportMode({$,getBridge,visible,onChange,showAirport,openSea}){
  const message=(id,text)=>{if($(id).textContent!==text)$(id).textContent=text;};
  const storage=airportStorage(getBridge,()=>message('pack-storage','Even App storage could not save this pack. Keep the app open to use it.'));
  let state=storage.initial(), changed=0, position=null, result=null, stage=0, focus=null, verified=false, status='waiting', mapStatus='', prefetch=null;
  let mapKey='', image=null;
  const details=new Map(), baked=new Map(), attempts=new Map();let fetching=null,lastRequest=0;
  const lookup=id=>{
    if(details.has(id))return details.get(id);
    const seed=seeds[id],gates=world.data[id]||[],lounges=world.lounges[id]||[];
    if(!(seed||gates.length||lounges.length))return null;
    if(!baked.has(id)){
      const points=[...(seed?.points||[])];
      for(const [kind,items] of [['gate',gates],['lounge',lounges]])for(const [name,x,y] of items){
        if(points.length>=360)break;
        if(!points.some(p=>p.kind===kind&&p.name.toUpperCase()===name.toUpperCase()&&Math.hypot(p.p[0]-x,p.p[1]-y)<65))points.push({kind,name,p:[x,y]});
      }
      baked.set(id,{source:seed?.source||'QLever / OpenStreetMap',asOf:seed?.asOf||'2026-09-21',points,zones:seed?.zones||[]});
    }
    return baked.get(id);
  };
  const detector=arrivalDetector({detailFor:lookup});
  const row=id=>state.packs.find(p=>p.id===id);
  const active=()=>airportById(state.selected);
  const save=()=>{changed++;storage.save(state);};
  const read=async value=>{
    try{const data=await storage.read(value);if(data&&row(value.id)===value&&!details.has(value.id)){details.set(value.id,data);onChange();}}catch{/* fall back to bundled profile */}
  };
  async function restore(){
    const before=changed;
    try{const saved=await storage.restore();if(saved&&changed===before){state=saved;storage.save(state);}}catch{/* browser preview backup */}
    for(const pack of state.packs)if(pack.blocks)void read(pack);
    if(state.selected)showAirport();else onChange();
  }
  function find(a){
    let value=row(a.id);
    if(!value){
      value={id:a.id,blocks:0,mappedAt:0};state.packs.unshift(value);
      if(state.packs.length>MAX_PACKS){const old=state.packs.pop();storage.drop(old);details.delete(old.id);}
    }
    return value;
  }
  function openAirport(a){
    const saved=find(a);
    if(state.selected!==a.id){stage=0;focus=null;verified=false;mapStatus='';mapKey='';}
    state.selected=a.id;
    state.packs=[saved,...state.packs.filter(r=>r.id!==a.id)];
    if(saved.blocks&&!details.has(a.id))void read(saved);
    save();showAirport();
    if(!saved.blocks&&details.has(a.id))storeMap(a,details.get(a.id));
    void enrich(a);
  }
  function storeMap(a,data){
    const value=row(a.id);if(!value)return;
    const staged=storage.stage(value,data);
    if(staged){state.packs=state.packs.map(r=>r===value?staged:r);save();}
    else message('pack-storage','This map is too large to cache. The basic pack remains available offline.');
  }
  function abortMap(){fetching?.controller.abort();}
  const hasFreshBoundary=(a,detail=lookup(a.id))=>detail?.zones.some(z=>z.kind==='aerodrome')&&isFresh(row(a.id),detail);
  async function enrich(a,{manual=false}={}){
    if(!state.downloads||!visible()||!navigator.onLine||fetching||(!state.auto&&!manual))return;
    const now=Date.now();
    if(hasFreshBoundary(a)||now-lastRequest<60_000||now-(attempts.get(a.id)||0)<MIN_RETRY)return;
    if(attempts.size>=24)attempts.delete(attempts.keys().next().value);
    attempts.set(a.id,now);lastRequest=now;
    const controller=new AbortController(), job={controller};fetching=job;
    const timer=setTimeout(()=>controller.abort(),17_000);
    if(a.id===state.selected){mapStatus='Checking for publicly mapped details…';onChange();}
    try{
      const zones=await fetchBoundary(a,{signal:controller.signal});
      if(controller.signal.aborted||!visible()||!state.downloads||(!state.auto&&!manual))return;
      const current=lookup(a.id);
      if(!zones.length){
        if(a.id===state.selected)mapStatus='No improved community detail found; kept existing data.';
        return;
      }
      const data={source:'QLever / OpenStreetMap',asOf:current?.asOf||null,points:current?.points||[],zones:[...zones,...(current?.zones||[]).filter(z=>z.kind==='terminal')].slice(0,28)};
      if(details.size>=MAX_PACKS+5){const key=[...details.keys()].find(id=>!row(id));if(key)details.delete(key);}
      details.set(a.id,data);storeMap(a,data);
      if(a.id===state.selected){focus=null;verified=false;mapStatus='Public community details available offline.';}
    }catch{
      if(a.id===state.selected)mapStatus=controller.signal.aborted?'Map download paused; kept the offline pack.':'Map source unavailable; kept the offline pack.';
    }finally{clearTimeout(timer);if(fetching===job)fetching=null;onChange();}
  }
  function observe(fix){
    if(!state.auto)return;
    const r=detector.observe(fix);
    if(r.status==='duplicate')return;
    result=r;status=r.status;position=r.status==='here'?r.fix:null;
    if(r.arrived){prefetch=null;openAirport(r.arrived);return;}
    const candidate=r.status==='dwell'?r.airport:r.status==='boundary'?r.choices[0]:null;
    if(candidate){
      if(!prefetch||prefetch.id!==candidate.id||r.fix.timestamp-prefetch.first>60_000)prefetch={id:candidate.id,first:r.fix.timestamp};
      else if(r.fix.timestamp-prefetch.first>=9500)void enrich(candidate);
    }else prefetch=null;
    onChange();
  }
  function pause(){detector.pause();position=result=prefetch=null;status='waiting';abortMap();}
  function setState(s){status=s;onChange();}
  function trackMatch(a,trips,stateNow){
    if(!a.iata)return null;
    const matching=x=>x?.trip.origin===a.iata || x?.snapshot?.destination===a.iata;
    const current=matching(stateNow)?stateNow:trips.find(matching);
    if(!current)return null;
    const arrival=current.trip.origin!==a.iata;
    const gate=!arrival&&['checked','entered'].includes(freshness(current))?current.snapshot?.gate:null;
    return {number:current.trip.number,arrival,gate};
  }
  function render(trips,stateNow,enabled,show){
    const a=active(), pack=a?{...basicPack(a),detail:lookup(a.id)}:null;
    const blocked=!enabled;
    $('enable-airport').disabled=blocked;
    message('enable-airport',state.auto?'Disable automatic airport mode':'Enable automatic airport mode');
    $('enable-airport').setAttribute('aria-pressed',String(state.auto));
    $('download-maps').checked=state.downloads;
    const notice=blocked?'Open in the Even App for phone location.':!state.auto?'Automatic mode is off. Find an airport by code.':evidenceText[status]||evidenceText.waiting;
    message('airport-status',notice);
    const options=result?.choices||[];
    const choices=$('airport-candidates'), candidateKey=options.map(x=>x.id).join('/');
    if(choices.dataset.key!==candidateKey){choices.dataset.key=candidateKey;choices.replaceChildren(...options.map(c=>{
      const b=document.createElement('button');b.type='button';b.textContent=`Confirm ${airportCode(c)} airport`;b.onclick=()=>openAirport(c);return b;
    }));}
    const select=$('saved-packs'), signature=state.packs.map(r=>r.id).join('/');
    if(select.dataset.key!==signature){select.dataset.key=signature;select.replaceChildren(new Option('Choose a saved pack',''),...state.packs.map(r=>{const x=airportById(r.id);return new Option(`${airportCode(x)} · ${x.name}`,x.id);}));}
    select.value=a?.id||'';
    $('remove-pack').disabled=!a;
    $('open-sea-route').hidden=a?.iata!=='SEA';
    const data=pack?.detail, hasCommunity=Boolean(data?.points.length||data?.zones.length);
    message('pack-source',a?(hasCommunity?`${data.source} · ${sourceDate(data.asOf)?`landmarks ${sourceDate(data.asOf)}`:'source date unavailable'}${row(a.id)?.mappedAt?` · boundary retrieved ${new Date(row(a.id).mappedAt).toISOString().slice(0,10)}`:''}. Partial coverage, not a floor map.`:'Basic offline profile from OurAirports. Gate, terminal and lounge coverage unavailable.'):'No pack selected.');
    message('pack-map-status',mapStatus);
    $('osm-credit').hidden=!hasCommunity;
    $('download-pack-map').disabled=!a||!state.downloads||!visible()||Boolean(fetching);
    let chosen=$('pack-landmark');
    if(chosen._points!==data?.points){
      chosen._points=data?.points;chosen.replaceChildren(new Option('Select a mapped landmark',''),...(data?.points||[]).map((pt,i)=>new Option(namedPoint(pt),String(i))));
    }
    if(chosen.value!==String(data?.points.indexOf(focus))){const i=data?.points.indexOf(focus)??-1;chosen.value=i>=0?String(i):'';}
    chosen.disabled=!data?.points.length;
    $('confirm-landmark').disabled=!focus||verified;
    message('landmark-status',verified?'Sign confirmed for this session. Floor and walking route are not inferred.':'');
    const canvas=$('airport-map');
    if(!show){canvas.hidden=true;return null;}
    const recent=a&&position&&result?.airport?.id===a.id&&Date.now()-position.timestamp<=25_000?bucketFix(a,position):null;
    const content=viewAirport(pack,{stage,match:a&&trackMatch(a,trips,stateNow),fix:recent,focus,notice,verified});
    const key=a&&JSON.stringify([a.id,data?.source,data?.asOf,row(a.id)?.mappedAt,content.p?.p,recent]);
    if(key!==mapKey){
      mapKey=key;image=pack&&drawAirport(canvas,pack,recent,content.p)?canvas.toDataURL('image/png').split(',')[1]:null;
    }
    canvas.hidden=!image;
    return {lines:content.lines,image,id:`airport:${key}`};
  }
  const sessionChanged=new EventTarget(); // only for coordinating the single native watcher
  $('enable-airport').onclick=()=>{
    state.auto=!state.auto;if(!state.auto)pause();save();sessionChanged.dispatchEvent(new Event('change'));onChange();
  };
  $('download-maps').onchange=e=>{state.downloads=e.target.checked;if(!state.downloads)abortMap();save();onChange();};
  $('airport-code-form').onsubmit=e=>{
    e.preventDefault();const a=airportByCode($('airport-code').value);
    if(a){message('airport-form-status','');openAirport(a);}else message('airport-form-status','Airport not in this snapshot. Try its IATA or ICAO code.');
  };
  $('saved-packs').onchange=e=>{const a=airportById(e.target.value);if(a)openAirport(a);};
  $('download-pack-map').onclick=()=>{const a=active();if(a){if(!navigator.onLine)message('pack-map-status','Offline. Existing map stays available.');else if(hasFreshBoundary(a))message('pack-map-status','This pack already has a recent airport boundary.');else if(Date.now()-(attempts.get(a.id)||0)<MIN_RETRY||Date.now()-lastRequest<60_000)message('pack-map-status','Map requests are limited. Try again later.');else void enrich(a,{manual:true});}};
  $('remove-pack').onclick=()=>{
    const a=active(),saved=a&&row(a.id);if(!saved)return;
    storage.drop(saved);details.delete(a.id);state.packs=state.packs.filter(r=>r!==saved);
    state.selected=state.packs[0]?.id||null;mapStatus='';mapKey='';image=null;stage=0;focus=null;verified=false;save();onChange();
  };
  $('pack-landmark').onchange=e=>{focus=e.target.value?lookup(state.selected)?.points[Number(e.target.value)]:null;verified=false;stage=2;onChange();};
  $('confirm-landmark').onclick=()=>{if(focus){verified=true;stage=2;onChange();}};
  $('open-sea-route').onclick=openSea;
  function step(n){stage+=n;onChange();}
  $('airport-prev').onclick=()=>step(-1);$('airport-next').onclick=()=>step(1);
  return {detailFor:lookup,enabled:()=>state.auto,hasPack:()=>Boolean(active()),restore,render,observe,pause,setState,step,sessionChanged};
}
