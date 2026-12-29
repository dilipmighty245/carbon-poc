package consumption

import (
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"
)

// FactorStatus says how far a factor may be relied on.
type FactorStatus string

const (
	FactorPublished   FactorStatus = "published"   // taken from the issuing body's own publication and checked
	FactorProvisional FactorStatus = "provisional" // official source, but a reading or applicability point is unconfirmed
	FactorExample     FactorStatus = "example"     // illustration only; never used unless explicitly allowed
)

// EmissionFactor is one versioned grid-electricity factor.
type EmissionFactor struct {
	ID          string
	Country     string // ISO 3166-1 alpha-2
	Quantity    string // "grid_electricity"
	Method      string // "location_based"
	KgPerKWh    float64
	GasCoverage string // "CO2" or "CO2e": CO2 factors do not give a CO2e result
	Source      string
	SourceURL   string
	SourceRef   string // edition, table or page
	PeriodStart time.Time
	PeriodEnd   time.Time // exclusive
	Status      FactorStatus
	Notes       string
}

var ErrNoFactor = errors.New("no emission factor available")

// FactorRegistry resolves factors by country and time.
type FactorRegistry struct {
	factors      []EmissionFactor
	AllowExample bool
}

func NewFactorRegistry(factors ...EmissionFactor) (*FactorRegistry, error) {
	seen := map[string]bool{}
	for _, f := range factors {
		switch {
		case f.ID == "" || f.Country == "" || f.Source == "" || f.SourceRef == "":
			return nil, fmt.Errorf("factor %q needs id, country, source and source reference", f.ID)
		case f.KgPerKWh <= 0:
			return nil, fmt.Errorf("factor %s must be positive", f.ID)
		case !f.PeriodEnd.After(f.PeriodStart):
			return nil, fmt.Errorf("factor %s has an empty period", f.ID)
		case seen[f.ID]:
			return nil, fmt.Errorf("duplicate factor id %s", f.ID)
		}
		seen[f.ID] = true
	}
	r := &FactorRegistry{factors: append([]EmissionFactor(nil), factors...)}
	sort.Slice(r.factors, func(i, j int) bool { return r.factors[i].PeriodStart.Before(r.factors[j].PeriodStart) })
	return r, nil
}

// Resolution is a factor chosen for a time, and how it was chosen.
type Resolution struct {
	Factor EmissionFactor
	// Extrapolated is true when no factor covers the time and the most recent
	// earlier one was used because the issuer has not yet published the period.
	Extrapolated bool
}

// Resolve returns the factor covering at. If the period is not yet published,
// it falls back to the latest earlier factor and flags that.
func (r *FactorRegistry) Resolve(country string, at time.Time) (Resolution, error) {
	country = strings.ToUpper(country)
	var latestBefore *EmissionFactor
	for i := range r.factors {
		f := r.factors[i]
		if f.Country != country || f.Quantity != "grid_electricity" || f.Method != "location_based" {
			continue
		}
		if f.Status == FactorExample && !r.AllowExample {
			continue
		}
		if !at.Before(f.PeriodStart) && at.Before(f.PeriodEnd) {
			return Resolution{Factor: f}, nil
		}
		if !at.Before(f.PeriodEnd) {
			latestBefore = &r.factors[i]
		}
	}
	if latestBefore != nil {
		return Resolution{Factor: *latestBefore, Extrapolated: true}, nil
	}
	return Resolution{}, fmt.Errorf("%w for %s at %s", ErrNoFactor, country, at.Format(time.RFC3339))
}

var ist = time.FixedZone("IST", 5*3600+1800)

