# MVP data handover review

Reviewed 29 December 2026 against `carbon-poc` branch `nexus-demo-telemetry`, commit `1559199`.

Source: [Saurient_MVP_Data_Handover.md](../../Carbon/Saurient_MVP_Data_Handover.md), 89 lines, in the separate `Carbon` repository. This is a review of the current source and saved verification evidence, not a new full E2E run, physical-meter qualification or regulatory-methodology assessment. No application changes or deployment were made for this review.

## Implementation follow-up

The review below is the baseline at `1559199`. Subsequent local work implements a scoped electricity-only accounting view, typed Nexus contribution drafts, explicit allocation and append-only Timescale evidence with reproduction. See [electricity MVP](electricity_mvp.md) for current scope and verification. This addresses a subset of the findings; generic PCF/material/fuel, old passport/MRV routes, independent approvals and CBAM readiness are not made complete by the new electricity path.

## Current acceptance status after the electricity increment

The tables later in this document remain the `1559199` baseline findings. The current local implementation now includes the electricity accounting/allocation/evidence path documented in [electricity MVP](electricity_mvp.md); it has been deployed locally and connected verification passed. Source changes are maintained on `nexus-demo-telemetry`.

| PM acceptance step | Current implementation | Remaining for acceptance |
| --- | --- | --- |
| 1. Qualify one meter | Configurable mappings, actual raw readings, cumulative electricity, quality exclusions, missing-data diagnostics and receipt-time labels implemented/tested. | Actual meter/reference comparison and load coverage; agree receipt-time demo limitation and device replay identity/recovery behavior. |
| 2. Evidence-linked batch result | New electricity contribution path has required production/output references, direct/shared allocation, factor/mapping trace, persisted freeze/reproduce/export and immutable successors. Verified against real Nexus/Timescale with labelled test inputs. | Run with an actual production sheet, output and approved allocation; reconcile invoices; wire the frozen contribution into the existing Product/PCF/MRV workflow. The generic batch route is not automatically replaced. |
| 3. Materials/fuel and complete boundary | Not delivered by the electricity increment. | Persisted activity/material/fuel intake, supplier/factor evidence, required-boundary completeness and positive-output validation across legacy/general paths. |
| 4. CBAM readiness and controlled review/publication | New electricity evidence is private, tenant-scoped and explicitly unverified. Existing review/passport foundations remain. | Real CBAM applicability/evidence data, signed-role enforcement across legacy routes, remove automatic verified/readiness assumptions, integrate frozen evidence and approve public projection. |

For the immediate demo, the electricity software flow is ready: successful calculation, actionable missing-data case and a reproducible frozen trace. Actual pilot acceptance still requires the facility's production and measurement evidence. Full MVP handover acceptance is not complete.

## Conclusion

The PM handover narrows the pilot to **one organisation, one facility, one actual product batch and one eligible electricity meter**. Its next demo is a successful meter-to-batch contribution, an actionable missing-data case, and a frozen calculation that a reviewer can reproduce. It explicitly postpones broad dashboards, supplier portals/maps, downstream analytics, CBAM filing and cost estimates.

The implemented registry, mapping, raw telemetry, interval consumption and electricity-factor path are useful completed foundations. The overall MVP is **partially implemented**, not acceptance-complete. The largest remaining gaps are documented batch allocation, persisted activity/evidence intake, replacing sample-backed screens, a real reproducible freeze and consistent review/publication gates. Live electricity alone does not complete the required product boundary.

## What the handover asks for

| Area / source lines | Intended deliverable |
| --- | --- |
| Pilot definition, 8–10 | Reading → validated kWh → documented batch allocation → electricity contribution → reviewable evidence. Label partial contributions; collect other inputs before a complete PCF claim. |
| Shared chain, 14–20 | Facility/asset/meter coverage; interval-to-source trace; period accounting; consumed materials/logistics; batch calculations; separate CBAM assessment; frozen review and controlled public output. |
| Carbon Accounting, 26–32 | Facility/period activities, quantities, units, source/method/factors/evidence and coverage/exclusions. Reconcile electricity invoices without double counting. |
| Data & Telemetry, 34–42 | Registry and approved profiles; raw versus validated values; source versus receipt time; eligibility reasons; identity/replay contract. Diagnose the reported 09001/0001 batch-window mismatch. |
| Value Chain, 44–50 | A material/supplier/transport evidence table linked to actual batch consumption. Label supplier-specific versus fallback factors and freight coverage. |
| PCF, 52–60 | Actual window/output/unit/boundary, versioned factors/rules, direct coverage or approved allocation, readiness and missing-input gates. The numeric example is explicitly synthetic. |
| CBAM readiness, 62–68 | Classification/applicability, installation and methodology inputs, actual/default provenance, evidence gaps and reviewable draft export. No automatic compliance inference. |
| Shared records/owners, 70–80 | Revisioned Activity, Factor and Calculation contracts; evidence references; reviewed manual entry or validated CSV; existing graph context plus separate telemetry/evidence storage. |
| Acceptance, 82–89 | Qualify a meter; show an evidence-linked allocated result and unchanged frozen version; add real material/fuel as applicable; demonstrate readiness and protected review/publication. |

