import { Moon, Sun } from "lucide-react";
import { useTheme, Theme } from "./ThemeProvider";
import { cn } from "@/lib/utils";

const options: { value: Theme; label: string; icon: typeof Sun }[] = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
];

export function ThemeToggle() {
  const { theme, setTheme } = useTheme();

  return (
    <div
      className="grid w-full grid-cols-2 gap-1 rounded-full bg-muted p-1 border border-border/60"
      role="group"
      aria-label="Theme"
    >
      {options.map((opt) => {
        const active = theme === opt.value || (theme === "system" && opt.value === "dark" && typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches) || (theme === "system" && opt.value === "light" && typeof window !== "undefined" && !window.matchMedia("(prefers-color-scheme: dark)").matches);
        const Icon = opt.icon;
        return (
          <button
            key={opt.value}
            type="button"
            data-small-target
            onClick={() => setTheme(opt.value)}
            className={cn(
              "flex min-w-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3 py-2 text-sm font-medium transition-colors",
              active ? "contrast-active" : "text-muted-foreground hover:text-foreground"
            )}
            aria-pressed={active}
          >
            <Icon className="h-3.5 w-3.5 shrink-0" />
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
