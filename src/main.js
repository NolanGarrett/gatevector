import './style.css';
import { AppLocationAccuracy, OsEventTypeList, waitForEvenAppBridge } from '@evenrealities/even_hub_sdk';
import { applyUpdate, freshness, tripKey } from './flight.js';
import { lookupFlight, verifyAirLabs } from './provider.js';
import { classifyFix, makeRoute, routeTarget, seaStarts } from './wayfinding.js';
import { decodeTrips, encodeTrips, makeEnteredLeg, parseLegLines, MAX_LEGS, STORE_KEY } from './trips.js';
import { decodeGesture, drawMap, flightHud, glassRenderer, routeHud } from './hud.js';
import { airportMode } from './airport-mode.js';
import { itineraryMaps } from './itinerary-maps.js';
import { locationSession } from './location-session.js';
import { airportContext } from './journey.js';

const $=id=>document.getElementById(id);
const doc=()=>{try{return localStorage.getItem(STORE_KEY);}catch{return null;}};
let {legs,active,runtime}=decodeTrips(doc());
let bridge, sendGlass, bridgeStored=Promise.resolve(), revision=0, providerKey='', checking, view='flight', editing=null, pendingImport=[];
let verifying, verifiedKey=false, autoReads=0;

let starting='', destination='gate', step=0, routeIdentity='', diagramId='', diagramImage=null;
let watchWanted=false, locationRequest=0, phoneFix=null, hostVisible=true, initialized=false, seaPackRoute=false;
const routeInputs=['route-start','route-target','locate','watch'];
const option=(label,value)=>new Option(label,value);
$('route-start').append(...seaStarts.map(({id,label})=>option(label,id)));
const entered=()=>legs.find(l=>tripKey(l.trip)===active);
const current=()=>runtime.get(active) || entered();
const message=(id,text)=>{ if($(id).textContent!==text) $(id).textContent=text; };
const visible=()=>hostVisible&&!document.hidden;
const airports=airportMode({$,getBridge:()=>bridge,visible,onChange:render,showAirport:()=>{seaPackRoute=false;setView('airport');},openSea:()=>{seaPackRoute=true;clearRoute();setView('route');}});
const planned=itineraryMaps($,airports.detailFor,render);
const location=locationSession({getBridge:()=>initialized&&bridge,isVisible:visible,getMode:()=>airports.enabled()?'airport':watchWanted?'vicinity':'',
  onFix:(fix,mode)=>{if(mode==='airport')airports.observe(fix);if(watchWanted){phoneFix=fix;presentFix();}},
  onState:(s,mode)=>{if(mode==='airport')airports.setState(s);else if(s==='unavailable'){watchWanted=false;showWatch();message('location-status','Phone tracking is unavailable; consent or a fix may be missing.');}},
  onPause:()=>{airports.pause();phoneFix=null;locationRequest++;}
});
airports.sessionChanged.addEventListener('change',()=>location.sync());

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
    const values={...trip,gate:s.gate,scheduled:s.localTime,updated:s.estimateTime,updatedDay:s.estimateDay,destination:s.destination,
      arrivalGate:s.arrivalGate,arrivalDay:s.arrivalDay,arrivalTime:s.arrivalTime,journey:s.journey};
    for(const [k,v] of Object.entries(values)) form.elements[k].value=v||'';
  }
  if(focus) form.elements.number.focus();
}
function saveLeg(leg) {
  seaPackRoute=false;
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
  seaPackRoute=false;
  if(key===active || !legs.some(l=>tripKey(l.trip)===key)) return;
  stopCheck();active=key;clearRoute();persist();syncPicker();showForm(entered(),false);message('feedback','');render();
}
function setView(next,focus=false) {
  view=next;
  if(focus) $(`${next}-tab`).focus();
  render();
}
function getRoute(state) {
  const isSea=state?.trip.origin==='SEA'||seaPackRoute;
  const target=seaPackRoute&&['club-a1','club-a11'].includes(destination)?destination:routeTarget(state?.trip.origin==='SEA'?state:null,destination);
  const route=makeRoute(isSea?'SEA':null,starting,target);
  const id=route?.path.join('/') || '';
  if(id!==routeIdentity){routeIdentity=id;step=0;}
  const reason=!state&&!isSea ? 'Add a SEA departure leg in the Even App.' : !isSea ? 'Native routing covers SEA A/B only. Use your airport map.' :
    !target ? 'Gate missing, stale or outside SEA A/B coverage. Confirm with the airline or choose a Sky Club.' : 'In the Even App, choose a signed airside landmark you can see.';
  return {route,id,reason,isSea};
}
const signedSea=code=>seaPackRoute||code==='SEA'&&entered()?.trip.origin==='SEA'&&airportContext(legs,entered(),code,runtime).kind==='departure';
function render() {
  const state=current();
  const plannedCode=planned.sync(legs,entered(),runtime);
  const notice=state?.notice;
  // A new reassignment must be visible even if it arrived while navigating.
  const display=notice?'flight':view, routeView=display==='route',airportView=display==='airport';
  const {route,id,reason,isSea}=getRoute(state);
  for(const name of ['flight','route','airport']){
    const item=$(`${name}-tab`);item.setAttribute('aria-selected',String(display===name));item.tabIndex=display===name?0:-1;
  }
  $('instrument-view').setAttribute('aria-labelledby',`${display}-tab`);
  const seaView=routeView&&signedSea(plannedCode);
  const mapView=routeView&&!seaView;
  $('itinerary-controls').hidden=!routeView||seaPackRoute;
  $('itinerary-detail').hidden=!mapView;
  $('route-controls').hidden=!seaView;
  $('airport-controls').hidden=!airportView;
  $('official-map').hidden=Boolean(state && !isSea);
  $('previous').disabled=!route || step===0;
  $('next').disabled=!route || step===route.steps.length-1;
  for(const key of routeInputs) $(key).disabled=!isSea || (['watch','locate'].includes(key) && !bridge);
  $('refresh').disabled=!state || Boolean(checking||verifying);
  $('verify-provider').disabled=!providerKey||verifiedKey||Boolean(checking||verifying);
  $('ack').hidden=!notice;
  const airport=airports.render(legs,state,Boolean(bridge&&window.flutter_inappwebview),airportView);
  const chart=mapView?planned.render(legs,entered(),runtime,airports.hasPack()||airports.enabled()?'Airports':'Flight'):null;
  const lines=chart?chart.lines:airportView?airport.lines:routeView ? routeHud(state,route,step,reason,airports.hasPack()||airports.enabled()) : flightHud(state);
  for(const [i,name] of ['header','headline','body','footer'].entries()) message(`hud-${name}`,lines[i]);
  const preview=$('hud-map'), image=chart?.image;
  preview.hidden=!image;
  if(image){const uri=`data:image/png;base64,${image}`;if(preview.getAttribute('src')!==uri)preview.src=uri;}
  const canvas=$('map');canvas.hidden=!(seaView && route);
  if(seaView && route && id!==diagramId){drawMap(canvas,route.path);diagramImage=canvas.toDataURL('image/png').split(',')[1];diagramId=id;}
  sendGlass?.(chart|| (airportView?airport:{lines,image:seaView && route ? diagramImage : null,id:seaView ? id : ''}));
}
function stepBy(amount){if(!signedSea($('itinerary-airport').value)){planned.step(amount);return;}const {route}=getRoute(current());if(route){step=Math.max(0,Math.min(route.steps.length-1,step+amount));render();}}
function acknowledge(){const s=runtime.get(active);if(s?.notice){runtime.set(active,{...s,notice:null});persist();render();}}
function stopCheck(){checking?.abort();checking=undefined;}
function stopVerify(){if(verifying){verifying.abort();verifying=undefined;message('source-status','Verification paused. Choose Verify Free schedules access to retry.');}}
async function checkKey(){
  if(!providerKey||verifying||checking||verifiedKey)return;
  if(!navigator.onLine){message('source-status','Offline. Connect to run the one-request Free check.');return;}
  const job=new AbortController();verifying=job;message('source-status','Checking one current AirLabs schedule…');render();
  try{
    const result=await verifyAirLabs(providerKey,fetch,job.signal);
    if(verifying!==job)return;
    verifiedKey=true;
    message('source-status',!result.sample?'AirLabs accepted the key. No sample schedule was returned; gates and status are unverified.':
      `AirLabs key works for schedules. ${result.gate?'Gate reported':'No gate reported'}; ${result.status?'status reported':'no status reported'} in this sample. This does not verify your trip.`);
  }catch(e){if(verifying===job)message('source-status',e.message);}
  finally{if(verifying===job){verifying=undefined;render();}}
}
async function refresh(automatic=false) {
  if(!active || checking || verifying || automatic&&autoReads>=12) return;
  if(!providerKey){message('feedback','No AirLabs key. Edit the flight from Delta or airport signs; saved details work offline.');return;}
  if(automatic){autoReads++;if(autoReads>=12){$('auto').checked=false;$('auto').disabled=true;}}
  const before=active, controller=new AbortController();checking=controller;
  message('feedback','Checking AirLabs…');render();
  let update;
  try {const leg=entered();update=await lookupFlight({...leg.trip,destination:leg.snapshot.destination},providerKey,fetch,controller.signal);}
  catch (e) {update=e;}
  if(checking!==controller || before!==active || controller.signal.aborted) return;
  checking=undefined;
  const state=applyUpdate(current(),update);runtime.set(active,state);
  if(!(update instanceof Error))persist();
  message('feedback',state.error || (state.notice ? `Gate changed from ${state.notice.from} to ${state.notice.to}. Check airport signs.` :
    `AirLabs check complete.${!update.gate?' Departure gate not reported.':''}${!update.arrivalGate?' Arrival gate not reported.':''}${update.status==='unknown'?' Status not reported.':''}`));
  render();
}
function presentFix(){const f=classifyFix(phoneFix);message('location-status', f ? `${f.context} · ${f.latitude.toFixed(4)}, ${f.longitude.toFixed(4)} · ${f.accuracy ? `±${f.accuracy} m` : 'accuracy unknown'} · floor unknown` : 'No phone fix. Use a signed landmark.');}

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
const tabs=['flight','route','airport'];
for(const [i,key] of tabs.entries()){
  $(`${key}-tab`).onclick=()=>{if(key==='route')seaPackRoute=false;setView(key);};
  $(`${key}-tab`).addEventListener('keydown',e=>{if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){e.preventDefault();seaPackRoute=false;setView(tabs[e.key==='Home'?0:e.key==='End'?2:(i+(e.key==='ArrowRight'?1:2))%3],true);}});
}
$('route-start').onchange=e=>{starting=e.target.value;render();};
$('route-target').onchange=e=>{destination=e.target.value;render();};
$('next').onclick=()=>stepBy(1);$('previous').onclick=()=>stepBy(-1);$('refresh').onclick=()=>void refresh();$('ack').onclick=acknowledge;
$('verify-provider').onclick=()=>void checkKey();
$('connect').onsubmit=e=>{e.preventDefault();const field=$('provider-key');const value=field.value.trim();field.value='';if(!value){message('source-status','Enter your own AirLabs key.');return;}stopCheck();stopVerify();if(providerKey!==value)verifiedKey=false;providerKey=value;$('forget-key').disabled=false;$('auto').checked=false;$('auto').disabled=autoReads>=12;message('source-status',verifiedKey?'This session key has already passed the schedules check.':'Key set for this session only. Choose Verify Free schedules access to check it without using your trip.');render();};
$('forget-key').onclick=()=>{stopCheck();stopVerify();providerKey='';verifiedKey=false;for(const [k,s] of runtime){if(s.snapshot?.source==='provider')runtime.set(k,applyUpdate(s,Error('AirLabs disconnected')));}$('auto').checked=false;$('auto').disabled=true;$('forget-key').disabled=true;message('source-status','AirLabs is disconnected.');message('feedback','Last checked gates are stale; separately entered gates still work in itinerary maps.');render();};
$('locate').onclick=async()=>{const id=++locationRequest;message('location-status','Requesting phone location…');let fix;try{fix=await bridge.getAppLocation({accuracy:AppLocationAccuracy.Medium,timeoutMs:5000});}catch{/* unavailable */}if(id===locationRequest&&visible()){phoneFix=fix;presentFix();}};
$('watch').onclick=()=>{watchWanted=!watchWanted;showWatch();if(!watchWanted){phoneFix=null;locationRequest++;}message('location-status',watchWanted?'Waiting for an approximate fix…':'Vicinity display is off.');void location.sync();};

