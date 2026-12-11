import { useState, useMemo } from "react";
import { useBackend } from "@/ambient/use-backend";
import { usePoll } from "@/hooks/use-poll";
import { cn } from "@/lib/utils";
import { formatDateTime } from "@/lib/format";
import {
  Panel,
  NeoEmpty,
  LabelChip,
  StatusPill,
} from "@/components/ambient";
import { Button } from "@/components/ui/button";
import {
  MapPin,
  RefreshCw,
  Sparkles,
  Search,
  ChevronDown,
  ChevronRight,
  HelpCircle,
  Zap,
} from "lucide-react";
import type { Hotzone, RoomHotzone } from "@/ambient/types";
import {
  readCurrentRoom,
  writeCurrentRoom,
  imageUrl,
} from "@/ambient/api";

const PRONOUNS: Record<string, string> = {
  phone: "your phone",
  laptop: "your laptop",
  charger: "your charger",
  bottle: "your bottle",
  book: "your book",
  glasses: "your glasses",
  keys: "your keys",
  wallet: "your wallet",
};

function labelPronoun(label: string): string {
  const key = label.toLowerCase();
  return PRONOUNS[key] ?? `the ${label.toLowerCase()}`;
}

function confidenceInsignia(class_: string): string {
  return class_ === "high" ? "acid" : class_ === "medium" ? "signal" : "ash";
}

function HotzoneRowMark({
  hotzone,
  rank,
  activeLabels,
}: {
  hotzone: Hotzone;
  rank: number;
  activeLabels: Set<string>;
}) {
  const isActive = activeLabels.has(hotzone.label.toLowerCase());
  const top = rank === 0;

  return (
    <div
      className={cn(
        "flex items-start gap-3 rounded-md border-soft/50 bg-coal/70 px-4 py-3",
        top && "border-acid/40 bg-coal",
        isActive && "ring-1 ring-acid/60",
      )}
    >
      <span
        className={cn(
          "shrink-0 tnum text-[11px] font-semibold text-[color:var(--text)] tracking-normal",
          top ? "text-acid" : "text-ash",
        )}
      >
        #{rank + 1}
      </span>
      <div className="shrink-0">
        <LabelChip label={hotzone.label} />
      </div>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-center gap-2 text-[11px] text-ash">
          <span className="font-semibold text-bone">{hotzone.zone}</span>
          <span className="text-ash/60">·</span>
          <span className="tnum">{hotzone.sightings}×</span>
          <span className="text-ash/60">sightings</span>
          {hotzone.avg_conf != null && (
            <>
              <span className="text-ash/60">·</span>
              <span className="tnum">{Math.round(hotzone.avg_conf * 100)}%</span>
              <span className="text-ash/60">avg conf</span>
            </>
          )}
        </div>
        {hotzone.last_seen && (
          <div className="flex items-center gap-2 text-[10px] font-mono text-ash/70">
            <span>last seen {formatDateTime(hotzone.last_seen)}</span>
          </div>
        )}
        {hotzone.typical_box && (
          <div className="flex items-center gap-2 text-[10px] text-ash/70">
            <span>typical footprint</span>
            <span className="tnum">
              ({hotzone.typical_box[0]},{hotzone.typical_box[1]})–
              ({hotzone.typical_box[2]},{hotzone.typical_box[3]})
            </span>
          </div>
        )}
      </div>
      {isActive && (
        <span className="shrink-0 mt-0.5 flex size-2">
          <span className="absolute inline-flex h-full w-full animate-pulse rounded-full bg-acid opacity-60" />
          <span className="relative inline-flex size-2 rounded-full bg-acid" />
        </span>
      )}
    </div>
  );
}

function HeatmapLegend() {
  return (
    <div className="flex flex-wrap items-center gap-3 border-t-2 border-black/50 pt-3 text-[11px] text-ash">
      <span className="flex items-center gap-1.5 font-semibold text-[color:var(--text)]">
        <Sparkles className="size-3.5" />
        Heatmap
      </span>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="tnum text-ash/60">fewer</span>
        <div className="flex gap-0.5">
          {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => (
            <span
              key={i}
              className="size-3 rounded-md bg-[hsl(42_85%_52%)] opacity-30"
              style={{
                opacity: 0.15 + (i / 9) * 0.8,
              }}
            />
          ))}
        </div>
        <span className="tnum text-ash/60">more</span>
      </div>
      <div className="flex items-center gap-1.5 ml-auto">
        <span
          className={cn(
            "flex size-2 rounded-full",
            "bg-acd097 shadow-[2px_2px_0_0_rgba(0,0,0,0.55)]",
          )}
        />
        <span className="text-ash/70">named zone</span>
        <span className="ml-2 flex size-2 rounded-full bg-[#3a3226] shadow-[2px_2px_0_0_rgba(0,0,0,0.55)]" />
        <span className="text-ash/70">auto grid zone</span>
      </div>
    </div>
  );
}

