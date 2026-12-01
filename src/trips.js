import { gateCode, makeTrip, manualSnapshot, tripKey } from './flight.js';
export const STORE_KEY = 'gatevector:local-trips:v1';
export const MAX_LEGS = 20;

const knownStatus=new Set(['scheduled','cancelled','departed','landed','diverted','unknown']);
const allowedTime=value=>typeof value==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(value)?value:null;
const allowedAirport=value=>typeof value==='string'&&/^[A-Z]{3}$/.test(value)?value:null;
function sanitizeProvider(state,trip) {
  const s=state?.snapshot;
  if(s?.source!=='provider'||s.provider!=='AirLabs'||!Number.isSafeInteger(s.checkedAt)||s.checkedAt<=0||s.checkedAt>Date.now()+60_000)return null;
  const day=value=>{try{return makeTrip(trip.number,trip.origin,value).day;}catch{return null;}};
  const from=gateCode(state.notice?.from),to=gateCode(state.notice?.to);
  return {
    snapshot:{source:'provider',provider:'AirLabs',checkedAt:s.checkedAt,gate:gateCode(s.gate),destination:allowedAirport(s.destination),
      arrivalGate:allowedAirport(s.destination)?gateCode(s.arrivalGate):null,arrivalDay:day(s.arrivalDay),arrivalTime:allowedTime(s.arrivalTime),
      localTime:allowedTime(s.localTime),estimateTime:allowedTime(s.estimateTime),estimateDay:day(s.estimateDay),
      actualTime:allowedTime(s.actualTime),actualDay:day(s.actualDay),status:knownStatus.has(s.status)?s.status:'unknown',
      delayMinutes:Number.isInteger(s.delayMinutes)&&s.delayMinutes>=0&&s.delayMinutes<10080?s.delayMinutes:null},
    lastProviderGate:gateCode(state.lastProviderGate), notice:from&&to&&from!==to?{from,to}:null,
  };
}
export function encodeTrips(legs,active,runtime) {
  return JSON.stringify({active,legs:legs.map(l=>({...l,checked:sanitizeProvider(runtime.get(tripKey(l.trip)),l.trip)}))});
}

export function makeEnteredLeg({number,origin,day,destination='',scheduled='',updated='',updatedDay='',gate='',arrivalGate='',arrivalDay='',arrivalTime='',journey='',endJourney=false}) {
  const trip = makeTrip(number,origin,day);
  destination = destination.trim().toUpperCase();
  if (destination && (!/^[A-Z]{3}$/.test(destination) || origin.toUpperCase().trim() === destination)) throw new Error('Use a different 3-letter destination, or leave it blank.');
  if (updatedDay && !updated) throw new Error('An updated date needs an updated departure time.');
  if (updatedDay) makeTrip(number,origin,updatedDay);
  journey = endJourney ? 'end' : journey;
  if (!['','end','connect'].includes(journey)) throw new Error('Choose a valid journey setting.');
  if (!destination&&(arrivalGate||arrivalDay||arrivalTime||journey)) throw new Error('Enter the destination to save arrival details or a journey setting.');
  if (arrivalDay) makeTrip(number,origin,arrivalDay);
  if (arrivalTime && (!arrivalDay||!allowedTime(arrivalTime))) throw new Error('Enter the destination-local arrival date and a valid time.');
  if (arrivalGate.trim()&&!gateCode(arrivalGate)) throw new Error('Enter an arrival gate like A6 or leave it blank.');
  const snapshot = {
    ...manualSnapshot(gate,scheduled), destination:destination || null,
    estimateTime:manualSnapshot('',updated).localTime || null,
    estimateDay: updated ? updatedDay || trip.day : null,
    arrivalGate:gateCode(arrivalGate),arrivalDay:arrivalDay||null,arrivalTime:arrivalTime||null,journey,
  };
  return {trip,snapshot};
}

export function decodeTrips(serialized) {
  const legs = [], seen = new Set(), runtime=new Map();
  let active = null;
  try {
    const obj = JSON.parse(serialized);
    for (const row of (Array.isArray(obj?.legs) ? obj.legs.slice(0,MAX_LEGS) : [])) {
      try {
        const {trip,snapshot:s} = row;
        const leg = makeEnteredLeg({...trip,destination:s.destination ?? '',gate:s.gate ?? '',scheduled:s.localTime ?? '',updated:s.estimateTime ?? '',updatedDay:s.estimateDay ?? '',
          arrivalGate:s.arrivalGate??'',arrivalDay:s.arrivalDay??'',arrivalTime:s.arrivalTime??'',journey:s.journey??''});
        const key=tripKey(leg.trip);
        if (!seen.has(key)) {
          legs.push(leg); seen.add(key);
          const cached=sanitizeProvider(row.checked,leg.trip);
          if(cached&&(!leg.snapshot.destination||!cached.snapshot.destination||leg.snapshot.destination===cached.snapshot.destination))runtime.set(key,{trip:leg.trip,...cached,error:'Cached; a new check is required.'});
        }
      } catch { /* Local storage may be corrupted; never render unvalidated data. */ }
    }
    active = seen.has(obj?.active) ? obj.active : legs[0] ? tripKey(legs[0].trip) : null;
  } catch { /* Empty / older cache */ }
  return {legs,active,runtime};
}

export function parseLegLines(text) {
  const legs = [], seen = new Set(); let rejected = 0;
  for (const line of text.slice(0,4096).trim().split(/\r?\n/).filter(s=>s.trim())) {
    const m = /^(DL\s*\d{1,4})[ \t]+([A-Z]{3})[ \t]+(20\d\d-\d\d-\d\d)(?:[ \t]+([A-Z]{3}))?(?:[ \t]+(\d{2}:\d{2}))?(?:[ \t]+([A-Z0-9-]{1,8}))?$/i.exec(line.trim());
    if (!m || legs.length >= MAX_LEGS) {rejected++; continue;}
    try {
      const [,number,origin,day,destination,scheduled,gate] = m;
      const leg = makeEnteredLeg({number,origin,day,destination,scheduled,gate});
      const key = tripKey(leg.trip);
      if (seen.has(key)) {rejected++; continue;}
      seen.add(key); legs.push(leg);
    } catch {rejected++;}
  }
  return {legs,rejected};
}
