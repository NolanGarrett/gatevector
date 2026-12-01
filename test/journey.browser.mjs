import assert from 'node:assert/strict';
import {chromium} from 'playwright';


const root='http://127.0.0.1:44921';
const browser=await chromium.launch();
try {
 const ctx=await browser.newContext({viewport:{width:390,height:844}});
 let reads=0,breakdown=0,paid=0;
 await ctx.route('**/*',async r=>{
   const u=new URL(r.request().url());
   if(u.origin===root){const f=u.pathname==='/'?'index.html':u.pathname.slice(1);return /^[\w./-]+\.(?:html|js|css)$/.test(f)?r.fulfill({path:new URL(`../dist/${f}`,import.meta.url).pathname}):r.abort();}
   if(u.origin!=='https://airlabs.co'||u.pathname!=='/api/v9/schedules'){paid++;return r.abort();}
   const probe=u.searchParams.get('dep_iata')==='MIA';
   if(probe)reads++;else breakdown++;
   assert.equal(u.searchParams.get('api_key'),'fixture-key-never-persisted');
   if(probe){assert.equal(u.searchParams.get('limit'),'1');assert.equal(u.searchParams.has('flight_iata'),false);}
   const row=probe?{flight_iata:'DL42',dep_iata:'MIA',arr_iata:'ATL',dep_time:'2028-02-10 08:00',arr_time:'2028-02-10 10:00'}:
    {flight_iata:'DL901',dep_iata:'PDX',dep_time:'2028-02-10 08:00',dep_gate:'D8',arr_iata:'SLC',arr_time:'2028-02-10 11:20',arr_gate:'A23'};
   return r.fulfill({json:{response:[row]},headers:{'Access-Control-Allow-Origin':'*'}});
 });
 await ctx.addInitScript(()=>{
   let now=Date.now();Date.now=()=>now;
   const model=window.native={requests:0,pages:[],text:{},images:[],locates:0,failImage:false,advance(ms){now+=ms;},gesture(eventType){window._listenEvenAppMessage({method:'evenHubEvent',data:{type:'sysEvent',jsonData:{eventType}}});}};
   window.__EVEN_HUB_APP_ID__='gatevector-tests';
   window.flutter_inappwebview={callHandler:async(name,payload)=>{
     if(name!=='evenAppMessage')throw Error('wrong SDK handler');
     const {method,data}=JSON.parse(payload);model.requests++;
     if(['createStartUpPageContainer','rebuildPageContainer'].includes(method)){
       model.pages.push(data);data.textObject.forEach(t=>model.text[t.containerID]=t.content);return method==='rebuildPageContainer'||0;
     }
     if(method==='updateImageRawData'){if(model.failImage){model.failImage=false;return 'failed';}model.images.push(data);return 'success';}
     if(method==='textContainerUpgrade'){model.text[data.containerID]=data.content;return true;}
     if(method==='getLocalStorage')return localStorage.getItem(`native:${data.key}`);
     if(method==='setLocalStorage'){localStorage.setItem(`native:${data.key}`,data.value);return true;}
     if(/location/i.test(method)){model.locates++;throw Error('maps must not use location');}
     throw Error(method);
   }};
 });
 const p=await ctx.newPage(); const pageErrors=[];p.on('pageerror',e=>pageErrors.push(e.message));
 await p.goto(root);
 const fill=async (name,value)=>p.locator(`#trip-form [name=${name}]`).fill(value);
 const legs=[['DL901','PDX','2028-02-10','SLC','08:00','D6','2028-02-10','11:20',''],['DL902','SLC','2028-02-10','JAX','12:30','B12','2028-02-10','18:00','A4'],['DL903','JAX','2028-02-14','ATL','12:00','A9','2028-02-14','13:00','C17'],['DL904','ATL','2028-02-14','GEG','15:00','B18','2028-02-14','17:30','C4']];
 assert.equal(await p.locator('#trip-form [name=arrivalGate]').count(),1,'the manual arrival field must be on the shipped page');
 for(const tuple of legs){
   await p.locator('#add').click();
   for(const [i,name] of ['number','origin','day','destination','scheduled','gate','arrivalDay','arrivalTime','arrivalGate'].entries())await fill(name,tuple[i]);
   await p.locator('#trip-form button[type=submit]').click();assert.match(await p.locator('#form-feedback').innerText(),/saved locally/);
 }
 const trip=p.locator('#trips'), airport=p.locator('#itinerary-airport'), hud=p.locator('#hud'), card=p.locator('#itinerary-guidance');
 const text=async(pattern,scope=hud)=>assert.match(await scope.innerText(),pattern);
 const map=()=>p.locator('#hud-map');
 await trip.selectOption({index:0});await p.locator('#route-tab').click();await airport.selectOption('SLC');
 await text(/SLC CONNECTION/);await text(/ARR \?[^\n]*\nDEP B12/);await text(/Starbucks.*Ally the Allosaurus/s,card);
 const nativeData=async()=>p.evaluate(()=>({page:native.pages.at(-1),image:native.images.at(-1),text:native.text}));
 await p.waitForFunction(()=>native.images.length>0&&native.text[2]==='SLC CONNECTION');
 const n=await nativeData(), img=n.page.imageObject[0];
 const left=n.page.textObject.find(c=>c.containerID===3);
 assert.deepEqual([img.width,img.height,n.page.containerTotalNum],[288,106,5]);
 assert.ok(left.xPosition+left.width<=img.xPosition);
 assert.ok(img.xPosition+img.width<=576&&img.yPosition+img.height<=288);
 for(const t of n.page.textObject)assert.ok(t.xPosition+t.width<=img.xPosition||t.yPosition+t.height<=img.yPosition||t.yPosition>=img.yPosition+img.height);
 async function pixels(){return p.evaluate(async()=>{
   const image=document.querySelector('#hud-map');await image.decode();
   const c=document.createElement('canvas');c.width=image.naturalWidth;c.height=image.naturalHeight;
   const g=c.getContext('2d');g.drawImage(image,0,0);
   const pixels=g.getImageData(0,0,c.width,c.height).data;
   const bright=[...pixels].filter((v,i)=>i%4===0&&v>190).length;
   return [c.width,c.height,bright,image.src.split(',')[1]];
 });}
 let [w,h,bright,bitmap]=await pixels();assert.deepEqual([w,h],[288,106]);assert.ok(bright>140);
 const sdkBytes=b=>typeof b==='string'?b:Buffer.from(b).toString('base64');
 assert.equal(sdkBytes(n.image.imageData),bitmap,'SDK and phone must show the exact same production bitmap');
 for(const width of [320,390,980]){
   await p.setViewportSize({width,height:844});
   assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width);
   const boxes=await p.evaluate(()=>['hud-body','hud-map'].map(id=>{const r=document.getElementById(id).getBoundingClientRect();return [r.left,r.right,r.top,r.bottom];}));
   assert.ok(boxes[0][1]<=boxes[1][0]&&boxes[1][2]===boxes[0][2],`right image, no overlap at ${width}px`);
 }
 assert.equal(await p.getByRole('link',{name:/sign up.*free/i}).getAttribute('href'),'https://airlabs.co/signup?package=free&cycle=monthly');
 await p.locator('#provider-key').fill('fixture-key-never-persisted');await p.locator('#enable-provider').click();assert.equal(reads,0);
 await p.locator('#verify-provider').click();await p.getByText(/key works.*no gate.*status/is).waitFor();assert.equal(reads,1);
 await p.locator('#refresh').click();await p.getByText(/ARR A23.*CHECKED/i).waitFor();
 let checkedBitmap=(await pixels())[3];assert.notEqual(checkedBitmap,bitmap);assert.equal(breakdown,1);
 await p.evaluate(()=>{native.advance(301000); window.dispatchEvent(new Event('offline'));});
 await text(/ARR \?.*STALE A23/);assert.equal((await pixels())[3],bitmap,'stale gate must drop its pin');
 await p.locator('#edit').click();await fill('arrivalGate','A21');await p.locator('#trip-form button[type=submit]').click();await text(/ARR A21.*ENTERED/);assert.notEqual((await pixels())[3],bitmap);
 await trip.selectOption({index:1});await airport.selectOption('SLC');await text(/ARR A21.*\nDEP B12/s);
 await airport.selectOption('JAX');await text(/JAX FINAL ARRIVAL/);await text(/Uber.*baggage claim.*walk across/s,card);
 await p.locator('#itinerary-next').click();await text(/JAX SKY CLUB/);
 await p.evaluate(()=>native.gesture(2));await text(/JAX UBER\/LYFT/);
 await p.evaluate(()=>{native.failImage=true;});await airport.selectOption('PDX');
 await p.waitForFunction(()=>native.text[2]==='PDX AIRPORT OVERVIEW'&&!native.pages.at(-1).imageObject?.length);
 await airport.selectOption('JAX');await p.waitForFunction(()=>native.text[2]==='JAX FINAL ARRIVAL'&&native.pages.at(-1).imageObject?.length);
 await trip.selectOption({index:2});await airport.selectOption('ATL');await text(/ATL CONNECTION/);await text(/ARR C17.*\nDEP B18/s);await text(/D Center Point/i,card);assert.doesNotMatch(await card.innerText(),/Uber|rental/i);
 await trip.selectOption({index:3});await airport.selectOption('GEG');await text(/GEG FINAL ARRIVAL/);await text(/main terminal curb.*A\/B baggage claim/is,card);await text(/No Delta Sky Club verified/i,card);
 await airport.selectOption('ATL');assert.doesNotMatch(await card.innerText(),/Uber|rental/i);
 await p.locator('#itinerary-airport-code').fill('JFK');await p.locator('#itinerary-airport-form button').click();await text(/JFK AIRPORT OVERVIEW/);await text(/Delta Sky Club.*community/i,card);
 await p.locator('#itinerary-airport-code').fill('ZZZ');await p.locator('#itinerary-airport-form button').click();await text(/not in.*directory/i,p.locator('#itinerary-form-status'));
 const store=await p.evaluate(()=>JSON.stringify({...localStorage}));assert.doesNotMatch(store,/fixture-key-never-persisted/);
 await p.waitForFunction(()=>Object.keys(localStorage).some(k=>k.startsWith('native:gatevector:local-trips')));
 await p.evaluate(()=>Object.keys(localStorage).filter(k=>!k.startsWith('native:')).forEach(k=>localStorage.removeItem(k)));
 await ctx.setOffline(true);await p.reload();await p.waitForFunction(()=>document.querySelectorAll('#trips option').length===4);
 await p.evaluate(()=>window.dispatchEvent(new Event('offline')));
 await p.locator('#route-tab').click();await airport.selectOption('GEG');await text(/GEG FINAL ARRIVAL/);await text(/ARR C4/);await map().waitFor();
 assert.equal(await p.locator('#verify-provider').isDisabled(),true);
 assert.equal(await p.evaluate(()=>native.locates),0);assert.deepEqual([reads,breakdown,paid,pageErrors],[1,1,0,[]]);
 console.log('PASS: bundled G2 SDK startup, rebuild, text, PNG geometry/bytes and gestures; phone 320/390/980px; connected, final, stale and unknown gates; native-only offline reopen; one Free schedules fixture read.');
}finally{await browser.close();}
