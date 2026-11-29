import './style.css';
import { AppLocationAccuracy, waitForEvenAppBridge } from '@evenrealities/even_hub_sdk';
import { applyUpdate, freshness, tripKey } from './flight.js';
import { lookupFlight } from './provider.js';
import { classifyFix, makeRoute, routeTarget, seaStarts } from './wayfinding.js';
import { decodeTrips, encodeTrips, makeEnteredLeg, parseLegLines, MAX_LEGS, STORE_KEY } from './trips.js';
import { decodeGesture, drawMap, flightHud, glassRenderer, routeHud } from './hud.js';

const $=id=>document.getElementById(id);
const doc=()=>{try{return localStorage.getItem(STORE_KEY);}catch{return null;}};
let {legs,active,runtime}=decodeTrips(doc());
let bridge, sendGlass, bridgeStored=Promise.resolve(), revision=0, providerKey='', checking, view='flight', editing=null, pendingImport=[];

let starting='', destination='gate', step=0, routeIdentity='', diagramId='', diagramImage=null;
let watchWanted=false, watchLive=false, unsubLocation, watchWork=Promise.resolve(), locationRequest=0, phoneFix=null;
const routeInputs=['route-start','route-target','locate','watch'];
const option=(label,value)=>new Option(label,value);
$('route-start').append(...seaStarts.map(({id,label})=>option(label,id)));
const entered=()=>legs.find(l=>tripKey(l.trip)===active);
const current=()=>runtime.get(active) || entered();
const message=(id,text)=>{ if($(id).textContent!==text) $(id).textContent=text; };

