# Gateway 09001: setup and interval calculation

Use the existing facility that already owns gateway `09001`; do not register the same broker/topic/gateway again. Start by making one meter, `0001`, work. The vendor identifies this gateway as simulated, so retain that source mode. This guide describes the actual API contracts and corresponding UI fields; the screens do not provide a bulk JSON import.

All API paths below start with `/api/v1`. Use your signed session (`Authorization: Bearer <login token>`); do not share the token. Replace `FACILITY_ID`, `ASSET_ID`, `MAPPING_ID` and `REVISION_ID` with returned IDs. Names are display labels; IDs link records.

## 1. Facility

Open Organisation → Facilities → your existing gateway09001 facility. Its ID is in the Utility Intelligence URL. Country should be the jurisdiction used for the selected electricity factor; India is the demonstrated example below.

`PUT /organisation/facilities/FACILITY_ID` (reference values; do not recreate the facility):

```json
{
  "id": "FACILITY_ID",
  "name": "Electricity Demo Facility 09001",
  "type": "Production Facility",
  "country": "India",
  "country_code": "IN",
  "telemetry": {
    "device": "SaurEdge/WG-05",
    "host": "15.207.187.242",
    "port": 1883,
    "tls": false,
    "username": "YOUR_MQTT_USERNAME",
    "password": "YOUR_MQTT_PASSWORD",
    "topic": "INSTRUTEL/MBIOT_ETH/09001/EMS",
    "gateway_serial": "09001",
    "qos": 0
  }
}
```

Use the previously supplied broker credentials in the UI, not the account login. If already saved, check the connection fields rather than resubmitting this example or replacing other facility information. Gateway and meter identifiers remain strings to preserve leading zeros.

## 2. Industry setup

Open Utility Intelligence → Industry setup. Choose the actual industry and select Electrical energy. Manufacturing is an example label, not a confirmed physical-site classification.

First `GET /organisation/facilities/FACILITY_ID/utility-configuration`, then `PUT` the same path using its current revision (`0` only for a new setup):

```json
{
  "revision": 0,
  "industry": "Manufacturing",
  "utilities": ["electrical"]
}
```

Click Save industry & utilities. If other utilities are already used, retain them in the array. A stale revision is rejected rather than overwriting another save.

## 3. Asset

Open Assets. Asset name is freely chosen; utility must be Electrical energy. Use the actual/declared installation location. The example below is a vendor-labelled demo block rather than a claim of physical inspection.

`POST /organisation/facilities/FACILITY_ID/assets`:

```json
{
  "revision": 0,
  "name": "A-Block Electricity Submeter",
  "utility": "electrical",
  "location": "A-Block (simulated source)",
  "equipment_type": "Electricity submeter",
  "manufacturer": "",
  "model": "",
  "archived": false
}
```

Click Save asset. Keep the returned `id` as `ASSET_ID`. In the UI, choose this saved asset by name under Measured asset. Do not type the asset's name into the API's `asset_id` field. If the selector is empty, verify that the asset is saved, active and in this exact facility, then refresh the page.

## 4. Meter mapping

Open Meter mappings. Registered gateway should say09001. Discover observed meters & fields and confirm that DEVID0001 contains the exact `kWh` field.

`POST /organisation/facilities/FACILITY_ID/meter-mappings`:

```json
{
  "meter_id": "0001",
  "definition": {
    "asset_id": "ASSET_ID",
    "role": "submeter",
    "source_mode": "simulated",
    "kind": "electricity",
    "field": "kWh",
    "unit": "kWh",
    "multiplier": 1,
    "comm_field": "COMM",
    "online_value": "1",
    "max_rate": 2000,
    "max_gap_seconds": 300,
    "tags": [],
    "assumptions": [
      "Vendor identifies gateway 09001 as simulated electricity data.",
      "The kWh field is interpreted as a cumulative energy counter; equipment multiplier is 1.",
      "Maximum rate of 2000 kW is a provisional demo quality limit, not a confirmed equipment rating."
    ]
  }
}
```

