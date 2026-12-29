# Facility configuration

Implemented on `nexus-demo-telemetry`, 29 December 2026. These workflows use saved Nexus configuration and received Timescale telemetry. They do not import synthetic ZIP measurements or certify equipment calibration.

## Use the screens

Open **Organisation → Facilities → Open Utility Intelligence**:

1. **Industry setup**: enter an industry and select the utilities used by this facility.
2. **Assets**: register equipment, installation location, utility, model/manufacturer and equipment type. Counts reflect saved records. Archive equipment after disabling its active meter mappings.
3. **Meter mappings**: discover observed meters/fields or enter a DEVID manually. Select an asset, role, measured/simulated/unknown source mode, cumulative register, unit, equipment multiplier, communication field/online value, maximum rate and maximum gap. Additional monitoring tags have explicit units, scaling and offsets.
4. Preview a selected time window against stored readings. Preview writes neither a mapping nor a calculation. Missing/offline/nonnumeric signals remain unavailable.
5. Save a draft, then explicitly activate its immutable revision. Only first activation may be backdated; later edits/disable actions take effect at activation time. Editing creates another revision. Disabling requires a reason.
6. **Energy & Emissions** and existing facility cards use the same mappings as product/passport calculations. Choose a custom period, inspect mapping/factor provenance and save an exact-window calculation.

Gateway connection settings remain on facility registration/edit, including any editable autofill. Configuration records never store broker credentials. Equipment/location entered for local review is labelled for confirmation; live readings come from the registered broker.

## Supported interpretation

- Electricity: cumulative Wh or kWh. Unit conversion is separate from the equipment CT/PT multiplier and both are retained in calculation snapshots.
- Volume: cumulative L or m3. No carbon method is inferred from a volume register.
- Monitoring-only: named numeric tags with units, scale and offset; no inferred fuel consumption or emissions. Unknown units must remain explicitly unconfirmed.
- The existing SIAS/Instrutel envelope (`SNO`, `DEVID`, scalar fields) is supported; arbitrary nested payload/protocol adapters remain outside this increment.
- Counter resets, offline/missing fields, rate violations and excessive gaps retain the existing exclusion rules. Revision boundaries are never bridged by a counter delta. Mixed consumption kinds require a narrower window.
- Main/submeter roles do not authorize summing meters. Source mode remains visible; periods including simulated readings remain demonstration calculations.

## Storage and API

`UtilitySetup`, `FacilityAsset`, `MeterBinding` and `MappingRevision` are tenant-owned typed Nexus records. Mapping definitions and activation history are validated JSON inside their respective typed records. Asset references are facility-scoped. Configuration reads have no in-memory fallback. Timescale retains raw messages, derived intervals and saved emissions with exact mapping snapshots (source, binding, revision, fields/scaling, roles and limits).

Routes are under `/api/v1/organisation/facilities/{id}`:

| Route | Methods |
| --- | --- |
| `utility-configuration` | GET, PUT |
| `assets`, `assets/{assetId}` | GET/POST, GET/PATCH |
| `meter-mappings`, `meter-mappings/{id}` | GET/POST, GET/PATCH |
| `meter-mappings/{id}/revisions` | POST |
| `meter-mappings/preview` | POST |
| `meter-mappings/observed` | GET (latest per meter, 24 hours, at most 200 meters) |
| `meter-mappings/legacy-suggestions` | GET (explicit review only) |

Writes require signed owner/admin/facility-manager authorization. Facility-manager assignments are resolved from the persisted user. Every referenced asset/binding/revision is checked in the owning facility. Duplicate normalized meter IDs (`1` / `0001`) are rejected. Expected revisions reject stale edits; PostgreSQL transaction advisory locks coordinate facility writes across API replicas, while Nexus resource versions provide record-level compare-and-swap. Both stores must be available for writes. A failed or uncertain save is an error requiring reload, not a successful UI state.

## Upgrade existing installations

Deploy regenerated CRDs before restarting the API. The existing local updater performs a data-preserving CRD/image/API rollout:

```sh
cd /Users/dt032761/work/mygithub/carbon-poc
node scripts/kind_environment.mjs
```

This reuses the existing `saurient-dev` cluster, secrets and database volume. Do not run reset or delete the cluster to upgrade. API startup applies the additive `emission_calculations.mapping_snapshots` migration. `deploy/app-manifests.yaml` also includes permissions for the four new inventory record types; the local `deploy/nexus-app.yaml` already grants inventory permissions.

There is **no automatic legacy activation**. Existing facilities must save industry/utilities and assets, then use **Review legacy mapping suggestions**, choose the asset and confirm fields/units/limits/source mode before saving and activating. Excluded legacy devices are suggested as monitoring-only and retain the reason as an assumption. Suggestions contain no telemetry or installed-asset claims. Previously saved calculations remain readable, including records without mapping snapshots.