## Implemented versus remaining

“Implemented foundation” means the specific path exists, not that the whole associated screen or PM acceptance step is complete.

| Capability | Current evidence | Status against handover | Remaining work |
| --- | --- | --- | --- |
| Organisation, facility and gateway registration | Existing signed login/facility APIs; encrypted broker credentials and persistent source configuration. | Implemented foundation | Confirm the actual pilot organisation/site and authorised meter. |
| Industry/utilities, assets and configurable mappings | Typed `UtilitySetup`, `FacilityAsset`, `MeterBinding`, `MappingRevision`; persisted editor, preview, immutable revisions, activation/disable, roles/source mode, units/scaling/COMM/limits. | Implemented foundation | Record real load coverage, parent/submeter relationships, line association and approval/reference-reading evidence. A stored role is not an allocation or parent hierarchy. |
| Raw telemetry and interval consumption | Original messages, receipt timestamps, meter filters, cumulative Wh/kWh and volume interpretation, gap/reset/offline/rate exclusions; unknown data stays unavailable. | Substantial software foundation; physical qualification pending | Device observation time, restart-safe event identity/replay/deduplication qualification and physical reference comparison. Current gateways provide receipt-time data; vendor says no outage buffer. |
| Custom electricity/emissions periods | Facility cards/workspace/Energy use persisted mappings; exact-window save; factor and mapping snapshots. | Implemented for supported electricity contribution | Approved pilot factor/method and gas coverage, invoice reconciliation, required non-electricity inputs. Existing CO2-only output must not be relabelled complete CO2e. |
| Product registration and meter-derived batch inputs | `ProductSetup` supplies the real window; `handleCreateProduct` calls `newMeteredScope2`; backend supports explicit meter ID and rejects ambiguous multi-meter selection. | Partial | Frontend meter selection, candidate/accepted diagnostics and full eligibility explanations. Current frontend sends only from/to; a facility source does not guarantee an eligible meter. |
| Reported 09001/0001 defect | Gateway profiles can now be explicitly configured and activated; batch and facility computations share the persisted resolver. | Underlying mapping support improved; exact PM scenario not revalidated here | Reproduce the original facility/meter/window after cutover; show selected source/profile, time zone, receipt-time basis, counts and exclusions. 09001 is vendor-declared simulated and cannot qualify the physical pilot meter. Do not change a real batch window to force success. |
| Meter-to-batch allocation | Meter role/asset references and production-window filtering exist. | Missing required allocation contract | Shared-meter numerator/denominator, method, justification, approval and effective revision; apply to eligible kWh. Alternatively document exclusive batch/process coverage. Current metered path uses the whole selected meter window. |
| Carbon Accounting screen | `GHGInventoryView.tsx` contains hardcoded totals/records and a SIMULATED badge. `/carbon-accounting` currently routes to `PCFView`, while `/ghg` hosts the inventory. | Pending real facility-period MVP view | Clarify menu semantics; persist Activity records; facility/period filters; approved factors and evidence links; scope coverage, invoice reconciliation and duplicate-source protection. Reuse the real consumption service. |
| Value Chain screen | `ValueChainContext` initializes suppliers/declarations/evidence from `valueChainMockData` and mutates React state. Separate graph Supplier/Declaration/Logistics entities already exist. | UI prototype plus reusable graph foundations | Connect a minimal server-backed table to actual receipts/issues and batch-consumed quantities, supplier factors and transport evidence. Remove misleading LIVE NETWORK claims until backed by real records. |
| PCF workspace | `PcfContext` initializes project/activities/versions/allocation from `pcfData`; submission sets local state. The separate Product registration + CEL + Nexus reconciler path is real. | Mixed: real calculation backend, sample-backed PCF workspace | Bind workspace to actual batch and activity IDs; allocation; factor/rule versions; output/unit validation; evidence readiness and explicit electricity-only/partial boundary. |
| Manual and CSV intake | Integration Hub ManualEntry validates locally; BulkUpload parses CSV in-browser. Their displayed preview success is not a persisted activity import. | Prototype only for PM's intake requirement | Server validation/save, import identity/idempotency, row errors, evidence ownership and revision history. One reviewed manual path is enough initially; PM permits manual or CSV. |
| Factor governance | Versioned electricity factors and calculation provenance exist; CEL rulebooks persist. | Partial | Governed factor selection across fuel/material/transport, compatible units/geography/period/method and approval metadata; do not promote illustrative constants to real factors. |
| Review/freeze | Persisted verification agencies/engagements/findings/verdicts/corrections exist in workspace models. Saved electricity calculations retain mapping snapshots. MRV screen remains sample-initialized; its freeze API returns metadata rather than persisting a source-evidence manifest. | Partial foundations; MVP frozen trace pending | Bind review to actual batch; freeze exact readings/intervals, activity/allocation/factor/rule versions and evidence references; reopen/recompute unchanged across edits/restart; create successors for corrections. |
| CBAM screen | `CBAMView` initializes seeded demo products, intensities, rule outcomes and cost/exposure fields. | Prototype; real readiness pending | Persist classification/applicability and installation/methodology evidence, distinguish actual/default values and verification state; implement draft review export. Filing/cost work is deferred. |
| Passport/public QR | Nexus passport status flows and public lookup exist. | Partial; not a safe completed MVP publication path | Enforce signed-role review/issuance uniformly, prevent alternate verified creation, define a public field allowlist and prove private evidence stays private. |
| Wider Utility Intelligence ZIP screens | Onboarding/assets/mappings/raw telemetry/consumption implemented. Commissioning, Facility Agent findings, Maintenance Desk, measured savings and MRV operational evidence are not implemented by these changes. | Broader backlog | PM's immediate demo does not require completing all 11 ZIP screens. A meter approval/reference check is still needed even if a full commissioning module is deferred. |

