// Package consumption turns raw meter deliveries into auditable interval
// consumption records and, for electricity, location-based Scope 2 emissions.
//
// It never edits stored telemetry. Each interval references the messages it was
// derived from, the meter profile version and a quality status, so a result can
// be recomputed or challenged later. Missing or doubtful data is excluded and
// reported; it is never treated as zero.
package consumption

import (
	"encoding/json"
	"fmt"
	"math"
	"strconv"
	"strings"
)

// Reading is one decoded meter delivery.
type Reading struct {
	Fields        map[string]string
	GatewaySerial string
	DeviceID      string // as sent, for example "0001"
	Location      string
	Instrument    string
	CommOK        bool // false when the gateway reports COMM "0": values are stale
	// Diagnostic marks gateway health messages (no SNO, DEVID 0) that carry no
	// meter registers.
	Diagnostic bool
	Values     map[string]float64
}

var identityFields = map[string]bool{"LOC": true, "SNO": true, "DEVID": true, "COMM": true, "INST": true}

// DecodeReading parses SIAS/Instrutel style payloads. Numeric fields may be JSON
// numbers or zero-padded strings such as "000000413.00". fallbackSerial is used
// for gateway diagnostics, which do not repeat the serial number.
func DecodeReading(payload []byte, fallbackSerial string) (Reading, error) {
	var raw map[string]json.RawMessage
	if err := json.Unmarshal(payload, &raw); err != nil || raw == nil {
		return Reading{}, fmt.Errorf("payload must be a JSON object")
	}
	r := Reading{Fields: map[string]string{}, GatewaySerial: fallbackSerial, CommOK: true, Values: map[string]float64{}}
	var err error
	if v, ok := raw["DEVID"]; ok {
		if r.DeviceID, err = scalarString(v); err != nil || r.DeviceID == "" {
			return Reading{}, fmt.Errorf("DEVID must be a nonempty string or number")
		}
	} else {
		return Reading{}, fmt.Errorf("DEVID is missing")
	}
	if v, ok := raw["SNO"]; ok {
		if r.GatewaySerial, err = scalarString(v); err != nil || r.GatewaySerial == "" {
			return Reading{}, fmt.Errorf("SNO must be a nonempty string")
		}
	} else if NormalizeDeviceID(r.DeviceID) == "0" {
		r.Diagnostic = true
	} else {
		return Reading{}, fmt.Errorf("SNO is missing")
	}
	r.Location, _ = scalarString(raw["LOC"])
	r.Instrument, _ = scalarString(raw["INST"])
	if v, ok := raw["COMM"]; ok {
		comm, _ := scalarString(v)
		r.CommOK = strings.TrimSpace(comm) != "0"
	}
	for k, v := range raw {
		if value, err := scalarString(v); err == nil {
			r.Fields[k] = value
		}
		if identityFields[k] {
			continue
		}
		s, err := scalarString(v)
		if err != nil {
			continue
		}
		f, err := strconv.ParseFloat(strings.TrimSpace(s), 64)
		if err != nil || math.IsNaN(f) || math.IsInf(f, 0) {
			continue // non-numeric or non-finite: leave the field out, never invent a value
		}
		r.Values[k] = f
	}
	return r, nil
}

// NormalizeDeviceID removes leading zeros so "0001" and "1" refer to one device.
func NormalizeDeviceID(id string) string {
	t := strings.TrimLeft(strings.TrimSpace(id), "0")
	if t == "" {
		return "0"
	}
	return t
}

func scalarString(raw json.RawMessage) (string, error) {
	if len(raw) == 0 {
		return "", fmt.Errorf("missing")
	}
	var s string
	if err := json.Unmarshal(raw, &s); err == nil {
		return s, nil
	}
	var n json.Number
	if err := json.Unmarshal(raw, &n); err == nil {
		return n.String(), nil
	}
	return "", fmt.Errorf("not a scalar")
}
