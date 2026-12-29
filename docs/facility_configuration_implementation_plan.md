# Facility configuration implementation plan

Status: **implemented locally and verified, 29 December 2026** on `nexus-demo-telemetry`. The plan below records the original baseline at `1bf1c1e`; current behavior, rollout instructions and acceptance evidence are in [facility configuration](facility_configuration.md). The user subsequently authorized implementation and updating the running local app for manual review.

## Goal and scope

Implement three working, persisted workflows from the Utility Intelligence design:

1. Industry onboarding: save a facility's industry and selected utilities.
2. Asset registry: save equipment, installation location, utility classification and meter relationships.
3. Device/tag mapping: configure payload fields, units, multipliers, meter roles and quality limits, and use those saved mappings for calculations.

No mock production data, generated readings, browser-only records, or gateway serials embedded in calculation logic. A template may suggest configuration but must not create measurements or silently activate a mapping. Empty states must stay empty until users configure records and telemetry arrives.

Retain Carbon Passport's existing architecture. This is a scoped implementation of the registry and mapping foundations in [the implementation roadmap](carbon_passport_implementation_roadmap.md), principally G01/G08. Commissioning approvals, Facility Agent rules, maintenance, savings and MRV evidence workflows remain separate increments. Configuring a mapping does not certify a meter's calibration or validate a physical installation.

## Verified starting point

| Area | Current implementation and required change |
| --- | --- |
| Facility registration | `internal/api/organisation.go` persists facility identity/profile in Nexus. MQTT connection details are saved through `telemetry.Store`; keep this existing boundary. |
| Telemetry | `internal/telemetry` authenticates subscriptions and stores received payloads in TimescaleDB. This scope reuses the existing SIAS/Instrutel MQTT payload envelope (`SNO`, `DEVID`, `COMM`); arbitrary protocols and nested payload adapters are not included. |
| Utility workspace | `digital-passport-app/src/components/views/utility-intelligence/UtilityIntelligenceView.tsx` has Overview, Utility explorer, Telemetry and Energy & Emissions. Add setup, asset and mapping sections here. |
| Configuration persistence | Facilities currently use a Nexus profile annotation; there is no dedicated industry/asset/mapping implementation. Add typed graph records for these expanding collections rather than growing an unbounded annotation or JSON document. |
| Calculation profiles | `internal/telemetry/consumption/profile.go` defines mappings by gateway serial and DEVID in code. Replace runtime lookup with a tenant/facility-scoped persisted resolver. |
| Lookup consumers | Change all four current lookup sites: preview and save in `internal/api/emissions.go`, calculation in `internal/telemetry/consumption/store.go`, and batch meter selection in `cmd/api/metered_scope2.go`. Updating only the facility UI would leave passport calculations inconsistent. |
| Factors | The versioned factor registry is separate from device mappings. Continue using it; factor administration is outside this scope. |
| Environment | The user deleted `saurient-dev` and its node-local data. Previous live E2E facilities/accounts/readings must not be assumed to exist. Do not restart or recreate this stack during planning. |

## User workflow

1. Create a facility through the existing form. Supply gateway connection details there; autofill remains editable convenience only.
2. Open **Utility Intelligence → Industry setup**. Choose an industry (including an Other option with a supplied name) and utilities. Save to the server; show saved status and reload persisted values.
3. Open **Assets**. Add equipment with a name, utility type and installation location. Edit or archive equipment through the API. Show actual configured counts, not sample assets.
4. Open **Meter mappings**. Select an asset and the facility's registered gateway. Choose an observed meter or enter its DEVID manually. Observed fields come from stored messages and include sample value and receipt time; no values are generated.
5. Configure named tags and designate the primary cumulative register if consumption is required. Select source units, multiplier, meter role and quality limits. A monitoring-only mapping may have no consumption register.
6. Preview against a chosen period of stored telemetry. Show samples, exclusions, consumption and interpretation assumptions without saving a calculation or changing the active mapping.
7. Save and activate a validated mapping revision. Configuration validation can pass without readings; the UI must distinguish **configured, awaiting readings** from a successful preview and from physically verified data.
8. Existing Facilities cards, utility views, custom-period calculations and batch/passport flows resolve the same saved revision. No matching mapping means raw telemetry remains visible with a **mapping required** action.