## Concrete blockers found in current code

These are source findings requiring fixes or pilot-path restrictions, not newly executed exploit or regulatory tests.

1. **Batch allocation is absent.** `cmd/api/metered_scope2.go` passes the counted window kWh into batch inputs without an approved allocation decision. A main incomer may cover simultaneous loads. A production window alone does not establish batch ownership.
2. **Missing input and output handling can manufacture an apparently usable result.** `internal/engine/cel_engine.go:36` fills undeclared formula identifiers with zero. RequiredInputs validation exists, but protects only explicitly declared variables. Nonpositive batch quantity falls back to 1 at lines 146 and 300. `PrepareActivityMapAliases` in `internal/nexus/rich_passport.go:649` inserts fuel/electricity/output defaults; `handleCreateProduct` invokes it. Legacy direct-passport calculations also contain fixed factors and freight values. These paths need missing-input/positive-output gates rather than relying on the new telemetry path to make the whole result real.
3. **Freeze does not yet freeze the dataset.** `cmd/api/main.go:2710` generates a hash from engagement/user/time and returns DATA_FROZEN without writing a manifest of the actual dataset. `MrvContext` updates local success state before a background API call whose failure is only logged. Existing tests checking a returned hash/status do not prove immutability or reproducibility.
4. **Readiness/verification can be overstated.** `handleCreatePassport` sets VERIFIED directly (`cmd/api/main.go:2896`); other paths use verification/issuance states. `internal/nexus/rich_passport.go:472` infers CBAM readiness from positive emissions plus a hash. This conflicts with the PM's missing-evidence and classification requirements.
5. **Review/public controls need completion.** Verify/sign handlers use request role headers or request fields rather than the signed-tenant pattern used by the new utility APIs (`cmd/api/main.go:2185`, `:2406`). The public handler uses the rich internal response builder (`cmd/api/public_passport.go:29`). It has a status gate, but no separate public DTO is established there; approved-field-only output and private-evidence exclusion need explicit implementation/tests.
6. **The menus do not yet share one real activity chain.** Carbon Accounting/Value Chain/PCF/CBAM are not all projections of the same persisted Activity/Factor/Calculation/evidence records. Connecting layouts alone would leave independent sample totals and local approvals.

The PM document calls for electricity invoices to reconcile meter totals, not add another copy of the same consumption. It also requires freight coverage to avoid duplicate upstream/logistics emissions. These are separate from raw MQTT duplicate handling.

## Proposed delivery order

