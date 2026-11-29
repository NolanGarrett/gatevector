# GateVector

A Delta departure HUD and SEA airside wayfinding tool for Even G2. One Even Hub plugin: setup in the Even Realities App, flight and route cards on the glasses. No hosted service, proxy, second app, analytics, or shared flight-data key.

**[Download GateVector 0.1.0 (`.ehpk`)](release/GateVector-0.1.0.ehpk)** · [Design](DESIGN.md)

## Get your flight onto G2

1. Open GateVector in the Even Realities App and select **Open Delta My Trips**. Enter your confirmation code and name **only on Delta’s site**. If the Even WebView won’t open the link, use the address shown under **Link didn’t open?** in your phone browser.
2. Return to GateVector. Save the Delta flight number, origin, and departure date **at that origin**. Destination, scheduled time, updated time/date, and gate are optional. Copy only those fields from Delta or airport signs. **No key needed.** This is a manual handoff, not a reservation import or sync.
3. Pick a saved leg. Use **Edit selected leg** when the board changes. Entered details show as **TRAVELER ENTERED** and remain available locally offline and after reopening. You can remove a leg at any time.
4. To add several legs, expand **Paste multiple flight legs**, enter one line per leg (for example, `DL456 SEA 2026-12-01 ATL 23:50 A11`), and review before saving. Don’t paste a full reservation. Duplicate legs are not overwritten. The app does not retain the paste.

On the glasses: tap to switch Flight / Wayfinding, swipe up on Flight to check the selected flight, swipe in Wayfinding for the previous/next step, double tap for the native exit prompt. A gate change interrupts the current view; tap once to acknowledge it. The phone has equivalent controls.

## Optional flight checks

GateVector can check the selected Delta flight with [AirLabs Schedules](https://airlabs.co/docs/schedules). Enter **your own** key in GateVector’s phone panel, then choose **Check flight now**. The key is held in this session only. Requests go directly over HTTPS to `airlabs.co` with flight number, origin, and key. Use only a key and plan that permit this usage; AirLabs specifies the key as a query parameter, so its service and network debugging tools may record it. No requests are sent until you connect and check, or explicitly enable checks every 3 minutes while the WebView is visible. There is no background push.

AirLabs documents a window of up to **10 hours ahead**. GateVector matches an exact flight number, origin and **scheduled departure’s local date**; it refuses ambiguous, incomplete or mismatched results. `CHECKED` means GateVector recently fetched the result, not that the provider’s underlying data is current. `STALE` means you reopened the app with a locally cached result, disconnected the provider, a check failed, or the last successful check is at least five minutes old. Missing gate, delay or status remains unknown. Only the last normalized result and pending gate change per saved leg are retained on the phone; a cached value never becomes fresh or drives a route after reopening. Edit the leg with verified details to use manual routing again. The app compares consecutive known provider gates for the selected flight; a differing gate raises an on-screen notice until acknowledged. A checked gate route is reset on reassignment and removed when the gate is missing, stale or outside native coverage. Uncheck automatic checks or disconnect the provider any time.

Use [Delta’s official flight status](https://www.delta.com/flightstatus/search) or airport boards if no provider result is available. AirLabs’ credential-free error response was read cross-origin in Chromium. An authorized live lookup and the installed phone network path have **not** been verified; synthetic responses test the rest of the flow. No supported keyless Delta feed is included.

## Native wayfinding coverage

**SEA, departures level, after security:** Central Terminal A/B junction, the A and B piers, and Delta Sky Clubs near A1 and across from A11. Supported A gates: A1–A12, A14, A20 and A21. Supported B gates: B1, B3, B4, B5, B5A, B6, B7, B7A, B8–B12, B14, B15, B20 and B21. No other airports, concourses, train transfers, security crossings, lounge admission checks, walk-time estimates, or step-free routing in this version.

Select **Wayfinding**, choose the departure gate or a Sky Club, and confirm a signed landmark you can see. The original schematic shows the route from that start, not a position marker. Follow current airport signs; they take precedence. [Official SEA maps](https://www.portseattle.org/sea/maps) open separately. The optional Even phone fix shows coarse SEA vicinity, horizontal accuracy and **floor unknown**. It does not set your start, snap you to a gate or imply indoor positioning. Manual landmark selection remains available if permission is declined or a fix is unavailable. Location stays in memory while visible and is never sent or stored.

Topology sources: Port of Seattle’s September 2026 [Concourse A](https://www.portseattle.org/sites/default/files/2026-09/Web-ConcA_09.01.26.pdf), [Concourse B](https://www.portseattle.org/sites/default/files/2026-09/Web-ConcB_09.01.26.pdf), [Central Terminal](https://www.portseattle.org/sites/default/files/2026-09/Web-CentralTerminal_09.01.26.pdf), and [lounge directory](https://www.portseattle.org/services-amenities/airport-lounges); Delta’s [SEA lounge announcement](https://news.delta.com/mediakit/seattle-tacoma-international-airport). No map images or tiles are bundled.

## Install or test

This is a **developer package**, not an Even Store listing. Downloading the `.ehpk` does not install it directly on a phone.

- **Installed private build:** With an existing Even Hub developer account, create/select the app in the [Even Hub Developer Portal](https://hub.evenrealities.com/), upload the `.ehpk` as a Private build, then open the Even Realities App with Developer Mode enabled and go to **Even Hub → Me → Apps → Private builds → Install**. Your account must be allowed to upload under the package ID. If needed, change `app.json`’s `package_id` to your own namespace and rebuild. Follow [Even’s Private Testing instructions](https://hub.evenrealities.com/docs/test/private-testing). Nothing has been submitted to Even Hub.
- **QR developer preview:** Clone the repo, then run `npm ci` and `npm run dev -- --host 0.0.0.0`. On the same trusted Wi-Fi network, run `npx evenhub qr --url http://YOUR-COMPUTER-LAN-IP:5173`. Scan from **Even Hub Developer Mode** on your phone with G2 connected. This local development server is not needed for installed operation. See [Even Hub architecture and testing options](https://hub.evenrealities.com/docs/get-started/architecture).
- **Official simulator:** While the development server runs, use `npx --yes --package=@evenrealities/evenhub-simulator@0.9.5 -- evenhub-simulator http://localhost:5173`. Linux needs WebKitGTK and a graphical session.

Build with Node.js 20.19+, 22.12+, or newer supported Node. `npm test` exercises leg validation, exact provider matching, errors, gate changes, stale data, and SEA topology. `npm run build` creates the phone/SDK payload. With a Playwright Chromium installed, `node test/traveler.browser.mjs` exercises the production build, including leave/return, save, offline edit, reopen and wayfinding. `npm run pack` uses official Even Hub CLI `0.2.0` and the pinned SDK `0.0.16` to write the `.ehpk` under `release/`. Manifest minimum: Even Realities App 2.5.0.

GateVector is independent and unaffiliated. Airline information, airport signage and staff are authoritative. No claim of physical G2 validation or store access.
