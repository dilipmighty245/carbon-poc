package consumption

import (
	"errors"
	"fmt"
)

// Variable names a rulebook uses to receive metered Scope 2 data. They match
// the electricity_consumed_kwh convention already used by existing rulebooks.
const (
	VarElectricityKWh = "electricity_consumed_kwh"
	VarGridFactor     = "grid_emission_factor" // kg CO2 per kWh, effective over the counted intervals
)

// RequiredScope2Inputs is what a metered Scope 2 rulebook should list in its
// RequiredInputs so a missing measurement blocks the result.
var RequiredScope2Inputs = []string{VarElectricityKWh, VarGridFactor}

var ErrIncompleteData = errors.New("metered data is incomplete")

// EngineInputs converts a calculation into activity variables for the CEL
// engine. The factor is the effective average, so kWh x factor reproduces the
// interval-by-interval emissions exactly even when a period spans two factors.
// Incomplete data is refused unless the caller opts in; the engine must not
// quietly report a partial period as a whole one.
func EngineInputs(c Calculation, allowIncomplete bool) (map[string]interface{}, error) {
	if c.CountedKWh <= 0 {
		return nil, fmt.Errorf("%w: no valid intervals", ErrIncompleteData)
	}
	if !c.Complete && !allowIncomplete {
		return nil, fmt.Errorf("%w: %d interval(s) excluded", ErrIncompleteData, totalExcluded(c))
	}
	return map[string]interface{}{
		VarElectricityKWh: c.CountedKWh,
		VarGridFactor:     c.KgCO2 / c.CountedKWh,
	}, nil
}

func totalExcluded(c Calculation) int {
	n := 0
	for _, v := range c.ExcludedCount {
		n += v
	}
	return n
}
