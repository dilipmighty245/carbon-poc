# Electricity accounting MVP

This increment implements a real facility-period electricity view, documented batch allocation and a private frozen electricity evidence package. It uses the existing Nexus client/subscriptions, meter mappings, Timescale readings and versioned grid factors. It does not complete the broader PCF, materials/fuel, regulatory readiness or independent review/issuance workflows.

## Screens

- **Carbon Accounting** (`/carbon-accounting`, also `/ghg`): select an actual facility and reporting start/end. The view calls the existing consumption API and shows each meter's quantities, source mode, factor/gas coverage, exclusions, assumptions and mapping versions. No totals are added across overlapping main/submeters. Non-electricity and missing mappings remain explicit.
- **Batch contributions & evidence**: enter the actual production-sheet identifier, product, meter, production start/end, production time zone, good output quantity/unit and production evidence reference. Use either exclusive direct coverage (1/1) or a shared-meter numerator/denominator with basis, justification, declared approver and allocation evidence reference.
- `/pcf/electricity` opens the batch workflow directly. The existing generic `/pcf` workspace is retained with an explicit demonstration-data notice and a link to this real-data workflow.

The electricity batch is represented by a typed Nexus `ElectricityContribution` record. It records the external production-sheet batch identifier; it does not automatically register or issue a complete Product/CarbonPassport. No actual output, allocation approval or production evidence is manufactured by the application. Evidence references are supplied references, not uploaded/verified documents.

## Calculation and boundary

For eligible intervals, the existing engine computes cumulative-register differences using the mapping effective for each interval, applies unit conversion/equipment multiplier once, and selects the grid factor by country/interval date. No delta crosses a mapping boundary. Only eligible intervals contribute.

```
allocation_share = allocation_numerator / allocation_denominator
allocated_kwh = eligible_meter_kwh * allocation_share
batch_electricity_kg = eligible_meter_electricity_kg * allocation_share
intensity = batch_electricity_kg / good_output_quantity
```

The allocation numerator/denominator must be positive and numerator cannot exceed denominator. Direct coverage requires 1/1 plus the explicit exclusive-coverage justification/evidence. The approver field is an operator declaration, not an independent approval workflow. Shared allocations are applied uniformly across the selected production window; cross-batch allocation-budget reconciliation is not implemented. Do not sum these contributions into an inventory without resolving their coverage/overlap.

Positive finite output and a declared unit are mandatory. The result uses the selected factor's gas coverage (`CO2` remains CO2, not CO2e). Simulated sources retain demonstration labels. Missing mappings/readings/factors and zero accepted intervals return an explanation with available candidate/exclusion diagnostics, not a fabricated zero. Actual zero counter movement with eligible intervals remains a zero quantity.

UI datetime inputs use the displayed browser time zone and are converted to UTC. The declared production time zone is stored alongside those exact instants. The incoming device data currently provides server receipt time rather than observation time; this limitation remains on results. Retained/MQTT-duplicate deliveries are excluded from fresh observations, but this does not establish a restart-safe device replay identity or recover readings lost during gateway outages.

## Draft and frozen records

1. Save a draft to Nexus. Expected revision is required when editing.
2. Calculate the saved draft. Unsaved form changes must be saved first. Preview does not persist a calculation or freeze anything.
3. Acknowledge electricity-only scope, receipt-time data, factor limitations and any partial coverage, then freeze.
4. The service recomputes from one captured set of actual stored readings and creates an append-only derived evidence record in Timescale. Nexus is then updated with its evidence reference and frozen state.
5. Open/reproduce evidence. The calculation uses frozen readings, mapping periods and full factor definitions rather than current source settings, mappings or factor registry.
6. Correct a frozen contribution by creating a successor retaining the production batch identifier and predecessor record ID. The original frozen record is unchanged.

Frozen packages contain input/output/allocation declarations, raw message IDs/payloads/receipt times, source identity, exact mapping snapshots, factor definitions, counted/excluded intervals, eligibility diagnostics, calculation/result/method version, actor and freeze time. The stored JSON bytes have a SHA-256 content hash. Evidence responses also include `content_base64`, preserving the exact bytes needed to independently check that hash even when the surrounding JSON download is pretty-printed.

Reproduction checks both arithmetic and the frozen interval/calculation trace. It does not check physical calibration, authenticate the external production/approval documents or establish regulatory acceptance. The package is an internal frozen electricity contribution, not an issued or independently verified passport.

## Persistence and authorization

- **Business context:** tenant/facility-owned Nexus `ElectricityContribution` nodes. Reads use Nexus subscription caches; mutation checks request fresh state. Version conflicts are enforced inside the Nexus client extension.
- **Derived evidence:** `electricity_evidence` in Timescale, with a tenant/facility/batch-record index, immutable content bytes and hash. PostgreSQL triggers reject ordinary UPDATE and DELETE; database administrators retain their normal administrative powers.
- **Write coordination:** the existing tenant/facility advisory transaction lock coordinates mapping changes and batch writes/freezes across API instances. Evidence is inserted before its Nexus link is saved; an unsuccessful graph save can leave an unlinked evidence row, which the API will not expose. No cross-store atomic transaction is claimed. Such unreachable rows require a future governed retention process.
- **Access:** signed tenant identity; owner/admin/facility-manager writes; scoped managers checked against persisted assignment. Evidence retrieval requires a matching frozen Nexus record and tenant/facility/batch evidence lookup. Evidence has no public QR endpoint. Read-only roles cannot save or freeze.

