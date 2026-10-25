import { FindResult } from "./FindResult";
import { parseSearch } from "@/lib/search";
import { useParams } from "react-router";
import { ArrowLeft, History, ScrollText } from "lucide-react";

import { useBackend } from "@/ambient/use-backend";
import type { Appearance } from "@/ambient/types";
import { NeoEmpty, Panel } from "@/components/ambient";
import { StatusPill } from "@/components/ambient/StatusPill";
import { useNow, usePoll } from "@/hooks/use-poll";
import { labelColor } from "@/components/ambient/neo";
import { formatDateTime, formatTime, relTime } from "@/lib/format";
import { cn } from "@/lib/utils";

function dayKey(ts: string): string {
  const date = new Date(ts.replace(" ", "T") + "Z");
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function dayHeading(key: string): string {
  const [y, m, d] = key.split("-");
  if (!y || !m || !d) return key;
  const dt = new Date(Number(y), Number(m) - 1, Number(d));
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const same = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  const label = dt.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
  if (same(dt, today)) return `${label} · today`;
  if (same(dt, yesterday)) return `${label} · yesterday`;
  return label;
}

function TimelineRow({ a, now }: { a: Appearance; now: Date }) {
  const moved = a.zone_first !== a.zone_last;
  return (
    <li className="relative">
      <span className="absolute -left-[calc(1rem+5px)] top-6 size-2.5 rounded-full border-2 border-black bg-signal" />
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pb-5">
        <span className={cn("border-2 border-black px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide rounded-md", labelColor(a.label))}>
          {a.label}
        </span>
        {moved ? (
          <span className="text-sm text-bone">
            {a.zone_first} <ArrowLeft className="inline size-3 -rotate-45" /> {a.zone_last}
          </span>
        ) : (
          <span className="text-sm text-bone">{a.zone_first}</span>
        )}
        {a.left_at == null && (
          <span className="border-2 border-black bg-acid px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#161009] rounded-md">
            there now
          </span>
        )}
      </div>
      <p className="tnum text-xs text-ash">
        {formatTime(a.first_seen)} – {formatTime(a.last_seen)}
        {a.left_at ? ` · left ${formatTime(a.left_at)}` : ""}
        {` · ${a.times_seen}× updates · avg ${(a.avg_conf ?? 0) >= 0.65 ? "clear" : "unclear"}`}
      </p>
      <p className="text-[10px] text-ash/70">started {relTime(a.first_seen, now)}</p>
    </li>
  );
}

export function FindHistory() {
  const { label = "" } = useParams();
  const parsed = parseSearch(label);
  if (parsed.query.since || parsed.query.zone || parsed.error) return <FindResult history />;
  return <VisitHistory term={parsed.query.label ?? label.trim()} />;
}

function VisitHistory({ term }: { term: string }) {
  const { backend } = useBackend();
  const now = useNow(15_000);

  const { data: appearances, loading, error } = usePoll<Appearance[]>(
    () => backend.appearances({ label: term, merged: true, limit: 60 }),
    8_000, term,
  );

  if (!term) {
    return <NeoEmpty icon={<History />} title="No object selected" description="Search for something first." />;
  }

  const rows = appearances ?? [];

  // Group into day buckets, newest first (backend returns last_seen desc).
  const days: { key: string; rows: Appearance[] }[] = [];
  let prevKey: string | null = null;
  for (const a of rows) {
    const key = dayKey(a.last_seen);
    if (key !== prevKey) {
      days.push({ key, rows: [a] });
      prevKey = key;
    } else {
      days[days.length - 1].rows.push(a);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className={cn("border-2 border-black px-3 py-1 text-sm font-bold uppercase tracking-wide rounded-md", labelColor(term))}>
            {term}
          </span>
          <StatusPill />
        </div>
        <p className="eyebrow flex items-center gap-1.5">
          <ScrollText className="size-3" /> movement history
        </p>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-16">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-signal/40 border-t-signal" />
        </div>
      ) : error ? (
        <Panel title="History" icon={<History />}>
          <p className="text-sm text-ash">{error.message}</p>
        </Panel>
      ) : rows.length === 0 ? (
        <NeoEmpty
          icon={<History />}
          title="Never recorded"
          description={`The room has never seen "${term}".`}
        />
      ) : (
        <Panel title={`Previous locations · ${rows.length} visits`} icon={<History />}>
          <div className="space-y-4">
            {days.map((day) => (
              <div key={day.key}>
                <p className="eyebrow mb-3">{dayHeading(day.key)}</p>
                <ul className="space-y-0 border-l-2 border-black/50 pl-4">
                  {day.rows.map((a) => (
                    <TimelineRow key={`${a.first_seen}-${a.last_seen}`} a={a} now={now} />
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <p className="mt-4 border-t-2 border-black/50 pt-3 text-[11px] text-ash">
            Timestamps use your local time. Most recent {formatDateTime(rows[0]?.last_seen ?? "")}.
          </p>
        </Panel>
      )}
    </div>
  );
}
