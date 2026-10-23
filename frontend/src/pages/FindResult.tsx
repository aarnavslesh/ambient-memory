import { useMemo, useState } from "react";
import { Link, useParams } from "react-router";
import { ArrowRight, Clock, Eye, History, MapPin, SearchX } from "lucide-react";

import { readCurrentRoom } from "@/ambient/api";
import { useBackend } from "@/ambient/use-backend";
import type { Appearance, Bbox, Detection, Hotzone } from "@/ambient/types";
import { BoxFrame } from "@/components/find/BoxFrame";
import { NeoEmpty, Panel } from "@/components/ambient";
import { StatusPill } from "@/components/ambient/StatusPill";
import { useNow, usePoll } from "@/hooks/use-poll";
import { labelColor } from "@/components/ambient/neo";
import { formatDateTime, relTime } from "@/lib/format";
import { locationPhrase } from "@/lib/zones";
import { cn } from "@/lib/utils";

/** After this long without a sighting, stop presenting the answer as fact. */
const STALE_MS = 2 * 60 * 60 * 1000;

interface Confidence {
  text: string;
  className: string;
}

function confidenceBadge(conf: number | null, visibleNow: boolean): Confidence | null {
  if (visibleNow) {
    return {
      text: "Visible right now",
      className: "bg-acid text-[#161009]",
    };
  }
  if (conf == null) return null;
  if (conf >= 0.65) return { text: "Seen clearly", className: "bg-acid text-[#161009]" };
  if (conf >= 0.4) return { text: "Partially visible", className: "bg-signal text-[#161009]" };
  return { text: "Unclear — treat as a hunch", className: "bg-coal text-ash" };
}