function visibility(force=false){if(!visible()){stopCheck();stopVerify();airports.pause();phoneFix=null;locationRequest++;message('location-status','No phone fix is retained when hidden.');}void location.sync(force);render();}
document.addEventListener('visibilitychange',()=>visibility());
window.addEventListener('pagehide',()=>{hostVisible=false;visibility();});
window.addEventListener('pageshow',event=>{if(event.persisted){hostVisible=true;visibility(true);}});
window.addEventListener('offline',()=>{stopCheck();stopVerify();for(const [k,s] of runtime){if(freshness(s)==='checked')runtime.set(k,applyUpdate(s,Error('Offline')));}message('feedback','Offline. Showing locally available details.');render();});
setInterval(()=>{if(providerKey&&$('auto').checked&&visible()&&navigator.onLine)void refresh(true);},180_000);
setInterval(()=>{if(visible()){render();if(phoneFix)presentFix();}},15_000);

syncPicker();showForm(entered(),false);render();
setTimeout(()=>{if(!bridge)message('bridge-status','Phone preview · waiting for the Even App bridge');},1500);
waitForEvenAppBridge().then(async b=>{
  bridge=b;const before=revision;
  const label=window.flutter_inappwebview?'Even App bridge connected':'Phone preview · native features require the Even App';
  sendGlass=glassRenderer(bridge,error=>message('bridge-status',error||label));
  message('bridge-status',label);
  bridge.onEvenHubEvent(event=>{
    const eventType=event.sysEvent?.eventType;
    if(eventType===OsEventTypeList.FOREGROUND_ENTER_EVENT){hostVisible=true;visibility(true);return;}
    if([OsEventTypeList.FOREGROUND_EXIT_EVENT,OsEventTypeList.ABNORMAL_EXIT_EVENT,OsEventTypeList.SYSTEM_EXIT_EVENT].includes(eventType)){hostVisible=false;visibility();return;}
    const gesture=decodeGesture(event);
    if(gesture==='tap'){if(current()?.notice)acknowledge();else setView(view==='flight'?'route':view==='route'&&(airports.hasPack()||airports.enabled())?'airport':'flight');}
    else if(gesture==='up' || gesture==='down'){if(view==='airport'&&!current()?.notice)airports.step(gesture==='up'?-1:1);else if(view==='route'&&!current()?.notice)stepBy(gesture==='up'?-1:1);else if(gesture==='up')void refresh();}
    else if(gesture==='exit'){watchWanted=false;showWatch();void location.sync();void bridge.shutDownPageContainer(1);}
  });
  render();
  try {
    const nativeData=decodeTrips(await bridge.getLocalStorage(STORE_KEY));
    if(before===revision && !doc() && nativeData.legs.length){({legs,active,runtime}=nativeData);syncPicker();showForm(entered(),false);}
    else if(doc()) persist();
  }catch{/* WebView local storage remains available on a normal install. */}
  await airports.restore();
  initialized=true;void location.sync();render();
}).catch(()=>message('bridge-status','Phone preview · Even App bridge is unavailable'));