The offline historical capture tool now requires explicit `-legacy-profiles`; it is not a substitute for the persisted API resolver. Factors remain in the existing versioned factor registry; no factor-administration workflow was added.

## Acceptance evidence

29 December 2026, isolated kind `carbon-config-check`, separate Timescale and API ports 18190/18191:

- Real browser journey: setup/save/reload, asset/save/reload, draft mapping/activation/reload.
- Configuration survived both API restart and a real kind control-plane restart.
- Two API processes sharing real Nexus/PostgreSQL: concurrent same-version edits returned one 200 and one 409. Creating `1` after `0001` returned 409.
- Authorized live gateway 00101, DEVID 0001: receipts `2026-12-29T06:21:25.767868Z` and `06:22:27.529584Z` held WhRec 82,512,912 and 82,514,424. Independent difference = **1.512 kWh**. API result matched; 0.675 kg/kWh produced **1.0206 kg CO2**. Saving/reopening the calculation retained its mapping revision. This checks software arithmetic, not physical calibration.
- Backend tests passed for utility models, Nexus persistence, telemetry/consumption, API and passport integration, using an isolated real Timescale database. Retained tests cover unlisted gateway mappings, immutable snapshots, normalized IDs, cross-facility/tenant denials, stale/concurrent edits, archive restrictions, communication status and revision boundaries.
- **25 browser regressions passed**, including setup/assets, preview without activation, conflict recovery, read-only controls, narrow screens, existing utility/energy/raw readings and SaurGraph login wording.
- Datamodel regeneration and generated-package compilation passed. Frontend production build passed. Strict `npm run typecheck` still reports the pre-existing application-wide errors; no errors were reported in the new configuration or changed utility/energy components. The existing large-bundle warning remains.

Local manual review uses the running app at `http://localhost:5173` and the updated API at `http://localhost:18080`. Credentials are supplied directly to the user, never checked into documentation. A real browser login on port 5173 passed, followed by saved setup, asset, active mapping and reload checks. The same browser verified live energy, expanded the mapping provenance (Wh conversion 0.001, equipment multiplier 1) and saved a calculation record. The review organisation has one explicitly configured live main incomer; installation details and quality limits remain labelled for confirmation. The isolated validation resources are removed after verification; the user's local app remains running.

## Implementation pointers

- Domain/resolver: `internal/utility`.
- Typed graph and repository: `datamodel/inventory/utility.go`, `internal/nexus/facility_utility.go`.
- API/authorization/coordinator: `internal/api/facility_utility.go`.
- Calculation integration: `internal/telemetry/consumption/store.go`, `internal/api/emissions.go`, `cmd/api/metered_scope2.go`.
- UI: `FacilityConfiguration.tsx`, `UtilityIntelligenceView.tsx`, `FacilityEnergyPanel.tsx`.
- Regression tests: `internal/api/facility_utility_test.go`, `internal/nexus/facility_utility_test.go`, `internal/utility/model_test.go`, `e2e/specs/facility_configuration.spec.ts`.

Source changes are maintained on `nexus-demo-telemetry`.

## Nexus subscription reads and page performance

The facility configuration repository now uses the Nexus client exclusively. Its hand-written extension (`scripts/templates/local_utility.go.tmpl`, installed as `build/nexus-client/local_utility.go`) uses existing Nexus subscription stores and write overlays. Startup waits for initial synchronization of configuration and graph ancestors. Watch events refresh records across instances; reads return deep copies and enforce tenant/facility ownership. Confirmed writes remain visible before their watch event arrives, and acknowledged overlays are retired.

Read-only routes fetch only their required collections. Consumption preview and passport automatic meter selection each capture one configuration snapshot for all meters in that request. Mutation validation deliberately requests fresh state through the Nexus client while holding the PostgreSQL coordinator lock; Nexus writes enforce resource-version conflicts. The generic generated patch method has no version precondition, so the extension provides explicit CAS methods. No direct Kubernetes client remains in `internal/nexus/facility_utility.go`; Kubernetes transport stays inside the Nexus client. No TTL cache or increased Kubernetes QPS is needed.

Measured on the running local app: before the fix, consumption took 11.6 seconds, setup 5.4 seconds and assets 4.8 seconds. After subscribing and reusing snapshots, three real browser loads reached populated overview/configuration in **147, 122 and 123 ms**; consumption requests took **7, 5 and 6 ms**. These local measurements are not deployment-wide latency guarantees. Live save/immediate reload and stale-update 409 checks passed. Backend regressions passed, including tests for zero transport reads from subscribed collections, watch updates, tenant isolation, read-after-write, fresh mutation checks and request snapshot isolation.