export function FindResult() {
  const { label = "" } = useParams();
  const term = label.trim();
  const { backend } = useBackend();
  const now = useNow(15_000);

  const { data: detections, error: detError } = usePoll<Detection[]>(
    () => backend.search(term),
    5_000,
  );
  const { data: appearances } = usePoll<Appearance[]>(
    () => backend.appearances({ label: term, merged: true, limit: 30 }),
    8_000,
  );
  const { data: hotzonesForLabel } = usePoll<Hotzone[]>(
    () => backend.hotzones(term),
    8_000,
  );
  const { data: hotAll } = usePoll<Hotzone[]>(() => backend.hotzones(), 20_000);
  const { data: zones } = usePoll(() => backend.zones(), 30_000);
  const { data: roomHotzone } = usePoll(() => backend.roomHotzone(term, readCurrentRoom()), 8_000);

  const [showExact, setShowExact] = useState(false);
  const [pickedZone, setPickedZone] = useState<string | null>(null);

  const zoneOptions = useMemo(() => {
    const seen = new Set<string>();
    const rows: Hotzone[] = [];
    for (const h of hotzonesForLabel ?? []) {
      if (!seen.has(h.zone)) {
        seen.add(h.zone);
        rows.push(h);
      }
    }
    return rows;
  }, [hotzonesForLabel]);

  const latest: Detection | undefined = detections?.[0];
  const lastSeenTs = latest?.timestamp ?? appearances?.[0]?.last_seen ?? null;
  const lastSeenRel = lastSeenTs ? relTime(lastSeenTs, now) : "";
  const stale =
    lastSeenTs != null &&
    Date.now() - new Date(lastSeenTs.replace(" ", "T") + "Z").getTime() > STALE_MS;

  const lastVisit: Appearance | undefined = appearances?.[0];
  const visibleNow = (lastVisit != null && lastVisit.left_at === null) ||
    roomHotzone?.not_visible_now === false;

  // Which box do we draw? The picked match's typical box, else the most recent
  // detection's box. Falls back to zone-rect highlight only.
  const activeZone = pickedZone ?? latest?.zone ?? zoneOptions[0]?.zone ?? null;
  const pickedRow = zoneOptions.find((h) => h.zone === activeZone) ?? null;
  const activeBox: Bbox | null = useMemo(() => {
    if (pickedRow?.typical_box) {
      const [x1, y1, x2, y2] = pickedRow.typical_box;
      return { x1, y1, x2, y2, frame_w: 1280, frame_h: 720 };
    }
    if (pickedZone) return null; // zone-highlight only
    if (latest?.box) return latest.box;
    return null;
  }, [pickedRow, pickedZone, latest?.box]);

  const locationZone = activeZone ?? lastVisit?.zone_last ?? null;
  const lastLocation = locationZone ? locationPhrase(locationZone) : null;

  const conf = latest?.confidence ?? lastVisit?.avg_conf ?? pickedRow?.avg_conf ?? null;
  const badge = confidenceBadge(conf, visibleNow);

  const multiMatch = zoneOptions.length > 1;

  if (!term) {
    return <NeoEmpty icon={<SearchX />} title="Nothing to search" description="Type a thing above." />;
  }

  const neverSeen = detections?.length === 0 && appearances?.length === 0 && hotzonesForLabel?.length === 0;
  const suggestions = useMemo(() => {
    const out: string[] = [];
    const seen = new Set<string>([term.toLowerCase()]);
    for (const h of hotAll ?? []) {
      if (!seen.has(h.label.toLowerCase())) {
        seen.add(h.label.toLowerCase());
        out.push(h.label);
      }
      if (out.length >= 8) break;
    }
    return out;
  }, [hotAll, term]);

  return (
    <div className="space-y-6">
      {/* Heading row */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className={cn(
            "truncate border-2 border-black px-3 py-1 text-sm font-bold uppercase tracking-wide rounded-md",
            labelColor(term),
          )}>
            {term}
          </span>
          <StatusPill />
        </div>
        <Link
          to={`/find/${encodeURIComponent(term)}/history`}
          className="flex shrink-0 items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-ash transition-colors hover:text-bone"
        >
          <History className="size-3.5" /> previous locations
        </Link>
      </div>

      {detError ? (
        <Panel title={`Search: ${term}`} icon={<MapPin />}>
          <div className="flex items-center gap-3 rounded-md border-2 border-black bg-coal p-4 text-sm text-ash">
            <span className="font-semibold text-bone">Could not search.</span>
            <span className="text-ash/80">{detError.message}</span>
          </div>
        </Panel>
      ) : neverSeen === true ? (
        /* Never seen: friendly empty state, not an error */
        <Panel title={`Search: ${term}`} icon={<SearchX />}>
          <div className="space-y-5 py-6 text-center">
            <p className="text-lg font-semibold text-bone">
              Nothing named “{term}” here.
            </p>
            <p className="mx-auto max-w-md text-sm text-ash">
              The room has never logged anything by that name. Try a different
              word, or pick from the things it has seen:
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              {suggestions.map((s) => (
                <Link
                  key={s}
                  to={`/find/${encodeURIComponent(s)}`}
                  className={cn(
                    "border-2 border-black px-3 py-1.5 text-xs font-bold uppercase tracking-wide rounded-md",
                    labelColor(s),
                  )}
                >
                  {s}
                </Link>
              ))}
            </div>
          </div>
        </Panel>
      ) : (
        <>
          {/* THE RESULT CARD */}
          <Panel
            title={`Result · ${term}`}
            icon={<Eye />}
            action={badge && (
              <span className={cn(
                "shrink-0 border-2 border-black px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.14em] rounded-md",
                badge.className,
              )}>
                {badge.text}
              </span>
            )}
          >
            <div className="grid gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
              {/* The "photo" */}
              <div className="space-y-3">
                <BoxFrame
                  zones={zones ?? []}
                  box={activeBox}
                  highlightZone={activeZone}
                  ariaLabel={`Where "${term}" was last seen`}
                  className="max-w-[520px]"
                />
                {multiMatch && (
                  <div className="space-y-1.5">
                    <p className="eyebrow">found in {zoneOptions.length} places — which one?</p>
                    <div className="flex flex-wrap gap-2">
                      {zoneOptions.map((z) => (
                        <button
                          key={z.zone}
                          type="button"
                          onClick={() => setPickedZone(z.zone === pickedZone ? null : z.zone)}
                          className={cn(
                            "border-2 border-black px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide rounded-md transition-all",
                            z.zone === activeZone
                              ? "bg-signal text-[#161009]"
                              : "bg-coal text-ash hover:text-bone",
                          )}
                        >
                          {z.zone} · {z.sightings}×
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* The words */}
              <div className="flex flex-col gap-5">
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => setShowExact((v) => !v)}
                    className="text-left"
                    title="Tap for the exact time"
                  >
                    <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-ash">last seen</p>
                    <p className="text-2xl font-bold tracking-tight text-bone">
                      {lastSeenRel || "no timestamp"}
                    </p>
                    {showExact && lastSeenTs && (
                      <p className="tnum mt-1 text-xs text-ash">{formatDateTime(lastSeenTs)} (UTC)</p>
                    )}
                  </button>
                </div>

                <div className="space-y-1.5">
                  <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-ash">where</p>
                  {lastLocation ? (
                    <p className="text-lg font-semibold text-bone">
                      {lastLocation.charAt(0).toUpperCase() + lastLocation.slice(1)}.
                    </p>
                  ) : (
                    <p className="text-sm text-ash">somewhere in the frame</p>
                  )}
                  {!visibleNow && roomHotzone?.likely_location && (
                    <p className="text-sm text-ash">
                      If it moved since then: {roomHotzone.likely_location}.
                    </p>
                  )}
                  {activeZone && roomHotzone == null && (
                    <p className="text-sm text-ash">
                      Best guess: {locationPhrase(activeZone)}.
                    </p>
                  )}
                </div>

                {stale && lastSeenRel && (
                  <div className="rounded-md border-2 border-black bg-[#26200a] px-4 py-3 text-sm text-signal">
                    It’s been a while — last seen {lastSeenRel}, so it may have moved.
                  </div>
                )}

                {!visibleNow && lastVisit?.zone_first && lastVisit?.zone_last &&
                  lastVisit.zone_first !== lastVisit.zone_last && (
                  <p className="text-xs text-ash">
                    It moved: {lastVisit.zone_first} → {lastVisit.zone_last}.
                  </p>
                )}

                <Link
                  to={`/find/${encodeURIComponent(term)}/history`}
                  className="mt-auto flex items-center justify-center gap-2 border-2 border-black bg-coal px-4 py-3 text-sm font-bold text-bone shadow-[2px_2px_0_0_rgba(0,0,0,0.55)] transition-all hover:translate-x-px hover:translate-y-px hover:shadow-none rounded-lg"
                >
                  Not here? See previous locations
                  <ArrowRight className="size-4" />
                </Link>
              </div>
            </div>
          </Panel>

          {/* Supporting evidence, kept secondary */}
          <Panel title="Where it usually lives" icon={<Clock />}>
            {zoneOptions.length === 0 ? (
              <p className="text-sm text-ash">Not enough history yet.</p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {zoneOptions.slice(0, 6).map((h) => (
                  <div key={h.zone} className="rounded-md border-2 border-black bg-coal p-3">
                    <p className="text-sm font-bold uppercase tracking-wide text-bone">{h.zone}</p>
                    <p className="tnum mt-1 text-[11px] text-ash">
                      {h.sightings}× visits
                      {h.last_seen ? ` · last ${relTime(h.last_seen, now)}` : ""}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </>
      )}
    </div>
  );
}
