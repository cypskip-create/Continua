import { useState } from "react";
import {
  Bell,
  Briefcase,
  ChevronRight,
  Cpu,
  Crown,
  Eye,
  EyeOff,
  FileText,
  GraduationCap,
  HelpCircle,
  LogOut,
  Newspaper,
  Settings as SettingsIcon,
  ShieldCheck,
  Sparkles,
  Star,
  User,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { TopBar } from "@/components/shared/TopBar";
import { useAuth } from "@/hooks/useAuth";
import { useProfile } from "@/hooks/useProfile";
import { useNavigate } from "react-router-dom";
import { EditProfileDialog } from "@/components/profile/EditProfileDialog";
import { useToast } from "@/hooks/use-toast";
import { FontSizeControl } from "@/components/theme/FontSizeControl";

const HUB_ITEMS = [
  {
    label: "Portfolio",
    detail: "Positions, P&L calendar & returns",
    to: "/track-investments",
    icon: Briefcase,
  },
  {
    label: "Watchlists",
    detail: "Multi-view grids, heatmaps & activity log",
    to: "/watchlist",
    icon: Star,
  },
  {
    label: "Alerts & Notifications",
    detail: "Price alerts and community updates",
    to: "/notifications",
    icon: Bell,
  },
  {
    label: "Continua Engine",
    detail: "Quantitative scoring & valuation models",
    to: "/engine",
    icon: Cpu,
  },
  {
    label: "Learning Center",
    detail: "NSE guides, technicals & glossary",
    to: "/learn",
    icon: GraduationCap,
  },
  {
    label: "News & 24/7 Wire",
    detail: "Market headlines, watchlist feed & saved stories",
    to: "/traders-hub?tab=media",
    icon: Newspaper,
  },
] as const;

const SUPPORT_ITEMS = [
  { label: "App Settings", to: "/settings", icon: SettingsIcon },
  { label: "Help Center", to: "/help", icon: HelpCircle },
  { label: "Trust & Data Sources", to: "/trust", icon: ShieldCheck },
  { label: "Legal & Policies", to: "/legal", icon: FileText },
] as const;

export default function Account() {
  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const { user, signOut } = useAuth();
  const { profile, updateProfile } = useProfile();
  const navigate = useNavigate();
  const { toast } = useToast();
  const [savedPortfolioPublic, setPortfolioPublic] = useState<boolean | null>(null);
  const [savingPrivacy, setSavingPrivacy] = useState(false);

  const portfolioPublic =
    savedPortfolioPublic ?? Boolean(profile?.portfolio_public ?? true);

  const handleSignOut = async () => {
    await signOut();
    navigate("/auth");
  };
  const getInitials = (name: string) =>
    name
      .split(" ")
      .map((n) => n[0])
      .join("")
      .toUpperCase()
      .slice(0, 2);
  const isPremium =
    profile?.subscription_plan === "premium" ||
    profile?.subscription_plan === "premium_plus";

  return (
    <div className="min-h-screen bg-background pb-24">
      <TopBar
        title="Profile"
        showSearch={false}
        showNotifications
        showWidgetSettings
        onWidgetSettingsClick={() => navigate("/settings")}
      />

      <div className="px-4 pt-5 space-y-6">
        {/* ── IDENTITY — flat canvas ── */}
        <div className="flex items-center gap-4 border-b border-border/60 pb-5">
          <Avatar className="h-14 w-14">
            <AvatarImage
              src={profile?.avatar_url || ""}
              className="object-cover"
            />
            <AvatarFallback className="bg-primary/12 text-primary text-base font-bold">
              {profile?.full_name ? (
                getInitials(profile.full_name)
              ) : (
                <User className="h-5 w-5" />
              )}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <h2 className="text-base font-bold truncate">
                {profile?.full_name || user?.email?.split("@")[0] || "Guest"}
              </h2>
              {isPremium && (
                <Badge className="h-4 px-1.5 text-[0.5625rem] brand-active border-0">
                  <Crown className="h-2.5 w-2.5 mr-0.5" />
                  {profile?.subscription_plan === "premium_plus"
                    ? "Premium Plus"
                    : "Premium"}
                </Badge>
              )}
            </div>
            <p className="text-xs text-muted-foreground truncate">
              {user?.email}
            </p>
            <button
              type="button"
              onClick={() => setEditProfileOpen(true)}
              className="mt-1 text-xs font-semibold text-primary underline underline-offset-2"
              data-small-target
            >
              Edit profile
            </button>
          </div>
        </div>

        <EditProfileDialog
          open={editProfileOpen}
          onOpenChange={setEditProfileOpen}
        />

        {/* ── PLAN — flat hairline row ── */}
        <section className="border-b border-border/60 pb-5">
          <p className="section-eyebrow mb-2">Membership</p>
          <button
            type="button"
            data-small-target
            onClick={() => navigate("/upgrade")}
            className="w-full flex items-center justify-between gap-3 py-2 text-left transition-colors active:bg-muted/25"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span
                className={`h-9 w-9 rounded-full flex items-center justify-center shrink-0 ${
                  isPremium
                    ? "bg-primary text-primary-foreground"
                    : "bg-primary/12 text-primary"
                }`}
              >
                {isPremium ? (
                  <Crown className="h-4 w-4" />
                ) : (
                  <Sparkles className="h-4 w-4" />
                )}
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold">
                  {isPremium
                    ? profile?.subscription_plan === "premium_plus"
                      ? "Premium Plus"
                      : "Premium"
                    : "Free Plan"}
                </p>
                <p className="text-[0.6875rem] text-muted-foreground truncate">
                  {profile?.subscription_plan === "premium_plus"
                    ? "Full Engine, expanded research and workspace tools"
                    : isPremium
                      ? "Expanded research, company Engine and long-form posts"
                      : "Upgrade for expanded research and Engine tools"}
                </p>
              </div>
            </div>
            <span className="inline-flex items-center gap-0.5 text-xs font-bold text-primary shrink-0 whitespace-nowrap">
              {isPremium ? "Manage" : "Upgrade"}
              <ChevronRight className="h-3.5 w-3.5" />
            </span>
          </button>
        </section>

        {/* ── MY INVESTING HUB ── */}
        <section className="border-b border-border/60 pb-2">
          <p className="section-eyebrow mb-1.5">My Investing Hub</p>
          <div className="divide-y divide-border/50">
            {HUB_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.to}
                  type="button"
                  onClick={() => navigate(item.to)}
                  className="flex w-full items-center justify-between gap-3 py-3 text-left transition-colors active:bg-muted/25"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                      <Icon className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold leading-tight">
                        {item.label}
                      </p>
                      <p className="text-[0.6875rem] text-muted-foreground truncate mt-0.5">
                        {item.detail}
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                </button>
              );
            })}
          </div>
        </section>

        {/* ── APPEARANCE ── */}
        <section className="border-b border-border/60 pb-5">
          <p className="section-eyebrow mb-3">Appearance</p>
          <div className="space-y-4">
            <div className="flex flex-col gap-2.5">
              <div>
                <p className="text-sm font-medium">Theme</p>
                <p className="text-[0.6875rem] text-muted-foreground">
                  Light, Dark, or AMOLED for OLED screens
                </p>
              </div>
              <ThemeToggle />
            </div>
            <div className="hairline-t pt-4">
              <FontSizeControl />
            </div>
          </div>
        </section>

        {/* ── PRIVACY ── */}
        <section className="border-b border-border/60 pb-5">
          <p className="section-eyebrow mb-3">Privacy</p>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              {portfolioPublic ? (
                <Eye className="h-4 w-4 text-primary" />
              ) : (
                <EyeOff className="h-4 w-4 text-muted-foreground" />
              )}
              <div>
                <p className="text-sm font-medium">Portfolio visibility</p>
                <p className="text-[0.6875rem] text-muted-foreground">
                  {portfolioPublic
                    ? "Public — visible on your profile"
                    : "Private — only you"}
                </p>
              </div>
            </div>
            <Switch
              checked={portfolioPublic}
              disabled={savingPrivacy}
              onCheckedChange={async (checked) => {
                setSavingPrivacy(true);
                try {
                  const result = await updateProfile({
                    portfolio_public: checked,
                  });
                  if (result.error) {
                    toast({
                      title: "Privacy setting not saved",
                      description:
                        "Your portfolio visibility has not changed. Please try again.",
                      variant: "destructive",
                    });
                    return;
                  }
                  setPortfolioPublic(checked);
                  toast({
                    title: checked ? "Portfolio public" : "Portfolio private",
                  });
                } finally {
                  setSavingPrivacy(false);
                }
              }}
            />
          </div>
        </section>

        {/* ── HELP & SUPPORT ── */}
        <section className="border-b border-border/60 pb-2">
          <p className="section-eyebrow mb-1.5">Settings &amp; Support</p>
          <div className="divide-y divide-border/50">
            {SUPPORT_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.to}
                  type="button"
                  onClick={() => navigate(item.to)}
                  className="flex w-full items-center justify-between gap-3 py-3 text-left transition-colors active:bg-muted/25"
                >
                  <div className="flex items-center gap-3">
                    <Icon className="h-4 w-4 text-muted-foreground" />
                    <span className="text-sm font-medium">{item.label}</span>
                  </div>
                  <ChevronRight className="h-4 w-4 text-muted-foreground" />
                </button>
              );
            })}
          </div>
        </section>

        <Button
          variant="ghost"
          className="w-full h-11 text-destructive hover:text-destructive hover:bg-destructive/10"
          onClick={handleSignOut}
        >
          <LogOut className="h-4 w-4 mr-2" />
          Sign out
        </Button>

        <p className="text-center text-[0.625rem] text-muted-foreground pb-4">
          Continua · v1.0
        </p>
      </div>
    </div>
  );
}
