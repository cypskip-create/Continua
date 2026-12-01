import type { ReactNode } from "react";
import { ChevronRight, X, Zap } from "lucide-react";
import { DetailEvidence } from "./DetailEvidence";
import { Dialog, DialogContent, DialogTitle, DialogDescription, DialogClose } from "@/components/ui/dialog";

export function FundamentalDetail({
  title,
  symbol,
  currency,
  open,
  onOpenChange,
  children,
}: {
  title: string;
  symbol: string;
  currency: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent fullScreen hideClose className="fundamental-detail block p-0 bg-background">
        <header className="research-detail-header sticky top-0 z-30 bg-background/95 backdrop-blur-xl border-b border-border/70 px-4 py-3 pr-16">
          <div className="mx-auto max-w-3xl">
            <p className="mb-1 inline-flex items-center gap-1.5 text-[0.6875rem] font-semibold uppercase tracking-wider text-primary">
              <Zap className="h-3 w-3" />
              Continua Engine · Company research
            </p>
            <DialogTitle className="text-base font-bold tracking-tight">{title}</DialogTitle>
            <DialogDescription className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
              <span className="rounded bg-primary/12 px-1.5 py-0.5 font-semibold text-primary">
                {symbol}
              </span>
              <span>{currency}</span>
              <span>·</span>
              <span>Sourced company research</span>
            </DialogDescription>
          </div>
          <DialogClose
            aria-label="Close"
            className="absolute right-3 top-3 grid h-9 w-9 place-items-center rounded-full bg-muted/80 text-foreground hover:bg-muted transition-colors"
          >
            <X className="h-4 w-4" />
          </DialogClose>
        </header>
        <div className="research-detail-body mx-auto max-w-3xl px-4 pb-16 space-y-2">
          {children}
          {open && <DetailEvidence key={symbol} symbol={symbol} title={title} />}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function FundamentalHeading({
  title,
  onOpen,
  label,
}: {
  title: string;
  onOpen?: () => void;
  label?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <h3 className="text-base font-bold tracking-tight">{title}</h3>
      {onOpen && (
        <button
          type="button"
          onClick={onOpen}
          aria-label={label ?? `Open ${title.toLowerCase()} detail`}
          className="inline-flex shrink-0 items-center gap-1 rounded-full bg-primary/12 px-3 py-1.5 text-xs font-semibold text-primary transition-colors hover:bg-primary/20 active:scale-[0.98]"
        >
          <span>{label ?? "Details"}</span>
          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