function persist() {
  revision++;
  const value=encodeTrips(legs,active,runtime);
  try{localStorage.setItem(STORE_KEY,value);}catch{message('form-feedback','Browser storage is unavailable.');}
  if(bridge) {
    const save=async()=>{if(!await bridge.setLocalStorage(STORE_KEY,value)) throw Error();};
    bridgeStored=bridgeStored.then(save).catch(()=>message('form-feedback','Even App storage did not accept the save.'));
  }
}
function syncPicker() {
  $('trips').replaceChildren(...(legs.length ? legs.map(({trip})=>option(`${trip.number} · ${trip.origin} · ${trip.day}`,tripKey(trip))) : [option('No saved legs','')]));
  $('trips').value=active || '';
  $('edit').disabled=$('remove').disabled=!active;
}
function clearRoute() {starting='';step=0;routeIdentity='';$('route-start').value='';}
function showForm(leg=null, focus=true) {
  const form=$('trip-form');form.reset();editing=leg ? tripKey(leg.trip) : null;
  message('form-title',leg ? 'Edit flight details' : 'Add flight details');message('form-feedback','');
  if(leg) {
    const {trip,snapshot:s}=leg;
    const values={...trip,gate:s.gate,scheduled:s.localTime,updated:s.estimateTime,updatedDay:s.estimateDay,destination:s.destination};
    for(const [k,v] of Object.entries(values)) form.elements[k].value=v||'';
  }
  if(focus) form.elements.number.focus();
}
function saveLeg(leg) {
  const key=tripKey(leg.trip);
  if(editing && editing!==key && legs.some(x=>tripKey(x.trip)===key)) throw Error('This flight leg already exists. Edit that leg instead.');
  const index=legs.findIndex(x=>tripKey(x.trip)===(editing||key));
  if(index<0 && legs.length>=MAX_LEGS) throw Error('Remove a leg before adding another (20 maximum).');
  if(index<0) legs.push(leg); else legs[index]=leg;
  stopCheck(); runtime.delete(editing);runtime.delete(key);
  if(active!==key) clearRoute();
  active=key;persist();syncPicker();showForm(leg,false);render();
}
function selectLeg(key) {
  if(key===active || !legs.some(l=>tripKey(l.trip)===key)) return;
  stopCheck();active=key;clearRoute();persist();syncPicker();showForm(entered(),false);message('feedback','');render();
}
function setView(next,focus=false) {
  view=next;
  if(focus) $(`${next}-tab`).focus();
  render();
}
function getRoute(state) {
  const isSea=state?.trip.origin==='SEA';
  const target=routeTarget(state,destination);
  const route=makeRoute(isSea?'SEA':null,starting,target);
  const id=route?.path.join('/') || '';
  if(id!==routeIdentity){routeIdentity=id;step=0;}
  const reason=!state ? 'Add a SEA departure leg in the Even App.' : !isSea ? 'Native routing covers SEA A/B only. Use your airport map.' :
    !target ? 'Gate missing, stale or outside SEA A/B coverage. Confirm with the airline or choose a Sky Club.' : 'In the Even App, choose a signed airside landmark you can see.';
  return {route,id,reason,isSea};
}
function render() {
  const state=current();
  const notice=state?.notice;
  // A new reassignment must be visible even if it arrived while navigating.
  const routeView=view==='route' && !notice;
  const {route,id,reason,isSea}=getRoute(state);
  $('flight-tab').setAttribute('aria-selected',String(!routeView)); $('flight-tab').tabIndex=routeView?-1:0;
  $('route-tab').setAttribute('aria-selected',String(routeView)); $('route-tab').tabIndex=routeView?0:-1;
  $('instrument-view').setAttribute('aria-labelledby',routeView?'route-tab':'flight-tab');
  $('route-controls').hidden=!routeView;
  $('official-map').hidden=Boolean(state && !isSea);
  $('previous').disabled=!route || step===0;
  $('next').disabled=!route || step===route.steps.length-1;
  for(const key of routeInputs) $(key).disabled=!isSea || (['watch','locate'].includes(key) && !bridge);
  $('refresh').disabled=!state || Boolean(checking);
  $('ack').hidden=!notice;
  const lines=routeView ? routeHud(state,route,step,reason) : flightHud(state);
  for(const [i,name] of ['header','headline','body','footer'].entries()) message(`hud-${name}`,lines[i]);
  const canvas=$('map');canvas.hidden=!(routeView && route);
  if(routeView && route && id!==diagramId){drawMap(canvas,route.path);diagramImage=canvas.toDataURL('image/png').split(',')[1];diagramId=id;}
  sendGlass?.({lines,image:routeView && route ? diagramImage : null,id:routeView ? id : ''});
}
function stepBy(amount){const {route}=getRoute(current());if(route){step=Math.max(0,Math.min(route.steps.length-1,step+amount));render();}}
function acknowledge(){const s=runtime.get(active);if(s?.notice){runtime.set(active,{...s,notice:null});persist();render();}}
function stopCheck(){checking?.abort();checking=undefined;}
async function refresh() {
  if(!active || checking) return;
  if(!providerKey){message('feedback','No AirLabs key. Edit the flight from Delta or airport signs; saved details work offline.');return;}
  const before=active, controller=new AbortController();checking=controller;
  message('feedback','Checking AirLabs…');render();
  let update;
  try {update=await lookupFlight(entered().trip,providerKey,fetch,controller.signal);}
  catch (e) {update=e;}
  if(checking!==controller || before!==active || controller.signal.aborted) return;
  checking=undefined;
  const state=applyUpdate(current(),update);runtime.set(active,state);
  if(!(update instanceof Error))persist();
  message('feedback',state.error || (state.notice ? `Gate changed from ${state.notice.from} to ${state.notice.to}. Check airport signs.` : 'AirLabs check complete.'));
  render();
}
function presentFix(){const f=classifyFix(phoneFix);message('location-status', f ? `${f.context} · ${f.latitude.toFixed(4)}, ${f.longitude.toFixed(4)} · ${f.accuracy ? `±${f.accuracy} m` : 'accuracy unknown'} · floor unknown` : 'No phone fix. Use a signed landmark.');}
function reconcileWatch(){
  watchWork=watchWork.then(async()=>{
    const wanted=watchWanted && !document.hidden && Boolean(bridge);
    if(wanted&&!watchLive){
      unsubLocation=bridge.onAppLocationChanged(fix=>{if(watchWanted&&!document.hidden){phoneFix=fix;presentFix();}});
      try {watchLive=await bridge.startAppLocationUpdates({accuracy:AppLocationAccuracy.Medium,intervalMs:4000,distanceFilter:15});}
      catch {watchLive=false;}
      if(!watchLive){unsubLocation();unsubLocation=null;watchWanted=false;showWatch();message('location-status','Phone tracking is unavailable; consent or a fix may be missing.');}
    }else if(!wanted&&watchLive){unsubLocation?.();unsubLocation=null;watchLive=false;try{await bridge.stopAppLocationUpdates();}catch{/* host may be suspended */}}
  });
}
function showWatch(){$('watch').setAttribute('aria-pressed',String(watchWanted));message('watch',watchWanted?'Stop tracking':'Track vicinity');}