## Persistence and data contracts

Use Nexus for configuration and ownership, TimescaleDB for raw readings and calculated intervals. Keep gateway secrets in the existing encrypted telemetry source store; never duplicate them in graph records, previews, browser storage or logs.

Extend `datamodel/inventory` and regenerate the Nexus client, CRDs and associated artifacts through `scripts/build_datamodel.sh`. Follow existing tenant ownership conventions and generated record helpers. Exact generated type names may follow repository conventions, but the following contracts are required:

| Record | Required fields and relationships |
| --- | --- |
| Facility utility configuration | Tenant/facility identity, industry code/name, selected utility codes, revision, updated-at/by. Utilities use stable codes; industry choice does not imply an asset exists. |
| Asset | Stable ID, owning facility, name, utility code, location text, optional equipment type/manufacturer/model, active/archived status, revision, created/updated-at/by. Location can start as text; separate area/line hierarchies are deferred. |
| Meter binding | Owning facility, telemetry source identity, gateway serial, original and normalized DEVID, asset reference, meter role (`main`, `submeter`, `process`), source mode (`measured`, `simulated`, `unknown`), active revision reference, enabled/disabled state and reason. |
| Mapping revision | Immutable revision ID, binding/asset references, effective-from/to, tag definitions, calculation kind, cumulative-register designation, units, conversion/multiplier, communication semantics, maximum rate and maximum gap, assumptions, creator/time. Retain prior revisions. |
| Tag definition | Canonical metric name, source payload field, physical quantity/unit, scale and optional display offset. Consumption registers must use an explicit supported cumulative method; do not silently integrate instantaneous power or flow. |

Assets can have several meters; each meter has one active asset binding in this first increment. Shared meters and allocation percentages require a later explicit allocation model. Storing main/submeter roles does not authorize summing them into a facility total.

Keep proposed templates independent of gateway serial and DEVID: e.g. active-energy counter in Wh, active-energy counter in kWh, cumulative volume, monitoring-only signals. Users must bind and confirm a template. Templates contain no connection credentials or live readings.

## API behavior

Proposed routes, under the existing authenticated API:

| Operation | Route |
| --- | --- |
| Read/save onboarding | `GET/PUT /api/v1/organisation/facilities/{id}/utility-configuration` |
| List/create assets | `GET/POST /api/v1/organisation/facilities/{id}/assets` |
| Read/edit/archive asset | `GET/PATCH /api/v1/organisation/facilities/{id}/assets/{assetId}` |
| List/create bindings | `GET/POST /api/v1/organisation/facilities/{id}/meter-mappings` |
| Read binding and history | `GET /api/v1/organisation/facilities/{id}/meter-mappings/{mappingId}` |
| Create mapping revision | `POST /api/v1/organisation/facilities/{id}/meter-mappings/{mappingId}/revisions` |
| Activate/disable binding | `PATCH /api/v1/organisation/facilities/{id}/meter-mappings/{mappingId}` |
| Preview proposed revision | `POST /api/v1/organisation/facilities/{id}/meter-mappings/preview` |
| Observed meters/tags | A bounded facility-scoped discovery endpoint derived from stored telemetry, with sample-window/limit information. Do not imply a capped history response is a complete device inventory. |

Add explicit subresource routing before the current generic facilities handler; nested requests must not fall through to facility CRUD. Return structured validation errors, `404` for resources outside the caller's scope, `409` for revision/uniqueness conflicts, and `503` for unavailable persistence. A failed save must not look successful.

Use signed tenant claims and existing write roles (owner/admin/facility manager). Enforce facility assignment restrictions where applicable; role alone must not grant a scoped manager access to every facility. Validate ownership of every asset, source, binding and revision reference. Prevent duplicate active bindings for the same tenant/facility/source/normalized DEVID. Reuse one source of normalization so `1` and `0001` cannot be configured twice.

