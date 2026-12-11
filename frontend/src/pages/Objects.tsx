import { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { Boxes, Search, MapPin } from "lucide-react";

import { imageUrl } from "@/ambient/api";
import { useBackend } from "@/ambient/use-backend";
import type { Hotzone } from "@/ambient/types";
import { BoxFrame } from "@/components/find/BoxFrame";
import { Panel, StatusPill } from "@/components/ambient";
import { useNow, usePoll } from "@/hooks/use-poll";
import { relTime } from "@/lib/format";

interface ObjectCard {
  label: string;
  zone: string;
  lastSeen: string | null;
  visits: number;
  avgConf: number | null;
  typicalBox: Hotzone["typical_box"];
}

export function Objects() {
  const { backend } = useBackend();
  const navigate = useNavigate();
  const now = useNow(15_000);
  const [filter, setFilter] = useState("");

  const { data: hotzones, loading, error } = usePoll<Hotzone[]>(() => backend.hotzones(), 8_000);
  const { data: zones } = usePoll(() => backend.zones(), 30_000);
  const { data: latestImages } = usePoll<Record<string, string>>(() => backend.latestImages(), 20_000);

  const cards = useMemo<ObjectCard[]>(() => {
    const byLabel = new Map<string, ObjectCard>();
    for (const h of hotzones ?? []) {
      const existing = byLabel.get(h.label);
      // Rows are ranked per label, so the first sighted row is the top zone.
      if (!existing) {
        byLabel.set(h.label, {
          label: h.label,
          zone: h.zone,
          lastSeen: h.last_seen,
          visits: h.sightings,
          avgConf: h.avg_conf,
          typicalBox: h.typical_box,
        });
      } else {
        existing.visits += h.sightings;
        if (h.last_seen && (!existing.lastSeen || h.last_seen > existing.lastSeen)) {
          existing.lastSeen = h.last_seen;
        }
      }
    }
    const list = [...byLabel.values()];
    list.sort((a, b) => (b.lastSeen ?? "").localeCompare(a.lastSeen ?? ""));
    const q = filter.trim().toLowerCase();
    return q ? list.filter((c) => c.label.toLowerCase().includes(q)) : list;
  }, [hotzones, filter]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h2 className="text-lg font-bold tracking-tight">My objects</h2>
          <StatusPill />
        </div>
        <label className="flex items-center gap-2 border-soft bg-coal px-3 py-2 rounded-md">
          <Search className="size-3.5 shrink-0 text-ash" />
          <input
            type="text"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="filter objects…"
            className="w-40 bg-transparent text-sm text-bone placeholder:text-ash/60 outline-none"
          />
        </label>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-16">
          <div className="h-8 w-8 animate-spin rounded-full border-soft/40 border-t-signal" />
        </div>
      ) : error ? (
        <Panel title="My objects" icon={<Boxes />}>
          <p className="text-sm text-ash">{error.message}</p>
        </Panel>
      ) : cards.length === 0 ? (
        <Panel title="My objects" icon={<Boxes />}>
          <p className="text-sm text-ash">
            {filter ? `No objects match “${filter}”.` : "The room hasn't tracked any objects yet."}
          </p>
        </Panel>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {cards.map((card) => {
            const photo = imageUrl(latestImages?.[card.label]);
            return (
            <button
              key={card.label}
              type="button"
              onClick={() => navigate(`/find/${encodeURIComponent(card.label)}`)}
              className="flex flex-col gap-3 border-soft bg-coal p-4 text-left transition-rounded hover:-translate-y-0.5 rounded-lg"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="truncate border-soft px-2 py-0.5 text-[10px] font-semibold text-[color:var(--text)] rounded-md tracking-normal">
                  {card.label}
                </span>
                <span className="tnum shrink-0 text-[11px] text-ash">{card.visits}×</span>
              </div>
              {photo ? (
                <img
                  src={photo}
                  alt={`Latest view of ${card.label}`}
                  loading="lazy"
                  className="aspect-video w-full rounded-md border-soft object-cover"
                />
              ) : (
                <BoxFrame
                  zones={zones ?? []}
                  box={card.typicalBox
                    ? { x1: card.typicalBox[0], y1: card.typicalBox[1], x2: card.typicalBox[2], y2: card.typicalBox[3], frame_w: 1280, frame_h: 720 }
                    : null}
                  highlightZone={card.zone}
                  ariaLabel={`Where ${card.label} is usually seen`}
                />
              )}
              <div className="flex items-center gap-2 text-xs text-bone">
                <MapPin className="size-3.5 shrink-0 text-acid" />
                <span className="truncate">{card.zone}</span>
              </div>
              <p className="text-[11px] text-ash">
                {card.lastSeen ? `Last seen ${relTime(card.lastSeen, now)}` : "No sighting time"}
                {card.avgConf != null ? ` · ${Math.round(card.avgConf * 100)}% avg confidence` : ""}
              </p>
            </button>
          );
          })}
        </div>
      )}
    </div>
  );
}