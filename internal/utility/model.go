// Package utility defines persisted facility configuration, not telemetry data.
package utility

import (
	"errors"
	"fmt"
	"math"
	"strings"
	"time"

	"saurient-platform/internal/telemetry/consumption"
)

var ErrConflict = errors.New("configuration changed; reload before saving")
var ErrNotFound = errors.New("configuration record not found")
var Utilities = []string{"electrical", "water", "steam", "solvent", "motors", "hvac", "air", "thermal", "dg"}

type Meta struct {
	ID         string `json:"id"`
	TenantID   string `json:"tenant_id"`
	FacilityID string `json:"facility_id"`
	Revision   int    `json:"revision"`
	UpdatedBy  string `json:"updated_by"`
	UpdatedAt  string `json:"updated_at"`
}
type Setup struct {
	Meta
	Industry  string   `json:"industry"`
	Utilities []string `json:"utilities"`
}
type Asset struct {
	Meta
	Name          string `json:"name"`
	Utility       string `json:"utility"`
	Location      string `json:"location"`
	EquipmentType string `json:"equipment_type"`
	Manufacturer  string `json:"manufacturer"`
	Model         string `json:"model"`
	Archived      bool   `json:"archived"`
}
type Activation struct {
	Reason     string    `json:"reason,omitempty"`
	At         time.Time `json:"at"`
	RevisionID string    `json:"revision_id"`
}
type Binding struct {
	Meta
	SourceID      string       `json:"source_id"`
	GatewaySerial string       `json:"gateway_serial"`
	MeterID       string       `json:"meter_id"`
	Timeline      []Activation `json:"timeline"`
}
type Tag struct {
	Metric string  `json:"metric"`
	Field  string  `json:"field"`
	Unit   string  `json:"unit"`
	Scale  float64 `json:"scale"`
	Offset float64 `json:"offset"`
}
type Definition struct {
	AssetID       string   `json:"asset_id"`
	Role          string   `json:"role"`
	SourceMode    string   `json:"source_mode"`
	Kind          string   `json:"kind"` // electricity, water_flow, monitoring
	Field         string   `json:"field"`
	Unit          string   `json:"unit"`
	Multiplier    float64  `json:"multiplier"` // equipment scaling, separate from unit conversion
	CommField     string   `json:"comm_field"`
	OnlineValue   string   `json:"online_value"`
	MaxRate       float64  `json:"max_rate"`
	MaxGapSeconds int      `json:"max_gap_seconds"`
	Tags          []Tag    `json:"tags"`
	Assumptions   []string `json:"assumptions"`
}
type Revision struct {
	Meta
	BindingID  string     `json:"binding_id"`
	Definition Definition `json:"definition"`
}

type Snapshot struct {
	Setup     Setup      `json:"setup"`
	Assets    []Asset    `json:"assets"`
	Bindings  []Binding  `json:"bindings"`
	Revisions []Revision `json:"revisions"`
}

