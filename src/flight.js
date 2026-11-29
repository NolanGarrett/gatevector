export const STALE_MS = 300_000;
export const tripKey = ({number, origin, day}) => `${number}/${origin}/${day}`;

export function makeTrip(number, origin, day) {
  const match = /^DL\s*0*(\d{1,4})$/i.exec(String(number).trim());
  if (!match || Number(match[1]) === 0) throw new Error('Use a Delta flight number, such as DL456.');
  origin = String(origin).trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(origin)) throw new Error('Enter a 3-letter departure airport.');
  if (!/^20\d\d-\d\d-\d\d$/.test(day) || !Number.isFinite(Date.parse(day)) ||
      new Date(day).toISOString().slice(0,10) !== day) throw new Error('Enter a valid local departure date.');
  return { number:`DL${Number(match[1])}`, origin, day };
}

export function gateCode(value) {
  if (typeof value !== 'string') return null;
  const gate = value.trim().toUpperCase().replace(/\s+/g, '');
  return /^[A-Z0-9-]{1,8}$/.test(gate) && /[0-9]/.test(gate) ? gate : null;
}

export function manualSnapshot(gate, localTime) {
  const normalized = gateCode(gate);
  if (gate.trim() && !normalized) throw new Error('Enter a gate like A6 or leave it blank.');
  if (localTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(localTime)) throw new Error('Enter a valid local departure time.');
  return { gate:normalized, localTime, source:'entered', status:'unknown' };
}

export function applyUpdate(state, update) {
  if (update instanceof Error) return {...state, error:update.message};
  const providerGate = update.source === 'provider' ? update.gate : null;
  const previous = state.lastProviderGate ?? (state.snapshot?.source === 'provider' ? state.snapshot.gate : null);
  const next = {...state, snapshot:update, error:null, lastProviderGate:providerGate ?? previous};
  if (previous && providerGate && previous !== providerGate) next.notice = {from:previous, to:providerGate};
  return next;
}

export function freshness(state, now = Date.now()) {
  if (!state?.snapshot) return 'unavailable';
  if (state.snapshot.source !== 'provider') return state.snapshot.source;
  return state.error || !Number.isFinite(state.snapshot.checkedAt) || now - state.snapshot.checkedAt >= STALE_MS ? 'stale' : 'checked';
}
