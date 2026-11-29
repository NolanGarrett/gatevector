import {test} from 'node:test';
import assert from 'node:assert/strict';
import {airportByCode,arrivalDetector} from '../src/airports.js';
import {boundaryFromWkt,boundaryURL,fetchBoundary,selectTileTemplate,tileNeighborhood,classifyTileFeature} from '../src/pack-maps.js';
const a=airportByCode('GJT'), at=(n,e)=>({lat:a.lat+n,lon:a.lon+e});
const ring=[at(-.008,-.01),at(-.008,.01),at(.008,.01),at(.008,-.01),at(-.008,-.01)].map(p=>`${p.lon} ${p.lat}`).join(',');
const wkt=`POLYGON((${ring}))`;
test('bounded QLever lookup sends only the public airport code, parses actual boundaries and keeps edges tentative',async()=>{
  assert.equal(boundaryURL({iata:'"} VALUES ?x'}),null);
  const zones=await fetchBoundary(a,{fetcher:async(url,opts)=>{
    const u=new URL(url);assert.equal(u.origin,'https://qlever.dev');assert.equal(u.pathname,'/api/osm-planet');
    assert.match(u.searchParams.get('query'),/k:iata "GJT"/);assert.doesNotMatch(u.searchParams.get('query'),/-108\.52|39\.12/);
    assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,'error');assert.equal(opts.referrerPolicy,'no-referrer');
    return new Response(JSON.stringify({results:{bindings:[{wkt:{value:wkt}}]}}));
  }});
  assert.equal(zones[0].kind,'aerodrome');
  assert.equal(boundaryFromWkt(a,`MULTIPOLYGON(((${ring})))`).length,1);
  assert.equal(boundaryFromWkt(a,'POINT(-108.5 39.1)').length,0);
  const d=arrivalDetector({nearby:()=>[a],detailFor:()=>({points:[],zones})});
  const time=Date.now();
  for(let i=0;i<4;i++)assert.equal(d.observe({latitude:a.lat+.0079,longitude:a.lon,accuracy:20,timestamp:time+11000*i},time+11000*i).status,'boundary');
});
test('fixed OpenFreeMap source cannot follow foreign or malformed templates',()=>{
  assert.equal(selectTileTemplate({tiles:['https://tiles.openfreemap.org.evil.test/planet/20261122_124456_pt/{z}/{x}/{y}.pbf']}),null);
  assert.ok(selectTileTemplate({tiles:['https://tiles.openfreemap.org/planet/20261122_124456_pt/{z}/{x}/{y}.pbf']}));
  assert.equal(tileNeighborhood(a).length,9);
  assert.equal(classifyTileFeature('poi',{class:'gate',ref:'X1'},1),null);
  assert.deepEqual(classifyTileFeature('aeroway',{class:'gate',ref:'E15'},1),['gate','E15']);
});
