import assert from 'node:assert/strict';
import test from 'node:test';
import {makeEnteredLeg,encodeTrips,decodeTrips} from '../src/trips.js';
import {applyUpdate,tripKey} from '../src/flight.js';
import {readAirLabs,verifyAirLabs} from '../src/provider.js';
import * as journey from '../src/journey.js';
import {tripMap} from '../src/journey-map.js';

const leg=(number,origin,day,destination,rest={})=>makeEnteredLeg({number,origin,day,destination,...rest});
const a=leg('DL901','PDX','2028-02-10','SLC',{gate:'D6',arrivalGate:'A21',arrivalDay:'2028-02-10',arrivalTime:'11:20'});
const b=leg('DL902','SLC','2028-02-10','JAX',{gate:'B12',scheduled:'12:30'});
const c=leg('DL903','JAX','2028-02-14','ATL',{gate:'A4',arrivalGate:'C17'});
const d=leg('DL904','ATL','2028-02-14','GEG',{gate:'B18'});
const legs=[d,a,c,b], empty=new Map();
const context=(l,code,rows=legs,cache=empty,now=Date.now())=>journey.airportContext(rows,l,code,cache,now);

test('connections use inbound arrival and onward departure at the selected airport',()=>{
  for(const select of [a,b]){
    const s=context(select,'SLC');
    assert.equal(s.kind,'connection');
    assert.deepEqual([s.arrival.code,s.departure.code],['A21','B12']);
  }
  assert.equal(context(a,'PDX').arrival,null);
  assert.equal(context(a,'PDX').departure.code,'D6');
  assert.equal(context(b,'ATL').kind,'overview');
});

test('a multi-day stop is a final outbound arrival; the last return is final too',()=>{
  assert.equal(context(b,'JAX').kind,'final');
  assert.equal(context(c,'JAX').kind,'departure');
  assert.equal(context(c,'ATL').kind,'connection');
  assert.equal(context(d,'GEG').kind,'final');
});

test('overnight connection uses arrival-local clock; explicit end wins and ambiguous onward stays non-final',()=>{
  const inbound=leg('DL911','GEG','2028-02-10','SLC',{arrivalDay:'2028-02-11',arrivalTime:'00:15'});
  const early=leg('DL912','SLC','2028-02-11','PHX',{scheduled:'00:05'});
  const onward=leg('DL913','SLC','2028-02-11','JAX',{scheduled:'07:00'});
  assert.equal(context(inbound,'SLC',[inbound,early,onward]).departure.number,'DL913');
  const marked=leg('DL911','GEG','2028-02-10','SLC',{arrivalDay:'2028-02-11',endJourney:true});
  assert.equal(context(marked,'SLC',[marked,onward]).kind,'final');
  const competing=leg('DL914','SLC','2028-02-11','LAX',{scheduled:'07:00'});
  assert.equal(context(inbound,'SLC',[inbound,onward,competing]).kind,'ambiguous');
  const late=leg('DL915','SLC','2028-02-12','LAX',{scheduled:'08:00'});
  const manualConnect=leg('DL911','GEG','2028-02-10','SLC',{arrivalDay:'2028-02-11',arrivalTime:'00:15',journey:'connect'});
  assert.equal(context(manualConnect,'SLC',[manualConnect,late]).kind,'connection');
});