UI choices: Measured asset = saved A-Block asset; Meter role = Submeter; Source mode = Simulated; Calculation template = Cumulative electricity; Cumulative register field = `kWh`; Register unit = kWh; Equipment multiplier =1; Communication field =COMM; Online value =1; Maximum gap =300seconds. Use the confirmed maximum kW where available;2000 is only the provisional review/demo setting.

Do not use `WhRec` or Wh/1000 for09001; that interpretation belongs to a different gateway. Additional tags are optional for this first electricity calculation. Click Save draft mapping. If the meter is already bound, edit its existing mapping as a new revision instead of creating a duplicate.

The create response contains `binding.id` (`MAPPING_ID`), `binding.revision` (normally1 initially), and `revision.id` (`REVISION_ID`). These are different values; do not use the integer revision number as a revision ID.

## 5. Activate

Saving a draft alone does not make Carbon Accounting use it. Click Activate revision on the saved revision.

`PATCH /organisation/facilities/FACILITY_ID/meter-mappings/MAPPING_ID`:

```json
{
  "revision": 1,
  "revision_id": "REVISION_ID"
}
```

Use the current binding revision instead of1 if it has already changed. Omitting `effective_from` activates now. Leave the feed running for several minutes and choose an interval after that activation.

For a **new binding's first activation only**, the UI's First activation effective from can cover earlier stored readings, if the same field/unit interpretation was valid then. The API accepts an additional `effective_from` RFC3339 timestamp. It must be at or before the intended historical interval. Later revisions take effect now and do not rewrite earlier mappings. Review Activation history to see the exact effective time.

## 6. Preview a real stored interval

In Preview with stored readings, select start/end around actual receipts from this meter and click Preview mapping. This tests the proposed fields, but does not save a calculation or activate anything. It needs two eligible readings with no prohibited gap/reset/rate condition. One reading cannot produce a counter difference. Unknown/missing data stays unavailable.

## 7. Calculate facility electricity

Open Carbon Accounting → choose this same facility → Facility electricity. Set Reporting start/end and click Load electricity. Browser inputs use the displayed local time zone (e.g. Asia/Calcutta); the API receives UTC instants. The result should show Meter0001, kWh, electricity emissions and its simulated/coverage labels.

For API inspection:

`GET /telemetry/consumption?facility_id=FACILITY_ID&from=START_RFC3339&to=END_RFC3339`

`from` and `to` must be actual RFC3339 timestamps around stored eligible receipts, after the mapping's effective time. URL-encode query values, especially `+` if using a time-zone offset. Do not copy an arbitrary historical interval and assume data exists for it. The window may be at most31days.

To save the exact selected result, `POST /telemetry/emissions/calculate` with `facility_id`, `meter_id`, `from`, and `to` using the same selected timestamps. Electricity is `(later kWh counter − earlier kWh counter) × equipment multiplier`, priced with the eligible interval's versioned grid factor. CO2-only factors remain labelled CO2. No output quantity or allocation is required for this facility result; those belong to the separate batch-contribution workflow.

## If no calculation appears

- No observed0001 receipts: verify source connection, exact topic and server receipt times.
- Empty asset selector: save an active asset in this facility.
- Mapping required: save and activate the mapping; check its effective time against the period.
- Preview succeeds but accounting fails: preview interprets a proposed definition; accounting requires an active saved revision for that time.
- Fewer than two usable readings: select a period containing two eligible readings and confirm COMM1.
- No usable intervals: expand quality details for gaps, reset/decrease or excessive rate. Do not change limits just to force acceptance.
- No emissions factor: check the facility country and factor availability; raw readings alone do not supply a grid factor.
- Zero quantity: valid only when eligible cumulative readings show no increase; missing data is not zero.
- Replacing/re-registering the source or changing tenant/facility: old bindings do not automatically transfer to that new identity.

After one meter works, repeat asset/mapping/activation for the other required submeters. Vendor labels:0001A,0003B,0004I,0005D,0006F,0007E,0008Production,0009G,0010H,0011C,0012K. These are separate meter results; do not sum overlapping metering boundaries into a facility total.
