# Facility Utility Intelligence

The first implementation extends the existing Facilities workflow with a full-page workspace using the application's authenticated API client and stored telemetry. It does not import the standalone ZIP's synthetic state.

## Open the workspace

Go to **Organisation → Facilities → Open Utility Intelligence**. The link is also available in the facility detail drawer and table view. Direct links use:

```text
/organisation/facilities/:facilityId/utility-intelligence
/organisation/facilities/:facilityId/utility-intelligence/utilities
/organisation/facilities/:facilityId/utility-intelligence/setup
/organisation/facilities/:facilityId/utility-intelligence/assets
/organisation/facilities/:facilityId/utility-intelligence/mappings
/organisation/facilities/:facilityId/utility-intelligence/telemetry?meter=0001
/organisation/facilities/:facilityId/utility-intelligence/energy
```

The facility must be returned by the organisation's existing facilities API. A missing facility and a failed request have separate states. Back to Facilities returns to the facilities tab.

The Facilities landing page also uses the existing telemetry APIs directly. Cards and table rows show the latest receipt, per-meter consumption over the last 24 hours, electricity CO₂ where available, and mapping/quality notes. Consumption refreshes every minute; source status uses the existing 10-second poll. Saved profile percentages and aggregate emissions strings are not used as measured results. Summary cards show registered sites, configured gateways, receiving sources and sources needing attention. Missing data is unavailable; a measured zero remains zero.

## Implemented

- **Industry setup, Assets and Meter mappings:** persisted industry/utility selection, equipment registry, field/tag configuration, preview and immutable activation history. See [configuration and migration](facility_configuration.md).
- **Overview:** source status, counts of meters observed in the selected period, usable intervals, review needs, and per-meter electricity/water results.
- **Utility explorer:** nine utility categories from the reviewed design. Availability comes from server meter profiles and stored readings. A category is not an installed asset or an activated template. Boiler process-only and unknown meters remain visible with their limitations.
- **Telemetry:** shared raw-reading inspector with the existing facility modal, meter deep links, polling, time windows, SIAS electricity and flow charts, original fields and delivery metadata.
- **Energy & Emissions:** the existing consumption panel, factors, exclusions, assumptions and saved calculation records. Saves use the exact displayed request period. Switching periods clears old quantities while loading; periods with no valid intervals have no consumption/emissions result. Measured zero remains valid.

Overview and explorer support 1-hour, 24-hour and 7-day consumption windows. Telemetry retains its existing 1,000-delivery limit. Source freshness and consumption coverage are separate: old stored readings can produce historical results even when the source is currently disconnected.

The consumption response now includes optional per-meter `assumptions`, independently of emissions, so water profile assumptions are visible as well as electricity warnings. The configuration increment adds four typed Nexus records and a mapping-snapshot column to saved emissions calculations.

## Measurement boundaries

Receipt timestamps are not device measurement timestamps. Per-meter quantities are never summed into a facility total because main/submeter relationships can overlap. Existing profile assumptions, factor limitations, partial coverage, ignored devices and API errors remain visible. The electricity result is labelled with its gas coverage; water has no carbon method here, and the boiler process signals do not establish fuel savings.

Creating a facility calculation record is separate from creating a product batch or issuing a passport. The existing batch production-window and passport provenance flow is retained.

## Remaining increments

Commissioning approvals, operational findings and maintenance, measured savings, and utility evidence review remain separate increments. Industry setup, asset registries and tag mappings are now implemented. These require the backend extensions described in the architecture and implementation roadmap; no browser-local simulated approvals or evidence are presented as real operations.

## Verification

The focused browser suite uses intercepted API responses to check navigation, meter isolation, error/empty states, mapping assumptions, period changes, invalid intervals and responsive layouts. Existing facility drawer, energy and telemetry tests also apply. `TestWaterConsumptionResponsePreservesMappingAssumptions` verifies the additive response contract without a database. A real-device/TimescaleDB end-to-end run remains separate from these checks.


Facility display update: cards and table include latest raw per-meter registers (up to1,000 deliveries in24h), independent of consumption eligibility. Message diagnostics remain visible; the status badge describes the latest individual delivery. Telemetry charts show numeric fields actually sent by the selected meter, including boiler process fields without inferred units.

Energy & Emissions supports custom start/end date-times in the browser's displayed local timezone. Apply with Calculate selected period; timestamps are converted to UTC for the existing API. Windows must be ordered, at most31 days, and end no later than now. Editing clears old results until applied; custom refresh retains exact bounds and Save calculation record posts the returned bounds. Quick1h/24h/7d presets remain available. Verified live29Dec2026 06:03–06:10 Asia/Kolkata =>00:33–00:40UTC,00101/0001 returned7.336kWh.20 focused browser tests and production build passed.

**Historical verification before the persisted-mapping cutover:** Gateway 09001 calculation mapping: the 11 vendor-listed electricity submeters now use differences of the raw kWh register, multiplier1, version instrutel-demo-2026-12-29.1. Vendor block names appear with results. The cumulative-register interpretation is explicit; the vendor declares this source simulated. Cards, workspace and energy panel label demonstration results, and saved calculation warnings retain this provenance. Offline samples, decreasing counters, gaps over5minutes and rates over the provisional2000kW limit remain excluded. No totals across meters are introduced. Live verification matched0001 to96.56kWh/65.178kgCO2 over2026-12-29T00:39:28.651Z–00:54:28.651Z; all11 meters returned results.21 browser regressions, consumption/API tests and frontend build passed. Local kind API updated without resetting storage.

Current API and passport calculations require an explicitly activated persisted mapping. Historical profiles are suggestions available through **Review legacy mapping suggestions**, never a runtime fallback. Existing saved calculations remain readable.

## Electricity MVP extension

The real facility-period electricity view is available under **Carbon Accounting**. [Electricity accounting MVP](electricity_mvp.md) documents the production-sheet batch contribution, explicit allocation, frozen evidence/reproduction and its electricity-only boundary. This does not establish complete PCF or regulatory readiness.