test('AirLabs keeps scoped arrival and departure fields distinct; cached gates have no map pin',()=>{
  const now=Date.now();
  const row={flight_iata:a.trip.number,dep_iata:'PDX',dep_gate:'D8',dep_time:'2028-02-10 08:00',arr_iata:'SLC',arr_gate:'A23',arr_time:'2028-02-10 11:19'};
  assert.throws(()=>readAirLabs({response:[{...row,arr_iata:'LAX'}]},{...a.trip,destination:'SLC'},now),/No exact flight/);
  const snapshot=readAirLabs({response:[row]},a.trip,now);
  assert.deepEqual([snapshot.gate,snapshot.arrivalGate,snapshot.arrivalDay,snapshot.arrivalTime],['D8','A23','2028-02-10','11:19']);
  const cache=new Map([[tripKey(a.trip),applyUpdate(a,snapshot)]]);
  assert.deepEqual(context(a,'SLC',legs,cache,now).arrival,{number:'DL901',code:'A23',source:'checked',last:null});
  assert.deepEqual(context(a,'SLC',legs,cache,now+300000).arrival,{number:'DL901',code:'A21',source:'entered',last:'A23'});
  const missing=readAirLabs({response:[{...row,arr_gate:null,dep_gate:null}]},a.trip,now);
  assert.equal(context(a,'SLC',legs,new Map([[tripKey(a.trip),applyUpdate(a,missing)]]),now).arrival.code,'A21');
  const reopened=decodeTrips(encodeTrips(legs,tripKey(a.trip),cache));
  assert.equal(reopened.legs.find(l=>l.trip.number==='DL901').snapshot.arrivalGate,'A21');
  assert.equal(reopened.runtime.get(tripKey(a.trip)).snapshot.arrivalGate,'A23');
  assert.equal(context(a,'SLC',legs,reopened.runtime,now).arrival.source,'entered');
  const noManual=leg('DL901','PDX','2028-02-10','SLC');
  assert.equal(context(noManual,'SLC',[noManual,b],reopened.runtime,now).arrival.code,null);
});

test('timing never combines a manual rollover day with provider scheduled time',()=>{
  const now=Date.now();
  const inbound=leg('DL920','PDX','2028-02-10','SLC',{arrivalDay:'2028-02-11',arrivalTime:'01:00'});
  const onward=leg('DL921','SLC','2028-02-10','JAX',{scheduled:'23:00',updatedDay:'2028-02-11',updated:'00:30'});
  const snapshot=readAirLabs({response:[{flight_iata:'DL921',dep_iata:'SLC',dep_time:'2028-02-10 23:00',arr_iata:'JAX'}]},onward.trip,now);
  assert.equal(context(inbound,'SLC',[inbound,onward],new Map([[tripKey(onward.trip),applyUpdate(onward,snapshot)]]),now).kind,'final');
});

test('map does not pin a gate with conflicting coordinates or call other lounges Sky Clubs',()=>{
  const p=(kind,name,x,y)=>({kind,name,p:[x,y]});
  const pack={detail:{points:[p('gate','A1',0,0),p('gate','A1',100,100),p('gate','D4',10,10),
    p('lounge','Delta One Lounge',30,30),p('lounge','United Club',11,12),p('lounge','Delta Sky Club',20,30)]}};
  const result=tripMap('XXY',pack,{kind:'connection',arrival:{code:'A1',source:'entered'},departure:{code:'D4',source:'checked'}},null,'Flight');
  assert.deepEqual(result.markers,[{p:[10,10],mark:'D'},{p:[20,30],mark:'C'}]);
  assert.match(result.pages[0][2],/ARR A1 \/ NOT MAPPED/);
  assert.equal(result.ground,null);
  assert.match(result.guidance[0].text,/1 community-mapped point/);
});

test('Free verification is one bounded schedules read with explicit data-quality outcomes',async()=>{
  const base={flight_iata:'DL902',dep_iata:'MIA',dep_time:'2028-02-10 08:00',arr_iata:'SLC',arr_time:'2028-02-10 11:19'};
  let calls=0;
  const run=body=>verifyAirLabs('synthetic-test',async(url,opts)=>{
    calls++; assert.equal(url.origin,'https://airlabs.co'); assert.equal(url.searchParams.get('dep_iata'),'MIA'); assert.equal(url.searchParams.get('limit'),'1'); assert.equal(url.searchParams.get('flight_iata'),null); assert.equal(opts.cache,'no-store'); assert.equal(opts.redirect,'error');
    return {status:200,ok:true,json:async()=>body};
  });
  assert.deepEqual(await run({response:[base]}),{sample:true,gate:false,status:false});
  assert.deepEqual(await run({response:[]}),{sample:false,gate:false,status:false});
  await assert.rejects(run({error:{message:'private'},response:[]}),/rejected/);
  await assert.rejects(run({response:[{}]}),/unreadable/);
  assert.equal(calls,4);
});
