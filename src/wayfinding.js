import { freshness } from './flight.js';

// Original topology from Port of Seattle A, B and Central Terminal maps (2026-09-01).
// Coordinates are schematic drawing units only, not measured distances or phone coordinates.
const nodes = {
  AB:{x:142,y:57,label:'A/B junction, Central Terminal'},
  'club-a1':{x:165,y:91,label:'Delta Sky Club near A1', short:'CLUB A1'},
  'club-a11':{x:241,y:41,label:'Delta Sky Club across from A11', short:'CLUB A11'},
};
const edges = [['A1','club-a1'],['A11','club-a11']];
const addConcourse = (groups, coords, prefix) => {
  let previous = 'AB';
  groups.forEach((gates,index) => {
    const [x,y] = coords[index];
    const id = `${prefix}-${index}`;
    nodes[id] = {x,y,label:`${prefix} Gates ${gates.join('/')}`, internal:true};
    edges.push([previous,id]); previous = id;
    gates.forEach((gate,i) => {
      nodes[gate] = {x:x+(i%2 ? 3 : -3),y:y+(i%2 ? 7 : -7),label:`Gate ${gate}`, short:gate};
      edges.push([id,gate]);
    });
  });
};
addConcourse([['A1','A2'],['A3','A4','A5'],['A6','A7','A8'],['A9','A10'],['A11','A12'],['A14','A20','A21']],
  [[157,70],[177,70],[196,80],[219,80],[243,62],[269,48]],'A');
addConcourse([['B1','B3'],['B4','B5','B5A'],['B6','B7','B7A'],['B8','B9'],['B10','B11','B12','B20','B21'],['B14','B15']],
  [[125,46],[103,28],[83,28],[62,28],[42,28],[20,28]],'B');

export const seaStarts = Object.entries(nodes).filter(([,n])=>!n.internal).map(([id,n])=>({id,label:n.label}));
export const seaDiagram = {nodes,edges};
export const MAP_LINK = 'https://www.portseattle.org/sea/maps';

const nonDeparting = new Set(['cancelled','departed','landed','diverted']);
export function routeTarget(state, choice, now = Date.now()) {
  if (state?.trip.origin !== 'SEA') return null;
  if (choice !== 'gate') return (choice === 'club-a1' || choice === 'club-a11') ? choice : null;
  const f = freshness(state, now);
  if (!['entered','checked'].includes(f) || nonDeparting.has(state.snapshot?.status)) return null;
  return Object.hasOwn(nodes,state.snapshot?.gate) && nodes[state.snapshot.gate].short === state.snapshot.gate ? state.snapshot.gate : null;
}

export function makeRoute(airport, start, target) {
  if (airport !== 'SEA' || !Object.hasOwn(nodes,start) || !Object.hasOwn(nodes,target) || nodes[start].internal || nodes[target].internal) return null;
  const queue = [[start]], seen = new Set([start]);
  for (let i=0; i<queue.length; i++) {
    const path = queue[i], current = path.at(-1);
    if (current === target) {
      const steps = [];
      const from = start.startsWith('B') && start !== 'AB' ? 'B' : start === 'AB' ? '' : 'A';
      const to = target === 'AB' ? '' : target.startsWith('B') ? 'B' : 'A';
      if (start === target) steps.push(`You selected ${nodes[target].label} as your start.`);
      else {
        if (path.includes('AB') && start !== 'AB') steps.push('Follow Central Terminal/A-B junction signs; stay airside.');
        if (to && (from !== to || path.includes('AB'))) steps.push(`At the junction follow ${to} Gates signs. Stay on Departures level.`);
        if (target.startsWith('club-')) {
          const landmark = target === 'club-a1' ? 'A1' : 'A11';
          steps.push(`Follow signs to Gate ${landmark} on Concourse A.`);
          steps.push(`At ${landmark}, follow Delta Sky Club entrance signs.`);
        } else if (target !== 'AB') {
          steps.push(`Follow Concourse ${to} signs to ${nodes[target].label}.`);
        }
      }
      return {path,steps,start: nodes[start].label,target:nodes[target].label,floor:'Departures / post-security'};
    }
    for (const edge of edges) {
      if (!edge.includes(current)) continue;
      const next = edge[edge[0] === current ? 1 : 0];
      if (!seen.has(next)) {seen.add(next); queue.push([...path,next]);}
    }
  }
  return null;
}

export function classifyFix(fix, now = Date.now()) {
  if (!fix || !Number.isFinite(fix.latitude) || Math.abs(fix.latitude)>90 || !Number.isFinite(fix.longitude) || Math.abs(fix.longitude)>180) return null;
  const {latitude,longitude} = fix;
  const accuracy = Number.isFinite(fix.accuracy) && fix.accuracy > 0 ? Math.ceil(fix.accuracy) : null;
  // Rough airport vicinity only. Never compare a phone sample against the drawing.
  const radius = 2500;
  const d = Math.hypot((latitude-47.45)*111200,(longitude+122.31)*75000);
  let context = 'uncertain';
  if (!Number.isFinite(fix.timestamp)) context = 'fix time unknown';
  else if (now - fix.timestamp > 30_000 || fix.timestamp - now > 10_000) context = 'stale';
  else if (accuracy && accuracy <= 300 && d + accuracy < radius) context = 'near SEA';
  else if (accuracy && accuracy <= 300 && d - accuracy > radius) context = 'not near SEA';
  return {latitude,longitude,accuracy,context,floor:null,start:null};
}