// DefaultFactors seeds India and Ghana. Adding a country means adding entries
// here (or loading them from a dataset); nothing else is country-specific.
//
// Review notes (23 December 2026):
//   - India: both values were read from CEA's own "CO2 Baseline Database for the
//     Indian Power Sector" user guides, versions 21.0 and 22.0. CEA factors are
//     CO2 only, a net-generation weighted average that includes renewables and
//     captive injection. NEWNE and Southern grids are synchronised, so one
//     national factor applies to Telangana.
//   - Ghana: read from the Energy Commission 2025 National Energy Statistical
//     Bulletin, table 6.3 (Energy Indicators). The table's year header has 11
//     columns and the factor rows 10 values; alignment to 2010-2024 assumes a
//     blank 2000 cell, so the 2024 value is provisional. The series is defined
//     for project baselines. Aggregators quote about 0.46 kg/kWh; that number
//     was not traced to a primary source.
func DefaultFactors() *FactorRegistry {
	r, err := NewFactorRegistry(
		EmissionFactor{
			ID: "IN-CEA-V21-FY2024-25", Country: "IN", Quantity: "grid_electricity", Method: "location_based",
			KgPerKWh: 0.71, GasCoverage: "CO2", Status: FactorPublished,
			Source:      "Central Electricity Authority, CO2 Baseline Database for the Indian Power Sector, v21.0 (Nov 2025)",
			SourceURL:   "https://cea.nic.in/api/cdm-report-version/view-pdf/en/78",
			SourceRef:   "User Guide v21.0, weighted average, 1234.19 MT / 1739.06 BU",
			PeriodStart: time.Date(2024, 4, 1, 0, 0, 0, 0, ist), PeriodEnd: time.Date(2025, 4, 1, 0, 0, 0, 0, ist),
			Notes: "tCO2/MWh equals kg/kWh. CO2 only.",
		},
		EmissionFactor{
			ID: "IN-CEA-V22-FY2025-26", Country: "IN", Quantity: "grid_electricity", Method: "location_based",
			KgPerKWh: 0.675, GasCoverage: "CO2", Status: FactorPublished,
			Source:      "Central Electricity Authority, CO2 Baseline Database for the Indian Power Sector, v22.0 (Aug 2026)",
			SourceURL:   "https://cea.nic.in/api/cdm-report-version/view-pdf/en/82",
			SourceRef:   "User Guide v22.0, weighted average, 1189.04 MT / 1761.28 BU",
			PeriodStart: time.Date(2025, 4, 1, 0, 0, 0, 0, ist), PeriodEnd: time.Date(2026, 4, 1, 0, 0, 0, 0, ist),
			Notes: "tCO2/MWh equals kg/kWh. CO2 only. Periods after March 2026 use this factor, flagged extrapolated, until CEA publishes FY2026-27.",
		},
		EmissionFactor{
			ID: "GH-EC-2024", Country: "GH", Quantity: "grid_electricity", Method: "location_based",
			KgPerKWh: 0.35, GasCoverage: "CO2", Status: FactorProvisional,
			Source:      "Energy Commission of Ghana, 2025 National Energy Statistical Bulletin",
			SourceURL:   "https://www.energycom.gov.gh/index.php/planning/energy-statistics?download=774:2025-energy-statistics",
			SourceRef:   "Energy Indicators table, Grid Emission Factor (all other projects), 2024 column",
			PeriodStart: time.Date(2024, 1, 1, 0, 0, 0, 0, time.UTC), PeriodEnd: time.Date(2025, 1, 1, 0, 0, 0, 0, time.UTC),
			Notes: "Year alignment inferred (10 values, 11 columns). Defined for project baselines; confirm suitability for corporate Scope 2. CO2 only.",
		},
		EmissionFactor{
			ID: "GH-EC-2023", Country: "GH", Quantity: "grid_electricity", Method: "location_based",
			KgPerKWh: 0.37, GasCoverage: "CO2", Status: FactorProvisional,
			Source:      "Energy Commission of Ghana, 2025 National Energy Statistical Bulletin",
			SourceURL:   "https://www.energycom.gov.gh/index.php/planning/energy-statistics?download=774:2025-energy-statistics",
			SourceRef:   "Energy Indicators table, Grid Emission Factor (all other projects), 2023 column",
			PeriodStart: time.Date(2023, 1, 1, 0, 0, 0, 0, time.UTC), PeriodEnd: time.Date(2024, 1, 1, 0, 0, 0, 0, time.UTC),
			Notes: "Year alignment inferred (10 values, 11 columns). CO2 only.",
		},
	)
	if err != nil {
		panic(err) // the seed data is static; a failure is a programming error
	}
	return r
}

// Snapshot returns immutable factor definitions for a reproducible evidence package.
func (r *FactorRegistry) Snapshot() []EmissionFactor { return append([]EmissionFactor{}, r.factors...) }
