import { useBackend } from "@/ambient/use-backend";
import { usePoll } from "@/hooks/use-poll";
import {
  StatCard,
  Panel,
  DetectionRow,
  StatusPill,
  NeoEmpty,
} from "@/components/ambient";
import { Sparkles, Store, Eye, Bell } from "lucide-react";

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
          <h1 className="text-3xl font-semibold tracking-tight text-[var(--text)]">Live</h1>
          <p className="mt-2 text-[var(--text-muted)]">What the camera sees right now.</p>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <StatusPill />
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Total detections"
          value={stats?.total_detections ?? 0}
          sub="all time"
          icon={<Sparkles />}
          accent="signal"
        />
        <StatCard
          label="Unique objects"
          value={stats?.unique_objects ?? 0}
          sub="distinct labels"
          icon={<Store />}
          accent="acid"
        />
        <StatCard
          label="Most frequent"
          value={stats?.most_frequent ?? "—"}
          sub={
            stats && stats.most_frequent_count > 0
              ? `${stats.most_frequent_count} detections`
              : undefined
          }
          icon={<Eye />}
          accent="teal"
        />
        <StatCard
          label="Active now"
          value={activeCount}
          sub="in view right now"
          icon={<Bell />}
          accent="bone"
        />
      </div>

      <Panel title="Live detections" icon={<Sparkles />}>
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
            icon={<Sparkles />}
            title="Nothing detected yet"
            description="Objects in view will appear here as the detector finds them."
          />
        )}
      </Panel>
    </div>
  );
}
