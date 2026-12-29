package consumption

import (
	"fmt"
	"sort"
	"time"
)

// Sample is one reading of one device, already decoded.
type Sample struct {
	Fields    map[string]string
	MessageID string
	At        time.Time // server receipt time: the payload carries no measurement time
	CommOK    bool
	Values    map[string]float64
}

// Status is the quality verdict for an interval. Only StatusOK is counted.
type Status string

const (
	StatusOK             Status = "ok"
	StatusGap            Status = "gap"             // span longer than the profile allows
	StatusResetSuspected Status = "reset_suspected" // register went backwards
	StatusImplausible    Status = "implausible"     // rate above the profile maximum
	StatusInconsistent   Status = "inconsistent"    // Wh exceeds VAh: power factor above 1
	StatusNonMonotonic   Status = "non_monotonic_time"
)

// Interval is the consumption between two consecutive valid readings.
type Interval struct {
	ProfileVersion string
	GatewaySerial  string
	DeviceID       string
	Kind           Kind
	StartMessageID string
	EndMessageID   string
	Start, End     time.Time
	Quantity       float64 // imported energy (kWh) or volume (m3); kept even when excluded, for audit
	Unit           string
	ExportQuantity float64
	Status         Status
	Reason         string
}

func (i Interval) Hours() float64 { return i.End.Sub(i.Start).Hours() }

// Result carries the intervals plus what was set aside before pairing.
type Result struct {
	Intervals      []Interval
	SkippedComm    int // samples with COMM=0: stale values are not measurements
	SkippedMissing int // samples without the profile's primary register
}

const powerFactorTolerance = 0.02 // allow 2% for rounding and measurement noise

// ComputeIntervals derives consumption from successive cumulative-register
// readings. Samples need not be sorted.
func ComputeIntervals(p MeterProfile, samples []Sample) (Result, error) {
	var res Result
	if p.Ignored {
		return res, fmt.Errorf("device %s/%s is ignored: %s", p.GatewaySerial, p.DeviceID, p.IgnoreReason)
	}
	primary, ok := p.Primary()
	if !ok {
		return res, fmt.Errorf("profile %s/%s has no consumption register", p.GatewaySerial, p.DeviceID)
	}
	export, hasExport := p.register(RoleExport)
	apparent, hasApparent := p.register(RoleApparentImport)

	valid := make([]Sample, 0, len(samples))
	for _, s := range samples {
		if p.CommField != "" {
			value, present := s.Fields[p.CommField]
			s.CommOK = present && value == p.OnlineValue
		}
		switch {
		case !s.CommOK:
			res.SkippedComm++
		default:
			if _, present := s.Values[primary.Field]; !present {
				res.SkippedMissing++
				continue
			}
			valid = append(valid, s)
		}
	}
	sort.SliceStable(valid, func(a, b int) bool { return valid[a].At.Before(valid[b].At) })

	for n := 1; n < len(valid); n++ {
		prev, cur := valid[n-1], valid[n]
		iv := Interval{
			ProfileVersion: p.Version, GatewaySerial: p.GatewaySerial, DeviceID: p.DeviceID, Kind: p.Kind,
			StartMessageID: prev.MessageID, EndMessageID: cur.MessageID, Start: prev.At, End: cur.At,
			Quantity: (cur.Values[primary.Field] - prev.Values[primary.Field]) * primary.Multiplier,
			Unit:     primary.BaseUnit, Status: StatusOK,
		}
		if hasExport {
			a, aok := prev.Values[export.Field]
			b, bok := cur.Values[export.Field]
			if aok && bok {
				iv.ExportQuantity = (b - a) * export.Multiplier
			}
		}
		hours := iv.Hours()
		switch {
		case hours <= 0:
			iv.Status, iv.Reason = StatusNonMonotonic, "readings share a receipt time"
			iv.Quantity = 0
		case iv.Quantity < 0:
			iv.Status, iv.Reason = StatusResetSuspected, fmt.Sprintf("register decreased by %.3f %s", -iv.Quantity, iv.Unit)
		case p.MaxRate > 0 && iv.Quantity/hours > p.MaxRate:
			iv.Status, iv.Reason = StatusImplausible, fmt.Sprintf("%.1f %s/h exceeds profile maximum %.1f", iv.Quantity/hours, iv.Unit, p.MaxRate)
		case p.MaxGap > 0 && iv.End.Sub(iv.Start) > p.MaxGap:
			iv.Status, iv.Reason = StatusGap, fmt.Sprintf("span %s exceeds %s", iv.End.Sub(iv.Start).Round(time.Second), p.MaxGap)
		case hasApparent:
			a, aok := prev.Values[apparent.Field]
			b, bok := cur.Values[apparent.Field]
			if aok && bok {
				va := (b - a) * apparent.Multiplier
				if iv.Quantity > va*(1+powerFactorTolerance)+0.001 {
					iv.Status, iv.Reason = StatusInconsistent, fmt.Sprintf("energy %.3f kWh exceeds apparent energy %.3f kVAh", iv.Quantity, va)
				}
			}
		}
		res.Intervals = append(res.Intervals, iv)
	}
	return res, nil
}
