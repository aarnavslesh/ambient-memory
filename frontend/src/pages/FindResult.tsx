import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Eye, History, Search, SearchX } from "lucide-react";
import { imageUrl } from "@/ambient/api";
import { useBackend } from "@/ambient/use-backend";
import type { Sighting } from "@/ambient/types";
import { BoxFrame } from "@/components/find/BoxFrame";
import { SightingActions } from "@/components/find/SightingActions";
import { NeoEmpty, Panel } from "@/components/ambient";
import { Button } from "@/components/ui/button";
import { useNow, usePoll } from "@/hooks/use-poll";
import { parseSearch } from "@/lib/search";
import { formatDateTime, relTime } from "@/lib/format";

export function FindResult({ history = false }: { history?: boolean }) {
  const { label = "" } = useParams();
  return <SearchView key={label} text={label} history={history} />;
}

function SearchView({ text, history }: { text: string; history: boolean }) {
  const { backend, source } = useBackend();
  const navigate = useNavigate();
  const [draft, setDraft] = useState(text);
  const [revision, setRevision] = useState(0);
  const [limit, setLimit] = useState(100);
  const now = useNow(15_000);
  const { data: zones, error: zoneError } = usePoll(() => backend.zones(), 30_000, source);
  const { data: latestImages } = usePoll<Record<string, string>>(() => backend.latestImages(), 20_000, source);
  const parsed = useMemo(() => parseSearch(text, (zones ?? []).map((z) => z.name)), [text, zones]);
  const { data, loading, error } = usePoll(
    () => zones && !parsed.error ? backend.find({ ...parsed.query, limit }) : Promise.resolve({ sightings: [], has_more: false }),
    5_000, JSON.stringify([source, parsed.query, parsed.error, zones != null, revision, limit]),
  );
  const rows = data?.sightings ?? [];
  const latestByLabel = new Map<string, Sighting>();
  for (const row of rows) if (!latestByLabel.has(row.label)) latestByLabel.set(row.label, row);
  const refresh = () => setRevision((v) => v + 1);
  const failure = error ?? zoneError;
  const busy = loading || zones == null;

  return <div className="space-y-6">
    <form className="flex gap-2" onSubmit={(e) => {
      e.preventDefault();
      if (draft.trim()) navigate(`/find/${encodeURIComponent(draft.trim())}`);
    }}>
      <label className="flex min-w-0 flex-1 items-center gap-2 rounded-md border-soft bg-coal px-3">
        <Search className="size-4 shrink-0 text-ash" />
        <input aria-label="Search memory" maxLength={200} value={draft} onChange={(e) => setDraft(e.target.value)}
          className="w-full bg-transparent py-3 outline-none" placeholder="mobile, keys yesterday, what was on my desk?" />
      </label>
      <Button type="submit" className="h-auto" disabled={!draft.trim()}>Search</Button>
    </form>
    <div className="space-y-2" aria-live="polite">
      <p className="text-sm text-ash">Looking for <strong className="text-bone">{parsed.query.label ?? "all objects"}</strong>
        {parsed.query.zone ? <> · at <strong className="text-bone">{parsed.query.zone}</strong></> : " · anywhere"}
        {parsed.dateLabel ? <> · <strong className="text-bone">{parsed.dateLabel}</strong> (your local time)</> : " · any time"}
      </p>
      {parsed.alias && <p className="text-xs text-acid">“{parsed.alias}” is searched as “{parsed.query.label}”.</p>}
    </div>
    {parsed.error ? <p role="alert" className="text-sm text-signal">{parsed.error}</p>
      : failure ? <Panel title="Search unavailable" icon={<SearchX />}>
        <p role="alert" className="text-sm text-ash">{failure.message}</p>
        <Button className="mt-3" variant="outline" onClick={refresh}>Try again</Button>
      </Panel>
      : busy ? <p role="status" className="py-10 text-center text-ash">Searching recorded sightings…</p>
      : rows.length === 0 ? <NeoEmpty icon={<SearchX />} title="No matching sightings"
        description="Nothing recorded matches these filters. Try another object, a saved zone name, or a wider date range." />
      : <>
        {!history && <div className="grid gap-4 md:grid-cols-2">
          {[...latestByLabel.values()].map((s) => <Panel key={`${source}:${s.label}`} title={s.label} icon={<Eye />}>
            <div className="space-y-3">
              {imageUrl(latestImages?.[s.label]) ? (
                <img
                  src={imageUrl(latestImages?.[s.label])}
                  alt={`Latest view of ${s.label}`}
                  loading="lazy"
                  className="aspect-video w-full rounded-md border-soft object-cover"
                />
              ) : (
                <BoxFrame zones={zones ?? []} box={s.box} highlightZone={s.zone} ariaLabel={`${s.label}: ${s.zone}`} />
              )}
              <p className="text-xl font-bold">{s.zone}</p>
              <p className="text-sm text-ash">
                {parsed.dateLabel ? "Recorded" : "Last recorded"} {relTime(s.timestamp, now)}
                <span className="block text-xs">{formatDateTime(s.timestamp)} · local time</span>
              </p>
              {s.active && !parsed.dateLabel && <p className="text-xs font-bold text-acid">Recently visible · visit still open</p>}
              {s.corrected ? <p className="text-xs text-acid">Corrected by you</p>
                : s.confidence != null && <p className="text-xs text-ash">{Math.round(s.confidence * 100)}% detection confidence</p>}
              <SightingActions sighting={s} zones={zones ?? []} onChange={refresh} />
            </div>
          </Panel>)}
        </div>}
        <details open={history} className="neo-panel p-4">
          <summary className="cursor-pointer text-sm font-bold">Matching observations · {rows.length}{data?.has_more ? "+" : ""}</summary>
          <p className="my-3 text-xs text-ash">Recorded detections and the latest measured position of each visit. Positions between observations are not inferred.</p>
          <div className="divide-y-2 divide-black/50">
            {rows.map((s) => <div key={`${source}:${s.kind}:${s.id}`} className="flex flex-wrap items-center justify-between gap-3 py-4">
              <div className="flex items-center gap-3">
                {imageUrl(latestImages?.[s.label]) && (
                  <img
                    src={imageUrl(latestImages?.[s.label])}
                    alt=""
                    loading="lazy"
                    className="hidden h-12 w-20 shrink-0 rounded border-soft object-cover sm:block"
                  />
                )}
                <div className="space-y-1">
                <p className="font-semibold">{s.label} · {s.zone}</p>
                <p className="text-xs text-ash">{formatDateTime(s.timestamp)} · {s.kind === "appearance" ? "latest visit position" : "detection"}{s.corrected ? " · corrected" : ""}</p>
                </div>
              </div>
              <SightingActions sighting={s} zones={zones ?? []} onChange={refresh} />
            </div>)}
          </div>
        </details>
        {data?.has_more && (limit < 500 ? <Button variant="outline" onClick={() => setLimit(500)}>Show up to 500 observations</Button>
          : <p className="text-sm text-ash">Showing the latest 500 matches. Add a date or place to narrow the search.</p>)}
        {!history && <Link className="inline-flex items-center gap-2 text-sm text-ash hover:text-bone" to={`/find/${encodeURIComponent(text)}/history`}>
          <History className="size-4" /> Open matching history
        </Link>}
      </>}
    <p className="text-xs text-ash">Try “where is my mobile?”, “keys yesterday”, “phone on my desk today”, or “what was on my desk?”</p>
  </div>;
}
