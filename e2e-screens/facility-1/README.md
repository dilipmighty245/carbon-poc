# Gateway 09001: configuration screens to follow

These five screenshots show the fields to fill, in order. Open this README in Markdown Preview to see the screens inline. The form values come from the facility's actual saved configuration. The Facility, Add asset and New meter mapping forms were filled for this guide without submitting them or creating duplicates. Industry setup and activation history show persisted state. No API responses or displayed values were mocked.

The current local facility is already configured. Reuse it when reviewing; do not create another copy of its gateway, asset or meter binding. Use this sequence when reproducing the setup in a new environment. Names can be changed; source identifiers, field names and units must match the device data.

## 1. Facility connection

Open Organisation → Facilities → Add Facility. Enter the values shown below. Facility name: **Gateway 09001 · Electricity Review**; type: **Production Facility**; country: **India**; device: **SaurEdge/WG-05**. Broker: **15.207.187.242:1883**; username: **test**; topic: **INSTRUTEL/MBIOT_ETH/09001/EMS**; gateway serial: **09001**. Use the broker password already supplied; it is masked in the image. Physical address was not supplied and remains blank.

For a new facility, click **Save Facility**. If this gateway is already registered, keep the existing facility.

![1. Filled facility connection form](01-facility.png)

## 2. Industry and utilities

Open this facility's Utility Intelligence → Industry setup. The saved industry is **Manufacturing (demo classification)**; selected utilities: **electrical**. Use your confirmed actual industry when onboarding a real site. Click **Save industry & utilities** before adding equipment.

![2. Industry and utility configuration](02-industry-setup.png)

## 3. Asset

Open Assets. Asset name: **A-Block Electricity Submeter**; installation location: **A-Block (vendor simulated source)**; utility: **Electrical energy**; equipment type: **Electricity submeter**; manufacturer: **(blank — not supplied)**; model: **(blank — not supplied)**. The asset name is a display label. Use your confirmed location; pending or simulated labels below do not claim a physical-site inspection.

For a new asset, click **Save asset** before opening Meter mappings. For this already-configured facility, choose the existing asset instead of saving a duplicate.

![3. Filled Add asset form](03-asset.png)

## 4. Meter mapping

Open Meter mappings. Enter DEVID **0001** and select the saved asset shown above. Source mode: **simulated**; role: **submeter**; template: **Cumulative electricity**; register field: **kWh**; source unit: **kWh**; equipment multiplier: **1**; communication field: **COMM**; online value: **1**; maximum gap: **300 seconds**.

The shown **2000 kW** maximum is a provisional review/demo quality limit, not a confirmed equipment rating. The assumptions and any additional monitoring tags are shown in the form. Review those assumptions rather than treating the provisional limit as a site measurement.

For a new meter, click **Save draft mapping**. If it already has a binding, edit its existing revision instead of creating another binding. This guide shows the new-mapping form populated with the same saved definition; it was not submitted again.

![4. Filled New meter mapping form](04-meter-mapping.png)

## 5. Activate the saved revision

In Saved bindings and revision history, click **Activate revision** after saving a new draft. Saving a draft alone does not enable calculation. The screenshot below shows this facility's already-active revision and its actual activation history, so its Activate revision button is disabled.

For a new binding's first activation, use **First activation effective from** only if the definition is valid for the earlier stored readings you intend to calculate. Otherwise activate now and select a later period. Subsequent revisions preserve earlier mapping history.

![5. Saved active mapping and activation history](05-active-mapping.png)

Calculation screenshots and arithmetic evidence are kept separately under [verification/](verification/); they are not configuration steps. The factor-validity and CO2-only limitations remain recorded there.
