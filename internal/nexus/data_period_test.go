package nexus

import "testing"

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
