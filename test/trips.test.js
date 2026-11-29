import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLegLines, makeEnteredLeg, decodeTrips, encodeTrips } from '../src/trips.js';
import { freshness, tripKey } from '../src/flight.js';

const leg = {number:'DL456',origin:'SEA',day:'2026-12-01',destination:'ATL',scheduled:'23:50',updated:'00:25',updatedDay:'2026-12-02',gate:'A11'};

test('leg storage round-trips only validated flight fields, not PNR or raw reservations', () => {
  const s = makeEnteredLeg(leg);
  assert.deepEqual([s.snapshot.gate,s.snapshot.localTime,s.snapshot.destination,s.snapshot.estimateDay], ['A11','23:50','ATL','2026-12-02']);
  const restored = decodeTrips(JSON.stringify({active:'DL456/SEA/2026-12-01',legs:[{...s,passenger:'Discard',snapshot:{...s.snapshot,raw:'Discard'}}]}));
  assert.equal(restored.legs.length,1);
  assert.deepEqual(restored.legs[0],s);
  assert.doesNotMatch(JSON.stringify(restored),/Discard/);
});

test('imports only strictly formatted flight lines; invalid text is counted, never echoed', () => {
  const {legs,rejected} = parseLegLines('DL456 SEA 2026-12-01 ATL 23:50 A11\nDelta booking ABCXYZ\nDL123 ATL 2026-12-02 MCO\nDL456 SEA 2026-12-01 ATL 23:50 A11');
  assert.equal(rejected,2);
  assert.deepEqual(legs.map(x => [x.trip.number,x.snapshot.destination,x.snapshot.gate]), [['DL456','ATL','A11'],['DL123','MCO',null]]);
  assert.doesNotMatch(JSON.stringify(legs),/ABCXYZ/);
});

test('restores only the scoped sanitized provider snapshot, always stale, including a pending gate change', () => {
  const entered=makeEnteredLeg(leg), key=tripKey(entered.trip);
  const state={trip:entered.trip,snapshot:{source:'provider',provider:'AirLabs',checkedAt:123,gate:'B5A',localTime:'23:50',status:'scheduled',apiKey:'NEVER STORE'},lastProviderGate:'B5A',notice:{from:'A11',to:'B5A'}};
  const values=new Map([[key,state],['unrelated',{...state,snapshot:{...state.snapshot,checkedAt:321}}]]);
  const json=encodeTrips([entered],key,values);
  assert.doesNotMatch(json,/NEVER STORE|321|apiKey/);
  const restored=decodeTrips(json).runtime.get(key);
  assert.equal(restored.snapshot.gate,'B5A');
  assert.equal(freshness(restored,124),'stale');
  assert.deepEqual(restored.notice,{from:'A11',to:'B5A'});
  assert.equal(decodeTrips(json).runtime.size,1);
});
