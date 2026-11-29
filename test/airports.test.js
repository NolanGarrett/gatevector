import {test} from 'node:test';
import assert from 'node:assert/strict';
import {arrivalDetector, airportByCode, basicPack, normalizeFix} from '../src/airports.js';
const t=1_800_000_000_000;
const fix=(a,dt=0,extra={})=>({latitude:a.lat,longitude:a.lon,accuracy:20,timestamp:t+dt,speed:0,...extra});
const feed=(det,a,offset=0,extra={})=>[0,11_000,23_000,36_000,47_000].map(dt=>det.observe(fix(a,dt+offset,extra),t+dt+offset));
test('independent slow dwell creates an offline profile at two unrelated airports',()=>{
  const det=arrivalDetector();
  const first=airportByCode('GJT'),second=airportByCode('BTV');
  const results=feed(det,first);
  assert.equal(results[0].arrived,undefined);
  assert.equal(results.filter(x=>x.arrived?.id===first.id).length,1);
  const pack=basicPack(first);
  assert.ok(pack.runways.length && pack.airport.name.includes('Grand Junction'));
  assert.equal(feed(det,first,80_000).some(x=>x.arrived),false);
  assert.equal(feed(det,second,300_000).filter(x=>x.arrived?.id===second.id).length,1);
});
test('rejects stale, coarse, future, airborne and duplicate samples',()=>{
  const det=arrivalDetector();
  const airport=airportByCode('GJT');
  for(const bad of [{accuracy:300},{accuracy:undefined},{timestamp:t-120_000},{timestamp:t+600_000},{speed:110},{altitude:airport.elevation+700}]){
    assert.equal(feed(det,airport,0,bad).some(x=>x.arrived),false);
  }
  assert.equal(normalizeFix(fix(airport,0,{timestamp:undefined}),t),null);
  assert.equal(normalizeFix(fix(airport,0,{latitude:91}),t),null);
  for(let i=0;i<5;i++)assert.equal(det.observe(fix(airport),t+1000*i).arrived,undefined);
});
test('a short pass and an overlapping airport do not select a pack',()=>{
  const a=airportByCode('GJT');
  const det=arrivalDetector();
  assert.equal(det.observe(fix(a),t).arrived,undefined);
  assert.equal(det.observe(fix(a,8000),t+8000).arrived,undefined);
  det.observe(fix(a,17000,{latitude:a.lat+.04,speed:21}),t+17000);
  assert.equal(det.observe(fix(a,40000),t+40000).arrived,undefined);
  const near={...a,id:'OTHER',lat:a.lat+.0004};
  const conflict=arrivalDetector({nearby:()=>[a,near]});
  assert.equal(feed(conflict,a).some(x=>x.arrived),false);
  assert.equal(conflict.observe(fix(a,52000),t+52000).status,'ambiguous');
});