Require expected revision/resource version on updates and activation. Test atomic uniqueness and concurrent activation against the real storage implementation, not only a process-local mutex. Preserve configuration when the facility's unrelated fields are edited.

## Validation and calculation integration

- Assets must reference utilities selected for the facility. Removing a utility with active assets or archiving an asset with active mappings must return an actionable conflict or require explicit disabling first; no silent cascading loss of history.
- Gateways must belong to the facility's registered telemetry source. A gateway replacement must explicitly rebind meters; copying a serial cannot move another facility's configuration or history.
- Accept finite numeric scales; cumulative-register multipliers must be positive. Distinguish unit conversion from CT/PT scaling and record both to prevent double application. Convert Wh to kWh exactly once; already-kWh registers use a unit conversion of 1.
- Validate compatible quantity/unit pairs, required cumulative fields, bounded maximum gaps and positive maximum rates. Display units for quality limits. Monitoring-only tags must not automatically become fuel, energy or carbon inputs.
- Treat offline, missing, nonnumeric, reset, excessive-rate and excessive-gap cases explicitly. Reuse existing interval exclusion behavior; do not interpolate missing readings or turn unavailable results into zero.
- Units and assumed semantics must remain visible when unconfirmed. Simulation labels must follow the saved binding rather than recognition of a specific gateway number.
- Resolve mapping by tenant, facility, source, normalized meter ID and interval time. For periods crossing revisions, split at effective boundaries and never calculate a delta across incompatible register/scaling changes. Report the uncovered boundary rather than inventing a value. Prevent overlapping active revision intervals.
- Resolve a stable revision set once per preview/save operation. Use that same set for eligibility checks and computation so an edit during a request cannot produce a mixed result. Invalidate any cache on revision changes and isolate cache keys by tenant/facility/source.
- Retain immutable revisions and store the exact mapping IDs/snapshots with saved calculations and batch/passport provenance. A later edit or archive must not rewrite historical results. Update both facility calculation and batch automatic-meter selection paths.
- Preserve existing factor selection, gas-coverage warnings, partial-period handling, custom date ranges, and exact-window saves. This scope does not establish a water/boiler emissions method where none exists.

## Replacing existing hardcoded profiles

1. Introduce the persisted resolver and versioned contracts before switching callers.
2. Provide an explicit import/review action for existing known profiles, or a controlled migration command with dry-run output. Scope imports to existing tenant/facility/source records; never seed facilities, assets or readings from the ZIP.
3. Imported profiles retain their assumptions, provisional quality limits, excluded devices and source mode. Any suggested block names remain editable. Keep incomplete mappings visibly incomplete.
4. Switch preview, save, batch selection and calculation to the persisted resolver together. Runtime requests must not fall back to `DefaultProfiles()` when storage fails or a mapping is absent.
5. Retain old definitions only as clearly named migration fixtures or selectable templates if still needed. Remove serial-specific behavior from runtime calculation paths and document the migration result.

The local cluster was deleted, so there is no current local database to migrate. Migration is still needed for other checkouts/deployments with persisted facilities. Existing saved calculation records must remain readable even if no legacy profile is activated for new requests.

## Delivery sequence and exit checks

### 1. Persistence and ownership

Add model definitions, generated artifacts, Nexus CRUD helpers, versioned update contracts and tenant/facility authorization. Exit: onboarding, assets and revisions survive a real storage restart; cross-tenant access and concurrent updates are rejected correctly. No production in-memory fallback.

### 2. Industry onboarding and assets

Add Industry setup and Assets screens, editable lists/forms, archive behavior and persistent saved/error states. Exit: a user can configure a new facility, reload it, edit an asset and see the same state in another session; unrelated facility edits retain the configuration. Utility counts reflect saved choices and assets, not templates.

### 3. Mapping editor and preview

