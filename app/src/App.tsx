import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { LiveSpaceProvider, useLiveSpace } from "@/contexts/LiveSpaceContext";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "./lib/queryClient";
import { ThemeProvider } from "./components/theme/ThemeProvider";
import { BrowserRouter, Routes, Route, Navigate, useLocation } from "react-router-dom";
import { HelmetProvider } from "react-helmet-async";
import { AuthProvider, useAuth } from "./hooks/useAuth";
import { ProfileProvider } from "./hooks/useProfile";
import { ExchangeProvider } from "./hooks/useExchange";
import {SessionAssuranceGate} from './components/security/SessionAssuranceGate';
import { AppLockGate } from "./components/security/AppLockGate";
import { useScrollRestoration } from "./hooks/useScrollRestoration";
import { Suspense } from "react";
import { WorkspaceSkeleton } from "./components/layout/WorkspaceSkeleton";
import { lazyWithRetry as lazy } from "./lib/lazyWithRetry";

const CommunityReportHost = lazy(() =>
  import("@/components/social/CommunityReportHost").then((m) => ({ default: m.CommunityReportHost })),
);
const MainLayout=lazy(()=>import('./components/layout/MainLayout').then(module=>({default:module.MainLayout})));
const Home = lazy(() => import("./pages/Home"));
const Markets = lazy(() => import("./pages/Markets"));
const Discover = lazy(() => import("./pages/Discover"));
const Account = lazy(() => import("./pages/Account"));
const Upgrade = lazy(() => import("./pages/Upgrade"));
const Checkout = lazy(() => import("./pages/Checkout"));
const LegalPolicies = lazy(() => import('./pages/LegalPolicies'));
const StockDetail = lazy(() => import("./pages/StockDetail"));
const Watchlist = lazy(() => import("./pages/Watchlist"));
const SectorDetail = lazy(() => import("./pages/SectorDetail"));
const Auth = lazy(() => import("./pages/Auth"));
const NotFound = lazy(() => import("./pages/NotFound"));
const Learn = lazy(() => import("./pages/Learn"));
const Notifications = lazy(() => import("./pages/Notifications"));
const Landing = lazy(() => import("./pages/Landing"));
const WebsiteFeaturePage = lazy(() => import("./pages/WebsiteFeaturePage"));
const WebsiteResources = lazy(() => import("./pages/WebsiteResources"));
const SectorHeatmap = lazy(() => import("./pages/SectorHeatmap"));
const TrackInvestments = lazy(() => import("./pages/TrackInvestments"));
const TradersHub = lazy(() => import("./pages/TradersHub"));
const Rooms = lazy(() => import("./pages/Rooms"));
const StockScreener = lazy(() => import("./pages/StockScreener").then((module) => ({ default: module.StockScreener })));
const StockCompare = lazy(() => import("./pages/StockCompare"));
const UserProfile = lazy(() => import("./pages/UserProfile"));
const Settings = lazy(() => import("./pages/Settings"));
const PostDetail = lazy(() => import("./pages/PostDetail"));
const ThemeDetail = lazy(() => import("./pages/ThemeDetail"));
const FeaturedListDetail = lazy(() => import("./pages/FeaturedListDetail"));
const AdminFinancialsReview = lazy(() => import("./pages/AdminFinancialsReview"));
const Engine = lazy(() => import("./pages/Engine"));
const LazyLiveSpaceHost = lazy(() =>
  import("@/components/rooms/LiveAudioSpaceDialog").then((m) => ({ default: m.LiveSpaceHost })),
);

function ConditionalLiveSpaceHost() {
  const { activeRoom } = useLiveSpace();
  if (!activeRoom) return null;
  return (
    <Suspense fallback={null}>
      <LazyLiveSpaceHost />
    </Suspense>
  );
}

function AccountAlias() {
  const location = useLocation();
  return <Navigate to={`/account${location.search}${location.hash}`} replace />;
}

function EntryPage() {
  const { user, loading, initializationError, retrySession } = useAuth();
  if (loading) return <WorkspaceSkeleton label="Connecting your account" />;
  if(!user&&initializationError)return <main className="min-h-screen grid place-items-center p-6"><div role="alert" className="max-w-sm space-y-4"><h1 className="text-xl font-semibold">Reconnect your account</h1><p>{initializationError}</p><button className="rounded-full bg-primary px-5 py-3 text-primary-foreground" onClick={retrySession}>Retry account connection</button></div></main>;
  return user ? <MainLayout><Home /></MainLayout> : <Landing />;
}

