import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {spawn} from 'node:child_process';
const url='http://127.0.0.1:44872';const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','preview','--host','127.0.0.1','--port','44872','--strictPort'],{stdio:'ignore'});let browser;
try {
 for(let i=0;;i++){try{if((await fetch(url)).ok)break;}catch{}if(i===50)throw Error('Preview unavailable');await new Promise(r=>setTimeout(r,100));}
 browser=await chromium.launch();const ctx=await browser.newContext();await ctx.route('**/*',r=>new URL(r.request().url()).origin===url?r.continue():r.abort());const p=await ctx.newPage();await p.goto(url);
 await p.getByText('Paste multiple flight legs',{exact:true}).click();await p.locator('#paste').fill('DL12 PDX 2027-02-12 LAX 10:00\nDL13 LAX 2027-02-12 BOS 13:00\nDL14 BOS 2027-02-12 JFK 18:00');await p.locator('#preview').click();await p.locator('#save-import').click();await p.getByRole('tab',{name:'Wayfinding'}).click();
 const airports=p.getByLabel('Itinerary airport',{exact:true});assert.equal(await airports.count(),1,'Wayfinding must offer itinerary airports');
 for(const reopen of [false,true]){if(reopen){await p.reload();await p.getByRole('tab',{name:'Wayfinding'}).click();}assert.deepEqual(await airports.locator('option').evaluateAll(xs=>xs.map(x=>x.value)),['PDX','LAX','BOS','JFK']);assert.equal(await airports.inputValue(),'LAX');
 for(const code of ['PDX','LAX','BOS','JFK']){await airports.selectOption(code);assert.ok((await p.locator('#hud').innerText()).includes(code));assert.ok(await p.locator('#hud-map').isVisible());assert.ok(!await p.locator('#route-target').isVisible());assert.ok(await p.locator('#itinerary-landmark option').count()>1);await p.locator('#itinerary-landmark').selectOption({index:1});assert.ok((await p.locator('#hud-headline').innerText()).includes('LANDMARK'));}}
 await p.locator('#trips').selectOption({index:1});assert.equal(await airports.inputValue(),'BOS');console.log('PASS: imported, restored and switched itinerary maps/landmarks for all distinct airports; active destination follows; no GPS, provider or remote map service.');
}finally{await browser?.close();server.kill();}
