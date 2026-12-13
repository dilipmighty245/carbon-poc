# Carbon Passport — Deployment and Compute Sizing

**Author:** Dilip  
**Reviewer:** Santosh Samudrala  
**Date:** 5 December 2026  
**Status:** Planning estimates; validate with the actual fleet and representative load tests  
**Parent design:** [High-level design](carbon_passport_high_level_design.md)

## Version 2 scope qualification — 13 December 2026

The [expanded HLD](carbon_passport_high_level_design.md) and [phased roadmap](carbon_passport_implementation_roadmap.md) add signed telemetry, registry depth, production/OEE, daily reports, compliance packs and archive retrieval. The estimates below remain the original cadence/field-count scenarios; they have not been re-benchmarked for those additions. Recalculate storage and compute using actual envelope/signature size, device count, sampling interval, metric expansion, report concurrency, history retention and outage replay load before provisioning. High-rate condition waveforms and predictive-model training require separate sizing. The ninety-day hot horizon is a capacity assumption; long-term evidence retention and archive copies are additional.

## Recommended starting points

| Deployment | Workload assumed | Provisioning envelope | Availability and exclusions |
| --- | --- | --- | --- |
| Facility pilot | 1 organisation, 1 facility, 3–5 metered assets, up to 10 concurrent users | **1 × 8 vCPU / 32 GiB RAM / 200 GiB SSD**; encrypted off-host objects/backups | Non-HA; includes application, graph runtime, TimescaleDB, Facility Agent and light monitoring. Existing external Instrutel broker; no GPU. |
| Initial production | 1 production tenant, up to 10 facilities / 50 meters, 25 concurrent users, up to 10 calculation jobs/minute | **3 × 8 vCPU / 32 GiB application/runtime workers**; **2 × 4 vCPU / 16 GiB database instances**; storage below | Target HA topology. Total **32 vCPU / 128 GiB** provisioned across five machines. Hosting Kubernetes control plane, object storage, broker, identity provider, model service and CI are additional services. |
| Growth qualification | Illustrative 10 tenants, 100 facilities / 2,000 meters, 100 concurrent users, up to 100 calculation jobs/minute | Build from the per-tenant budget below, then benchmark telemetry schema and job mix | No fixed purchase recommendation yet. Dedicated tenant runtime overhead and high metric-row cardinality make extrapolating the one-tenant total unreliable. |

These envelopes are proposed engineering budgets, not benchmark results or cloud quotations. The current development manifests request only 100m CPU/128 MiB for the API and 100m CPU/256 MiB for the database, with 768 MiB/1 GiB memory limits and a 10 GiB telemetry volume. Those settings establish a small local development environment; they do not size the complete target product or its production reliability.

The production plan includes the **Facility Agent**, Maintenance Desk processing, mitigation assessment, carbon calculation and report jobs. One logical agent per facility does not imply one pod, virtual machine or AI model per facility. Processes can combine logical modules within a tenant while preserving the responsibilities and privilege boundaries in the design.

## Pilot allocation

Illustrative reservations inside the 8 vCPU/32 GiB host:

| Workload | CPU budget | RAM budget |
| --- | --- | --- |
| Hosting/runtime services, graph API and etcd | 2 vCPU | 6 GiB |
| Application API, ingestion, Facility Agent, calculation and report workers | 2 vCPU | 6 GiB |
| TimescaleDB | 2 vCPU | 8 GiB |
| Host, monitoring and spare capacity | 2 vCPU | 12 GiB |
| **Total** | **8 vCPU** | **32 GiB** |

Use approximately 50 GiB for database data, 25 GiB for graph/runtime state and 125 GiB for OS, images, logs, WAL/transient files and free space. Store long-lived evidence and backups off-host. These are logical allocations on a 200 GiB disk, not a durable backup arrangement. Keep sufficient free disk for database maintenance and fail imports explicitly if space is exhausted. A smaller machine may run the current PoC but is not the recommendation for the full facility pilot.

Use the existing single graph runtime for the initial facility. Before accepting enterprise tenants under the production isolation model, implement the per-tenant graph runtime and production policy described in the HLD. If separate framework/admin components are all deployed as individual containers in the pilot, measure their total and increase the host size rather than suppressing their resource use to fit this estimate.

