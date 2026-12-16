import { Home, TrendingUp, Users, Wallet, User } from "lucide-react";
import { NavLink, useLocation } from "react-router-dom";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useProfile } from "@/hooks/useProfile";
import { cn } from "@/lib/utils";
import { useTouchClick } from "@/hooks/useTouchClick";
import { useAuth } from "@/hooks/useAuth";
import {prefetchRoute} from '@/lib/routePrefetch';

const tabLocations = new Map<string, string>();

const navItems = [
  { id: "home", label: "Home", icon: Home, path: "/" },
  { id: "markets", label: "Markets", icon: TrendingUp, path: "/markets" },
  { id: "portfolio", label: "Portfolio", icon: Wallet, path: "/track-investments" },
  { id: "traders", label: "TradersHub", icon: Users, path: "/traders-hub" },
  { id: "account", label: "Profile", icon: User, path: "/account", isProfile: true },
];

// The bottom nav only ever shows on the 5 primary tabs. Every other screen
// (watchlist, themes, featured lists, stock detail, settings, etc.) is a
// "drill-in" surface where the nav would just compete with content.
const MAIN_ROUTES = new Set(["/", "/markets", "/track-investments", "/traders-hub", "/account"]);

export function BottomNavigation() {
  const tap = useTouchClick<HTMLAnchorElement>();
  const location = useLocation();
  const { user } = useAuth();
  const { profile } = useProfile();
  const isMainRoute = MAIN_ROUTES.has(location.pathname);

  if (!isMainRoute) return null;
  tabLocations.set(`${user?.id}:${location.pathname}`, location.pathname + location.search);

  return (
    <nav className="bottom-nav" aria-label="Primary navigation">
      <div className="grid grid-cols-5 items-center gap-0.5 p-1.5 w-full">
        {navItems.map((item) => {
          const isActive =
            location.pathname === item.path ||
            (item.path === "/" && location.pathname === "/");
          const Icon = item.icon;

          return (
            <NavLink
              key={item.id}
              {...tap}
              onPointerEnter={() => prefetchRoute(item.path)}
              onFocus={() => prefetchRoute(item.path)}
              to={tabLocations.get(`${user?.id}:${item.path}`) ?? item.path}
              state={{ resumeTab: true }}
              className={cn(
                "tab-item relative flex flex-col items-center justify-center rounded-full px-1 py-1.5 transition-all duration-200",
                isActive ? "active" : "inactive"
              )}
            >
              <div className="flex items-center justify-center h-5 w-5">
                {item.isProfile && profile?.avatar_url ? (
                  <Avatar
                    className={cn(
                      "h-5 w-5 transition-all",
                      isActive && "ring-[1.5px] ring-primary ring-offset-1 ring-offset-background"
                    )}
                  >
                    <AvatarImage src={profile.avatar_url} className="object-cover" />
                    <AvatarFallback className="text-[0.5rem]">
                      {profile?.full_name?.split(" ").map(n => n[0]).join("").slice(0, 2) || "U"}
                    </AvatarFallback>
                  </Avatar>
                ) : (
                  <Icon
                    className={cn(
                      "h-[18px] w-[18px] transition-colors",
                      isActive ? "text-primary stroke-[2.25]" : "text-muted-foreground"
                    )}
                  />
                )}
              </div>
              <span
                className={cn(
                  "text-[0.5625rem] mt-0.5 leading-none tracking-tight truncate max-w-full",
                  isActive ? "font-semibold text-primary" : "text-muted-foreground"
                )}
              >
                {item.label}
              </span>
            </NavLink>
          );
        })}
      </div>
    </nav>
  );
}
