import { gateCode } from './flight.js';

const ENDPOINT = 'https://airlabs.co/api/v9/schedules';
const STATUS = { scheduled:'scheduled', cancelled:'cancelled', canceled:'cancelled', active:'departed', 'en-route':'departed', landed:'landed', diverted:'diverted' };
const hasStatus = value => typeof value === 'string' && Object.hasOwn(STATUS, value);
const localStamp = (value) => {
  if (typeof value !== 'string') return null;
  const m = /^(20\d\d-\d\d-\d\d)[ T]([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/.exec(value);
  if (!m || !Number.isFinite(Date.parse(m[1])) || new Date(m[1]).toISOString().slice(0,10) !== m[1]) return null;
  return {day:m[1], time:`${m[2]}:${m[3]}`};
};

export function readAirLabs(body, trip, checkedAt = Date.now()) {
  if (body?.error) throw new Error('AirLabs rejected the request. Check your key, plan or quota.');
  if (!Array.isArray(body?.response)) throw new Error('AirLabs returned an unreadable response.');
  if (body.request?.has_more) throw new Error('AirLabs returned incomplete results; no leg was selected.');
  const matches = body.response.filter(row => row?.flight_iata === trip.number && row.dep_iata === trip.origin && localStamp(row.dep_time)?.day === trip.day);
  if (matches.length === 0) throw new Error('No exact flight found. Check flight, airport and date; AirLabs looks up to 10 hours ahead.');
  if (matches.length > 1) throw new Error('Multiple exact legs matched. Use the airline flight board to confirm.');
  const row = matches[0];
  const estimate = localStamp(row.dep_estimated);
  const actual = localStamp(row.dep_actual);
  const delay = Number.isInteger(row.dep_delayed) && row.dep_delayed >= 0 && row.dep_delayed < 10080 ? row.dep_delayed : null;
  const delta = [row.dep_time_ts, row.dep_estimated_ts].every(v => Number.isSafeInteger(v) && v > 0) ? Math.round((row.dep_estimated_ts - row.dep_time_ts) / 60) : null;
  return {
    source:'provider', provider:'AirLabs', checkedAt, gate:gateCode(row.dep_gate),
    destination:typeof row.arr_iata === 'string' && /^[A-Z]{3}$/.test(row.arr_iata) ? row.arr_iata : null,
    localTime:localStamp(row.dep_time).time, estimateTime:estimate?.time ?? null, estimateDay:estimate?.day ?? null,
    actualTime:actual?.time ?? null, actualDay:actual?.day ?? null,
    status:hasStatus(row.status) ? STATUS[row.status] : 'unknown',
    delayMinutes:delay ?? (estimate && delta !== null && delta >= 0 && delta < 10080 ? delta : null),
  };
}

export async function lookupFlight(trip, key, fetcher = fetch, abort = undefined) {
  if (!key) throw new Error('Enter your own AirLabs key to check flight data.');
  const url = new URL(ENDPOINT);
  url.search = new URLSearchParams({flight_iata:trip.number, dep_iata:trip.origin, api_key:key});
  const timeout = AbortSignal.timeout(10_000);
  let reply;
  try {
    reply = await fetcher(url, {method:'GET', mode:'cors', redirect:'error', credentials:'omit', referrerPolicy:'no-referrer', cache:'no-store', signal:abort ? AbortSignal.any([timeout,abort]) : timeout});
  } catch {
    throw new Error('AirLabs connection failed. Check network or retry.');
  }
  if (reply.status === 401 || reply.status === 403 || reply.status === 429) throw new Error('AirLabs rejected the request. Check your key, plan or quota.');
  if (!reply.ok) throw new Error('AirLabs is temporarily unavailable.');
  let body;
  try {body = await reply.json();} catch {throw new Error('AirLabs returned an unreadable response.');}
  return readAirLabs(body, trip);
}