## Initial production component budget

Requests below are **totals after applying replica count**. They run on the three application/runtime workers; the two database machines are separate.

| Component | Replicas | CPU request total | RAM request total |
| --- | ---: | ---: | ---: |
| Ingress / tenant-aware graph gateway | 2 | 0.50 vCPU | 1 GiB |
| Tenant application API / embedded GraphQL | 2 | 1.00 vCPU | 2 GiB |
| Tenant ingestion controller, active/standby | 2 | 1.00 vCPU | 2 GiB |
| Tenant Facility Agent / assessment workers | 2 | 1.00 vCPU | 2 GiB |
| Tenant calculation / report workers | 2 | 1.00 vCPU | 2 GiB |
| Tenant graph API servers | 2 | 1.00 vCPU | 2 GiB |
| Tenant graph etcd | 3 members | 1.50 vCPU | 6 GiB |
| Authorization and admission services | 2 of each | 1.00 vCPU | 2 GiB |
| Shared admin/directory graph runtime | 2 API servers + 3 etcd members | 1.25 vCPU | 4 GiB |
| Light monitoring, logs and platform controllers | Several | 1.00 vCPU | 4 GiB |
| **Application/runtime requests** | | **10.25 vCPU** | **27 GiB** |
| TimescaleDB primary | 1 | 4 vCPU provisioned | 16 GiB provisioned |
| TimescaleDB standby | 1 | 4 vCPU provisioned | 16 GiB provisioned |

The worker pool supplies 24 vCPU/96 GiB. Assuming a 20% reserve for host/system use leaves approximately 19.2 vCPU/76.8 GiB schedulable; after losing one worker, approximately 12.8 vCPU/51.2 GiB remains. That exceeds the initial 10.25 vCPU/27 GiB requests, with limited CPU burst capacity during failure. Requests, anti-affinity, disruption budgets and node/system reservations must be validated on the chosen platform. Report backlogs may wait during failover. Requests are not measured usage or a latency guarantee.

Use separate failure domains for etcd members and redundant stateless replicas. The two database machines need tested replication/failover and an available endpoint. Size a managed service by equivalent primary/standby capacity and avoid double-counting those resources in worker nodes. The hosting Kubernetes control plane is excluded because it may be managed; self-hosting it needs its own resilient capacity budget.

The reviewed application currently runs one API replica, co-locates reconciliation/ingestion, serializes some uniqueness checks only within a process and exposes process-local ingestion state. Production replicas require shared uniqueness/operation claims, consistent status and idempotent reconciliation first. Likewise, the available graph runtime manifests need production HA configuration; the table does not describe their out-of-box behavior.

### Additional tenant cost

With the table's unchanged per-tenant replica reservations, each additional isolated tenant adds approximately **7.5 vCPU and 18 GiB of requested application/runtime resources**. This includes its API, ingestion, Agent/assessment, calculation/report workers, graph API, three-member etcd and authorization/admission services. Shared ingress/admin/monitoring starts at 2.75 vCPU/9 GiB and also grows with load. Add scheduling and failure reserve to requests before choosing node capacity.

Separate database roles/databases may share a PostgreSQL HA pair if its measured capacity and the customer isolation agreement permit. A dedicated database HA pair at the initial size adds another **8 vCPU/32 GiB provisioned** and two database volumes. Do not treat a separate database on a shared server as a dedicated CPU/I/O or recovery boundary.

For example, ten tenants at these conservative separate-service reservations require **77.75 vCPU/189 GiB of application/runtime requests before headroom**, using `2.75 + 10 × 7.5` and `9 + 10 × 18`. This is a component-overhead scenario, not a validated 2,000-meter deployment. Consolidating tenant modules into fewer worker processes may reduce overhead; lowering reservations requires measurements. Telemetry databases, regional replicas, hosting control plane, optional dedicated nodes and model hosting are additional.

## Telemetry capacity model

