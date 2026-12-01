// Official directions are intentionally text-only unless the bundled community map has
// a matching location. A named concourse or curb is not a point or walking route.
const jax='https://www.flyjacksonville.com/';
const geg='https://www.spokaneairports.com/getting-to-and-from/';
const delta='https://www.delta.com/us/en/delta-sky-club/locations';
const club=(label,directions,source,gate=null)=>({label,directions,source,gate});
const ground=(label,directions,source)=>({label,directions,source});
export const airportGuides={
  JAX:{clubs:[club('Concourse A','Main terminal, Concourse A. Follow Delta Sky Club signs.',`${jax}content.aspx?id=11`)],ground:[
    ground('Uber/Lyft','From baggage claim, follow App-Based Rides signs and confirm the pickup in the Uber or Lyft app.',`${jax}jaxex/content.aspx?id=13`),
    ground('Rental cars','Counters in baggage claim. For on-airport rentals, walk across the street to the cars; no shuttle needed.',`${jax}Content.aspx?id=31`),
  ]},
  GEG:{clubs:[],clubSource:'https://www.spokaneairports.com/at-the-airport/map/',ground:[
    ground('Uber/Lyft','Main terminal curb. Follow pickup signs when you exit baggage claim.',`${geg}ground-transportation/`),
    ground('Rental cars','Counters in the Ground Transportation Center near A/B baggage claim.',`${geg}rental-cars/`),
    ground('Public buses','STA stops at the Concourse C curb and the Ground Transportation Center for downtown and West Plains connections.',`${geg}ground-transportation/`),
  ]},
  SLC:{clubs:[
    club('Concourse A','After security; around the corner from Starbucks on Concourse A.','https://slcairport.com/airport-services/'),
    club('Concourse B','After security; entrance by Ally the Allosaurus on Concourse B.','https://slcairport.com/airport-services/'),
  ]},
  ATL:{clubs:[
    club('T6','Concourse T, near gate T6.',delta,'T6'),
    club('A Centerpoint','Concourse A Centerpoint.','https://news.delta.com/delta-sky-clubs-level-upgrades-phl-atl-and-whats-next'),
    club('A17','Concourse A, near gate A17.','https://news.delta.com/delta-sky-clubs-level-upgrades-phl-atl-and-whats-next','A17'),
    club('B18','Concourse B, near gate B18.',delta,'B18'),
    club('C37','Concourse C, near gate C37.','https://news.delta.com/delta-sky-clubs-level-upgrades-phl-atl-and-whats-next','C37'),
    club('D Center Point','Concourse D Center Point.','https://news.delta.com/southern-charm-meets-city-flair-delta-unveils-new-sky-club-hartsfield-jackson'),
    club('E15','Concourse E, across from gate E15.',delta,'E15'),
    club('F','Concourse F mezzanine.',delta),
  ]},
};
