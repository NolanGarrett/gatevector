---
version: alpha
name: GateVector
colors:
  primary: "#8AFF9E"
  neutral: "#07100B"
typography:
  body-md:
    fontFamily: monospace
    fontSize: 1rem
components:
  console:
    backgroundColor: "{colors.neutral}"
    textColor: "{colors.primary}"
---
# GateVector

## Overview
A departure instrument for the traveler, not an aircraft radar. The next decision wins the screen: has my gate changed, when do I need to leave, and where do I go? The cyberpunk influence is a compact instrument cluster, not animation, noise or tiny type. Unaffiliated with Delta and Even Realities.

## Colors
The glasses use their native monochrome display. Text and position carry meaning; color never distinguishes a delay from a cancellation.

## Layout
**Flight** — flight/date/origin identify a leg. Gate is the first large piece of information, followed by departure in airport-local time, status and freshness. A gate reassignment outranks ordinary status. Preserve the previous gate when known. Never turn missing data into “on time.”

**Wayfinding** — choose Gate or Sky Club. Show the destination, the next useful landmark, then the route overview. Prefer a legible schematic to a shrunken airport floor plan. Routes must distinguish a user-selected start, an approximate phone fix and a verified indoor position. Accuracy and floor matter. Never invent an indoor blue dot, a walk time or step-free access. Reroute or invalidate directions when the destination changes. Offer official airport information where native routing coverage ends.

**Trip setup** — use the phone panel inside Even App to add a flight number, local departure date and origin. No airline password, passenger name or booking reference. Multiple legs, if stored, remain local to the app. Ring/temple interaction handles everyday reading without pulling out the phone.

## Components
The glasses are the primary reading surface. Even App's WebView is the setup surface. Build one Even Hub package using the official bridge and CLI; no daemon, custom container, proxy, hosted frontend or second phone app. Direct external flight data is a data dependency, not a native capability. Display its provenance. No shared API key in source or package.

## Do's and Don'ts
- Say **entered**, **checked**, **stale**, **unavailable** or **demo** as appropriate. A refresh failure cannot promote a cached result to fresh.
- Identify flights by operating day and airport as well as number. Never silently pick the first of multiple legs.
- Prefer foreground refresh; do not promise background push or access to My Trips without a supported API.
- Do not publish a traveler's itinerary, credentials, location or account identifiers. Do not copy another HUD's art or an airport's map tiles into the app.