Assume one multi-field message **per meter**, not per individual parameter, every 30 seconds; 20 normalized metrics per message; 2 KiB per stored raw delivery including parsed-field duplication/metadata/index allowance; and 160 bytes per normalized scalar metric including an illustrative index allowance. These are planning assumptions. Actual observed MQTT payloads in the local receipt note were 263–267 bytes, which is not the same as database row/index size. Cadence has not been established from those captures.

```text
messages/second = meter_count / reporting_interval_seconds
messages/day = messages/second × 86,400
metric_rows/day = messages/day × metrics_per_message
raw_bytes/day = messages/day × 2,048
normalized_bytes/day = metric_rows/day × 160
90_day_primary_budget = (raw_bytes/day + normalized_bytes/day) × 90 × 1.30
```

The 30% allowance is an initial free-space/WAL/maintenance margin, not a measured bound. Physical replicas and backups are separate. Decimal GB/TB are used for the arithmetic; provisioned machine memory and disk allocations elsewhere are in GiB.

| Scenario | Meters | Messages/s | Messages/day | Scalar rows/day | Raw GB/day | Normalized GB/day | 90-day primary budget, incl. 30% |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Facility pilot | 5 | 0.167 | 14,400 | 288,000 | 0.0295 | 0.0461 | **8.84 GB** |
| Initial production | 50 | 1.667 | 144,000 | 2,880,000 | 0.2949 | 0.4608 | **88.42 GB** |
| Growth example | 2,000 | 66.667 | 5,760,000 | 115,200,000 | 11.7965 | 18.4320 | **3.54 TB** |

Going from 30-second to 1-second reporting multiplies these counts and storage estimates by 30. Doubling the retained fields doubles normalized row volume. A gateway publishing one combined batch needs a different message-count/row model; do not multiply gateway count, meter count and parameter count indiscriminately. The eDGE catalogue's instrument/parameter limits are model-specific capacity constraints, not a guarantee that every meter can publish every parameter at the minimum interval.

The current implementation stores raw messages only; normalized scalar rows are part of the target design. Before growth, compare a wide normalized measurement row against scalar rows and materialize only metrics required for querying/rules. Retaining 20 scalar rows per message at 2,000 meters creates substantial row/index/maintenance work even when the MQTT message rate looks modest. Benchmark inserts, compression, aggregation, retention and historical queries with the chosen schema. Do not assume compression benefits in the first capacity approval.

## Storage, retention and recovery copies

| Storage | Pilot starting allocation | Initial production starting allocation |
| --- | --- | --- |
| Telemetry database | 50 GiB within pilot host | **250 GiB SSD primary + 250 GiB standby**; alarm on WAL growth and free space |
| Tenant graph etcd volumes | Included in 25 GiB runtime allocation | **3 × 50 GiB SSD** volumes; size backend quota separately from disk size |
| Shared admin/directory etcd | Shared pilot state if used | **3 × 25 GiB SSD** volumes |
| Worker OS/images/logs | Remainder of 200 GiB host | **3 × 100 GiB** node disks, additional to graph volumes |
| Evidence/raw archive objects | Start with 100 GiB budget; grow on actual attachments | Start with 250 GiB budget; versioned encrypted storage, independent backup/archive policy |
| Database/graph backups | Off-host; daily pilot snapshot | Separate encrypted snapshot/WAL storage; capacity follows retention and change rate |

These object budgets are not hard maxima. At 50 meters and a planning archive envelope of 512 bytes/message, one raw archive copy is approximately **26.91 GB/year** before compression. At 2,000 meters it is approximately **1.08 TB/year**. Frozen calculation input extracts, reports, versions, replication and retention copies are additional. For an example document budget, 10,000 evidence files × 2 MiB is 19.53 GiB per complete version/copy. Measure actual file sizes and revision rates.

Model the hot horizon as 90 days for sizing, then archive raw data and retain aggregate windows as needed. This is **not an approved retention policy**. Preserve frozen input extracts and original evidence for the agreed method, contract and legal holds even after hot data expires. Production cost and capacity approval must include standby disks, archive copies, snapshots, WAL retention, object versioning and restore scratch space.

