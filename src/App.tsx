import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider } from "@/hooks/useAuth";
import { RequireAuth } from "@/components/RequireAuth";
import Landing from "./pages/Landing";
import Auth from "./pages/Auth";
import ResetPassword from "./pages/ResetPassword";
import Explore from "./pages/Explore";
import About from "./pages/About";
import Pricing from "./pages/Pricing";
import TermsOfService from "./pages/TermsOfService";
import PrivacyPolicy from "./pages/PrivacyPolicy";
import EntrepreneurMicrosite from "./pages/EntrepreneurMicrosite";
import CompanyMicrosite from "./pages/CompanyMicrosite";
import Dashboard from "./pages/app/Dashboard";
import MyIdeas from "./pages/app/MyIdeas";
import IdeaForm from "./pages/app/IdeaForm";
import IdeaDetail from "./pages/app/IdeaDetail";
import IdeaHistory from "./pages/app/IdeaHistory";
import Discover from "./pages/app/Discover";
import Saved from "./pages/app/Saved";
import Profile from "./pages/app/Profile";
import Microsite from "./pages/app/Microsite";
import Messages from "./pages/app/Messages";
import Portfolio from "./pages/app/Portfolio";
import Analytics from "./pages/app/Analytics";
import Growth from "./pages/app/Growth";
import Proposals from "./pages/app/Proposals";
import Access from "./pages/app/Access";
import Agreements from "./pages/app/Agreements";
import AgreementDetail from "./pages/app/AgreementDetail";
import Verification from "./pages/app/Verification";
import PaymentCheckout from "./pages/app/PaymentCheckout";
import PaymentStatus from "./pages/app/PaymentStatus";
import { AdminUsers, AdminIdeas, AdminReports } from "./pages/app/Placeholder";
import NotFound from "./pages/NotFound";

const queryClient = new QueryClient();

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter>
        <AuthProvider>
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route path="/explore" element={<Explore />} />
            <Route path="/about" element={<About />} />
            <Route path="/pricing" element={<Pricing />} />
<Route path="/auth" element={<Auth />} />
            {/* Public: both documents can be read without signing in. */}
            <Route path="/terms" element={<TermsOfService />} />
            <Route path="/privacy" element={<PrivacyPolicy />} />
            <Route path="/reset-password" element={<ResetPassword />} />
            {/* Public: anyone can open a published entrepreneur microsite without signing in. */}
            <Route path="/entrepreneurs/:slug" element={<EntrepreneurMicrosite />} />
            {/* Public: each company an entrepreneur pitches for has its own page once it is published. */}
            <Route path="/companies/:slug" element={<CompanyMicrosite />} />

            <Route path="/app" element={<RequireAuth><Dashboard /></RequireAuth>} />
            <Route path="/app/profile" element={<RequireAuth><Profile /></RequireAuth>} />
            <Route path="/app/microsite" element={<RequireAuth roles={["entrepreneur"]}><Microsite /></RequireAuth>} />
            <Route path="/app/verification" element={<RequireAuth roles={["entrepreneur"]}><Verification /></RequireAuth>} />
            <Route path="/app/ideas" element={<RequireAuth roles={["entrepreneur","admin"]}><MyIdeas /></RequireAuth>} />
            <Route path="/app/ideas/new" element={<RequireAuth roles={["entrepreneur","admin"]}><IdeaForm /></RequireAuth>} />
            <Route path="/app/ideas/:id/edit" element={<RequireAuth roles={["entrepreneur","admin"]}><IdeaForm /></RequireAuth>} />
            <Route path="/app/ideas/:id" element={<RequireAuth><IdeaDetail /></RequireAuth>} />
            <Route path="/app/ideas/:id/history" element={<RequireAuth><IdeaHistory /></RequireAuth>} />
            <Route path="/app/discover" element={<RequireAuth><Discover /></RequireAuth>} />
            <Route path="/app/saved" element={<RequireAuth><Saved /></RequireAuth>} />
            <Route path="/app/access" element={<RequireAuth><Access /></RequireAuth>} />
            <Route path="/app/messages" element={<RequireAuth><Messages /></RequireAuth>} />
            <Route path="/app/proposals" element={<RequireAuth><Proposals /></RequireAuth>} />
            <Route path="/app/agreements" element={<RequireAuth><Agreements /></RequireAuth>} />
            <Route path="/app/agreements/:id" element={<RequireAuth><AgreementDetail /></RequireAuth>} />
            <Route path="/app/agreements/:id/pay/:index" element={<RequireAuth><PaymentCheckout /></RequireAuth>} />
            <Route path="/app/payments/:id" element={<RequireAuth><PaymentStatus /></RequireAuth>} />
            <Route path="/app/analytics" element={<RequireAuth roles={["entrepreneur","admin"]}><Analytics /></RequireAuth>} />
            {/* The founder and everyone with a fully signed agreement on a startup; the database decides what each one sees. */}
            <Route path="/app/growth" element={<RequireAuth><Growth /></RequireAuth>} />
            <Route path="/app/portfolio"element={<RequireAuth roles={["investor","admin"]}><Portfolio /></RequireAuth>} />
            <Route path="/app/admin/users" element={<RequireAuth roles={["admin"]}><AdminUsers /></RequireAuth>} />
            <Route path="/app/admin/ideas" element={<RequireAuth roles={["admin"]}><AdminIdeas /></RequireAuth>} />
            <Route path="/app/admin/reports" element={<RequireAuth roles={["admin"]}><AdminReports /></RequireAuth>} />

            <Route path="*" element={<NotFound />} />
          </Routes>
        </AuthProvider>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
