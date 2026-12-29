// Package electricity holds electricity-only batch contributions, never a full PCF.
package electricity

import (
	"errors"
	"math"
	"saurient-platform/internal/telemetry/consumption"
	"strings"
	"time"
	_ "time/tzdata" // The API runs in a scratch container without system zoneinfo.
)

const MethodVersion = "electricity-contribution-v1"

type Allocation struct {
	Mode          string  `json:"mode"`
	Numerator     float64 `json:"numerator"`
	Denominator   float64 `json:"denominator"`
	Basis         string  `json:"basis"`
	Justification string  `json:"justification"`
	ApprovedBy    string  `json:"approved_by"`
	EvidenceRef   string  `json:"evidence_ref"`
}
type Input struct {
	BatchID            string     `json:"batch_id"`
	Product            string     `json:"product"`
	MeterID            string     `json:"meter_id"`
	From               time.Time  `json:"from"`
	To                 time.Time  `json:"to"`
	TimeZone           string     `json:"time_zone"`
	OutputQuantity     float64    `json:"output_quantity"`
	OutputUnit         string     `json:"output_unit"`
	ProductionEvidence string     `json:"production_evidence"`
	Allocation         Allocation `json:"allocation"`
}
type Batch struct {
	ID         string    `json:"id"`
	TenantID   string    `json:"tenant_id"`
	FacilityID string    `json:"facility_id"`
	Revision   int       `json:"revision"`
	Input      Input     `json:"input"`
	State      string    `json:"state"`
	PreviousID string    `json:"previous_id,omitempty"`
	EvidenceID string    `json:"evidence_id,omitempty"`
	UpdatedBy  string    `json:"updated_by"`
	UpdatedAt  time.Time `json:"updated_at"`
}
type Result struct {
	SourceMode        string   `json:"source_mode"`
	Method            string   `json:"method"`
	Boundary          string   `json:"boundary"`
	MeterKWh          float64  `json:"meter_kwh"`
	AllocationShare   float64  `json:"allocation_share"`
	AllocatedKWh      float64  `json:"allocated_kwh"`
	KgCO2             float64  `json:"kg_co2"`
	Intensity         float64  `json:"intensity"`
	IntensityUnit     string   `json:"intensity_unit"`
	GasCoverage       string   `json:"gas_coverage"`
	CompleteIntervals bool     `json:"complete_intervals"`
	Simulated         bool     `json:"simulated"`
	Warnings          []string `json:"warnings"`
}

func positive(v float64) bool     { return v > 0 && !math.IsNaN(v) && !math.IsInf(v, 0) }
func text(s string, max int) bool { return strings.TrimSpace(s) != "" && len(s) <= max }
func (i Input) Validate(now time.Time) error {
	if !text(i.BatchID, 120) || !text(i.Product, 120) || !text(i.MeterID, 64) || !text(i.OutputUnit, 32) || !text(i.ProductionEvidence, 500) {
		return errors.New("batch, product, meter, output unit and production evidence reference are required")
	}
	if !positive(i.OutputQuantity) {
		return errors.New("good output quantity must be positive and finite")
	}
	if i.From.IsZero() || !i.To.After(i.From) || i.To.After(now) || i.To.Sub(i.From) > 31*24*time.Hour {
		return errors.New("choose an actual production window of at most 31 days, ending no later than now")
	}
	if _, err := time.LoadLocation(i.TimeZone); err != nil || i.TimeZone == "" {
		return errors.New("a valid production time zone is required")
	}
	a := i.Allocation
	if !text(a.Justification, 2000) || !text(a.ApprovedBy, 120) || !text(a.EvidenceRef, 500) || !text(a.Basis, 120) {
		return errors.New("allocation basis, justification, approver and evidence reference are required")
	}
	if !positive(a.Numerator) || !positive(a.Denominator) || a.Numerator > a.Denominator {
		return errors.New("allocation requires positive numerator <= denominator")
	}
	if a.Mode != "direct" && a.Mode != "shared" {
		return errors.New("select direct exclusive coverage or shared-meter allocation")
	}
	if a.Mode == "direct" && (a.Numerator != 1 || a.Denominator != 1) {
		return errors.New("direct metering requires exclusive coverage and a 1/1 allocation")
	}
	return nil
}
func Calculate(input Input, c consumption.Calculation) (Result, error) {
	if err := input.Validate(time.Now().UTC()); err != nil {
		return Result{}, err
	}
	if c.CountedKWh < 0 || math.IsNaN(c.CountedKWh) || math.IsInf(c.CountedKWh, 0) || len(c.FactorsUsed) == 0 {
		return Result{}, errors.New("usable electricity intervals and a factor are required")
	}
	share := input.Allocation.Numerator / input.Allocation.Denominator
	result := Result{Method: MethodVersion, Boundary: "Electricity contribution only; excludes materials, fuel and other product life-cycle inputs", MeterKWh: c.CountedKWh, AllocationShare: share, AllocatedKWh: c.CountedKWh * share, KgCO2: c.KgCO2 * share, Intensity: c.KgCO2 * share / input.OutputQuantity, IntensityUnit: "kg " + c.GasCoverage + "/" + input.OutputUnit, GasCoverage: c.GasCoverage, CompleteIntervals: c.Complete, Simulated: c.Simulated, Warnings: append([]string{}, c.Warnings...)}
	if !positive(input.OutputQuantity) || math.IsInf(result.Intensity, 0) || math.IsNaN(result.Intensity) || math.IsInf(result.KgCO2, 0) || math.IsNaN(result.KgCO2) || math.IsInf(result.AllocatedKWh, 0) {
		return Result{}, errors.New("invalid output or allocation arithmetic")
	}
	result.Warnings = append(result.Warnings, "Production/output and allocation evidence are operator declarations; saving or freezing is not independent verification.")
	return result, nil
}
