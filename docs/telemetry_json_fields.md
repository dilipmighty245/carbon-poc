# Telemetry JSON field reference

This reference explains the saved telemetry snapshot and the meter payload.
Application metadata has defined meanings. Electrical field interpretations,
units, scaling, and vendor codes still require confirmation from Instrutel.

For the implementation review and calculation method, see
[emissions calculation review](emissions_calculation_review.md).

## Application metadata

| Field | Meaning |
| --- | --- |
| `id` | Application-generated identifier for a received message, not a meter-generated event ID. |
| `facility_id` | Facility associated with the configured MQTT connection. |
| `received_at` | Server receipt time, including its timezone offset. `+00:00` means UTC. This is not the meter measurement time. |
| `meter_id` | Identifier extracted from `DEVID`; stored as a string to preserve leading zeros. |
| `gateway_serial` | Gateway identifier from `SNO`, checked against the configured gateway serial. |
| `topic` | MQTT channel on which the message arrived, such as `INSTRUTEL/MBIOT_ETH/09001/EMS`. |
| `qos` | MQTT delivery quality of service. `0` means at most once; delivery is not guaranteed. |
| `retained` | MQTT retained-delivery flag. `false` means this delivery was not marked as retained; it does not establish measurement freshness. |
| `duplicate` | MQTT duplicate flag. `false` does not prove the reading is unique. |
| `payload` | Parsed meter JSON in the saved snapshot. The application history API calls the parsed JSON `fields`. |
| `payload_base64` | Exact original message bytes encoded as Base64. This preserves the original payload, including formatting. Base64 is not encryption. |
| `parse_error` | Recorded parsing or validation error. An empty string means no such error was recorded, not that electrical accuracy was verified. |

## Meter payload

R, Y, and B likely identify the red, yellow, and blue electrical phases.
The following interpretations are provisional until confirmed by the provider.

| Field | Example | Likely meaning and confirmation needed |
| --- | --- | --- |
| `LOC` | `HYDERABAD` | Location label. Confirm whether configured on the meter or gateway; it is not authoritative facility ownership. |
| `SNO` | `09001` | Gateway/site serial. Confirm the vendor identifier definition; preserve leading zeros. |
| `DEVID` | `0001` | Meter/device identifier within the gateway. Confirm its mapping to a physical meter. |
| `COMM` | `"1"` | Communication status/code. The meaning of `1` is unconfirmed. |
| `INST` | `LG+5310` | Instrument label. Confirm manufacturer and model mapping. |
| `RV`, `YV`, `BV` | `239.45`, `239.22`, `231.54` | Per-phase voltage. Confirm volts, scaling, and phase-to-neutral versus phase-to-phase. |
| `RWt`, `YWt`, `BWt` | `267.9`, `319.41`, `291.86` | Per-phase active power. Confirm W versus kW, multipliers, and direction/sign. |
| `TWt` | `879.17` | Total active power. The sample equals the sum of the three phase values; units and aggregation rules remain unconfirmed. |
| `RA`, `YA`, `BA` | `27.48`, `51.67`, `86.9` | Per-phase current. Confirm amperes and any current-transformer multiplier. |
| `RPF`, `YPF`, `BPF` | `0.98`, `0.97`, `0.97` | Per-phase power factors. Confirm sign and leading/lagging conventions. |
| `PF` | `0.97` | Overall power factor. Confirm aggregation method and sign convention. |
| `Freq` | `41.68` | Electrical frequency, expected to be in Hz. Confirm units and scaling; this value needs investigation for a nominal 50 Hz supply. |
| `kWh` | `64537.72` | Energy register. Confirm cumulative versus interval energy, import/export direction, multiplier, and reset/rollover behavior. |

Do not interpret `64537.72` as energy consumed during this message interval.
If the provider confirms a cumulative kWh register, interval consumption can be
derived from successive readings with appropriate reset and rollover handling.
The current integration preserves raw values and does not calculate consumption
or emissions from these unconfirmed fields.

The payload contains no measurement timestamp, timezone, sequence, or event ID.
Receipt time alone cannot establish when the physical measurement was taken.

## Saved copy and database verification

On 2026-12-19, one snapshot was saved to
`.dev-data/telemetry-snapshot.json` (ignored by Git). It contains 77 database
records across 11 meter IDs. At export, all 77 original payloads were valid JSON
and matched the stored parsed values; no empty payloads or parse errors were
found. This describes that snapshot, not a continuing database count or a
verification of the physical readings.

The database stores original bytes in `telemetry_messages.payload` and parsed
JSON in `telemetry_messages.fields`, with receipt and MQTT metadata. Readings
survive application restarts and facility deletion. Deleting the development
cluster or its persistent volume deletes its database data.

See [telemetry architecture](telemetry_architecture.md) and
[setup and API usage](telemetry_setup.md) for storage and connection details.