Add source/meter selection, bounded tag discovery, templates, units/scaling, roles, quality limits, monitoring-only state, immutable revisions and non-writing preview. Exit: a gateway serial never mentioned in source code can be mapped using its received fields, with no backend edit. Empty history and invalid payloads are understandable states, not blocked onboarding or fabricated samples.

### 4. Calculation and provenance cutover

Wire the persisted resolver through all lookup sites and batch/passport provenance. Add explicit legacy import and remove runtime default-profile fallback. Exit: changing a mapping creates a new version; old saved results retain old interpretation; new calculations and batch selection consistently use the correct version and period.

### 5. Connected verification and handoff

Run the end-to-end acceptance below; update [implementation scope](utility_intelligence.md), migration/run instructions and evidence. Bring up only an explicitly authorized isolated validation environment; the removed local stack must not silently reappear. No push or deployment is part of this planning task.

## Test and acceptance plan

Test fixtures are appropriate in automated tests; they must be clearly isolated from product data. A passing mocked browser suite alone is insufficient evidence of persistence or calculation integration.

1. **Model/API:** required fields, incompatible units, invalid multipliers/limits, duplicate normalized meter IDs, invalid references, disabled/archived mappings, role/facility/tenant denials, stale updates, unknown JSON fields and size limits.
2. **Persistence:** create records through APIs, restart the real graph service, and read unchanged records; verify gateway credentials never enter configuration responses. Test multi-writer conflicts and facility edits preserving configuration.
3. **Calculation:** known cumulative Wh/kWh/volume sequences, zero delta, resets, offline/missing fields, gaps, implausible rates, revised multipliers, changed fields, and revision boundary handling. Verify factor and mapping provenance independently of the implementation's output.
4. **Browser:** setup/save/reload, asset add/edit/archive, observed and manual meter entry, preview/activate/disable, conflict/error recovery, read-only access and narrow-screen forms. Show units and source mode beside values.
5. **Connected journey:** register a real authorized gateway, save industry/utilities, create an asset, map an actual received register, choose a period with at least two usable readings, independently reconcile the difference and factor arithmetic, save the calculation, and reopen its provenance. A mapping with no live measurements can prove CRUD but cannot pass this numerical check.
6. **Tenant isolation:** the same serial/DEVID may exist in two tenants without sharing mappings, results or discovery data. One facility must not bind another facility's source or asset.
7. **Regression:** existing facility registration, telemetry, custom-period previews/saves, batch meter selection and passport history continue working. Errors must not select a default gateway or use fabricated measurements.

Completion requires all three workflows and the persisted calculation path, not just their screens. Record separately any physical/device confirmations still missing; these do not block storing assets or mappings but may prevent a particular numerical result from being validated.

## Inputs needed for real deployments

Engineering can implement the workflows and supported calculation types now. Facility users subsequently supply industry, selected utilities, equipment/location, gateway credentials, asset-to-meter assignments, register semantics/units/scaling, online/offline semantics and operating limits. Existing unknown flow pipe assignments and boiler units remain unknown until supplied; do not infer them from tag names. No additional external service or vendor API is required for this scope.

## Resume pointers

- Current code: `internal/api/organisation.go`, `internal/nexus/nexus_client.go`, `internal/nexus/workspace_records.go`, `internal/telemetry/consumption/{profile,store,interval}.go`, `internal/api/emissions.go`, `cmd/api/metered_scope2.go`.
- UI: `UtilityIntelligenceView.tsx`, `OrgFacilitiesTab.tsx`, `FacilityEnergyPanel.tsx`, `FacilityReadingsSummary.tsx`, API client and existing facility browser tests.
- Design evidence: `../../Carbon/utility-intelligence-review/REVIEW.md` and `BRANCH-FIT.md`; no need to repeat the 11-screen ZIP analysis.
- Before implementation, check branch/worktree status and preserve unrelated untracked documents/images. Reuse the existing evidence, then inspect only the model generation, authorization and persistence details needed for the next step.