## API

All routes require `facility_id` and the signed session headers:

| Route under `/api/v1/electricity` | Method | Behavior |
| --- | --- | --- |
| `/batches` | GET | List this facility's contributions |
| `/batches` | POST | Save a new production/allocation draft; optional frozen predecessor |
| `/batches/{id}` | GET / PUT | Read or edit a draft with expected revision |
| `/batches/{id}/preview` | POST | Compute the saved revision; return result, diagnostics and trace |
| `/batches/{id}/freeze` | POST | Expected revision + explicit limitations acknowledgement; persist frozen evidence |
| `/evidence/{id}` | GET | Retrieve and reproduce the private frozen package |

Input JSON fields are in `internal/electricity/model.go`. Unknown fields are rejected. Production windows must be ordered, at most 31 days and end no later than now. Evidence is bounded to 50,000 readings and 32 MiB. Exceeding those limits produces an error; real production windows must not be changed merely to force a successful result. Scoped lookup failures are 404; stale/frozen changes are 409; invalid input is 400; missing/unsuitable measurement inputs are 422; unavailable persistence returns an error.

## Upgrade and run

The datamodel and client extensions must be deployed together. The usual command applies generated CRDs, preserves secrets/PVCs and rebuilds the API:

```sh
cd /Users/dt032761/work/mygithub/carbon-poc
make dev-setup-nomock
```

API startup applies the additive evidence-table migration. The existing subscription startup now includes the new contribution resource. Do not reset data or delete the cluster for this upgrade.

## Verification

- Domain fixtures independently verify 50 kWh, a 40/100 share, 20 allocated kWh, 12 kg CO2 at an explicitly synthetic test factor of 0.6 and 0.12 kg CO2/kg for 100 kg. The fixture factor/output are never seeded as pilot production data.
- Unit tests cover invalid/missing/zero output, allocation bounds/evidence, actual windows/time zones, no mapping, insufficient readings, resets, retained deliveries, simulation labels, measured zero, mapping boundaries, altered package/results and reproduction after current input changes.
- Nexus disk-reopen test covers persistent business records, tenant/facility isolation and expected revisions.
- Real Timescale tests run in a separate disposable database: save/preview/freeze, database reopen, immutable UPDATE/DELETE rejection, frozen reproduction after live mapping change, successor creation, scoped access, role restrictions and missing-data diagnostics.
- Browser tests cover facility results, missing mappings, draft/save/calculate/freeze/reload/reproduce/download/successor, unsaved input protection, read-only roles and narrow-screen layout. Existing facility configuration, energy, utility and login regressions also apply.

Initial implementation results: 23 focused browser regressions passed; impacted Go packages passed; real Timescale lifecycle/reopen/immutability tests passed in a disposable database; production UI build passed. Strict project typecheck retains existing errors and reported none in the new electricity screen or changed API client/routes.

The live facility screen was independently reconciled over `2026-12-29T08:03:00Z`–`08:07:00Z`: four actual readings produced **3.88 kWh**, matching the API and displayed screen, with **2.619 kg CO2**. No batch output or allocation was invented for this live check.

The subsequent connected verification found the exact user-reported 404: the running API was an older binary and the new Nexus contribution CRD had not been installed. At the user's request to run the complete verification, the local updater applied the CRD and rebuilt the API while preserving existing data. The real scratch-container run also exposed missing time-zone data: valid browser `Asia/Calcutta` input was rejected. `time/tzdata` is now embedded, with regression coverage for browser zone names.

**Connected verification passed** against real Nexus and Timescale in a separate, explicitly simulated E2E organisation: password login; save/calculate/freeze; reload/reproduce/download; independent SHA-256 check against exported `content_base64`; rejection of frozen edits; unchanged evidence after current mapping revision; reproduction after a real API restart; unauthenticated 401 and cross-tenant 404; narrow-screen layout. The user's original `facility-live-review` page was separately verified with no error and the correct empty contribution state. Synthetic fixture numbers were kept out of that facility, and only the fixture's subscription was stopped after testing. Its private frozen test evidence remains marked as software-test data.

**Error and recovery behavior:** record-list loading, failure and successful-empty states are distinct. A missing service route explains that the running service needs an update and offers Retry loading records. It never claims there are no saved batches until a successful empty response. Permission and connection failures have actionable messages. Expandable support details retain HTTP method, endpoint path, status and error code without credentials. Facility electricity can still be loaded when the batch service is unavailable.

Final checks: **31 focused browser tests passed**, including 404 recovery, permission/network failures, configuration, consumption and raw displays. **`go test ./...` passed**; isolated real-database tests and production UI build passed. Strict application typecheck still reports the existing 189 errors outside the changed/new code. The connected test's synthetic 5 kWh × 40% allocation reproduced 2 kWh and 1.35 kg CO2 with its selected factor; it is a software fixture, not an actual production batch.

A real production batch contribution still requires the facility's actual production/output and allocation evidence. Software fixtures must not be represented as that physical pilot acceptance.
