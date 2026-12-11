import { useState } from "react";
import { imageUrl } from "@/ambient/api";
import { useBackend } from "@/ambient/use-backend";
import { usePoll } from "@/hooks/use-poll";
import { cn } from "@/lib/utils";
import { formatDateTime } from "@/lib/format";
import { Panel, NeoEmpty, ZoneTrail, LabelChip } from "@/components/ambient";
import { Search, ScrollText, Minus } from "lucide-react";
import type { AppearanceQuery } from "@/ambient/types";

export function Diary() {
  const { backend } = useBackend();
  const [label, setLabel] = useState("");
  const [activeOnly, setActiveOnly] = useState(false);

  const query: AppearanceQuery = {
    label: label || undefined,
    active: activeOnly || undefined,
    limit: 120,
  };

  const { data: appearances, loading, error } = usePoll(
    () => backend.appearances(query),
    3000,
    JSON.stringify(query),
  );
  const { data: latestImages } = usePoll<Record<string, string>>(
    () => backend.latestImages(),
    20_000,
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex flex-1 items-center gap-2 border-soft bg-coal px-3 py-2">
          <Search className="shrink-0 text-ash" size={16} />
          <input
            type="search"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Filter by object…"
            className={cn(
              "flex-1 bg-transparent py-1.5 text-sm text-bone placeholder:text-ash/70 outline-none focus:border-acid focus:text-bone",
            )}
          />
        </div>
        <button
          type="button"
          onClick={() => setActiveOnly((v) => !v)}
          aria-pressed={activeOnly}
          className={cn(
            "flex items-center gap-2 border-soft bg-coal px-3 py-1.5 text-[11px] text-[color:var(--text)] hover:bg-secondary transition-all",
            activeOnly && "text-[color:var(--text-accent)]",
          )}
        >
          <Minus className="size-3.5" />
          Active only
        </button>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-16">
          <div className="h-8 w-8 animate-spin rounded-full border-soft/40 border-t-acid" />
        </div>
      ) : error ? (
        <Panel title="Movement diary" icon={<ScrollText />}>
          <div className="flex items-center gap-3 rounded-lg border-soft bg-coal p-4 text-sm text-[color:var(--text)]">
            <span className="font-semibold text-bone">Could not load diary.</span>
            <span className="text-ash/80">{error.message}</span>
          </div>
        </Panel>
      ) : !appearances || appearances.length === 0 ? (
        <NeoEmpty
          icon={<ScrollText />}
          title="No appearances yet"
          description={
            label || activeOnly
              ? "Try adjusting the filters."
              : "Object visits will appear here as they move through the room."
          }
        />
      ) : (
        <Panel title="Movement diary" icon={<ScrollText />}>
          <div className="max-h-[600px] overflow-y-auto neo-panel space-y-3">
            {appearances.map((a, i) => (
              <div
                key={`${a.label}-${a.first_seen}-${a.last_seen}-${i}`}
                className="flex items-start gap-4 border-soft/50 rounded-md bg-coal/60 px-4 py-3 last:border-b-0"
              >
                {imageUrl(latestImages?.[a.label]) && (
                  <img
                    src={imageUrl(latestImages?.[a.label])}
                    alt={`Latest view of ${a.label}`}
                    loading="lazy"
                    className="hidden h-16 w-24 shrink-0 rounded-md border-soft object-cover sm:block"
                  />
                )}
                <div className="shrink-0 pt-1">
                  <LabelChip label={a.label} />
                </div>
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex items-center gap-2 text-[11px] font-mono text-ash">
                    <span>{formatDateTime(a.first_seen)}</span>
                    <span className="text-ash/60">→</span>
                    <span>{formatDateTime(a.last_seen)}</span>
                  </div>
                  <ZoneTrail
                    from={a.zone_first}
                    to={a.zone_last}
                    className="text-sm"
                  />
                  <div className="flex items-center gap-4 text-[11px] text-ash">
                    <span className="flex items-center gap-1">
                      <span className="tnum">
                        {a.times_seen}×
                      </span>
                      <span className="text-ash/70">seen</span>
                    </span>
                    {a.avg_conf != null && (
                      <span className="flex items-center gap-1">
                        <span className="tnum">
                          {Math.round(a.avg_conf * 100)}%
                        </span>
                        <span className="text-ash/70">avg conf</span>
                      </span>
                    )}
                    <span
                      className={cn(
                        "flex items-center gap-1 font-semibold uppercase tracking-wide",
                        a.left_at == null
                          ? "text-acid"
                          : "text-ash",
                      )}
                    >
                      {a.left_at == null ? "still here" : `left ${formatDateTime(a.left_at)}`}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </Panel>
      )}
    </div>
  );
}
