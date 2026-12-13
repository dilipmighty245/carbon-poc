# Saurient Carbon Passport — Facility Intelligence and Evidence Architecture

**Author:** Dilip\
**Reviewer:** Santosh Samudrala\
**Date:** 13 December 2026\
**Version:** 2 — industrial intelligence expansion; preserves the 5 December core\
**Status:** Proposed; grounded in the current implementation, with planned capabilities identified\

---

# Background

Carbon Passport is a facility intelligence and carbon evidence platform for industrial organisations. It connects measured activity, supplier information, carbon calculations, independent review and a versioned product or batch passport. Product carbon footprint (PCF) calculations show the emissions attributable to a defined product, while measurement, reporting and verification (MRV) workflows preserve the evidence and review decisions behind the result. The platform already stores business records and receives facility telemetry; converting that telemetry into validated consumption, batch allocations and carbon evidence is part of the proposed development.

The **Facility Agent** is a core feature: one supervised logical agent per facility, monitoring connected assets, explaining exceptions, creating maintenance work and assessing the evidence after a correction. The resulting product loop is **observe → detect → assign → correct → assess → prepare evidence → review → issue**. The architecture below includes that agent alongside accounting, product footprints, MRV and passports. It uses shared software and reusable asset rules; the number of assets does not determine the number of AI models or servers.

# Architecture decision and revision scope

Retain **SaurEdge → Collect & Validate → Facility Agent / Accounting & PCF → Evidence & MRV → authorized Carbon Passport issuance**, including **Maintenance Desk → Mitigation Results**. Facility Intelligence remains an integrated module. Extend existing graph entities, APIs and workers; introduce separate deployments only for demonstrated scale or privilege needs.