func Has(items []string, value string) bool {
	for _, s := range items {
		if s == value {
			return true
		}
	}
	return false
}
func text(s string, max int) bool { return strings.TrimSpace(s) != "" && len(s) <= max }
func ValidateSetup(s Setup) error {
	if !text(s.Industry, 120) {
		return errors.New("industry is required (maximum 120 characters)")
	}
	seen := map[string]bool{}
	if len(s.Utilities) == 0 {
		return errors.New("select at least one utility")
	}
	for _, u := range s.Utilities {
		if !Has(Utilities, u) || seen[u] {
			return errors.New("utilities must be unique supported codes")
		}
		seen[u] = true
	}
	return nil
}
func ValidateAsset(a Asset, s Setup) error {
	if !text(a.Name, 120) || !text(a.Location, 240) {
		return errors.New("asset name and installation location are required")
	}
	if !Has(s.Utilities, a.Utility) {
		return errors.New("asset utility must be selected in industry setup")
	}
	if len(a.EquipmentType) > 120 || len(a.Manufacturer) > 120 || len(a.Model) > 120 {
		return errors.New("equipment details exceed 120 characters")
	}
	return nil
}
func (d Definition) Validate() error {
	if !text(d.AssetID, 160) || !Has([]string{"main", "submeter", "process"}, d.Role) || !Has([]string{"measured", "simulated", "unknown"}, d.SourceMode) {
		return errors.New("asset, meter role and source mode are required")
	}
	if !Has([]string{"electricity", "water_flow", "monitoring"}, d.Kind) {
		return errors.New("unsupported calculation kind")
	}
	if !text(d.CommField, 64) || !text(d.OnlineValue, 32) {
		return errors.New("communication field and online value are required")
	}
	if len(d.Tags) > 64 || len(d.Assumptions) > 20 {
		return errors.New("too many tags or assumptions")
	}
	seen := map[string]bool{}
	for _, t := range d.Tags {
		if !text(t.Metric, 64) || !text(t.Field, 64) || !text(t.Unit, 32) || seen[t.Metric] || !finite(t.Scale) || t.Scale == 0 || !finite(t.Offset) {
			return errors.New("tags require unique metrics, fields, units and finite scaling")
		}
		seen[t.Metric] = true
	}
	for _, a := range d.Assumptions {
		if !text(a, 500) {
			return errors.New("assumptions must contain 1–500 characters")
		}
	}
	if d.Kind == "monitoring" {
		return nil
	}
	if !text(d.Field, 64) || Has([]string{"LOC", "SNO", "DEVID", "COMM", "INST"}, d.Field) || d.Field == d.CommField {
		return errors.New("choose a cumulative measurement field, not an identity/status field")
	}
	if d.Kind == "electricity" && !Has([]string{"Wh", "kWh"}, d.Unit) || d.Kind == "water_flow" && !Has([]string{"L", "m3"}, d.Unit) {
		return errors.New("unit is incompatible with calculation kind")
	}
	if !finite(d.Multiplier) || d.Multiplier <= 0 || !finite(d.MaxRate) || d.MaxRate <= 0 || d.MaxGapSeconds < 1 || d.MaxGapSeconds > 86400 {
		return errors.New("positive multiplier/rate and a gap of 1–86400 seconds are required")
	}
	return nil
}
func finite(n float64) bool { return !math.IsNaN(n) && !math.IsInf(n, 0) }
func (r Revision) Profile(b Binding, a Asset) consumption.MeterProfile {
	d := r.Definition
	p := consumption.MeterProfile{Version: r.ID, GatewaySerial: b.GatewaySerial, DeviceID: consumption.NormalizeDeviceID(b.MeterID), Description: a.Name + " · " + a.Location, Simulated: d.SourceMode == "simulated", MaxRate: d.MaxRate, MaxGap: time.Duration(d.MaxGapSeconds) * time.Second, Assumptions: append([]string{}, d.Assumptions...), CommField: d.CommField, OnlineValue: d.OnlineValue, AssetID: a.ID, MeterRole: d.Role, SourceMode: d.SourceMode}
	for _, tag := range d.Tags {
		p.Tags = append(p.Tags, consumption.MappedTag{Metric: tag.Metric, Field: tag.Field, Unit: tag.Unit, Scale: tag.Scale, Offset: tag.Offset})
	}
	if d.SourceMode == "unknown" {
		p.Assumptions = append(p.Assumptions, "source mode has not been confirmed")
	}
	if d.Kind == "monitoring" {
		p.Kind = consumption.KindMonitoring
		p.Ignored = true
		p.IgnoreReason = "monitoring-only mapping; no cumulative consumption register"
		return p
	}
	unit, role := "kWh", consumption.RoleImport
	p.Kind = consumption.KindElectricity
	if d.Kind == "water_flow" {
		unit = "m3"
		role = consumption.RoleVolume
		p.Kind = consumption.KindWaterFlow
	}
	conversion := 1.0
	if d.Unit == "Wh" || d.Unit == "L" {
		conversion = .001
	}
	p.Registers = []consumption.Register{{Field: d.Field, Role: role, SourceUnit: d.Unit, BaseUnit: unit, Multiplier: d.Multiplier * conversion, EquipmentMultiplier: d.Multiplier, UnitConversion: conversion}}
	p.Assumptions = append(p.Assumptions, fmt.Sprintf("%s interpreted as cumulative %s; equipment multiplier %g; unit conversion %g", d.Field, d.Unit, d.Multiplier, conversion))
	return p
}
