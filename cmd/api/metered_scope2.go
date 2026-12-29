package main

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"time"

	"saurient-platform/internal/telemetry"
	"saurient-platform/internal/telemetry/consumption"
)

// meteredScope2Func derives Scope 2 activity data for a batch from the facility's
// stored meter readings instead of a typed-in kWh figure.
type meteredScope2Func func(ctx context.Context, tenant, facility, meterID string, from, to time.Time, allowIncomplete bool) (map[string]interface{}, error)

// newMeteredScope2 builds the resolver. The returned map holds the CEL inputs
// (electricity_consumed_kwh, grid_emission_factor), the data_period the figures
// cover and scope2_provenance, the explanation shown on the passport.
func newMeteredScope2(ts *telemetry.Store, cs *consumption.Store, countryOf func(ctx context.Context, tenant, facility string) (string, error)) meteredScope2Func {
	return func(ctx context.Context, tenant, facility, meterID string, from, to time.Time, allowIncomplete bool) (map[string]interface{}, error) {
		if !to.After(from) {
			return nil, errors.New("telemetry period end must be after its start")
		}
		source, err := ts.Source(ctx, tenant, facility)
		if errors.Is(err, sql.ErrNoRows) {
			return nil, errors.New("this facility has no telemetry device configured")
		}
		if err != nil {
			return nil, fmt.Errorf("telemetry storage unavailable: %w", err)
		}
		resolve, err := cs.ResolverForFacility(ctx, tenant, facility)
		if err != nil {
			return nil, fmt.Errorf("meter configuration unavailable: %w", err)
		}
		var selectedPeriods []consumption.ProfilePeriod
		if meterID == "" {
			ids, err := cs.Meters(ctx, tenant, facility, source.GatewaySerial, from, to)
			if err != nil {
				return nil, fmt.Errorf("telemetry storage unavailable: %w", err)
			}
			for _, id := range ids {
				periods, resolveErr := resolve(ctx, consumption.Request{TenantID: tenant, FacilityID: facility, SourceID: source.ID, GatewaySerial: source.GatewaySerial, DeviceID: id, From: from, To: to})
				if resolveErr != nil {
					return nil, fmt.Errorf("meter configuration unavailable: %w", resolveErr)
				}
				eligible := false
				for _, period := range periods {
					if period.Profile.Kind == consumption.KindElectricity && !period.Profile.Ignored {
						eligible = true
					}
				}
				if eligible {
					if meterID != "" {
						return nil, errors.New("several electricity meters reported in this period; specify telemetry_context.meter_id")
					}
					meterID = id
					selectedPeriods = periods
				}
			}
			if meterID == "" {
				return nil, errors.New("no profiled electricity meter reported readings in this period")
			}
		}
		raw := ""
		if countryOf != nil {
			raw, _ = countryOf(ctx, tenant, facility)
		}
		country := consumption.NormalizeCountry(raw)
		if country == "" {
			return nil, errors.New("the facility country has no emission factor: set the facility country")
		}
		req := consumption.Request{TenantID: tenant, FacilityID: facility, SourceID: source.ID, GatewaySerial: source.GatewaySerial, DeviceID: meterID, Country: country, From: from, To: to}
		if selectedPeriods == nil {
			selectedPeriods, err = resolve(ctx, req)
			if err != nil {
				return nil, err
			}
		}
		st, profile, err := cs.ComputeWithProfiles(ctx, req, selectedPeriods)
		if err != nil {
			if errors.Is(err, consumption.ErrNoReadings) {
				return nil, errors.New("fewer than two usable meter readings in this period")
			}
			return nil, err
		}
		calc := st.Calculation
		if calc == nil {
			return nil, errors.New("selected meter has no electricity emissions method")
		}
		inputs, err := consumption.EngineInputs(*calc, allowIncomplete)
		if err != nil {
			return nil, err
		}
		register, _ := profile.Primary()
		counts := map[string]int{}
		for _, iv := range st.Intervals {
			counts[string(iv.Status)]++
		}
		factors := make([]map[string]interface{}, 0, len(calc.FactorsUsed))
		for _, f := range calc.FactorsUsed {
			factors = append(factors, map[string]interface{}{"factor_id": f.FactorID, "kg_per_kwh": f.KgPerKWh,
				"gas_coverage": f.GasCoverage, "status": string(f.Status), "extrapolated": f.Extrapolated,
				"kwh": f.KWh, "kg_co2": f.KgCO2})
		}
		warnings := calc.Warnings
		if warnings == nil {
			warnings = []string{}
		}
		return map[string]interface{}{
			consumption.VarElectricityKWh: inputs[consumption.VarElectricityKWh],
			consumption.VarGridFactor:     inputs[consumption.VarGridFactor],
			"data_period": map[string]interface{}{
				"start": st.CoveredFrom.UTC().Format(time.RFC3339), "end": st.CoveredTo.UTC().Format(time.RFC3339), "source": "telemetry"},
			"scope2_provenance": map[string]interface{}{
				"method":  "location-based Scope 2: sum over consecutive meter readings of (change in cumulative import register x unit multiplier) x grid emission factor in force at the end of each interval",
				"formula": "kg CO2 = counted kWh x grid emission factor",
				"meter": map[string]interface{}{"gateway_serial": source.GatewaySerial, "device_id": meterID, "description": profile.Description,
					"profile_version": profile.Version, "register": register.Field, "source_unit": register.SourceUnit,
					"base_unit": register.BaseUnit, "multiplier": register.Multiplier},
				"requested_period": map[string]interface{}{"start": from.UTC().Format(time.RFC3339), "end": to.UTC().Format(time.RFC3339)},
				"country":          calc.Country, "counted_kwh": calc.CountedKWh, "kg_co2": calc.KgCO2, "gas_coverage": calc.GasCoverage,
				"effective_factor_kg_per_kwh": inputs[consumption.VarGridFactor], "factors": factors,
				"intervals": map[string]interface{}{"total": len(st.Intervals), "by_status": counts},
				"complete":  calc.Complete, "warnings": warnings, "assumptions": profile.Assumptions, "mapping_snapshots": st.Profiles,
			},
		}, nil
	}
}
