# PM handoff — facility configuration

Validated on 29 December 2026 against the running local UI and backend, using normal login and stored broker telemetry. No API responses were mocked. The final validation made no configuration changes.

## Start here

- [Gateway 09001 — five filled setup screens](facility-1/README.md)
- [Gateway 00101 — five filled setup screens](facility-2/README.md)

Follow Facility → Industry and utilities → Asset → Meter mapping → Activate revision. The guides specify every shown value and the Save/Activate action. Facility, Add asset and New meter mapping images are normal forms filled from the saved definitions, without submitting duplicate records. The activation images show already-active saved state. The current local records are ready for review; do not create duplicates.

## What passed

Both facilities have persisted industry/utilities, an active electrical asset selectable in mapping, and an active meter 0001 revision that remains active after reload. Both gateways are receiving fresh broker deliveries. The actual Preview mapping button and Load electricity button succeeded. Preview, active calculation and independent arithmetic against stored raw readings agreed. Filled facility, asset and mapping forms passed browser form validation. No JavaScript errors or failed API responses occurred during the final workflow check. Screenshot links and verification JSON were checked.

| Gateway | Verified meter | Quantity | Electricity emissions |
| --- | --- | --- | --- |
| 09001 | 0001 | 4.78 kWh | 3.2265 kg CO2 |
| 00101 | 0001 | 14.904 kWh | 10.0602 kg CO2 |

Detailed calculation screenshots remain in each facility's verification subfolder. [Final validation record](pm-validation.json).

## What this handoff does not establish

Only meter 0001 is configured and verified on each gateway; the other observed meters remain unmapped. Gateway 09001 is vendor-declared simulated, although its deliveries are received through the real broker and stored normally. Its selected interval has partial coverage. Both calculations explicitly flag an emission factor applied outside its stated coverage period and cover CO2 only, not CO2e. Factor applicability, physical calibration, actual installation/industry details and the provisional 2000 kW quality limit require confirmation before approved reporting. These screens demonstrate configuration and electricity calculation, not a complete PCF or independent emissions approval.

Configuration and telemetry are stored in this local environment. Sharing screenshots or pushing Git files does not copy those records into another PM environment.
