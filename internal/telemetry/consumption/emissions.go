package consumption

import (
	"fmt"
	"sort"
)

// FactorUse records one factor applied and what it was applied to.
type FactorUse struct {
	FactorID     string
	KgPerKWh     float64
	GasCoverage  string
	Status       FactorStatus
	Extrapolated bool
	KWh          float64
	KgCO2        float64
}

// Calculation is a location-based Scope 2 result for one meter.
type Calculation struct {
	MappingSnapshots []ProfilePeriod
	Simulated        bool
	Country          string
	ProfileVersion   string
	GatewaySerial    string
	DeviceID         string
	CountedKWh       float64
	KgCO2            float64 // CO2 only when GasCoverage is "CO2"; not a CO2e total
	GasCoverage      string
	FactorsUsed      []FactorUse
	ExcludedKWh      map[Status]float64
	ExcludedCount    map[Status]int
	// Complete is false when any interval was excluded or nothing was counted:
	// the figure then covers only part of the period.
	Complete bool
	Warnings []string
}

// CalculateElectricity applies location-based factors to the counted intervals.
// Each interval is priced with the factor in force at its end time. A missing
// factor is an error, never zero emissions.
func CalculateElectricity(p MeterProfile, intervals []Interval, factors *FactorRegistry, country string) (Calculation, error) {
	if p.Kind != KindElectricity {
		return Calculation{}, fmt.Errorf("profile %s/%s measures %s, not electricity", p.GatewaySerial, p.DeviceID, p.Kind)
	}
	c := Calculation{
		Simulated: p.Simulated, Country: country, ProfileVersion: p.Version, GatewaySerial: p.GatewaySerial, DeviceID: p.DeviceID,
		ExcludedKWh: map[Status]float64{}, ExcludedCount: map[Status]int{},
	}
	if p.Simulated {
		c.Warnings = append(c.Warnings, "Simulated source: demonstration calculation, not measured site emissions")
	}
	used := map[string]*FactorUse{}
	coverage := ""
	for _, iv := range intervals {
		if iv.Status != StatusOK {
			c.ExcludedKWh[iv.Status] += iv.Quantity
			c.ExcludedCount[iv.Status]++
			continue
		}
		res, err := factors.Resolve(country, iv.End)
		if err != nil {
			return Calculation{}, err
		}
		u := used[res.Factor.ID]
		if u == nil {
			u = &FactorUse{FactorID: res.Factor.ID, KgPerKWh: res.Factor.KgPerKWh, GasCoverage: res.Factor.GasCoverage,
				Status: res.Factor.Status, Extrapolated: res.Extrapolated}
			used[res.Factor.ID] = u
		}
		u.KWh += iv.Quantity
		u.KgCO2 += iv.Quantity * res.Factor.KgPerKWh
		c.CountedKWh += iv.Quantity
		c.KgCO2 += iv.Quantity * res.Factor.KgPerKWh
		if coverage == "" {
			coverage = res.Factor.GasCoverage
		} else if coverage != res.Factor.GasCoverage {
			coverage = "mixed"
		}
	}
	c.GasCoverage = coverage
	for _, u := range used {
		c.FactorsUsed = append(c.FactorsUsed, *u)
	}
	sort.Slice(c.FactorsUsed, func(i, j int) bool { return c.FactorsUsed[i].FactorID < c.FactorsUsed[j].FactorID })

	excluded := 0
	for _, n := range c.ExcludedCount {
		excluded += n
	}
	c.Complete = excluded == 0 && c.CountedKWh > 0
	if c.CountedKWh == 0 {
		c.Warnings = append(c.Warnings, "no valid intervals: there is no result, not a zero result")
	}
	if excluded > 0 {
		c.Warnings = append(c.Warnings, fmt.Sprintf("%d interval(s) excluded; the total covers only the valid intervals", excluded))
	}
	for _, u := range c.FactorsUsed {
		if u.Extrapolated {
			c.Warnings = append(c.Warnings, fmt.Sprintf("factor %s was applied to a period it does not cover", u.FactorID))
		}
		if u.Status != FactorPublished {
			c.Warnings = append(c.Warnings, fmt.Sprintf("factor %s is %s", u.FactorID, u.Status))
		}
	}
	if coverage == "CO2" {
		c.Warnings = append(c.Warnings, "factor covers CO2 only: CH4 and N2O are not included, so this is not a CO2e total")
	}
	for _, a := range p.Assumptions {
		c.Warnings = append(c.Warnings, "assumption: "+a)
	}
	return c, nil
}