function PredictionCard({
  prediction,
  onRoomChange,
}: {
  prediction: RoomHotzone;
  onRoomChange: (room: string | null) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const strengthColor = confidenceInsignia(prediction.confidence_class);

  const handleRoomClick = (room: string) => {
    if (!room) return;
    onRoomChange(room);
  };

  return (
    <div className="rounded-md border-soft bg-coal p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Sparkles
              className={cn(
                "size-4 shrink-0",
                strengthColor === "acid"
                  ? "text-acid"
                  : strengthColor === "signal"
                  ? "text-[#ffb454]"
                  : "text-ash",
              )}
            />
            <span
              className={cn(
                "text-sm font-bold tracking-tight",
                strengthColor === "acid"
                  ? "text-acid"
                  : strengthColor === "signal"
                  ? "text-[#ffb454]"
                  : "text-bone",
              )}
            >
              Where is it likely to be?
            </span>
            <span
              className={cn(
                "shrink-0 rounded-full border-2 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide",
                prediction.confidence_class === "high"
                  ? "border-soft bg-acid/10 text-[color:var(--text-accent)]"
                  : prediction.confidence_class === "medium"
                  ? "border-soft bg-primary/10 text-[color:var(--primary)]"
                  : "border-ash bg-ash/10 text-ash",
              )}
            >
              {prediction.confidence_class}
            </span>
          </div>

          <p className="mt-2 leading-snug text-bone">
            {prediction.not_visible_now ? (
              <>
                <span className="font-semibold text-acid">
                  {labelPronoun(prediction.label)}
                </span>{" "}
                isn't in the current view,{" "}
                <span className="font-semibold text-signal">
                  {prediction.likely_location}
                </span>{" "}
                —{" "}
                <span className="text-ash/80">it may have been left there.</span>
              </>
            ) : (
              <>
                <span className="font-semibold text-acid">
                  {labelPronoun(prediction.label)}
                </span>{" "}
                is currently visible in the frame,{" "}
                <span className="font-semibold text-signal">
                  {prediction.likely_location}
                </span>.
              </>
            )}
          </p>

          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-ash">
            {prediction.evidence.map((e, i) => (
              <span key={i} className="flex items-center gap-1">
                <span className="tnum">{e.startsWith("last seen ") ? `last seen ${formatDateTime(e.slice(10))}` : e}</span>
                {i < prediction.evidence.length - 1 && (
                  <span className="text-ash/50">·</span>
                )}
              </span>
            ))}
          </div>
        </div>

        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={() => setExpanded((v) => !v)}
          title={expanded ? "Show less" : "Show how this guess is made"}
          className="rounded-lg shrink-0"
        >
          {expanded ? (
            <ChevronDown className="size-3.5" />
          ) : (
            <ChevronRight className="size-3.5" />
          )}
        </Button>
      </div>

      {expanded && (
        <div className="mt-3 space-y-2 border-t-2 border-black/50 pt-3">
          <div className="flex items-start gap-2 text-[11px] text-ash">
            <HelpCircle className="size-3.5 shrink-0 mt-0.5 text-ash/70" />
            <div>
              <p className="text-ash/80 font-semibold text-[color:var(--text)]">
                How this guess is made
              </p>
              <p className="mt-1 leading-relaxed text-ash/80">
                This is a probabilistic guess built from where{" "}
                <span className="font-semibold text-bone">
                  {prediction.label}
                </span>{" "}
                has usually appeared in the past, weighted toward recent sightings.
                It is not a confirmed location — treat it as a lead, not a fact.
                In particular,{" "}
                <span className="font-semibold text-ash/60">
                  {prediction.not_visible_now
                    ? "the object is not currently visible, so this is just where it was last usually seen."
                    : "the object is visible now, so this is more of a 'usual spot' reminder than a new discovery."}
                </span>
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-[11px] font-semibold text-[color:var(--text)]">
              Current room
            </p>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => handleRoomClick(prediction.current_room ?? "")}
                disabled={!prediction.current_room}
                className={cn(
                  "rounded-md border-2 px-3 py-1.5 text-[11px] font-bold uppercase tracking-wide transition-all",
                  prediction.current_room
                    ? "border-soft bg-acid/10 text-[color:var(--text-accent)]"
                    : "border-black/50 bg-coal text-ash hover:border-black hover:text-bone",
                )}
              >
                {prediction.current_room ?? "not set"}
              </button>
              <button
                type="button"
                onClick={() => onRoomChange(null)}
                className="rounded-md border-soft/50 bg-coal px-3 py-1.5 text-[11px] font-bold text-[color:var(--text)] tracking-normal hover:border-gray-500 hover:text-[color:var(--text)] transition-all"
              >
                unset
              </button>
            </div>
            <p className="text-[10px] text-ash/70">
              Tell the app which room this camera is in right now, so the hotzone
              can name the room.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

function PhotoHeatmap({
  label,
  hotzones,
  activeLabels,
  photo,
}: {
  label: string;
  hotzones: Hotzone[];
  activeLabels: Set<string>;
  photo?: string;
}) {
  const isActive = activeLabels.has(label.toLowerCase());
  // Grid heat: sum weighted sightings by each zone's centre cell (3x3).
  const gridHeat = new Map<string, number>();
  for (const h of hotzones) {
    const cx = h.zone_x + h.zone_w / 2;
    const cy = h.zone_y + h.zone_h / 2;
    const col = Math.min(2, Math.max(0, Math.floor(cx * 3)));
    const row = Math.min(2, Math.max(0, Math.floor(cy * 3)));
    const key = row + "-" + col;
    gridHeat.set(key, (gridHeat.get(key) ?? 0) + h.weighted_sightings);
  }
  const gridMax = Math.max(...gridHeat.values(), 1);
  return (
    <div className="flex flex-col items-center gap-4">
      <div className="relative shrink-0 w-full max-w-[640px]">
        {photo ? (
          <>
            <img
              src={photo}
              alt={`Latest photo with ${label}`}
              loading="lazy"
              className="aspect-video w-full rounded-md border-soft"
            />
            <svg
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              className="absolute inset-0 h-full w-full"
              role="img"
              aria-label={"Zone heat over latest " + label + " photo"}
            >
              {/* 3x3 grid lines */}
              {[33.33, 66.66].map((v) => (
                <line key={"v" + v} x1={v} y1="0" x2={v} y2="100" stroke="hsl(42, 50%, 65%)" strokeWidth="0.7" strokeOpacity="0.7" />
              ))}
              {[33.33, 66.66].map((v) => (
                <line key={"h" + v} x1="0" y1={v} x2="100" y2={v} stroke="hsl(42, 50%, 65%)" strokeWidth="0.7" strokeOpacity="0.7" />
              ))}
              {/* Heat fill per grid cell */}
              {[0, 1, 2].flatMap((row) =>
                [0, 1, 2].map((col) => {
                  const heat = gridHeat.get(row + "-" + col) ?? 0;
                  const intensity = Math.min(1, heat / gridMax);
                  if (intensity <= 0) return null;
                  return (
                    <rect
                      key={"cell" + row + "-" + col}
                      x={col * 33.33}
                      y={row * 33.33}
                      width={33.33}
                      height={33.33}
                      fill="hsl(16, 90%, 55%)"
                      fillOpacity={intensity * 0.55}
                      className="transition-all duration-300"
                    >
                      <title>{"Grid " + row + "," + col + ": hot"}</title>
                    </rect>
                  );
                }),
              )}
              {/* Named zone rectangles */}
              {hotzones.map((h) => (
                <rect
                  key={h.zone}
                  x={h.zone_x * 100}
                  y={h.zone_y * 100}
                  width={h.zone_w * 100}
                  height={h.zone_h * 100}
                  fill="none"
                  stroke="hsl(42, 95%, 65%)"
                  strokeWidth="1.2"
                  strokeOpacity="0.95"
                  vectorEffect="non-scaling-stroke"
                >
                  <title>{h.zone + ": " + h.sightings + " sightings"}</title>
                </rect>
              ))}
            </svg>
            {isActive && (
              <span className="absolute right-2 top-2 flex size-2">
                <span className="absolute inline-flex h-full w-full animate-pulse rounded-full bg-acid opacity-60" />
                <span className="relative inline-flex size-2 rounded-full bg-acid" />
              </span>
            )}
          </>
        ) : (
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="aspect-video w-full rounded-md border-soft bg-coal"
            role="img"
            aria-label={"No photo yet for " + label}
          >
            <rect x="0" y="0" width="100" height="100" fill="transparent" />
            <text x="50" y="50" textAnchor="middle" dominantBaseline="middle" fontSize="20" fill="hsl(42, 50%, 65%)">No photo</text>
          </svg>
        )}
      </div>
      <div className="min-w-0 flex-1 space-y-1.5 text-[11px] text-ash">
        <p className="font-semibold text-[color:var(--text)]">
          Where {label.toLowerCase()} usually sits
        </p>
        <p className="text-ash/80">
          Red heat shows the 3x3 grid cells by sightings. Yellow outlines are the named zones. Bright means more sightings. Hover a zone for its count.
        </p>
        {photo && <p className="text-ash/70">Photo: latest detection snapshot</p>}
        <HeatmapLegend />
      </div>
    </div>
  );
}

export function Hotzones() {
  const { backend } = useBackend();

  const [room, setRoom] = useState<string | null>(readCurrentRoom);
  const [labelFilter, setLabelFilter] = useState("");
  const [showAllLabels, setShowAllLabels] = useState(false);
  const [revision, setRevision] = useState(0);

  // Bounded polling also picks up sighting corrections without a request loop.
  const { data: hotzones, loading, error } = usePoll(() => backend.hotzones(undefined, true), 15_000, String(revision));
  const { data: activeObjects } = usePoll(() => backend.activeNow(), 15_000, String(revision));
  const { data: roomsResponse } = usePoll(() => backend.rooms(), 60_000, String(revision));
  const { data: latestImages } = usePoll(() => backend.latestImages(), 20_000, String(revision));

  const errorMsg = error?.message ?? "Unknown error";

  const activeLabels = useMemo(
    () => new Set((activeObjects ?? []).map((a) => a.label.toLowerCase())),
    [activeObjects],
  );

  const allLabels = useMemo(() => {
    if (!hotzones) return [];
    const set = new Set<string>();
    for (const h of hotzones) set.add(h.label.toLowerCase());
    return Array.from(set).sort();
  }, [hotzones]);

  const focusedLabel = labelFilter.trim().toLowerCase();

  const labelsToShow = useMemo(() => {
    if (!hotzones) return [];
    if (!focusedLabel) {
      const labels = allLabels.slice(0, showAllLabels ? allLabels.length : 6);
      return labels;
    }
    return allLabels.filter((l) => l.includes(focusedLabel));
  }, [hotzones, allLabels, focusedLabel, showAllLabels]);

  const predictionLabel = labelsToShow.length === 1 && focusedLabel ? labelsToShow[0] : null;
  const { data: filteredPrediction } = usePoll(
    () => predictionLabel ? backend.roomHotzone(predictionLabel, room, true) : Promise.resolve(null),
    15_000,
    JSON.stringify([predictionLabel, room, revision]),
  );

  const changeRoom = (next: string | null) => {
    const roomToStore = next && next.trim() ? next.trim() : null;
    writeCurrentRoom(roomToStore);
    setRoom(roomToStore);
  };

  return (
    <div className="space-y-6">
      <StatusPill />

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-lg font-bold tracking-tight">Where is it?</h2>
          <span className="hidden text-[11px] font-mono uppercase tracking-[0.18em] text-ash sm:inline">
            heatzones
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShowAllLabels((v) => !v)}
            className="rounded-lg"
          >
            <Sparkles className="size-3.5 shrink-0" />
            {showAllLabels ? "Show fewer" : "Show all"}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={() => {
              setRoom(readCurrentRoom);
              setRevision((v) => v + 1);
            }}
            title="Refresh predictions"
            className="rounded-lg"
          >
            <RefreshCw className="size-3.5" />
          </Button>
        </div>
      </div>

      {/* Current-room control */}
      <Panel
        title="Current room"
        icon={<MapPin />}
        action={
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-mono uppercase tracking-[0.14em] text-ash">
              where the camera is now
            </span>
          </div>
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-ash">I'm in the</span>
          <select
            value={room ?? ""}
            onChange={(e) => changeRoom(e.target.value)}
            className={cn(
              "min-w-[160px] border-2 border-black bg-coal px-3 py-1.5 text-sm text-bone outline-none focus:border-acid focus:text-bone",
            )}
            aria-label="Current room"
          >
            <option value="">— not set —</option>
            {(roomsResponse?.rooms ?? []).map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
          <span className="text-sm text-ash">right now</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => changeRoom(null)}
            disabled={!room}
            className="rounded-lg"
          >
            unset
          </Button>
        </div>
        <p className="mt-2 text-[11px] text-ash">
          Hotzones are frame-relative by default — "bottom-right of the frame".
          Set the current room and they become room-relative — "kitchen ·
          bottom-right". This only affects how the hotzone panel phrases things;
          the underlying data is always the real detection history.
        </p>
      </Panel>

      {/* Filter */}
      <div className="flex items-center gap-2">
        <div className="flex flex-1 items-center gap-2 border-soft bg-coal px-3 py-2">
          <Search className="shrink-0 text-ash" size={16} />
          <input
            type="search"
            value={labelFilter}
            onChange={(e) => setLabelFilter(e.target.value)}
            placeholder="Find an object's hotzone…"
            className={cn(
              "flex-1 bg-transparent py-1.5 text-sm text-bone placeholder:text-ash/70 outline-none focus:border-acid focus:text-bone",
            )}
          />
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-16">
          <div className="h-8 w-8 animate-spin rounded-full border-soft/40 border-t-signal" />
        </div>
      ) : error ? (
        <Panel title="Where is it?" icon={<MapPin />}>
          <div className="flex items-center gap-3 rounded-lg border-soft bg-coal p-4 text-sm text-[color:var(--text)]">
            <span className="font-semibold text-bone">Could not load hotzones.</span>
            <span className="text-ash/80">{errorMsg}</span>
          </div>
        </Panel>
      ) : !hotzones || hotzones.length === 0 ? (
        <NeoEmpty
          icon={<Sparkles />}
          title="No hotzones yet"
          description="Detections will build up hotzones over time — the app learns where each object usually appears and can suggest where to look."
        />
      ) : (
        <div className="space-y-6">
          {/* Active now strip */}
          {activeObjects && activeObjects.length > 0 && (
            <Panel title="In the frame right now" icon={<Zap className="size-4" />}>
              <div className="flex flex-wrap gap-2">
                {(activeObjects ?? []).map((a) => (
                  <span
                    key={a.label}
                    className="inline-flex items-center gap-1.5 rounded-md border-soft/60 bg-acid/10 px-3 py-1.5 text-[11px] font-bold text-[color:var(--text-accent)] tracking-normal"
                  >
                    {a.label}
                    <span className="text-ash/70 font-normal">({a.zone})</span>
                  </span>
                ))}
              </div>
              <p className="mt-2 text-[11px] text-ash">
                Objects still visible in the current frame. If one of them is the
                object you're looking for, no guess needed — it's already here.
              </p>
            </Panel>
          )}

          {/* Prediction for the filtered object, if any */}
          {focusedLabel && labelsToShow.length === 1 && (
            <div className="space-y-3">
              {(() => {
                const prediction = filteredPrediction;
                if (!prediction) {
                  return (
                    <div className="flex items-center justify-center py-8 text-ash">
                      <RefreshCw className="size-5 animate-spin mr-2" />
                      <span>Building prediction…</span>
                    </div>
                  );
                }
                return (
                  <PredictionCard
                    prediction={prediction}
                    onRoomChange={changeRoom}
                  />
                );
              })()}
            </div>
          )}

          {/* Heatmaps + per-label hotzone rows */}
          <Panel title="Object heatzones" icon={<Sparkles className="size-4" />}>
            <div className="space-y-6">
              {labelsToShow.map((label) => {
                const labelHotzones = hotzones.filter(
                  (h) => h.label.toLowerCase() === label.toLowerCase(),
                );
                if (labelHotzones.length === 0) return null;
                return (
                  <section key={label} className="space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <LabelChip label={label} />
                      <span className="text-[11px] text-ash">
                        {labelHotzones[0].sightings} total sightings across{" "}
                        {new Set(labelHotzones.map((h) => h.zone)).size} zones
                      </span>
                    </div>

                    <PhotoHeatmap
                      label={label}
                      hotzones={labelHotzones}
                      activeLabels={activeLabels}
                      photo={imageUrl(latestImages?.[label])}
                    />

                    <div className="space-y-1.5">
                      {labelHotzones.map((h, i) => (
                        <HotzoneRowMark
                          key={`${h.label}-${h.zone}`}
                          hotzone={h}
                          rank={i}
                          activeLabels={activeLabels}
                        />
                      ))}
                    </div>
                  </section>
                );
              })}
            </div>
          </Panel>

          {showAllLabels && labelsToShow.length < allLabels.length && (
            <div className="text-center text-[11px] text-ash">
              Showing {labelsToShow.length} of {allLabels.length} objects with
              hotzones. Toggle “Show all” to see the rest.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
