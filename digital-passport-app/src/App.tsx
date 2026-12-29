import { PublicPassportView } from './components/views/PublicPassportView';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Shell } from './components/layout/Shell';
import { AuthGuard } from './components/auth/AuthGuard';

import { LoginView } from './components/views/LoginView';
import { RegistrationView } from './components/views/RegistrationView';
import { ExecutiveDashboard } from './components/views/ExecutiveDashboard';
import { CompanyDashboardView } from './components/views/CompanyDashboardView';
import { ProductSetup } from './components/views/ProductSetup';
import { MRVWorkflow } from './components/views/MRVWorkflow';
import { EvidenceVerification } from './components/views/EvidenceVerification';
import { EmissionsCalculation } from './components/views/EmissionsCalculation';
import { DigitalPassportOutput } from './components/views/DigitalPassportOutput';
import { OrganisationView } from './components/views/OrganisationView';
import { UtilityIntelligenceView } from './components/views/utility-intelligence/UtilityIntelligenceView';
import { IntegrationHubView } from './components/views/IntegrationHubView';
import { ElectricityAccountingView } from './components/views/electricity/ElectricityAccountingView';
import { PCFView } from './components/views/PCFView';
import { SuppliersView } from './components/views/SuppliersView';
import { CBAMView } from './components/views/CBAMView';
import { AnalyticsView } from './components/views/AnalyticsView';
import { ParisAlignmentView } from './components/views/ParisAlignmentView';
import { GovernmentView } from './components/views/GovernmentView';
import { AdminView } from './components/views/AdminView';
import { TraceCarbonView } from './components/views/TraceCarbonView';

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/verify/:passportId" element={<PublicPassportView />} />
        {/* Full screen auth & onboarding starting entry points */}
        <Route path="/" element={<Navigate to="/login" replace />} />
        <Route path="/login" element={<LoginView />} />
        <Route path="/registration" element={<RegistrationView />} />

        {/* Protected views wrapped in AuthGuard and main layout shell */}
        <Route element={<AuthGuard />}>
          <Route path="/dashboard" element={<Shell><CompanyDashboardView /></Shell>} />
          <Route path="/company-dashboard" element={<Shell><CompanyDashboardView /></Shell>} />
          <Route path="/executive-dashboard" element={<Shell><ExecutiveDashboard /></Shell>} />
          <Route path="/products" element={<Shell><ProductSetup /></Shell>} />
          <Route path="/products/new" element={<Shell><ProductSetup /></Shell>} />
          <Route path="/product-setup" element={<Shell><ProductSetup /></Shell>} />
          
          {/* MRV Verification Routes */}
          <Route path="/mrv" element={<Shell><MRVWorkflow /></Shell>} />
          <Route path="/mrv/:tab" element={<Shell><MRVWorkflow /></Shell>} />

          <Route path="/evidence" element={<Shell><EvidenceVerification /></Shell>} />
          <Route path="/emissions" element={<Shell><EmissionsCalculation /></Shell>} />
          
          {/* Digital Passport Routes */}
          <Route path="/passport" element={<Shell><DigitalPassportOutput /></Shell>} />
          <Route path="/passport/:tab" element={<Shell><DigitalPassportOutput /></Shell>} />
          <Route path="/passport/:tab/:passportId" element={<Shell><DigitalPassportOutput /></Shell>} />

          {/* Trace Carbon Lineage View */}
          <Route path="/trace" element={<Shell><TraceCarbonView /></Shell>} />

          {/* Modules & Reports */}
          <Route path="/organisation" element={<Shell><OrganisationView /></Shell>} />
          <Route path="/organisation/facilities/:facilityId/utility-intelligence/:section?" element={<Shell><UtilityIntelligenceView /></Shell>} />
          <Route path="/data" element={<Shell><IntegrationHubView /></Shell>} />
          
          {/* Carbon Accounting tab -> Product Carbon Footprint */}
          <Route path="/carbon-accounting" element={<Shell><ElectricityAccountingView /></Shell>} />
          <Route path="/pcf/electricity" element={<Shell><ElectricityAccountingView initialTab="batch" /></Shell>} />
          <Route path="/pcf" element={<Shell><PCFView /></Shell>} />
          <Route path="/ghg" element={<Shell><ElectricityAccountingView /></Shell>} />

          {/* Value Chain tab -> Supplier & Customer Network */}
          <Route path="/value-chain" element={<Shell><SuppliersView /></Shell>} />
          <Route path="/suppliers" element={<Shell><SuppliersView /></Shell>} />

          <Route path="/cbam" element={<Shell><CBAMView /></Shell>} />
          <Route path="/analytics" element={<Shell><AnalyticsView /></Shell>} />
          <Route path="/government" element={<Shell><GovernmentView /></Shell>} />
          <Route path="/paris-alignment" element={<Shell><ParisAlignmentView /></Shell>} />
          <Route path="/admin" element={<Shell><AdminView /></Shell>} />
        </Route>

        {/* Fallback routes -> redirect to /login */}
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