| Priority | Work package | Acceptance |
| --- | --- | --- |
| P0-A | Confirm pilot meter/physical boundary, real batch window/output and approved factor; expose selected meter and diagnostics. | One successful interval calculation and one no-mapping/no-overlap case, preserving the real batch times; source-mode and receipt-time limits visible. |
| P0-B | Persist minimal Activity/evidence references and direct/shared allocation decision; wire batch contribution to these records. | Reviewer reconciles site kWh, allocated batch kWh and approved-factor arithmetic; no invoice/meter double count. |
| P0-C | Block invented defaults/zero output and overstated completeness/VERIFIED/CBAM-ready paths. | Missing quantity, factor, output or required boundary input prevents a complete result; an electricity-only draft remains possible. |
| P0-D | Persist actual frozen evidence/calculation versions, approved public projection and signed-role review gates. | Edit a draft or factor/mapping after freezing; frozen result/manifest remains reproducible; correction is a successor; private evidence is absent from public output. |
| P1-A | Connect reduced Carbon Accounting/Value Chain/PCF screens to those shared records; reviewed manual intake. | One real material and fuel activity where applicable, factor/evidence lineage and declared-unit intensity; missing supplier factor remains missing. |
| P1-B | Connect reduced CBAM readiness and draft review export. | Unconfirmed code stays unconfirmed; evidence/applicability/default-vs-actual/verification labels remain distinct from PCF and passport status. |
| Deferred | Wide dashboards, multi-site analytics, supplier portals/maps, downstream analytics, cost/filing estimates, Facility Agent/maintenance/savings beyond pilot evidence. | Separate approval and acceptance scope. |

The P0/P1 labels above are a proposed engineering sequence, not delivery dates or PM commitments. A complete product footprint still requires every input selected for its approved boundary, regardless of screen priority.

## What engineering needs from PM and domain owners

- **PM:** name the actual pilot organisation/facility/product and confirm the minimal screen scope and next-demo acceptance. Clarify Carbon Accounting menu ownership (`/carbon-accounting` currently opens PCF).
- **Facility engineer:** meter load coverage/parent-submeter map, physical reference reading, actual batch sheet/start/end/time zone, good output quantity/unit, invoices/logs and allocation numerator/denominator/justification or exclusive-meter evidence.
- **Instrutel:** confirmed profile/register/unit/scaling/cadence, device-time availability, durable event identity/replay behavior; distinguish simulated gateway09001 from the pilot's measured meter.
- **Production/procurement:** one real material issue/consumption record with supplier/lot/receipt and quantity/unit, factor/declaration evidence; fuel and logistics evidence where within the approved boundary.
- **Carbon/trade owners:** approved partial/full boundary, factor versions and gas coverage, allocation method, required inputs and CBAM classification/methodology evidence. Code should store these decisions, not invent them.
- **Reviewer:** required frozen trace, correction/version behavior, authorised review/issuance roles and approved public fields.

## Verification evidence and limits

Reuse the recorded implementation checks in [facility configuration](facility_configuration.md) and [Utility Intelligence](utility_intelligence.md): real live Wh arithmetic, saved mapping provenance, persistence/restart checks, cross-replica conflict tests, browser regressions and Nexus cache performance measurements. Those verify the implemented foundation; they do not prove the PM's full allocated/frozen pilot.

For this review, source paths and state initialization were inspected; application tests were not rerun and no new pilot batch was manufactured. The original 09001 batch defect remains a specific acceptance scenario to reproduce. Existing architecture-roadmap rows predate the new asset/mapping implementation and should not be read as the current implementation status without this review.

## Resume pointers

- Source handover: `../../Carbon/Saurient_MVP_Data_Handover.md`.
- Completed registry/telemetry: `internal/utility`, `internal/api/facility_utility.go`, `internal/nexus/facility_utility.go`, `internal/telemetry/consumption`, `docs/facility_configuration.md`.
- Batch/calculation gaps: `ProductSetup.tsx`, `cmd/api/metered_scope2.go`, `handleCreateProduct`, `internal/engine/cel_engine.go`, `PrepareActivityMapAliases`.
- Other screen data sources: `GHGInventoryView.tsx`, `ValueChainContext.tsx`, `PcfContext.tsx`, `CBAMView.tsx`, `MrvContext.tsx`.
- Freeze/publication gaps: `handleMRVFreezeDataset`, `handleCreatePassport`, `handleVerifyPassport`, `handleSignPassport`, `cmd/api/public_passport.go`, `internal/nexus/rich_passport.go`.

This review accompanies the electricity MVP implementation on `nexus-demo-telemetry`.
