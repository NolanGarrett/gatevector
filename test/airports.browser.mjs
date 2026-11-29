import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {spawn} from 'node:child_process';
import {readFile} from 'node:fs/promises';

const root=`http://127.0.0.1:${process.env.AIRPORT_TEST_PORT||4177}`;
const dev=spawn(process.execPath,['node_modules/vite/bin/vite.js','preview','--host','127.0.0.1','--port',new URL(root).port,'--strictPort'],{stdio:'ignore'});
let browser;
try{
  for(let i=0;;i++){try{if((await fetch(root)).ok)break;}catch{}if(i===55)throw Error('Preview not ready');await new Promise(r=>setTimeout(r,100));}
  browser=await chromium.launch();
  const ctx=await browser.newContext({viewport:{width:390,height:844}});
  let network=0;
  await ctx.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin===root){
      const path=url.pathname==='/'?'index.html':url.pathname.slice(1);
      if(!/^(index\.html|assets\/[\w.-]+\.(css|js))$/.test(path))return route.abort();
      const type=path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':'text/html';
      return route.fulfill({contentType:type,body:await readFile(new URL(`../dist/${path}`,import.meta.url))});
    }
    network++;return route.abort('internetdisconnected');
  });
  await ctx.addInitScript(()=>{
    const emit=(method,data)=>window._listenEvenAppMessage({method,data});
    const model=window.fixture={location:null,allow:true,starts:0,stops:0,asks:0,hud:{},images:0,
      fix(f){this.location=f;emit('appLocationChanged',f);},gesture(eventType){emit('evenHubEvent',{type:'sysEvent',jsonData:{eventType}});}};
    let virtual=Date.now();Date.now=()=>virtual;model.advance=ms=>{virtual+=ms;};
    const hit=page=>{page.textObject.forEach(x=>model.hud[x.containerID]=x.content);};
    window.__EVEN_HUB_APP_ID__='gatevector-test';
    window.flutter_inappwebview={callHandler:async (name,payload)=>{
      if(name!=='evenAppMessage')throw Error('Unexpected Even handler');
      const {method,data}=JSON.parse(payload);
      if(method==='getAppLocation'){model.asks++;return model.allow?model.location:null;}
      if(method==='startAppLocationUpdates'){model.starts++;model.options=data;return model.allow;}
      if(method==='stopAppLocationUpdates'){model.stops++;return true;}
      if(method==='createStartUpPageContainer'){hit(data);return 0;}
      if(method==='rebuildPageContainer'){hit(data);return true;}
      if(method==='textContainerUpgrade'){model.hud[data.containerID]=data.content;return true;}
      if(method==='updateImageRawData'){if(data.imageData.length>100)model.images++;return 'success';}
      if(method==='getLocalStorage')return localStorage.getItem(`native:${data.key}`);
      if(method==='setLocalStorage'){localStorage.setItem(`native:${data.key}`,data.value);return true;}
      if(method==='shutDownPageContainer')return true;
      throw Error(`Unexpected Even method: ${method}`);
    }};
  });
  const p=await ctx.newPage();const errors=[];p.on('pageerror',e=>errors.push(e.message));
  await p.goto(root);
  await p.getByText('Even App bridge connected').waitFor({timeout:4000});
  assert.equal(await p.evaluate(()=>fixture.starts),0);
  await p.getByRole('tab',{name:'Airports'}).click();
  await p.getByLabel('Allow optional public map downloads').uncheck();
  await p.getByRole('button',{name:'Enable automatic airport mode'}).click();
  await p.waitForFunction(()=>fixture.starts===1&&fixture.asks>=1);
  assert.equal(await p.evaluate(()=>fixture.options.distanceFilter),0);
  const seq=async(lat,lon,extra={},n=6)=>{
    for(let i=0;i<n;i++)await p.evaluate(({lat,lon,extra})=>{fixture.advance(12_000);fixture.fix({latitude:lat,longitude:lon,accuracy:12,speed:0,timestamp:Date.now(),...extra});},{lat,lon,extra});
  };
  // Real public GEG gate C4, NOT the directory reference point and never cached in this context.
  await seq(47.6236474,-117.5394791,{},2);
  assert.doesNotMatch(await p.locator('#hud').innerText(),/GEG AIRPORT PACK/);
  await seq(47.6236474,-117.5394791);
  await p.getByText('GEG AIRPORT PACK',{exact:true}).waitFor({timeout:4000});
  await p.waitForFunction(()=>fixture.images>0&&Object.values(fixture.hud).some(l=>l.includes('GEG AIRPORT PACK')));
  await p.evaluate(()=>fixture.gesture(2));
  assert.match(await p.locator('#hud').innerText(),/GEG COVERAGE/);
  await seq(47.63871,-117.54291); // public airport-adjacent test coordinate, not an arrival
  assert.match(await p.locator('#hud').innerText(),/GEG/);
  await p.evaluate(()=>fixture.gesture(5));await p.waitForFunction(()=>fixture.stops>=1);
  await p.evaluate(()=>fixture.gesture(4));await p.waitForFunction(()=>fixture.starts>=2&&fixture.asks>=2);
  await seq(39.99764,-82.88066,{speed:115});
  assert.match(await p.locator('#hud').innerText(),/GEG/);
  // Public CMH gate B21; no airport-specific seed or prior cache, no active trip and no network.
  await seq(39.99764,-82.88066);
  await p.getByText('CMH AIRPORT PACK',{exact:true}).waitFor({timeout:4000});
  assert.match(await p.locator('#hud').innerText(),/OSM landmarks/);
  // Model a new Flutter WebView: only the native bridge's key/value store survives.
  await p.evaluate(()=>Object.keys(localStorage).filter(k=>!k.startsWith('native:')).forEach(k=>localStorage.removeItem(k)));
  await ctx.setOffline(true);await p.reload();
  await p.getByText('CMH AIRPORT PACK',{exact:true}).waitFor({timeout:4000});
  await p.waitForFunction(()=>fixture.images>0&&Object.values(fixture.hud).some(l=>l.includes('CMH AIRPORT PACK')));
  assert.doesNotMatch(await p.evaluate(()=>JSON.stringify({...localStorage})),/47\.6236474|117\.5394791|latitude|longitude/);
  await p.getByRole('button',{name:'Disable automatic airport mode'}).click();
  await p.waitForFunction(()=>fixture.stops>=1);
  await p.evaluate(()=>{fixture.allow=false;});
  await p.getByRole('button',{name:'Enable automatic airport mode'}).click();
  await p.getByText(/Location unavailable or permission denied/).waitFor({timeout:4000});
  await p.getByLabel('Airport code').fill('BTV');
  await p.getByRole('button',{name:'Open offline airport pack'}).click();
  await p.getByText('BTV AIRPORT PACK',{exact:true}).waitFor({timeout:4000});
  assert.equal(network,0,'no airport data request without map-download consent');
  // A separately exercised optional lookup contains only the public BTV code, not the phone fix.
  let queries=0;
  await ctx.route('https://qlever.dev/api/osm-planet?*', route=>{
    const q=new URL(route.request().url()).searchParams.get('query');
    assert.match(q,/k:iata "BTV"/);assert.doesNotMatch(q,/-\d{2,3}\.\d+/);
    queries++;
    const wkt='POLYGON((-73.167 44.465,-73.141 44.465,-73.141 44.480,-73.167 44.480,-73.167 44.465))';
    return route.fulfill({contentType:'application/sparql-results+json',headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify({results:{bindings:[{wkt:{value:wkt}}]}})});
  });
  await ctx.setOffline(false);
  await p.getByLabel('Allow optional public map downloads').check();
  await p.getByRole('button',{name:'Check map details'}).click();
  await p.getByText('Public community details available offline.').waitFor({timeout:4000});
  await p.waitForFunction(()=>Boolean(localStorage.getItem('native:gatevector.airports.v1.KBTV.0')));
  await p.getByRole('button',{name:'Check map details'}).click();
  assert.equal(queries,1);
  await p.evaluate(()=>Object.keys(localStorage).filter(k=>!k.startsWith('native:')).forEach(k=>localStorage.removeItem(k)));
  await ctx.setOffline(true);await p.reload();
  await p.getByText('BTV AIRPORT PACK',{exact:true}).waitFor({timeout:4000});
  await p.getByText(/boundary retrieved/).waitFor({timeout:4000});
  assert.deepEqual(errors,[]);
  console.log('Chromium/Even bridge: stationary GEG and unseeded CMH gate arrivals; HUD/map; native lifecycle; false positives; denial; manual fallback; bounded QLever fixture and offline native-cache reopen PASS');
}finally{await browser?.close();dev.kill();}