// Lives inside <BrowserRouter> (needs router context) and renders nothing —
// it just keeps window scroll position in sync with navigation, app-wide.
function ScrollRestorationController() {
  useScrollRestoration();
  return null;
}

const App = () => (
  <HelmetProvider>
  <QueryClientProvider client={queryClient}>
    <ThemeProvider defaultTheme="system" storageKey="kenyan-stocks-theme">
      <TooltipProvider>
        <AuthProvider>
          <SessionAssuranceGate>
          <ProfileProvider>
          <ExchangeProvider>
            <Toaster />
            <Sonner />
            <AppLockGate>
              <BrowserRouter>
                <LiveSpaceProvider>
                <Suspense fallback={null}>
                  <CommunityReportHost />
                </Suspense>
                <ConditionalLiveSpaceHost />
                <ScrollRestorationController />
                <Suspense fallback={<WorkspaceSkeleton path={window.location.pathname} />}>
                <Routes>
                  <Route path="/" element={<EntryPage />} />
                  <Route path="/landing" element={<Landing />} />
                  <Route path="/features/:feature" element={<WebsiteFeaturePage />} />
                  <Route path="/docs" element={<WebsiteResources section="docs" />} />
                  <Route path="/developers" element={<WebsiteResources section="developers" />} />
                  <Route path="/about" element={<WebsiteResources section="about" />} />
                  <Route path="/help" element={<WebsiteResources section="help" />} />
                  <Route path="/trust" element={<WebsiteResources section="trust" />} />
                  <Route path="/legal" element={<LegalPolicies />} />
                  <Route path="/terms" element={<LegalPolicies section="terms" />} />
                  <Route path="/privacy" element={<LegalPolicies section="privacy" />} />
                  <Route path="/copyright" element={<LegalPolicies section="copyright" />} />
                  <Route path="/billing-policy" element={<LegalPolicies section="billing" />} />
                  <Route path="/auth" element={<Auth />} />
                  <Route path="/checkout" element={<Checkout />} />
                  <Route path="/admin/financials-review" element={<AdminFinancialsReview />} />
                  <Route element={<MainLayout />}>
                    <Route path="markets" element={<Markets />} />
                    <Route path="markets/:section" element={<Markets />} />
                    <Route path="discover" element={<Discover />} />

                    <Route path="account" element={<Account />} />
                    <Route path="profile" element={<AccountAlias />} />
                    <Route path="upgrade" element={<Upgrade />} />
                    <Route path="engine" element={<Engine />} />
                    <Route path="settings" element={<Settings />} />
                    <Route path="stock/:symbol" element={<StockDetail />} />
                    <Route path="watchlist" element={<Watchlist />} />
                    <Route path="sector/:sector" element={<SectorDetail />} />
                    <Route path="theme/:themeId" element={<ThemeDetail />} />
                    <Route path="featured/:slug" element={<FeaturedListDetail />} />
                    <Route path="learn" element={<Learn />} />
                    <Route path="notifications" element={<Notifications />} />
                    <Route path="alerts" element={<Notifications />} />
                    <Route path="sector-heatmap" element={<SectorHeatmap />} />
                    <Route path="market-brief" element={<SectorHeatmap />} />
                    <Route path="track-investments" element={<TrackInvestments />} />
                    <Route path="traders-hub" element={<TradersHub />} />
                    <Route path="traders-hub/post/:postId" element={<PostDetail />} />
                    <Route path="rooms" element={<Rooms />} />
                    <Route path="screener" element={<StockScreener />} />
                    <Route path="compare" element={<StockCompare />} />
                    <Route path="profile/:userId" element={<UserProfile />} />
                    <Route path="*" element={<NotFound />} />
                  </Route>
                </Routes>
                </Suspense>
                </LiveSpaceProvider>
              </BrowserRouter>
            </AppLockGate>
          </ExchangeProvider>
          </ProfileProvider>
          </SessionAssuranceGate>
        </AuthProvider>
      </TooltipProvider>
    </ThemeProvider>
  </QueryClientProvider>
  </HelmetProvider>
);

export default App;
