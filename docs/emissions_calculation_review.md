# Emissions calculation review

Reviewed 21 December 2026. This targeted review builds on the existing
[architecture review](carbon_passport_architecture_review.md),
[implementation roadmap](carbon_passport_implementation_roadmap.md), and
[telemetry field reference](telemetry_json_fields.md). It inspects source and
the saved snapshot; it does not restart the cluster, change calculation code,
or establish regulatory compliance. Tests were not executed for this review.

## Existing implementation

| Foundation | Evidence | Current limitation |
| --- | --- | --- |
| MQTT ingestion and storage | `internal/telemetry/manager.go`, `store.go`, `schema.sql` | Preserves raw bytes, decoded fields and receipt metadata; does not establish validated interval energy. |
| Telemetry access and display | `internal/api/telemetry.go`, `digital-passport-app/src/components/telemetry/LiveTelemetryModal.tsx` | History/status and raw values are available; receipt time is not measurement time. |
| Formula evaluation | `internal/engine/cel_engine.go`, `types.go` | CEL evaluates scope formulas or dependency-ordered rules; correctness depends on supplied methods, factors, inputs and units. |
| Product calculation | `internal/nexus/product_reconciler.go` | Loads product activity data and a rulebook, evaluates it, and builds passport output. No validated meter-to-activity conversion was found in this path. |
| Example factors | `scripts/seed_live_data.mjs` | Uses fuel `2.68`, electricity `0.71`, and material `0.65` directly in formulas. These examples do not establish approved factors for a particular reporting period or source. |
| Calculation tests | `internal/engine/cel_engine_test.go` | Demonstrate arithmetic, not approval of the accounting methodology or real meter measurements. |

Concrete issues to address before relying on reported totals:

1. `ensureFormulaVarsDeclared` supplies zero for absent formula identifiers.
   Missing evidence can therefore become apparent zero emissions. Required
   activity data and factors should instead produce an incomplete/blocked result.
2. Nonpositive rulebook batch quantity falls back to one. Reject an invalid
   denominator, and bind intensity to actual batch output and its declared unit.
3. In the inspected product reconciler paths, the fallback checks only legacy
   scope formula strings. A rulebook containing only `Rules` can be replaced by
   a commodity default. Preserve explicitly selected rulebooks and validate
   either supported formula representation.
4. A test subtracts a renewable-PPA term from grid emissions. That arithmetic
   is not a general Scope 2 method: location-based and market-based calculations
   require separate treatment and eligible contractual evidence.
5. The engine can sum Scope 1–3, but corporate scopes alone do not define a
   product lifecycle boundary or a CBAM calculation. Each method needs explicit
   coverage, allocation and completeness controls.

## Calculation method supported by published guidance

The common activity-based approach is:

```text
Emissions = activity quantity × compatible emission factor
```

For gas-specific factors, convert each gas to CO2e using the selected GWP set
and sum the results. Do not apply GWP again to a factor already in CO2e.
CO2-only factors produce CO2, not automatically a complete CO2e result.
See [GHG Protocol calculation guidance](https://ghgptechassistance.zendesk.com/hc/en-us/articles/37790958151700-How-do-I-calculate-emissions).

| Source | Activity and calculation | Additional requirements |
| --- | --- | --- |
| Scope 1 combustion | Fuel quantity × compatible fuel factor | Fuel type, volume/mass/energy basis, applicable gases and factor boundary; process and fugitive emissions need their own methods. |
| Scope 2 purchased electricity | Consumed kWh × electricity factor | Location-based grid-average result; separate market-based result where applicable using eligible contractual/supplier/residual-mix data. |
| Scope 3 value chain | Category-specific activity × compatible factor, or other approved category method | Supplier/product data, transport mass-distance, waste treatment and other relevant categories; do not infer these from an electricity meter. |
| Product footprint | Sum emissions attributable to the declared product system; divide by output for intensity | Lifecycle boundary, functional/declared unit, allocation, production window and output. Corporate scope totals must not be assigned wholesale to a batch. |

Sources: [Scope 2 Guidance](https://ghgprotocol.org/scope-2-guidance),
[Scope 3 calculation guidance](https://ghgprotocol.org/scope-3-calculation-guidance-2),
[Product Standard](https://ghgprotocol.org/product-standard).
The Scope 2 site describes an ongoing revision; draft proposals should not be
treated as an adopted replacement methodology.

## Applying the method to our snapshot

`.dev-data/telemetry-snapshot.json` contains 77 messages, seven each from 11
meters. For meter `0001`, the first and last energy-register values are
64,537.72 and 64,547.84; their difference is 10.12. If confirmed as cumulative
imported kWh with multiplier one and no reset/rollover, that represents 10.12 kWh.

```text
Interval kWh = (end register − start register) × confirmed multiplier
Interval emissions = interval kWh × approved factor
```

An illustrative factor of 0.70 kg CO2/kWh gives 7.084 kg CO2. This is a worked
example, not a verified emissions result or an approved Indian grid factor.

The sum of all 11 register differences is 136.52. It is not yet a facility
consumption total: meter coverage and parent/submeter overlap are unconfirmed.
The roughly 90-second server receipt interval for meter `0001` implies 404.8 kW
if it is also the measurement interval. Reconcile that with `TWt`, its units,
the full series and device timestamps before accepting it as physical energy.

For India, select the appropriate CEA grid-average publication and reporting-year
value, recording its units, coverage and version. Online secondary sources gave
conflicting claims about the latest CEA edition during this review, and the
official report page could not be retrieved. No current numeric CEA factor was
verified or adopted. Do not replace the example factor with an unverified number.

## Next implementation sequence

1. Confirm register definitions, units, multipliers, physical meter mappings,
   grid/generator/solar coverage, observed times and reset behavior with Instrutel.
2. Create persistent interval-consumption records referencing the input messages,
   mapping version, time bounds, quality flags and reset/rollover decisions.
   Preserve gaps and replay ambiguity rather than treating missing data as zero.
3. Add versioned factor records with source, geography, reporting period, unit,
   gas coverage, GWP basis and accounting method. Keep example factors separate.
4. Feed validated interval energy into the existing CEL engine; reject absent
   required inputs and invalid denominators. Correct rulebook fallback behavior.
5. Calculate facility electricity emissions first, avoiding main/submeter double
   counting. Add fuel, process and other relevant categories independently.
6. Allocate supported consumption/emissions to actual production batches using
   documented drivers. Preserve factor, method, input and allocation versions
   in each calculation snapshot; show excluded or incomplete categories.

## Session handoff

On 19 December the UI/API/database were stopped and `saurient-dev` was deleted
at the user's request. The JSON snapshot was preserved. This review does not
recheck current runtime state. Reuse these notes and the earlier architecture
review for future work instead of repeating an exhaustive repository analysis.
