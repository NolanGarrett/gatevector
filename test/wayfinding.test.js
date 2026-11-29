import test from 'node:test';
import assert from 'node:assert/strict';
import { seaStarts, makeRoute, routeTarget, classifyFix } from '../src/wayfinding.js';

test('routes post-security from the B pier to the A11 club via the airside A/B junction and A concourse', () => {
  const route = makeRoute('SEA','B15','club-a11');
  assert.equal(route.path[0], 'B15');
  assert.equal(route.path.at(-1), 'club-a11');
  assert.ok(route.path.includes('AB'));
  assert.ok(route.path.includes('A11'));
  assert.ok(route.steps.some(step => /A Gates/.test(step)));
  assert.ok(route.steps.some(step => /Delta Sky Club/.test(step)));
  assert.equal(route.floor,'Departures / post-security');
});

test('rejects unsupported gates, airports and invented start; never maps A13 or A15', () => {
  assert.equal(makeRoute('ATL','A1','A6'),null);
  assert.equal(makeRoute('SEA','A1','S4'),null);
  assert.equal(makeRoute('SEA','A1','A13'),null);
  assert.equal(makeRoute('SEA','A1','A15'),null);
  assert.equal(makeRoute('SEA','', 'A4'),null);
  assert.ok(seaStarts.some(({id}) => id === 'B5A'));
  assert.ok(seaStarts.some(({id}) => id === 'A20'));
});

test('a known reassignment, stale status or missing status changes or removes a gate route target', () => {
  const s = {trip:{origin:'SEA'},snapshot:{source:'provider',gate:'B5A',status:'scheduled',checkedAt:100}};
  assert.equal(routeTarget(s,'gate',100),'B5A');
  assert.equal(routeTarget({...s,snapshot:{...s.snapshot,gate:'A11'}},'gate',101),'A11');
  assert.equal(routeTarget({...s,error:'Offline'},'gate',101),null);
  assert.equal(routeTarget({...s,snapshot:{...s.snapshot,gate:null}},'gate',101),null);
  assert.equal(routeTarget({...s,snapshot:{...s.snapshot,status:'cancelled'}},'gate',101),null);
  assert.equal(routeTarget(s,'club-a11',300_101),'club-a11');
});

test('even an accurate phone fix cannot certify a floor, route start or indoor position', () => {
  const now = Date.now();
  const near = classifyFix({latitude:47.45,longitude:-122.31,accuracy:3,timestamp:now},now);
  assert.deepEqual([near.context,near.accuracy,near.floor,near.start],['near SEA',3,null,null]);
  assert.equal(classifyFix({latitude:47.45,longitude:-122.31,timestamp:now},now).context,'uncertain');
  assert.equal(classifyFix({latitude:47.45,longitude:-122.31,accuracy:3,timestamp:now-600_000},now).context,'stale');
  assert.equal(classifyFix({latitude:NaN,longitude:-122.31},now),null);
});
