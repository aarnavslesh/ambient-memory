import { useState } from "react";
import { useBackend } from "@/ambient/use-backend";
import { usePoll } from "@/hooks/use-poll";
import { cn } from "@/lib/utils";
import { Panel, NeoEmpty, LabelChip, DetectionRow } from "@/components/ambient";
import { Search, Boxes } from "lucide-react";
import type { Detection } from "@/ambient/types";

export function Catalog() {
  const { backend } = useBackend();
  const [query, setQuery] = useState("");
  const { data: detections, loading, error } = usePoll(
    () => backend.detections({ limit: 200 }),
    2500,
  );

  const filtered: Detection[] =
    detections && query.trim()
      ? detections.filter((d) =>
          d.label.toLowerCase().includes(query.toLowerCase()),
        )
      : detections ?? [];

  const grouped = filtered.reduce<
    Record<string, Detection[]>
  >((acc, d) => {
    const key = d.label;
    if (!acc[key]) acc[key] = [];
    acc[key].push(d);
    return acc;
  }, {});

  const labels = Object.keys(grouped).sort();

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <div className="flex flex-1 items-center gap-2 border-2 border-black bg-coal px-3 py-2">
          <Search className="shrink-0 text-ash" size={16} />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by label…"
            className={cn(
              "flex-1 bg-transparent py-1.5 text-sm text-bone placeholder:text-ash/70 outline-none focus:border-signal focus:text-bone",
            )}
          />
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-16">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-signal/40 border-t-signal" />
        </div>
      ) : error ? (
        <Panel title="Catalog" icon={<Boxes />}>
          <div className="flex items-center gap-3 rounded-lg border-2 border-black bg-coal p-4 text-sm text-ash">
            <span className="font-semibold text-bone">Could not load catalog.</span>
            <span className="text-ash/80">
              {error.message}
            </span>
          </div>
        </Panel>
      ) : labels.length === 0 ? (
        <NeoEmpty
          icon={<Boxes />}
          title={query ? "No matches" : "Catalog is empty"}
          description={
            query
              ? `Nothing matches "${query}".`
              : "Detections will appear here as the detector finds objects, grouped by label."
          }
        />
      ) : (
        <Panel title="Catalog" icon={<Boxes />}>
          <div className="space-y-6">
            {labels.map((label) => (
              <section key={label} className="space-y-2">
                <div className="flex items-center gap-2">
                  <LabelChip label={label} />
                  <span className="tnum text-[11px] text-ash">
                    {grouped[label].length}
                  </span>
                </div>
                <div className="ml-4 border-l-2 border-black/50 space-y-1">
                  {grouped[label].slice(0, 40).map((d) => (
                    <DetectionRow key={d.id} d={d} />
                  ))}
                  {grouped[label].length > 40 && (
                    <div className="px-4 py-1.5 text-center text-[11px] font-semibold uppercase tracking-wide text-ash">
                      +{grouped[label].length - 40} more
                    </div>
                  )}
                </div>
              </section>
            ))}
          </div>
        </Panel>
      )}
    </div>
  );
}