$('trip-form').addEventListener('submit',e=>{e.preventDefault();try{saveLeg(makeEnteredLeg(Object.fromEntries(new FormData(e.currentTarget))));message('form-feedback','Leg saved locally.');}catch(err){message('form-feedback',err.message);}});
$('trips').addEventListener('change',e=>selectLeg(e.target.value));
$('add').onclick=()=>showForm();$('edit').onclick=()=>showForm(entered());
$('remove').onclick=()=>{if(!active || !confirm('Remove the selected leg from this device?'))return;stopCheck();runtime.delete(active);legs=legs.filter(x=>tripKey(x.trip)!==active);active=legs[0]?tripKey(legs[0].trip):null;clearRoute();persist();syncPicker();showForm(entered(),false);message('feedback','Leg removed from this device.');render();};
$('preview').onclick=()=>{
  const {legs:found,rejected}=parseLegLines($('paste').value);$('paste').value='';pendingImport=found;
  $('review-list').replaceChildren(...found.map(({trip,snapshot:s})=>Object.assign(document.createElement('li'),{textContent:`${trip.number} · ${trip.origin}${s.destination ? ` to ${s.destination}` : ''} · ${trip.day}${s.localTime ? ` · ${s.localTime}` : ''}${s.gate ? ` · ${s.gate}` : ''}`})));
  $('save-import').disabled=!found.length;message('import-feedback',`${found.length} leg(s) ready to review; ${rejected} line(s) ignored. Existing legs are not overwritten.`);
};
$('save-import').onclick=()=>{
  const keys=new Set(legs.map(l=>tripKey(l.trip)));const added=pendingImport.filter(l=>!keys.has(tripKey(l.trip))).slice(0,MAX_LEGS-legs.length);
  if(added.length){legs.push(...added);active ||= tripKey(added[0].trip);persist();syncPicker();showForm(entered(),false);render();}
  pendingImport=[];$('review-list').replaceChildren();$('save-import').disabled=true;message('import-feedback',`${added.length} new leg(s) saved locally.`);
};
$('flight-tab').onclick=()=>setView('flight');$('route-tab').onclick=()=>setView('route');
for(const key of ['flight','route']) $(`${key}-tab`).addEventListener('keydown',e=>{if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){e.preventDefault();setView(e.key==='Home'?'flight':e.key==='End'?'route':key==='flight'?'route':'flight',true);}});
$('route-start').onchange=e=>{starting=e.target.value;render();};
$('route-target').onchange=e=>{destination=e.target.value;render();};
$('next').onclick=()=>stepBy(1);$('previous').onclick=()=>stepBy(-1);$('refresh').onclick=refresh;$('ack').onclick=acknowledge;
$('connect').onsubmit=e=>{e.preventDefault();const field=$('provider-key');const value=field.value.trim();field.value='';if(!value){message('source-status','Enter your own AirLabs key.');return;}stopCheck();providerKey=value;$('forget-key').disabled=false;$('auto').disabled=false;message('source-status','Key set for this session only. Use Check flight now to test it.');render();};
$('forget-key').onclick=()=>{stopCheck();providerKey='';for(const [k,s] of runtime){if(s.snapshot?.source==='provider')runtime.set(k,applyUpdate(s,Error('AirLabs disconnected')));}$('auto').checked=false;$('auto').disabled=true;$('forget-key').disabled=true;message('source-status','AirLabs is disconnected.');message('feedback','Any last checked details are stale. Edit from official information to use traveler-entered details again.');render();};
$('locate').onclick=async()=>{const id=++locationRequest;message('location-status','Requesting phone location…');let fix;try{fix=await bridge.getAppLocation({accuracy:AppLocationAccuracy.Medium,timeoutMs:5000});}catch{/* unavailable */}if(id===locationRequest&&!document.hidden){phoneFix=fix;presentFix();}};
$('watch').onclick=()=>{watchWanted=!watchWanted;showWatch();if(!watchWanted){phoneFix=null;locationRequest++;}message('location-status',watchWanted?'Waiting for an approximate fix…':'Location is off.');reconcileWatch();};

document.addEventListener('visibilitychange',()=>{if(document.hidden){stopCheck();phoneFix=null;locationRequest++;message('location-status','No phone fix is retained when hidden.');}reconcileWatch();render();});
window.addEventListener('offline',()=>{stopCheck();for(const [k,s] of runtime){if(freshness(s)==='checked')runtime.set(k,applyUpdate(s,Error('Offline')));}message('feedback','Offline. Showing locally available details.');render();});
setInterval(()=>{if(providerKey&&$('auto').checked&&!document.hidden&&navigator.onLine)void refresh();},180_000);
setInterval(()=>{if(!document.hidden){render();if(phoneFix)presentFix();}},15_000);

syncPicker();showForm(entered(),false);render();
setTimeout(()=>{if(!bridge)message('bridge-status','Phone preview · waiting for the Even App bridge');},1500);
waitForEvenAppBridge().then(async b=>{
  bridge=b;const before=revision;
  sendGlass=glassRenderer(bridge,error=>message('bridge-status',error));
  message('bridge-status','Even App bridge connected');
  bridge.onEvenHubEvent(event=>{
    const gesture=decodeGesture(event);
    if(gesture==='tap'){if(current()?.notice)acknowledge();else setView(view==='flight'?'route':'flight');}
    else if(gesture==='up' || gesture==='down'){if(view==='route'&&!current()?.notice)stepBy(gesture==='up'?-1:1);else if(gesture==='up')void refresh();}
    else if(gesture==='exit'){watchWanted=false;showWatch();reconcileWatch();void bridge.shutDownPageContainer(1);}
  });
  render();
  try {
    const nativeData=decodeTrips(await bridge.getLocalStorage(STORE_KEY));
    if(before===revision && !doc() && nativeData.legs.length){({legs,active,runtime}=nativeData);syncPicker();showForm(entered(),false);}
    else if(doc()) persist();
  }catch{/* WebView local storage remains available on a normal install. */}
  render();
}).catch(()=>message('bridge-status','Phone preview · Even App bridge is unavailable'));
