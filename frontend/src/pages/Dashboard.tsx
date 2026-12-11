import { useBackend } from "@/ambient/use-backend";
import { usePoll } from "@/hooks/use-poll";
import { Panel, DetectionRow, NeoEmpty } from "@/components/ambient";

export function Dashboard() {
  const { backend } = useBackend();

  const { data: stats } = usePoll(
    () => backend.stats(),
    3000,
  );
  const { data: detections, loading: detsLoading } = usePoll(
    () => backend.detections({ limit: 50 }),
    2000,
  );
  // "Active now" is its own backend surface (active appearances), not a
  // derivative of the detections feed — /detections rows carry no zone.
  const { data: activeNow } = usePoll(() => backend.activeNow(), 3000);

  const activeCount = activeNow?.length ?? 0;

  return (
    <div className="space-y-6">
      <div className="page-head">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-[var(--text)]">
            Live
          </h1>
          <p className="mt-2 text-[var(--text-muted)]">
            What the camera sees right now.
          </p>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <span className="text-[var(--text)] font-medium">Status</span>
      </div>

      <Panel title="Live detections">
        {detsLoading ? (
          <div className="flex items-center justify-center py-10">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-signal/40 border-t-signal" />
          </div>
        ) : detections && detections.length > 0 ? (
          <div className="max-h-[420px] overflow-y-auto neo-panel">
            {detections.map((d) => (
              <DetectionRow key={d.id} d={d} />
            ))}
          </div>
        ) : (
          <NeoEmpty
            title="Nothing detected yet"
            description="Objects in view will appear here as the detector finds them."
          />
        )}
      </Panel>

      <div className="panel stat-strip" role="region" aria-label="Statistics">
        <div className="stat-cell">
          <p className="eyebrow">Total detections</p>
          <p className="tnum" data-value={stats?.total_detections ?? 0}>
            {stats?.total_detections ?? 0}
          </p>
          <p className="mt-2 text-xs font-medium text-ash">all time</p>
        </div>
        <div className="stat-cell">
          <p className="eyebrow">Unique objects</p>
          <p className="tnum" data-value={stats?.unique_objects ?? 0}>
            {stats?.unique_objects ?? 0}
          </p>
          <p className="mt-2 text-xs font-medium text-ash">distinct labels</p>
        </div>
        <div className="stat-cell">
          <p className="eyebrow">Most frequent</p>
          <p className="tnum" data-value={stats?.most_frequent ?? 0}>
            {stats?.most_frequent ?? 0}
          </p>
          <p className="mt-2 text-xs font-medium text-ash">detections</p>
        </div>
        <div className="stat-cell">
          <p className="eyebrow">Active now</p>
          <p className="tnum" data-value={activeCount}>
            {activeCount}
          </p>
          <p className="mt-2 text-xs font-medium text-ash">in view right now</p>
        </div>
      </div>
    </div>
  );
}