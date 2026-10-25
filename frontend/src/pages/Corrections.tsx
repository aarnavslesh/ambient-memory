import { useState } from "react";
import { Pencil } from "lucide-react";
import { useBackend } from "@/ambient/use-backend";
import { usePoll } from "@/hooks/use-poll";
import { Panel, NeoEmpty } from "@/components/ambient";
import { SightingActions } from "@/components/find/SightingActions";
import { formatDateTime } from "@/lib/format";

export function Corrections() {
  const { backend, source } = useBackend();
  const [revision, setRevision] = useState(0);
  const { data: rows, loading, error } = usePoll(() => backend.corrections(), 10_000, `${source}:${revision}`);
  const { data: zones } = usePoll(() => backend.zones(), 30_000, source);
  return <div className="space-y-6">
    <p className="text-sm text-ash">Your latest 500 corrections, including excluded sightings. Originals are preserved. Corrections improve remembered results; they do not retrain the detector.</p>
    {error ? <p role="alert">Could not load corrections: {error.message}</p>
      : loading ? <p role="status">Loading corrections…</p>
      : !rows?.length ? <NeoEmpty icon={<Pencil />} title="No corrections yet" description="Search for an object, then choose Correct sighting on a result." />
      : <Panel title="Your corrections" icon={<Pencil />}>
        <div className="divide-y-2 divide-black/50">{rows.map((s) => <div key={`${source}:${s.kind}:${s.id}`} className="space-y-3 py-4">
          <p className="font-semibold">{s.original_label} · {s.original_zone} → {s.dismissed ? "Excluded" : `${s.label} · ${s.zone}`}</p>
          <p className="text-xs text-ash">{formatDateTime(s.timestamp)} · {s.kind === "appearance" ? "visit" : "detection"}</p>
          <SightingActions sighting={s} zones={zones ?? []} onChange={() => setRevision((v) => v + 1)} />
        </div>)}</div>
      </Panel>}
  </div>;
}
