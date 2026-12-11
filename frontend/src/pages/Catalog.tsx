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
  const [placeFilter, setPlaceFilter] = useState("");
  const [confFilter, setConfFilter] = useState("");
  const { data: detections, loading, error } = usePoll(
    () => backend.detections({ limit: 500 }),
    3000,
  );

      // Text filter: show only detections whose label matches
  const filtered: Detection[] =
    detections && query.trim()
      ? detections.filter((d) =>
          d.label.toLowerCase().includes(query.toLowerCase()),
        )
      : detections ?? [];

  // Place filter: show only detections in the selected zone (empty = all)
  const placeFiltered: Detection[] =
    placeFilter.trim()
      ? filtered.filter((d) => d.zone?.toLowerCase().includes(placeFilter.toLowerCase()))
      : filtered;

  // Confidence filter: show only detections matching the selected confidence level
  const confNum: Detection[] =
    confFilter
      ? placeFiltered.filter((d) => {
          const c = d.confidence;
          if (c == null) return false;
          return confFilter === "high"
            ? c >= 0.7
            : confFilter === "medium"
            ? c >= 0.3 && c < 0.7
            : c < 0.3;
        })
      : placeFiltered;

  const searchConf = confFilter ? confNum : placeFiltered;

  const grouped = searchConf.reduce<Record<string, Detection[]>>(
    (acc, d) => {
      const key = d.zone ?? "(no place)";
      if (!acc[key]) acc[key] = [];
      acc[key].push(d);
      return acc;
    },
    {},
  );

  const zones = Object.keys(grouped).sort();

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <div className="flex flex-1 items-center gap-2 border-soft bg-coal px-3 py-2">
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
        <div className="flex items-center gap-2 border-soft bg-coal px-3 py-2">
          <Search className="shrink-0 text-ash" size={16} />
          <select
            value={placeFilter}
            onChange={(e) => setPlaceFilter(e.target.value)}
            className={cn(
              "flex-1 bg-transparent py-1.5 text-sm text-bone placeholder:text-ash/70 outline-none focus:border-signal focus:text-bone",
            )}
          >
            <option value="">All places</option>
            {zones.map((z) => (
              <option key={z} value={z}>
                {z}
              </option>
            ))}
          </select>
        </div>
        <div className="flex items-center gap-2 border-soft bg-coal px-3 py-2">
          <Search className="shrink-0 text-ash" size={16} />
          <select
            value={confFilter}
            onChange={(e) => setConfFilter(e.target.value)}
            className={cn(
              "flex-1 bg-transparent py-1.5 text-sm text-bone placeholder:text-ash/70 outline-none focus:border-signal focus:text-bone",
            )}
          >
            <option value="">All confidence</option>
            <option value="high">High (over 70%)</option>
            <option value="medium">Medium (30-70%)</option>
            <option value="low">Low (under 30%)</option>
          </select>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-16">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-signal/40 border-t-signal" />
        </div>
      ) : error ? (
        <Panel title="Sightings" icon={<Boxes />}>
          <div className="flex items-center gap-3 rounded-lg border-soft bg-coal p-4 text-sm text-[color:var(--text)]">
            <span className="font-semibold text-bone">Could not load sightings.</span>
            <span className="text-ash/80">{error.message}</span>
          </div>
        </Panel>
      ) : zones.length === 0 ? (
        <NeoEmpty
          icon={<Boxes />}
          title="No sightings yet"
          description="Detections will appear here as the detector finds objects. Use filters to narrow the list."
        />
      ) : (
        <Panel title="Sightings" icon={<Boxes />}>
          <div className="space-y-6">
            {zones.map((zone) => {
              const items = grouped[zone];
              if (!items) return null;
              const newest = items[0];
              const oldest = items[items.length - 1];
              const newestTime = newest?.timestamp
                ? new Date(newest.timestamp).toLocaleString()
                : "unknown";
              const oldestTime = oldest?.timestamp
                ? new Date(oldest.timestamp).toLocaleString()
                : "unknown";

              return (
                <section key={zone} className="space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <LabelChip label={zone} />
                    <div className="text-[11px] text-ash">
                      {items.length} detections&emsp;|&emsp;
                      {newestTime} → {oldestTime}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    {items
                      .slice(0, 30)
                      .map((d) => (
                        <DetectionRow
                          key={d.id}
                          d={d}
                        />
                      ))}
                    {items.length > 30 && (
                      <div className="px-4 py-1.5 text-center text-[11px] text-ash">
                        +{items.length - 30} more
                      </div>
                    )}
                  </div>
                </section>
              );
            })}
          </div>
        </Panel>
      )}
    </div>
  );
}