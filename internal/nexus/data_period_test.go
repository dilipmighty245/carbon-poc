package nexus

import (
	"context"
	"math"
	"testing"

	"saurient-platform/internal/engine"
)

func TestDataPeriodFrom(t *testing.T) {
	valid := map[string]interface{}{"data_period": map[string]interface{}{
		"start": "2026-12-27T07:58:00Z", "end": "2026-12-27T09:58:00+00:00", "source": "telemetry"}}
	got := dataPeriodFrom(valid)
	if got == nil || got.DurationHours != 2 || got.Start != "2026-12-27T07:58:00Z" || got.Source != "telemetry" {
		t.Fatalf("valid period not parsed: %+v", got)
	}
	for name, in := range map[string]map[string]interface{}{
		"absent":   {},
		"inverted": {"data_period": map[string]interface{}{"start": "2026-12-27T09:00:00Z", "end": "2026-12-27T08:00:00Z"}},
		"garbage":  {"data_period": map[string]interface{}{"start": "yesterday", "end": "today"}},
	} {
		if dataPeriodFrom(in) != nil {
			t.Errorf("%s: expected no period", name)
		}
	}
}

func TestApplyMeteredScope2ReplacesRulebookConstant(t *testing.T) {
	rb := engine.CalculationRulebook{
		Scope1Formula: "0.0", Scope3Formula: "0.0", Scope2Formula: "electricity_consumed_kwh * 0.71",
		Rules: []engine.RuleDefinition{{ID: "R02", Scope: engine.Scope2, Formula: "electricity_consumed_kwh * 0.45"}},
	}
	activity := map[string]interface{}{"electricity_consumed_kwh": 4.968, "grid_emission_factor": 0.675}
	ApplyMeteredScope2(&rb, activity)
	if rb.Scope2Formula != "electricity_consumed_kwh * grid_emission_factor" || rb.Rules[0].Formula != rb.Scope2Formula {
		t.Fatalf("formulas not replaced: %+v", rb)
	}
	res, err := engine.NewCELEngine().Evaluate(context.Background(), rb, activity)
	if err != nil {
		t.Fatal(err)
	}
	if want := 4.968 * 0.675; math.Abs(res.Scope2Kg-want) > 1e-9 {
		t.Fatalf("scope 2 = %v, want %v", res.Scope2Kg, want)
	}

	manual := engine.CalculationRulebook{Scope2Formula: "electricity_consumed_kwh * 0.71"}
	ApplyMeteredScope2(&manual, map[string]interface{}{"electricity_consumed_kwh": 10.0})
	if manual.Scope2Formula != "electricity_consumed_kwh * 0.71" {
		t.Fatal("rulebook changed without a measured factor")
	}
}