Graph disk size does not establish supported object count. One million 4 KiB passport headers alone represent about 4.1 GB of logical payload before audits, relationships, indexes, versions and etcd history. Several supporting resources per passport multiply object count and watch/cache overhead. Set live-object and object-size budgets per tenant runtime, keep bulky payloads in object storage and qualify the one-million-passport aspiration separately. The reviewed older scale note is not evidence for this application/model at that size.

## Gateway and optional edge compute

Prefer Instrutel's acquisition hardware for supported signals; do not add a general-purpose computer just to run one logical Facility Agent. Confirm gateway buffering, reliable time, stable event identity and security first. Neither the Cortex-M4 controller nor a marketing tier name establishes capacity for a language model.

If confirmed gateway firmware cannot provide the required durable spool or connector, a **separate optional facility collector** can begin at 2 CPU cores, 4 GiB RAM and 32 GiB industrial SSD, then be validated against supported protocols and environmental conditions. This is an engineering allowance for read-only polling, normalization and store-and-forward, not an Instrutel device specification or a required extra BOM item.

For five meters at 30 seconds, 72 hours of 1 KiB envelopes is approximately **44.24 MB** before filesystem/journal overhead. A whole site with 30 meters uses approximately **265.42 MB**. Buffer sizing must also include retry metadata, firmware limits and endurance. Raw vibration waveforms or high-frequency PLC acquisition invalidate these assumptions and are outside the initial pilot. A full buffer must produce an explicit coverage-loss event.

## Agent and AI compute

Schedule deterministic checks over incrementally updated aggregate windows. The initial worker allowance covers three pilot rule families, ticket deduplication, baseline/monitoring assessments and light brief generation. It assumes bounded history queries and no heavy ML training. It does not assume a fresh language-model call per raw message.

An illustrative per-facility daily language-model cap is 10 exception explanations at 4,000 input/750 output tokens each and one briefing at 8,000 input/1,000 output tokens. That is **48,000 input + 8,500 output tokens/day/facility**; for 10 facilities, **480,000 input + 85,000 output tokens/day**. This is a usage envelope, not predicted alert volume. Apply cooldowns, caching, per-tenant token/cost limits and configurable concurrency. Budget model charges separately using the selected provider's actual quotation.

**No GPU is required** for ingestion, CEL, deterministic Facility Agent rules, maintenance workflow or baseline arithmetic. A hosted language model adds API usage and network dependency. A private local model needs a separate benchmark based on model size, quantization, context, concurrency and latency; it is excluded from the above CPU/RAM figures. Retain deterministic/template output when the model service is unavailable. Document extraction and advanced predictive maintenance also need separate sizing if later selected.

## Scale gates and load validation

Before changing the estimate, record actual devices, payload distribution, fields retained, cadence, burst/replay ratio, users, dashboards, rule count, calculation complexity, file sizes, retention and tenant tier. The three-second browser polling currently used can dominate read traffic at a small fleet: 25 open viewers produce about 8.3 requests/second even before other queries. Validate representative UI queries, not ingestion alone.

Proposed qualification workload:

1. Run the initial production profile through at least one representative operating day and a replay burst at five times steady ingest; record p50/p95/p99 latency, CPU, memory, IOPS and WAL volume.
2. Query a 24-hour trend using aggregates/pagination; the current 1,000-delivery limit is not a complete full-day export. Keep both selected-window coverage and pagination behavior explicit.
3. Exercise agent rules across all facilities, suppress repeats and drain a persisted backlog without duplicate tickets or passport operations.
4. Fail one application node, the active ingestion process and the database primary separately; verify supported recovery and status accuracy. Test the graph quorum and initial cache rebuild.
5. Run a noisy tenant's backfill/report workload alongside an interactive tenant and measure isolation; exercise outbound model/API quotas as well as local CPU.
6. Restore graph, database, objects and keys to a clean environment and reconstruct a frozen assessment/passport; verify hashes before enabling issuance.

Candidate interactive targets are p95 under two seconds for bounded API reads and receipt-to-dashboard availability within one viewer refresh cycle after durable ingestion. Actual measurement-to-dashboard delay also includes gateway cadence and network delay. Set separate completion targets for calculations, reports and regional recovery. These are proposed targets, not results measured during this documentation review.
