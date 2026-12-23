import { WorkspaceSkeleton } from "./WorkspaceSkeleton";
import { Suspense } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { PageErrorBoundary } from "./PageErrorBoundary";
import { BottomNavigation } from "./BottomNavigation";
import { ProtectedRoute } from "./ProtectedRoute";
import { RouteSeo } from "@/components/shared/RouteSeo";
import { PullToRefresh } from "./PullToRefresh";
import { useAlertsWatcher } from "@/hooks/useAlertsWatcher";
import { GlobalCommandPalette } from "@/components/shared/GlobalCommandPalette";

export function MainLayout({ children }: { children?: React.ReactNode }) {
  const location = useLocation();

  // App-wide: checks the person's own active price alerts against live
  // quotes so they fire the moment they're met while the app is open,
  // not just whenever the background cron sweep next runs.
  useAlertsWatcher();

  return (
    <ProtectedRoute>
      <RouteSeo />
      <GlobalCommandPalette />
      <div className="app-shell page-canvas min-h-screen bg-background">
        <PullToRefresh>
          <div className="pb-20">
            <PageErrorBoundary resetKey={location.pathname}>
              <Suspense
                fallback={<WorkspaceSkeleton path={location.pathname} />}
              >
                {children ?? <Outlet />}
              </Suspense>
            </PageErrorBoundary>
          </div>
        </PullToRefresh>
        <BottomNavigation />
      </div>
    </ProtectedRoute>
  );
}