This revision incorporates the nine requested capabilities and G01–G12 in the [Architecture Gap Closure & Enhancement Brief](https://github.com/samudrala1905/Carbon/blob/main/Carbon_Passport_Architecture_Gaps_for_Dilli.md), retrieved 13 December 2026. LinkEdge, LinkVision and IronTrust inform the requested direction; their capabilities are not independently established by this review. The [implementation roadmap](carbon_passport_implementation_roadmap.md) maps all gaps to code foundations, proposed changes, owners, dependencies and exit gates. All new capabilities below remain proposed until those gates pass.

# High-level Design

![Expanded Carbon Passport architecture: industrial registry, trusted acquisition, Facility Agent, reporting and evidence](diagrams/carbon_passport_high_level.png)

[Editable Mermaid source](diagrams/carbon_passport_high_level.mmd) · [Scalable diagram](diagrams/carbon_passport_high_level.svg)

Meters, Instrutel remote I/O and compatible gateways provide electricity and operational measurements. The existing integration uses Instrutel's broker and subscriber. The joint demonstration must attempt actual hardware publishing directly to a Saurient-controlled endpoint; a vendor-broker fallback is documented if direct publishing is unsupported. Both paths share configurable ingestion. A validation and derivation layer preserves original deliveries, interprets approved device profiles and creates consumption intervals. These feed both the **Facility Agent and maintenance loop** and the **carbon calculation and batch allocation path**. Human review connects the resulting evidence to a frozen assessment and an issued passport. Supplier, production, fuel and manual records supply the additional inputs that electricity telemetry cannot establish.

A graph platform connects organisations, facilities, assets, evidence and results, and provides shared APIs, change notifications, access policies and tenant management. A tenant represents one customer organisation. High-volume readings stay in TimescaleDB, while files and frozen evidence packages use object storage. Each production tenant has a separate graph runtime; application services also isolate database access, jobs, agent tools and evidence. Public QR lookups expose only approved summary fields. The diagram shows the target architecture; the capability table below distinguishes existing foundations from planned development.

# Scope and product features

| Feature | First facility pilot | Subsequent expansion |
| --- | --- | --- |
| Organisation and multitenancy | Organisation, roles, facilities and explicit tenant context; prove isolation with a second test tenant | Automated tenant runtime provisioning, policy and regional placement |
| Industrial Asset Registry | Facility, area, production line, machine/asset, device and sensor/measurement-point mapping; three measured assets, expandable to five | Multiple facilities, many-to-many metering coverage and effective-dated device profiles |
| Industrial data collection | MQTT/JSON, approved Modbus RTU profile, quality checks, device authentication and offline replay | Modbus TCP/HTTPS, then qualified OPC UA and BACnet adapters; hardware-independent contracts |
| **Facility Agent** | Energy, asset health and carbon rules; Facility Master coordinates findings and evidence | Predictive maintenance, production/OEE and richer condition signals with validation |
| **Maintenance Desk** | Evidence-linked tickets, owner, due date, action records and review | Approved CMMS integration, escalation and service metrics |
| **Mitigation Results** | One normalized before/after assessment; estimated, assessed and reviewed results distinguished | Scenario economics, reusable baseline models and a broader mitigation library |
| Accounting and PCF | One documented electricity contribution to one batch, with other required inputs entered or imported separately | Complete selected commodity methods, supply-chain evidence and multiple accounting profiles |
| Evidence and lineage | Reading → consumption → allocation → calculation; ticket → action → assessment; frozen manifest | Richer supplier lineage, controlled dossiers and reusable evidence sharing |
| MRV and passports | Operator submission, independent review and authorized demo issuance; QR, version and status | Production signing, framework-specific verification and revocation/supersession |
| Daily reporting | Scheduled machine/facility energy and carbon reports with completeness and factor versions | Production/OEE, maintenance and normalized savings comparisons; authorized delivery |
| Compliance modules | Explicit Scope 1/2/3 and PCF/CCF method boundaries; incomplete inputs visible | Dedicated CBAM, India CCTS and additional reviewed jurisdiction/sector packs |
| Telemetry provenance | Device identities/certificates and signed-envelope contract; legacy provenance labels | Hardware-backed signing, rotation/revocation and verified tamper-evident evidence |
| Long-term storage | Existing graph business records, TimescaleDB telemetry and versioned object evidence; archive/recovery design | Workload-gated business-store decision; partitioning and tested archive retrieval |
| External reporting | Downloadable evidence package; manual external receipt where real | Authorized recipient connectors, jurisdiction packs and permissioned programme dashboards |

Pilot exclusions are plant actuation, replacing SCADA/BMS, advanced failure prediction, high-frequency vibration analysis, automatic credit issuance, trading, and automatic government acceptance. The Agent remains in the pilot. Its cloud execution has read-only access to plant data and constrained permission to propose or create configured maintenance tickets; engineers approve corrective actions.

Later phases extend continuous monitoring and mitigation with a larger rules catalogue, financial optimization, an internal mitigation-outcome ledger, aggregation and registry connectors. Government or programme oversight uses explicitly shared aggregates, with each participating organisation retaining control over its underlying operational data.

# Current capabilities and planned development

| Area | Current capability | Planned development |
| --- | --- | --- |
| Application | React/TypeScript UI and Go API; REST and embedded generated GraphQL | Consistent identity and permissions across every API surface |
| Durable business state | Persistent organisation, facility, configuration and workflow records with recoverable relationships | Tenant-owned extensions, compact immutable snapshots and lifecycle enforcement |
| Telemetry | MQTT workers, encrypted source passwords, raw bytes/fields, parse errors and receipt-time history in TimescaleDB | Vendor-approved measurement semantics, observation time, stable event IDs, normalized measurements and durable replay |
| Calculation | CEL formulas and dependency-ordered rules; product reconciliation generates draft results/passports | Strict required-input/unit/output validation, governed factors and measured batch allocations |
| Facility Agent | Planned feature building on stored telemetry and facility records | Implement asset rules, agent activity, maintenance tickets and mitigation assessments as core capabilities |
| MRV/passports | Engagements, findings, signoffs, status transitions, hashes and QR routes exist | Uniform server gates, complete snapshot immutability, safe public projection and idempotent issuance |
| Other workspaces | Several supplier, PCF, MRV, analytics and CBAM screens still use seeded or local state | Persist and connect each supported workflow before declaring it operational |

Production readiness requires end-to-end validation of data quality, access control, review decisions, issuance and recovery. Each planned capability has a delivery gate and acceptance criteria later in this document.

# Logical components and interactions

| Component | Responsibility | Main interactions |
| --- | --- | --- |
| Identity and tenant gateway | Validate identity, resolve tenant and permitted facility/engagement, route requests, apply quotas | Identity provider; graph tenant directory; application APIs |
| Organisation/asset service | Own facility, area, line, machine, device, sensor, effective-dated coverage and connection metadata | Generated graph SDK; onboarding/certificate references; commissioning workflow |
| Telemetry ingestion | Hardware-independent adapters, device authentication, signature/replay checks, raw deliveries and durable progress | SaurEdge/configured broker or HTTPS; device trust registry; TimescaleDB; signed archive |
| Quality and consumption worker | Apply a versioned decoder, units and timing checks; calculate valid intervals and aggregates | Raw messages; mapping/calibration metadata; exception records |
| **Facility Agent service** | Evaluate facility/asset rules, explain observations, suppress repeat alerts and request permitted workflow actions | Validated windows; schedules; asset recipes; ticket tools |
| **Maintenance and mitigation service** | Assignment, corrective work, baseline approval, monitoring and reproducible savings assessment | Agent findings; engineer actions; time-series windows; evidence |
| Calculation service | Allocate activity to batches; evaluate versioned formulas/factors for a specified method | Product/batch graph; activity windows; supplier inputs; CEL |
| Evidence/MRV service | Version files/manifests, freeze assessment inputs, manage findings and independent review | Graph references; object storage; restricted reviewer access |
| Passport/reporting service | Daily operational reports and framework dossiers; approved versioned issuance/public status and recipient responses | Report schedule; method profile; immutable evidence; approved public projection |
| Operations services | Metrics, audit, backup, secret/key lifecycle and deployment health | Every service; per-tenant operational dashboards |

These are logical ownership boundaries, not a requirement for one microservice per box. For the pilot, keep the API modular and deploy a shared background worker process for decoding, agent rules and assessment jobs. Production separates API, ingestion and job workers where independent scaling or privileges require it. Business events use generated graph subscriptions for low-volume state changes and durable work records for long-running tasks. A watch notification is a trigger to reconcile persisted state, not a durable message queue.

# Industrial Asset Registry

Extend the tenant graph to **organisation → facility → area → production line → machine/asset → device → sensor/measurement point**. Area/line can be optional for a simple facility. Gateways can serve multiple devices and meters can cover multiple assets: model effective-dated coverage edges alongside containment, rather than forcing physical wiring into a strict tree. Retain existing facility/meter IDs and leading zeroes during migration.

Store asset type, make/model, rated power, criticality, location, schedule, baseline and maintenance references. Devices carry serial, firmware identity, protocol, connection/profile version, certificate/key references and calibration/uncertainty. Measurement points carry register/tag/channel, metric, unit, scaling, cadence, quality rules and valid-from/to. Bind each observation to the mapping effective at event time; remapping cannot rewrite frozen historical attribution. Main-meter/submeter reconciliation identifies unmetered residuals and prevents duplicate totals. UI extensions are asset detail, device onboarding, sensor mapping and commissioning status.

# Facility Agent as a core feature

## Dedicated internal capabilities

Keep one supervised logical Facility Agent per facility. These are modules sharing tenant-scoped rules, evidence and workers, not one deployed model per machine.

| Capability | Inputs and responsibility | Delivery boundary |
| --- | --- | --- |
| Facility Master | Prioritize incidents and summarize facility performance | Coordinates existing workflows without approval authority |
| Energy Intelligence | kWh, kW, current, voltage, demand, power factor, frequency, imbalance and harmonics where instruments expose them | After-hours/idle waste, peak-load and comparable-load optimization recommendations |
| Asset Health | Run/idle/stopped/unknown state, electrical/condition signals and comparable baseline | Explain deviations; retain unknown state when context is missing |
| Predictive Maintenance | Operating hours, temperature, vibration features, RPM, pressure/flow and technician history | Thresholds first; predictive models require suitable labeled history and validation |
| Production Intelligence | Shifts/runs, runtime, downtime, throughput, good/scrap counts and ideal cycle time | Reconciled OEE, energy and carbon intensity by machine/line/batch |
| Carbon Intelligence | Validated activity, approved allocation and versioned factors | Deterministic daily machine/facility emissions with boundary/completeness status |
| Maintenance Supervisor | Findings, severity/confidence, assignment, escalation, work order and closure | Extend Maintenance Desk with technician findings, parts and downtime |
| Passport Evidence | Source windows, mappings, interventions, calculations and documents | Prepare traceable manifests for existing independent review and issuance |

Machine optimization starts with operating hours, idle load, demand and kWh per unit under comparable conditions. Recommendations require engineer approval. High-rate vibration capture and feature extraction belong on suitable edge hardware; slow industrial polling cannot establish waveform health or remaining useful life. A predictive release needs a held-out evaluation, documented error/false-alert measures and a monitored fallback to rules.

## Production, efficiency and OEE

Persist shift/run boundaries, planned production time, actual runtime, ideal cycle time, total count, good count and scrap with source and revision. **Availability = runtime / planned production time; Performance = ideal cycle time × total count / runtime; Quality = good count / total count; OEE = Availability × Performance × Quality.** Use consistent time units and approved downtime definitions. Zero/missing denominators produce unavailable metrics with reasons. Flag counts, runtime or ratios outside approved bounds for review rather than silently clamping them. Report kWh/unit and kgCO2e/unit only for reconciled output and aligned metering windows. Treat inferred state separately from confirmed PLC/digital state.

## Daily machine and facility reports

Schedule reports by facility IANA timezone and local calendar day, retaining UTC bounds, shift definition and a late-data watermark. Cover machine and facility energy, demand, operating/idle/unknown hours, abnormal assets, downtime, open incidents, production, intensity, estimated opportunities and assessed savings, plus supported Scope 1/2 totals and available Scope 3 inputs. Show coverage, missing/unmetered residuals, measured/estimated classification, factors/methods and provenance. A facility total reconciles its main meter and coverage; summing parent and child meters is invalid.

Use a persisted job key `(tenant, facility, local date, report type, revision)` for restart-safe generation. Publish provisional reports when inputs are incomplete; late data creates a labeled successor with changed-input references. Report versions freeze their source windows and calculations and support authorized drill-down/export. Scheduled delivery is enabled only for configured authorized recipients/channels; report generation does not authorize external sharing. Daily operational reports do not inherit independent-verification status from an earlier passport.

## Execution and tools

One `FacilityAgentConfig` per facility holds enabled rules, approved schedules, thresholds, persistence windows, alert cooldowns, recipients and automation limits. A shared scheduler evaluates that configuration over new validated windows and also runs scheduled freshness checks. Each execution records tenant/facility, rule/version, input window, mapping/baseline versions, outcome and tool actions. A distributed claim prevents concurrent workers from acting twice on the same facility/rule/window.

Deterministic rules detect conditions and compute results. The AI explanation step summarizes the evidence, suggests an investigation and drafts a briefing. It receives a bounded tenant-scoped evidence bundle and can use allowlisted tools such as `ReadAssetWindow`, `ReadApprovedSchedule`, `ReadOpenTickets`, `ProposeMaintenanceTicket` and `DraftEvidenceRequest`. Tool names describe proposed contracts. Every tool independently checks tenant, facility, role and permitted action; model text cannot grant permissions. Treat device labels, uploaded documents and retrieved prose as data, and retain the model/prompt version and cited evidence for generated explanations.

The pilot can use evidence-based template explanations while the optional language-model adapter is configured. AI unavailability must not stop collection, deterministic detection or ticket handling. The agent cannot approve its own savings result, change a locked baseline, sign a verification opinion, issue a passport or command equipment. Ticket creation is a configured workflow permission; corrective work and final assessments have named human owners.

## Rules and operational workflow

| Observation | Required context | Agent output |
| --- | --- | --- |
| HVAC load above threshold outside schedule | Asset-level measurement, approved schedule, holiday/override context | One ticket with trend and schedule; request occupancy/override confirmation |
| Sustained motor/pump load deviation | Comparable operating state, runtime/load context and approved reference | Investigation request; no unsupported equipment-failure diagnosis |
| Conveyor consuming while production is idle | Conveyor measurement plus reliable state/throughput | Idle-policy check with evidence window |
| Missing, invalid or stale readings | Expected cadence, quality and separate gateway/measurement freshness | Data-quality issue and owner; suppress unsupported carbon/savings claims |

Maintenance status is **Open → Acknowledged → In progress → Resolved → Reviewed**, with reasoned dismissal supported. A unique finding key and repeat-alert suppression prevent a persistent condition from creating a ticket every polling cycle. Closing a ticket records the action, actor, time and evidence; a distinct assessment determines whether a saving is supportable.

Approve and version a representative baseline before assessing a change. Normalize for production, operating hours, occupancy and weather where material. Compare with a suitable post-change period, retain exclusions and uncertainty, and return **Inconclusive** when coverage or comparability is insufficient. Forecast savings remain separate from assessed savings and independent verification. A later product footprint uses actual allocated activity for its own period; it must not subtract the maintenance saving again from energy that already reflects the improvement.

Primary screens are **Facility Overview**, **Asset Registry**, **Agent Activity**, **Maintenance Desk** and **Mitigation Results**. Each finding opens its source window and each result opens its calculation/evidence trace. Metrics include coverage, time to acknowledge/resolve and assessed improvement; no savings percentage is promised before the baseline is known.

Future read-only conversational access can expose the same authorized query tools through an additional interface. It must preserve the tenant, engagement and evidence-disclosure boundaries used by the scheduled Facility Agent.

# Instrutel and SaurEdge integration

The working pilot path is **meter/tag → gateway → Instrutel broker → Carbon Passport subscriber**. Hardware evaluation also includes direct transmission to a platform-selected broker or agreed ingestion endpoint. Support both through configuration, using the existing vendor-broker interface until the alternative has been demonstrated. Commissioning must establish physical measurement, calibration, asset coverage and the meaning of each reported value before it enters a carbon calculation.

| Hardware candidate | Role in this architecture | Confirmation before selection |
| --- | --- | --- |
| eDGE | Acquire compatible Modbus instruments and forward MQTT/JSON; candidate for Carbon Passport 30/SaurEdge Lite. Published Ethernet limits include 30 instruments, 500 parameters and 30–999 s transmission intervals. | Exact variant, register polling time, TLS, custom broker, credential provisioning and offline replay. [Manufacturer](https://www.instrutel.com/products/iot-gateway/edge/) |
| SWIFT IW_SF01 | 4G/Ethernet Modbus-to-MQTT aggregation; candidate SaurEdge Pro gateway | Exact ports/I/O, supported protocols, security, buffering and field capacity. [Manufacturer](https://www.instrutel.com/products/iot-gateway/swift/) |
| INS_SBC1600 | Cortex-M4 acquisition/controller option with digital/analog I/O and Ethernet MAC; candidate SaurEdge Max component | Complete firmware/network assembly, MQTT implementation, sampling and storage. It is not sized as an LLM or Linux inference host. [Manufacturer](https://www.instrutel.com/products/rfdis/ins-sbc1600/) |
| INOS EA80 / A80 | Analog signals for pressure, temperature, flow or suitably conditioned vibration; EA80 advertises Ethernet/RS485, while A80 is being evaluated as an RS485 option | Sensor ranges, calibration, isolation, sample rates, protocol and exact MQTT support. Waveform diagnostics require separate bandwidth assessment. [EA80 manufacturer](https://www.instrutel.com/products/remote-io/inos-ea80/); A80 specifications require datasheet confirmation. |
| INOS D1200 | Isolated digital run/stop/alarm inputs, adding operating context to electrical measurements | Input interfacing, pulse-count support and maximum frequency. [Manufacturer](https://www.instrutel.com/products/remote-io/inos-d1200/) |
| Ecom-05_10 | Possible legacy connectivity option | Current official listing exists but has no usable technical specifications; confirm protocols/security or use an approved replacement. [Manufacturer](https://www.instrutel.com/products/iot-gateway/ecom-05-10/) |
| Won-H2-R meter and three Won-Rogo-HRC-200 coils | Proposed three-phase Carbon Passport 30 measurement kit | Confirm meter/coil compatibility, accuracy, scaling, installation, calibration and a complete bill of materials before acceptance. |

Manufacturer pages were checked on 5 December 2026. Listed features require confirmation through datasheets and physical acceptance testing. Lite/Pro/Max are proposed product configurations. Each installed gateway and meter must have a confirmed device profile covering its exact model, firmware, measurement definitions and capabilities.

The current feed includes gateway and meter identifiers, including leading zeroes. Sample messages lack device observation time and event/sequence identity, and the meaning of the energy register, communication-status code, power units and multipliers is unconfirmed. Retain every raw delivery and its delivery-quality flags. Do not deduplicate by payload hash or feed those raw counters directly to carbon calculations. Introduce a versioned decoder only after Instrutel confirms the register map and semantics. The current plain TCP connection and best-effort delivery are pilot settings; production transport and durability require a supported secure path and an agreed recovery contract.

The [joint demonstration plan](carbon_passport_implementation_roadmap.md#joint-instrutel-demonstration-plan) defines the direct-ingestion attempt, pre-agreed performance thresholds, signing limitations and evidence capture. The commissioning demonstration must show a reference three-phase reading, an analog value and a digital machine state in the application; exact gateway/meter/asset mapping; disconnect/replay behavior; a sustained safe test condition; one maintenance action; and an electricity contribution traceable to one batch. Start with three observable assets, expanding to five only when coverage exists. A main incomer can establish covered facility consumption; independent asset attribution needs submeters, approved tags or explicitly documented allocation.

Instrutel owns hardware/firmware specifications, register documentation, broker access and device-side behavior. Saurient owns ingestion, registry, validation, Facility Agent, workflows, calculations and evidence. The facility engineer owns safe installation, operating context and corrective work. Verifiers own their independent conclusions. Reconcile the bill of materials so alternative gateways/controllers are not all counted as required components. OEM labels, required manufacturer markings, firmware/IP rights and operation without a mandatory vendor dashboard subscription require agreement before hardware acceptance.

## Protocols, offline collection and hardware independence

| Phase | Adapter/profile | Qualification |
| --- | --- | --- |
| P0 | Modbus RTU → MQTT/JSON | Confirm exact gateway/register map; use existing configurable subscriber |
| P0/P1 | Modbus TCP and HTTPS ingestion | Qualify network devices and mutually authenticated transport where supported |
| P1/P2 | OPC UA and BACnet | Read-only PLC/SCADA and HVAC/BMS mappings on supported gateways or edge hosts |
| P2 | Siemens S7, EtherNet/IP and other requested protocols | Customer case, licensing and hardware qualification before commitment |

Acquisition adapters translate protocol-specific data into the same versioned envelope, device profile and quality model. Transport, register decoding and carbon methodology remain separate concerns. Discovery is confined to approved networks. Replacing a gateway must preserve registered asset identity, mappings and historical evidence; it must not require changes to accounting or MRV contracts. Device-side durable storage, broker retention and platform processing are separate recovery boundaries. Use a disk-backed spool with bounded capacity, overflow alarms, acknowledgement/checkpoints and throttled ordered replay; confirm reset/reboot behavior, clock synchronization and supported outage horizon on actual hardware.

## Device identity and signed telemetry

The [device integration contract](carbon_passport_implementation_roadmap.md#device-integration-contract) defines required fields, signing bytes and recovery semantics. Authenticate a device/gateway to an enrolled tenant/facility binding; payload tenant claims never select authorization. Enroll device certificates, trust roots, firmware identity, approved algorithms and hardware-key attestation where available. Rotate and revoke credentials with an auditable overlap period; preserve public keys and their validity history for historical verification. Mutual TLS authenticates the connection; payload signatures preserve origin evidence after transport.

Retain original signed bytes, canonicalization/schema version, signer/device and key ID, event/sequence/boot identity, signature, verification result and receipt metadata. Support **source-signed**, **gateway-signed**, **unsigned legacy** and **invalid/quarantined** provenance. A secure element protects the private key where supported; confirm actual hardware-backed signing with Instrutel. Verify signatures and replay identity before measurements enter trusted calculations. Retain invalid deliveries in a restricted quarantine with rejection reasons. A gateway signature attests its acquisition boundary, not a signature from the meter. Calibration, uncertainty and physical tamper indicators remain separate evidence.

Evidence & MRV signs frozen manifests using a managed issuer key and stores immutable object versions/retention locks where configured, with an append-only audit reference. Each manifest binds the exact raw or signed archive, normalized extract, mapping, factors, formula and review scope. Verify hashes and signatures during export and restore. Preserve revocation/compromise history and mark affected inputs for reassessment; never silently re-label an issued snapshot. Unsigned pilot devices remain explicitly limited and cannot meet the hardware-signed acceptance gate.

# Graph platform and multitenancy

## Full platform use

| Capability | Architectural use |
| --- | --- |
| Go graph model and compiler | Define ownership and links once; generate schemas, CRDs, clients and GraphQL artifacts |
| Generated typed SDK and subscriptions | Read/write canonical business records; reconcile products, tickets, assessments and passport state; rebuild disposable indexes after restart |
| Graph REST/GraphQL and gateway | Consistent relationship queries and service routing behind the authenticated application boundary; protect every query alias and resolver |
| Tenant configuration/runtime resources | Describe desired tenant placement and observed provisioning state; connect registration to a Saurient provisioning adapter |
| OIDC and routing integration | Route validated tenant claims to the correct runtime; adapt provider-specific hooks to the selected identity provider |
| Authorization resources/controller | Generate workload/resource RBAC; verify instance-level read/list/watch/create behavior against the application's tenant policy |
| Admission and installation validation | Enforce model invariants and validate schema upgrades; extend admission for frozen-record and ownership rules |
| Connector/controller | Replicate explicitly approved rule packs or sanitized reporting projections between runtimes; restrict source selection and destination credentials |

These capabilities form the target platform integration. GraphQL can initially run within the application API, with a separate service introduced when independent scaling is needed. Model generation and performance testing run in build and test environments. Facility deployments need only the selected runtime services.

## Tenant boundaries

![Target production multitenancy and deployment boundaries](diagrams/carbon_passport_tenancy.png)

The current generated CRDs are **cluster-scoped**. Their graph parentage, labels and `tenant_id` fields identify ownership but do not create an authorization boundary. Kubernetes namespaces protect workload placement, network access and quota; they cannot isolate these resources inside one shared API server. Likewise, name-based RBAC cannot be assumed to safely filter arbitrary list/watch operations or authorize creation under a graph parent.

For production enterprise isolation, provision **one graph API-server/etcd runtime per organisation** inside a shared hosting Kubernetes cluster, plus tenant application service accounts and compute boundaries. Each organisation receives a virtual graph runtime while sharing the hosting infrastructure. Bind each application client to its tenant runtime; keep the tenant directory and platform administration in a separate control-plane runtime. Dedicated hosting clusters/node pools remain an option for contractual placement or stronger resource isolation. Production acceptance requires tested API redundancy, three-member etcd, certificate handling and failover.

The one-facility pilot may reuse the existing single graph runtime. A second test organisation proves application-level denial cases there; it does not prove production silo isolation. The cutover to tenant runtimes is a prerequisite for the enterprise deployment described here. An explicitly chosen pooled tier would need a separate security review and would share graph-storage failure/performance boundaries.

Every other state boundary also needs tenant isolation: separate database roles/databases as the initial production option, tenant-specific evidence paths and access policies, key references, job claims, response-cache keys, AI context and tool credentials. A shared PostgreSQL instance with separate databases shares CPU/I/O and failure risk; dedicated instances are an optional stronger tier. A verifier is a separate principal with an explicit grant to a named producer engagement and snapshot. A global role name never grants unrestricted producer access. Programme viewers receive approved projections through controlled replication, without raw telemetry or source secrets.

Provisioning is reconciled from persisted intent: requested tenant → identity and uniqueness checks → runtime/storage/key provisioning → model/policy installation → health/isolation checks → active route. Failures retain a retryable status. Deprovisioning first disables access and collection, applies retention/legal-hold rules and requires an explicit data-deletion workflow. Framework tenant hooks need application-specific provisioning implementation; they do not by themselves create all these resources.

# Data ownership, provenance and consistency

| Store | Canonical contents | Keep elsewhere |
| --- | --- | --- |
| Tenant graph runtime / etcd | Organisation, facility/asset/device mappings, schedules, rule/factor references, agent configuration, ticket/workflow records, assessment and snapshot references, review decisions, passport versions/status | Raw sample streams, large PDFs, images and expansive calculation payloads |
| TimescaleDB/PostgreSQL | Raw messages, normalized measurements, quality flags, consumption/aggregate windows; proposed processing checkpoints and idempotency/job ledger | Large files and public disclosure policy |
| Object storage | Raw archive segments, documents, calibration records, frozen calculation/evidence manifests, rendered dossiers/PDFs and controlled audit exports | Query-serving sample history and mutable current workflow state |
| Disposable projections/cache | Tenant-scoped relationship/read indexes and approved public summaries | Sole copies of any business record |

Target ownership is **organisation → facility → area → production line → machine/asset → device → sensor/measurement point**, with product batches linked to production coverage rather than duplicating an entire facility tree. Tenant-owned configuration/runtime branches contain `FacilityAgentConfig`, `AgentRun`, `RuleFinding`, `MaintenanceTicket`, `Intervention`, `BaselineVersion`, `MitigationAssessment`, `ConsumptionWindow`, `AllocationVersion`, `CalculationRun`, `EvidenceManifest` and `PassportVersion` references. Add `DeviceProfileVersion`, `MeasurementBinding`, `DeviceIdentity`, `ProductionRun`, `ShiftRecord`, `DailyReportVersion` and `MethodologyProfileVersion`. These are proposed model extensions. Suppliers, private rulebooks and runtime records currently held under global branches must gain explicit tenant ownership or move within tenant runtimes; only deliberately published reference data is shared.

An accepted measurement records source/device identity, measurement and receipt times, metric, original and normalized units, quality, source mode, decoder/mapping revision and raw-message reference. Consumption windows record valid boundary samples or a documented power-integration method, counter resets/rollovers, gaps and coverage. Allocation records identify covered meters, parent/submeter relationships, batch/time boundary, driver, shares and rationale. Use the accounting boundary to assign scope; a communication protocol cannot do so.

Freeze exact input revisions, time windows, factor values/versions, formula versions, allocation, baseline where relevant, evidence file versions and review coverage. Preserve enough data to reproduce the result after hot telemetry expires. Missing inputs remain missing rather than becoming zero. Corrections create successor calculations and impact notifications; submitted, verified and issued snapshots remain unchanged. Parent and submeter energy cannot both be counted as independent consumption for the same boundary.

No transaction spans graph, time series and object storage. Use persisted operation IDs, conditional graph updates, unique job keys and retryable state transitions. A proposed `IssuanceOperation` keyed by tenant/snapshot/version is the authoritative issuance intent; it references an immutable manifest and drives idempotent graph publication and rendering. A worker reconciles incomplete projections. Upload/archive jobs similarly verify the destination object/hash before marking completion. Do not claim a single atomic commit across these stores or use an in-memory callback as the only audit record.

## Long-term storage decision and lifecycle

Keep the graph API, generated SDKs and tenant policies stable. **Current decision:** retain graph/etcd business persistence during this expansion; place no high-frequency samples in CRDs. Before enterprise scaling, benchmark realistic business-record counts, workflow/history writes, relationship queries, list/watch recovery, transaction conflicts, tenant isolation and restore times. The [storage decision record](carbon_passport_implementation_roadmap.md#storage-decision-record) defines the evidence required to retain this store or migrate selected transactional records to PostgreSQL behind the same contracts. No database replacement is approved merely by this roadmap.

Partition telemetry by time and tenant-aware indexes, with separate device/metric/event-time indexes after query measurement. Maintain distinct raw and normalized records plus 1–5 minute operational aggregates; compression and chunk sizing are workload-tested. Archive raw/signed segments and exact evidence extracts to encrypted, versioned object storage with tenant access, checksum verification and a searchable archive manifest. Ninety days hot telemetry remains a sizing assumption, not a compliance retention rule. Before deleting hot chunks, prove archive retrieval, immutable-input reconstruction and legal-hold checks. Business history, telemetry archives, calibration records, verification workpapers and issued passports each require an approved retention class, region and deletion policy. Retention values remain an open decision; legal holds override expiry. Recover graph, time series, object versions and key history together using operation/snapshot IDs.

# Compliance and methodology modules

Add dedicated modules for **GHG Scope 1/2/3 inventories, PCF/CCF, EU CBAM and India CCTS** inside Accounting & PCF and Evidence & MRV. Additional international sector/jurisdiction packs and Paris/NDC mitigation mapping reuse these extension points where applicable. Shared source evidence feeds distinct assessments; a single generic carbon total cannot serve all methods.

A `MethodologyProfileVersion` records jurisdiction, sector/product applicability, effective/reporting period, organisational/product boundaries, required activity categories, factor provenance/versions, allocation, actual/default/estimated treatment, validation rules, output template and reviewer requirements. Persist framework-specific readiness, findings, frozen dossier and recipient status separately. A compliance workspace guides missing evidence and produces its own reproducible export. Activate each pack only after specialist review of current authoritative sources and representative positive/negative test cases; this design makes no determination of current legal applicability or deadlines.

Supplier declarations, material quantities, supporting documents, fuel/process activity and logistics must link to production runs, batches and accounting periods. Prefer direct metering; justify runtime/output allocation where needed and retain residuals and uncertainty. Scope 3 inputs can remain incomplete and must be reported as such. Method-specific checks block a complete/compliant claim when required inputs are missing. External accreditation, acceptance, credit issuance and funding eligibility are separate decisions.

# High-level API surface

Keep `/api/v1` for the application API. Existing paths below are observed routes, not a claim of uniform authorization or complete feature behavior. New routes are proposed contracts and should reuse existing resource handling where appropriate.

| Status | Surface | Purpose |
| --- | --- | --- |
| Existing | `/api/v1/organisation/register`, `/organisation/facilities` under `/api/v1` | Registration and facility/source configuration |
| Existing | `/api/v1/telemetry/latest`, `/history`, `/status` under `/api/v1/telemetry` | Stored receipt-time queries and source status |
| Existing | `/api/v1/products`, `/api/v1/rules`, `/api/v1/passports` | Product calculations, rulebooks and passport workflow |
| Existing | `/api/v1/acv/*`, `/api/v1/lineage/trace/{id}`, `/api/v1/lineage/correct-input` | Verification workspace and lineage operations |
| Existing | `/api/v1/public/passport-records/{id}` and `/api/v1/public/passports/{id}` | Current public routes; converge on a strict approved projection |
| Existing | `/graphql`, `/query`, `/apis/graphql/v1/query` | Generated graph access; all aliases require the same policy |
| Proposed | `/api/v1/facilities/{id}/assets`, `/agent/config`, `/agent/activity` beneath the facility | Registry, agent configuration and evidence-linked runs |
| Proposed | `/api/v1/maintenance/tickets`, `/{id}/actions` | Controlled ticket transitions and corrective work |
| Proposed | `/api/v1/mitigation/assessments`, `/{id}/review` | Baseline/monitoring assessment and human review |
| Proposed | `/api/v1/consumption/windows`, `/api/v1/allocations` | Validated interval consumption and batch mapping |
| Proposed | `/api/v1/devices`, `/api/v1/device-profiles`, `/api/v1/measurement-bindings` | Enrollment/certificate references, versioned profiles and sensor-to-asset coverage |
| Proposed | `/api/v1/production/runs`, `/api/v1/reports/daily`, `/api/v1/report-schedules` | Reconciled production/OEE inputs and authorized versioned daily reports |
| Proposed | `/api/v1/methodology-profiles`, `/api/v1/compliance/assessments` | Versioned framework packs, applicability, readiness and dossier exports |
| Proposed | `/api/v1/evidence/manifests`, `/api/v1/issuance-operations` | Freeze, readiness, idempotent issuance and export operations |

Generated GraphQL groups follow the existing Root/Inventory/Config/Runtime model; tenant ownership and field authorization must be implemented in resolvers and backing services. Proposed agent and maintenance entities extend that model, rather than inventing an unrelated public GraphQL service. Job/event envelopes carry tenant, facility, resource/version, operation ID, actor/service identity, correlation ID and event time. Aggregate state changes can emit `quality.flagged`, `agent.finding.created`, `maintenance.action.recorded`, `assessment.completed`, `calculation.completed`, `snapshot.frozen` and `passport.issued` as proposed domain events. High-rate sample notifications do not become one graph object per event.

# Access control and security

| Principal | Scope and allowed actions | Decision boundary |
| --- | --- | --- |
| Organisation administrator | Own tenant: membership, facilities and permitted configuration | Cannot manufacture an independent verification opinion |
| Facility operator/engineer | Assigned facilities: source onboarding, evidence, schedules and corrective work | Engineering approval remains attributable to a person |
| Carbon/MRV manager | Approved boundaries, factors, allocations, assessments and submission | Cannot self-approve external verification |
| Facility Agent workload | Bound tenant/facility: read evidence and invoke configured ticket tools | Cannot change plant state, frozen evidence, verification or issuance |
| Verifier | Explicit engagement and frozen snapshot | Reviews findings/report; cannot edit raw inputs |
| Independent reviewer | Named engagement, separate from its verification team | Reviews exact conclusion and scope |
| Passport officer | Issue an approved snapshot after server-side gates | Cannot bypass missing evidence, review or authority |
| Buyer/programme/public viewer | Explicit share, sanitized aggregate or approved public fields | No source telemetry, credentials, private workpapers or unrelated tenant data |

Validate tokens and resolve effective permissions before every REST handler, GraphQL resolver and background tool action. Reject caller-selected tenant/role overrides; remove development wildcard roles and reset routes from production exposure. Use OIDC and privileged-role MFA where supported by the selected identity service. Migrate the current local password/signing defaults before production. Keep broker credentials, database passwords and signing/encryption keys in managed secret storage with rotation; use transport encryption and encrypted storage/backups.

Use outbound, read-only industrial connectivity and a restricted broker allowlist. Restrict file uploads by type/size, scan evidence, and issue short-lived recipient-bound download links. A SHA-256 digest detects a mismatch against a trusted reference; it is not a digital signature, a calibration certificate or verification of physical truth. If signing is enabled, preserve the authorized report and key/algorithm/signature metadata. Current rich public responses must be replaced or filtered through an explicit field allowlist before customer publication.

Maintain separate **verification**, **passport lifecycle**, **submission** and **recipient-response** statuses. An export is not a submission, an acknowledgment is not acceptance, and a maintenance improvement is not a registry-issued credit. PCF, company inventories and CBAM/CCTS assessments use separate approved method profiles. This architecture does not assert current legal applicability, rates, thresholds or filing deadlines; the relevant product owner must maintain those through reviewed, source-backed rule versions.

# Deployment, compute and scalability

**Starting recommendation:** a non-HA one-facility pilot on **8 vCPU, 32 GiB RAM and 200 GiB SSD**, with encrypted off-host object storage/backups, the existing external broker and no GPU. This budgets for the graph runtime, application, time series, Facility Agent and operational headroom. It is a planning estimate, not a measured minimum. An optional language model is remote or separately hosted; deterministic rules and evidence generation run on CPU.

For an initial **one-tenant high-availability (HA) deployment**, plan **three application/runtime workers of 8 vCPU and 32 GiB each**, plus **PostgreSQL/Timescale primary and standby of 4 vCPU and 16 GiB each**. This is **32 vCPU and 128 GiB total provisioned capacity**, excluding the hosting Kubernetes control plane, external broker, object storage and optional model service. Three-member tenant etcd and redundant API/worker services run on the application nodes. This topology requires implementation and failover testing before production use.

The pilot estimate assumes one organisation, one facility, three to five meters and up to ten concurrent users. The initial HA estimate assumes one organisation, up to ten facilities, fifty meters, twenty-five concurrent users and ten calculation jobs per minute. Both assume one multi-field message per meter every thirty seconds, twenty retained metrics and a ninety-day hot-data horizon for capacity planning. Start the HA database at 250 GiB SSD per primary/standby instance, with separate graph volumes and object storage. Confirm actual cadence, retention, evidence-file volume and recovery copies before final provisioning.

Use shared agent workers across facilities within an authorized tenant execution boundary. Scale ingestion by source/tenant shard and durable progress; the present database-wide advisory lock elects one controller and is not a sharding strategy. Bound rule windows and query ranges, evaluate aggregates, and invoke language models per meaningful exception or briefing rather than per sample. Use tenant queues, concurrency/DB-pool limits, API quotas and report priorities so a backlog or large export does not consume another tenant's capacity. Namespace quotas cap workload consumption; dedicated node pools/databases are needed where stronger performance isolation is required.

At a planning cadence of one multi-field message per meter every 30 seconds, five meters produce 14,400 messages/day; 2,000 meters produce 5.76 million/day. Expanding 20 fields into separate metric rows multiplies row count by 20. Retention and schema shape can dominate hardware needs. Keep large snapshots and documents out of graph resources, paginate listings and avoid whole-graph subscriptions/exports. Million-passport deployments require separate capacity qualification, including active record count, history, query volume and recovery time.

# Availability, backup and disaster recovery

| State/component | Proposed control | Recovery requirement |
| --- | --- | --- |
| Tenant graph runtime | Three etcd members across failure domains, redundant API servers, low-latency persistent SSD; tested TLS/cert rotation | Encrypted etcd snapshots and known model/version/config; restore to an isolated runtime and verify relationships |
| Telemetry/operation database | Primary/standby, monitored replication and WAL archiving | Point-in-time recovery; preserve raw deliveries, processing claims and source identities |
| Object evidence | Versioned encrypted objects, retention/legal hold where agreed; off-site copy | Restore exact manifest/object versions and verify their hashes |
| Credentials and keys | Managed keys and encrypted backup/recovery references | Recover broker decryption keys and graph-runtime credentials before collection resumes |
| Agent and job workers | Persist claims, checkpoints, rule versions and output keys | Restart/reconcile without duplicate tickets, calculations or issuance |
| Instrutel/gateway path | Heartbeats, cadence checks, agreed local/broker buffering and replay | Surface missing coverage; preserve original observation times; lossless recovery only if demonstrated |

Proposed initial production objectives are **RPO ≤15 minutes and RTO ≤4 hours for a regional recovery**, subject to an end-to-end restore rehearsal. HA failover is a separate shorter interruption target. Current QoS 0/clean-session collection cannot meet a zero-loss measurement RPO; negotiate durable device/broker behavior or disclose the gap. Backup cadence and archives must support the chosen recovery point across all three stores. A frozen manifest is publishable only after every referenced object/version exists durably. On restore, reconcile by operation/snapshot IDs, keep issuance disabled until consistency checks pass, then rebuild caches and resume ingestion. Test restoring broker configuration and its encryption key together.

Pilot objectives are daily backup and a demonstrated restore within one working day, with a possible 24-hour recovery-point gap and explicit non-HA service interruptions. The ninety-day hot-data horizon is a capacity assumption; records retention must be agreed separately. Hot data may expire only after durable archive validation and after frozen evidence can be reconstructed. Keep verified snapshots, source extracts and reports for the applicable agreed retention and legal holds.

Monitor source connection and measurement freshness separately; ingestion lag/rejects/replay, processing backlog, data coverage, agent run failures, duplicate suppression, ticket age, model usage, calculation errors, issuance failures, graph watch recovery, etcd latency/size, database I/O and backup age. Add readiness checks for dependencies and initial graph synchronization; the current static `/healthz` alone is insufficient to establish readiness.

# Compatibility and rollout

Preserve the current raw message contract and receipt-time history while adding a versioned normalized contract with observation time and stable identity. Older devices without the necessary fields retain an explicit limited-quality mode. Do not infer observation time from recent receipt. Generalize the current one-gateway-per-facility source schema for multiple gateways or shared-gateway meter bindings only through an explicit migration with uniqueness checks.

Release the graph model, generated clients, GraphQL API and runtime as a tested compatible set. Rehearse upgrades and data migrations in an isolated environment before rollout. Verify record ownership before moving an organisation into its dedicated runtime, and retain a recovery copy until record counts, relationships and evidence hashes reconcile. Schema scope changes and incompatible frozen-record changes require explicit migrations rather than in-place edits.

# Delivery and acceptance

The [phased implementation roadmap](carbon_passport_implementation_roadmap.md) is the delivery register for all nine requested capabilities and G01–G12. It includes code foundations, proposed API/UI changes, accountable roles, hardware dependencies, estimates requiring discovery, device contract, storage decision and demonstration plan.

| Phase | Deliverable and exit condition |
| --- | --- |
| P0 — Foundation and real-hardware pilot | Map gaps to current code; commission three assets/main meter; registry, authenticated configurable ingestion, decoding, replay, energy dashboard, daily energy/carbon report and storage/signing design. Direct-to-platform attempt and tenant/replay tests documented. |
| P1 — Facility intelligence and evidence | Dedicated agent modules, condition thresholds, Maintenance Desk, comparable mitigation assessment, production/OEE, richer daily reports, supplier/batch evidence and hardware-signing prototype. Incident-to-closure and reproducible batch/demo issuance pass. |
| P2 — Market and enterprise expansion | Qualified OPC UA/BACnet and other demanded adapters; specialist-approved CBAM/CCTS and international packs; predictive models only after validation. Enterprise identity/tenant-runtime, HA, restore and load gates pass before multi-customer production. |

P0/P1 hardware-signing qualification can fail independently of basic ingestion; such a pilot remains explicitly unsigned. Compliance profile design starts in P0 and initial Scope 1/2/3 completeness checks in P1; production compliance claims require the P2 pack gate. Enterprise controls may be delivered earlier when required; phase labels never waive a production gate. Defer 3D twins, factory simulation and RTLS until justified by customer scope.

Acceptance includes a second tenant attempting REST, GraphQL, telemetry, evidence, job and agent-tool access; an unassigned verifier; self-verification; missing identity; duplicate ticket/issuance requests; unauthorized devices; altered/replayed signed messages; key rotation/revocation; gateway disconnect/reboot/overflow; invalid units and zero output; parent/submeter double counting; late data against reports and frozen snapshots; and old QR behavior after revocation/supersession. A schedule override suppresses its after-hours finding. Agent/model downtime leaves collection and human workflows usable. Simulated inputs, factors, reports and signatures remain labeled in every derived view/export.

Open decisions are the confirmed BOM/firmware and signing capability, direct-endpoint support, identity/hosting region, sampling/field count, outage capacity, records retention, approved baseline/allocation/factor methods and tenant storage/performance tier. Engineering estimates follow code/hardware discovery; dates and staffing are not committed by this revision.
