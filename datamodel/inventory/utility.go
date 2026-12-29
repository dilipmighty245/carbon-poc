package inventory

import "github.com/dilipmighty245/graph-framework-for-microservices/nexus/nexus"

type UtilitySetup struct {
	nexus.Node
	RecordID   string   `json:"recordID,omitempty" mapstructure:"recordID,omitempty"`
	TenantID   string   `json:"tenant_id,omitempty" mapstructure:"tenant_id,omitempty"`
	FacilityID string   `json:"facility_id,omitempty" mapstructure:"facility_id,omitempty"`
	Revision   int      `json:"revision,omitempty" mapstructure:"revision,omitempty"`
	UpdatedBy  string   `json:"updated_by,omitempty" mapstructure:"updated_by,omitempty"`
	UpdatedAt  string   `json:"updated_at,omitempty" mapstructure:"updated_at,omitempty"`
	Industry   string   `json:"industry,omitempty" mapstructure:"industry,omitempty"`
	Utilities  []string `json:"utilities,omitempty" mapstructure:"utilities,omitempty"`
}

type FacilityAsset struct {
	nexus.Node
	RecordID      string `json:"recordID,omitempty" mapstructure:"recordID,omitempty"`
	TenantID      string `json:"tenant_id,omitempty" mapstructure:"tenant_id,omitempty"`
	FacilityID    string `json:"facility_id,omitempty" mapstructure:"facility_id,omitempty"`
	Revision      int    `json:"revision,omitempty" mapstructure:"revision,omitempty"`
	UpdatedBy     string `json:"updated_by,omitempty" mapstructure:"updated_by,omitempty"`
	UpdatedAt     string `json:"updated_at,omitempty" mapstructure:"updated_at,omitempty"`
	Name          string `json:"name,omitempty" mapstructure:"name,omitempty"`
	Utility       string `json:"utility,omitempty" mapstructure:"utility,omitempty"`
	Location      string `json:"location,omitempty" mapstructure:"location,omitempty"`
	EquipmentType string `json:"equipment_type,omitempty" mapstructure:"equipment_type,omitempty"`
	Manufacturer  string `json:"manufacturer,omitempty" mapstructure:"manufacturer,omitempty"`
	Model         string `json:"model,omitempty" mapstructure:"model,omitempty"`
	Archived      bool   `json:"archived,omitempty" mapstructure:"archived,omitempty"`
}

type MeterBinding struct {
	nexus.Node
	RecordID      string `json:"recordID,omitempty" mapstructure:"recordID,omitempty"`
	TenantID      string `json:"tenant_id,omitempty" mapstructure:"tenant_id,omitempty"`
	FacilityID    string `json:"facility_id,omitempty" mapstructure:"facility_id,omitempty"`
	Revision      int    `json:"revision,omitempty" mapstructure:"revision,omitempty"`
	UpdatedBy     string `json:"updated_by,omitempty" mapstructure:"updated_by,omitempty"`
	UpdatedAt     string `json:"updated_at,omitempty" mapstructure:"updated_at,omitempty"`
	SourceID      string `json:"source_id,omitempty" mapstructure:"source_id,omitempty"`
	GatewaySerial string `json:"gateway_serial,omitempty" mapstructure:"gateway_serial,omitempty"`
	MeterID       string `json:"meter_id,omitempty" mapstructure:"meter_id,omitempty"`
	Timeline      string `json:"timeline,omitempty" mapstructure:"timeline,omitempty"`
}

type MappingRevision struct {
	nexus.Node
	RecordID   string `json:"recordID,omitempty" mapstructure:"recordID,omitempty"`
	TenantID   string `json:"tenant_id,omitempty" mapstructure:"tenant_id,omitempty"`
	FacilityID string `json:"facility_id,omitempty" mapstructure:"facility_id,omitempty"`
	Revision   int    `json:"revision,omitempty" mapstructure:"revision,omitempty"`
	UpdatedBy  string `json:"updated_by,omitempty" mapstructure:"updated_by,omitempty"`
	UpdatedAt  string `json:"updated_at,omitempty" mapstructure:"updated_at,omitempty"`
	BindingID  string `json:"binding_id,omitempty" mapstructure:"binding_id,omitempty"`
	AssetID    string `json:"asset_id,omitempty" mapstructure:"asset_id,omitempty"`
	Definition string `json:"definition,omitempty" mapstructure:"definition,omitempty"`
}

// ElectricityContribution holds business context; derived evidence remains in Timescale.
type ElectricityContribution struct {
	nexus.Node
	RecordID   string `json:"recordID,omitempty" mapstructure:"recordID,omitempty"`
	TenantID   string `json:"tenant_id,omitempty" mapstructure:"tenant_id,omitempty"`
	FacilityID string `json:"facility_id,omitempty" mapstructure:"facility_id,omitempty"`
	Revision   int    `json:"revision,omitempty" mapstructure:"revision,omitempty"`
	Definition string `json:"definition,omitempty" mapstructure:"definition,omitempty"`
}
