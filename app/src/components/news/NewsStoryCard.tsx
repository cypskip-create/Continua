import { Bookmark } from "lucide-react";
import { RollingNumber } from "@/components/shared/RollingNumber";
import { formatTimestamp } from "@/lib/formatTimestamp";
import type { NewsItem, Quote } from "@/api/types";

interface Props {
  compact?: boolean;
  item: NewsItem;
  onOpen: () => void;
  quotes?: Record<string, Quote>;
  onSymbolOpen?: (symbol: string) => void;
  saved?: boolean;
  onToggleSave?: (item: NewsItem) => void;
}

export function NewsStoryCard({
  item,
  onOpen,
  quotes = {},
  onSymbolOpen,
  compact = false,
  saved = false,
  onToggleSave,
}: Props) {
  if (compact) {
    return (
      <button
        type="button"
        onClick={onOpen}
        className="flex w-full items-start gap-3 border-b border-border/60 py-3 text-left transition-colors active:bg-muted/25"
      >
        <div className="min-w-0 flex-1">
          <h3 className="line-clamp-3 text-xs font-semibold leading-relaxed">
            {item.headline}
          </h3>
          <p className="mt-1 text-[0.625rem] text-muted-foreground">
            <span className="font-medium text-primary/90">{item.sourceName}</span>
            {" · "}
            {formatTimestamp(item.publishedAt)}
          </p>
        </div>
        {item.imageUrl && (
          <img
            src={item.imageUrl}
            alt=""
            loading="lazy"
            className="h-14 w-14 shrink-0 rounded-lg object-cover"
          />
        )}
      </button>
    );
  }

  return (
    <article
      role="button"
      tabIndex={0}
      data-small-target
      onClick={onOpen}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onOpen();
        }
      }}
      className="group block w-full cursor-pointer border-b border-border/60 py-3.5 text-left transition-colors active:bg-muted/20"
    >
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="mb-1 flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5 text-[0.6875rem]">
              <span className="truncate font-semibold text-primary">
                {item.sourceName}
              </span>
              <span className="text-muted-foreground/50">·</span>
              <span className="shrink-0 tabular-nums text-muted-foreground">
                {formatTimestamp(item.publishedAt)}
              </span>
            </div>
            {onToggleSave && (
              <button
                type="button"
                data-small-target
                aria-label={saved ? "Remove saved story" : "Save story"}
                onClick={(event) => {
                  event.stopPropagation();
                  onToggleSave(item);
                }}
                className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md transition-colors ${
                  saved
                    ? "text-primary"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Bookmark
                  className={`h-3.5 w-3.5 ${saved ? "fill-primary" : ""}`}
                />
              </button>
            )}
          </div>

          <h2 className="mb-1 line-clamp-3 text-[0.875rem] font-bold leading-snug tracking-tight text-foreground">
            {item.headline}
          </h2>

          {item.excerpt && (
            <p className="mb-2 line-clamp-2 text-[0.75rem] leading-relaxed text-muted-foreground">
              {item.excerpt}
            </p>
          )}
        </div>

        {item.imageUrl && (
          <img
            src={item.imageUrl}
            alt=""
            loading="lazy"
            className="mt-1 h-[4.5rem] w-[5.5rem] shrink-0 rounded-lg object-cover bg-muted/40"
          />
        )}
      </div>

      {item.symbols.length > 0 && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          {item.symbols.slice(0, 4).map((symbol) => {
            const quote = quotes[symbol.toUpperCase()];
            return (
              <button
                type="button"
                key={symbol}
                data-small-target
                onClick={(event) => {
                  event.stopPropagation();
                  onSymbolOpen?.(symbol);
                }}
                className="inline-flex items-center gap-1 rounded-md bg-muted/50 px-2 py-0.5 text-[0.65rem] font-semibold transition-colors hover:bg-primary/12"
              >
                <span className="text-foreground">${symbol}</span>
                {quote && (
                  <>
                    <span className="tabular-nums text-muted-foreground">
                      <RollingNumber value={quote.lastPrice.toFixed(2)} />
                    </span>
                    <span
                      className={`tabular-nums ${
                        quote.changePercent >= 0 ? "text-bull" : "text-bear"
                      }`}
                    >
                      {quote.changePercent >= 0 ? "+" : ""}
                      <RollingNumber value={quote.changePercent.toFixed(2)} />%
                    </span>
                  </>
                )}
              </button>
            );
          })}
        </div>
      )}
    </article>
  );
}
