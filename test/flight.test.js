import test from 'node:test';
import assert from 'node:assert/strict';
import { tripKey, makeTrip, manualSnapshot, applyUpdate, freshness } from '../src/flight.js';

const trip = { number: 'DL456', origin: 'SEA', day: '2026-12-01' };
const verified = (gate, checkedAt) => ({ gate, checkedAt, source: 'provider', status: 'scheduled' });

test('accepts normalized Delta flight identity and rejects impossible operating dates', () => {
  assert.equal(tripKey(makeTrip('dl 0456', ' sea ', '2026-12-01')), 'DL456/SEA/2026-12-01');
  assert.throws(() => makeTrip('DL456', 'SEA', '2026-02-30'), /date/i);
  assert.throws(() => makeTrip('UA456', 'SEA', '2026-12-01'), /Delta/i);
});

test('manual data stays traveler-entered and no missing status is silently on time', () => {
  assert.deepEqual(manualSnapshot('a 6', '17:04'), {gate:'A6', localTime:'17:04', source:'entered', status:'unknown'});
  assert.throws(() => manualSnapshot('A6', '27:04'), /time/i);
  assert.equal(freshness({ snapshot:manualSnapshot('','') }, 999999), 'entered');
});

test('real provider reassignment survives missing gates and failed refresh, then acknowledges once', () => {
  let state = { trip, snapshot: manualSnapshot('A1','') };
  state = applyUpdate(state, verified('A2',100));
  assert.equal(state.notice, undefined);
  state = applyUpdate(state, verified(null,200));
  assert.equal(state.snapshot.gate, null);
  state = applyUpdate(state, verified('A3',300));
  assert.deepEqual(state.notice, {from:'A2', to:'A3'});
  state = applyUpdate(state, new Error('Offline'));
  assert.equal(state.snapshot.gate, 'A3');
  assert.equal(freshness(state,301), 'stale');
  state = {...state, notice:null};
  state = applyUpdate(state, verified('A3',400));
  assert.equal(state.notice, null);
  assert.equal(freshness(state,400 + 300_001), 'stale');
});
