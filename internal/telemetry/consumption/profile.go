package consumption

import "time"

// Kind is the resource a meter measures. Only electricity currently has an
// emissions method; other kinds produce validated consumption intervals only.
type Kind string

const (
	KindElectricity Kind = "electricity"
	KindWaterFlow   Kind = "water_flow"
	KindBoiler      Kind = "boiler_process" // process signals, not a consumption register
)

// RegisterRole says what a payload field means.
type RegisterRole string

const (
	RoleImport         RegisterRole = "import"          // energy received from the grid: consumption
	RoleExport         RegisterRole = "export"          // energy delivered to the grid: never netted silently
	RoleApparentImport RegisterRole = "apparent_import" // used only for the power-factor cross-check
	RoleVolume         RegisterRole = "volume"          // cumulative flow totalizer
)

// Register maps one cumulative payload field to a base unit (kWh, kVAh, m3).
type Register struct {
	Field      string
	Role       RegisterRole
	SourceUnit string
	BaseUnit   string
	Multiplier float64 // base = raw * Multiplier
}

// MeterProfile is the versioned interpretation of one gateway device. Change
// the Version whenever a mapping, unit or limit changes so older results stay
// explainable.
type MeterProfile struct {
	Version       string
	GatewaySerial string
	DeviceID      string // normalized, no leading zeros
	Kind          Kind
	Description   string
	Registers     []Register
	// MaxRate is the largest believable consumption rate in base units per hour
	// (kW for electricity, m3/h for water). Zero disables the check.
	MaxRate float64
	// MaxGap is the longest span between two readings that is still treated as
	// continuous coverage.
	MaxGap time.Duration
	// Ignored devices are recognised but deliberately excluded.
	Ignored      bool
	IgnoreReason string
	// Assumptions are unconfirmed statements the result depends on.
	Assumptions []string
}

func (p MeterProfile) register(role RegisterRole) (Register, bool) {
	for _, r := range p.Registers {
		if r.Role == role {
			return r, true
		}
	}
	return Register{}, false
}

// Primary is the register whose delta is the consumed quantity.
func (p MeterProfile) Primary() (Register, bool) {
	if r, ok := p.register(RoleImport); ok {
		return r, true
	}
	return p.register(RoleVolume)
}

type profileKey struct{ gateway, device string }

// ProfileSet resolves profiles by gateway serial and device id.
type ProfileSet struct{ byKey map[profileKey]MeterProfile }

func NewProfileSet(profiles ...MeterProfile) *ProfileSet {
	s := &ProfileSet{byKey: map[profileKey]MeterProfile{}}
	for _, p := range profiles {
		s.byKey[profileKey{p.GatewaySerial, NormalizeDeviceID(p.DeviceID)}] = p
	}
	return s
}

func (s *ProfileSet) Lookup(gateway, device string) (MeterProfile, bool) {
	p, ok := s.byKey[profileKey{gateway, NormalizeDeviceID(device)}]
	return p, ok
}

const sias1 = "sias-2026-12-23.1"

// DefaultProfiles holds the SIAS gateways described in
// SNO_00100_00101_Parameter_Description.pdf, adjusted to what the live
// payloads show (see the assumptions on each profile).
func DefaultProfiles() *ProfileSet {
	ps := []MeterProfile{{
		Version: sias1, GatewaySerial: "00101", DeviceID: "1", Kind: KindElectricity,
		Description: "LG6400N electricity meter on gateway 00101",
		Registers: []Register{
			{Field: "WhRec", Role: RoleImport, SourceUnit: "Wh", BaseUnit: "kWh", Multiplier: 0.001},
			{Field: "WhDel", Role: RoleExport, SourceUnit: "Wh", BaseUnit: "kWh", Multiplier: 0.001},
			{Field: "VAhRec", Role: RoleApparentImport, SourceUnit: "VAh", BaseUnit: "kVAh", Multiplier: 0.001},
		},
		MaxRate: 2000, // kW, placeholder until the connected load is confirmed
		MaxGap:  5 * time.Minute,
		Assumptions: []string{
			"WhRec is cumulative grid import in Wh with no CT/PT multiplier applied by the meter display",
			"the meter is the facility incomer or its role in the hierarchy is confirmed before totals are summed",
			"MaxRate of 2000 kW is a placeholder, not a rated limit",
		},
	}, {
		Version: sias1, GatewaySerial: "00101", DeviceID: "20", Kind: KindBoiler,
		Description: "TS_880 boiler process signals (no consumption register, no fuel measurement)",
		Ignored:     true, IgnoreReason: "process signals only; fuel quantity is not measured",
	}}
	for _, id := range []string{"2", "3", "4"} {
		ps = append(ps, MeterProfile{
			Version: sias1, GatewaySerial: "00101", DeviceID: id, Kind: KindWaterFlow,
			Ignored: true, IgnoreReason: "vendor says to ignore DEVID 2, 3 and 4; payload shows AMITECH FR/FT without units",
		})
	}
	// Gateway 00100: the PDF names DEVID 1, but live data shows DEVID 21-29 (BOI_0287).
	for _, id := range []string{"21", "22", "23", "24", "25", "26", "27", "28", "29"} {
		ps = append(ps, MeterProfile{
			Version: sias1, GatewaySerial: "00100", DeviceID: id, Kind: KindWaterFlow,
			Description: "BOI_0287 flow totalizer on gateway 00100",
			Registers:   []Register{{Field: "FT", Role: RoleVolume, SourceUnit: "m3", BaseUnit: "m3", Multiplier: 1}},
			MaxRate:     500, // m3/h placeholder
			MaxGap:      10 * time.Minute,
			Assumptions: []string{
				"FT is a cumulative totalizer in m3 (the PDF lists DEVID 1, live data shows 21-29: confirm the mapping)",
				"the pipe each device measures is unknown",
			},
		})
	}
	return NewProfileSet(ps...)
}
