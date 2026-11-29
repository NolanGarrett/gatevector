import test from 'node:test';
import assert from 'node:assert/strict';
import { readAirLabs, lookupFlight } from '../src/provider.js';
const trip = {number:'DL456', origin:'SEA', day:'2026-12-01'};
const leg = {flight_iata:'DL456', dep_iata:'SEA', arr_iata:'ATL', dep_time:'2026-12-01 23:50', dep_time_ts:1796197800, dep_estimated:'2026-12-02 00:25', dep_estimated_ts:1796199900, dep_gate:'A11', status:'scheduled'};

test('matches number, origin, and local operating day; displays midnight rollover and delay', () => {
  const body = {response:[{...leg, dep_iata:'PDX'}, {...leg, dep_time:'2026-12-02 23:50'}, {...leg, flight_iata:'DL457'}, leg]};
  const s = readAirLabs(body,trip,42);
  assert.deepEqual([s.gate,s.localTime,s.estimateDay,s.estimateTime,s.delayMinutes,s.status,s.checkedAt], ['A11','23:50','2026-12-02','00:25',35,'scheduled',42]);
});

test('never selects an ambiguous leg or invents delay, gate or a known status', () => {
  assert.throws(() => readAirLabs({response:[leg,{...leg,arr_iata:'LAX'}]},trip), /multiple/i);
  assert.throws(() => readAirLabs({response:[{...leg,dep_time:'2026-12-02 23:50'}]},trip), /no exact/i);
  const s = readAirLabs({response:[{...leg,dep_gate:null,dep_estimated:null,dep_estimated_ts:null,status:'mystery'}]},trip);
  assert.deepEqual([s.gate,s.estimateTime,s.delayMinutes,s.status],[null,null,null,'unknown']);
});

test('sends a direct bounded request without redirects, cookies or referrer and sanitizes provider errors', async () => {
  const key = 'fixture-do-not-log';
  await assert.rejects(lookupFlight(trip,key,async (url,options) => {
    assert.equal(new URL(url).origin,'https://airlabs.co');
    assert.equal(new URL(url).pathname,'/api/v9/schedules');
    assert.equal(new URL(url).searchParams.get('dep_iata'),'SEA');
    assert.equal(new URL(url).searchParams.get('flight_iata'),'DL456');
    assert.equal(new URL(url).searchParams.get('api_key'),key);
    assert.deepEqual([options.redirect,options.credentials,options.referrerPolicy,options.cache],['error','omit','no-referrer','no-store']);
    assert.ok(options.signal instanceof AbortSignal);
    return new Response(JSON.stringify({error:{message:key,code:'wrong_api_key'}}),{status:200});
  }), e => /rejected|unavailable/i.test(e.message) && !e.message.includes(key));
});
