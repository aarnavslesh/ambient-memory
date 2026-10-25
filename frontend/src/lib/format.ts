const API_TIME_RE =
  /^(\d{4})-(\d{2})-(\d{2})[\sT](\d{2}):(\d{2}):(\d{2})(?:\s*[zZ])?$/;

function parseApiTime(ts: string): { y: number; mo: number; d: number; h: number; mi: number; s: number } | null {
  const m = API_TIME_RE.exec(ts);
  if (!m) return null;
  return {
    y: Number(m[1]),
    mo: Number(m[2]) - 1,
    d: Number(m[3]),
    h: Number(m[4]),
    mi: Number(m[5]),
    s: Number(m[6]),
  };
}

export function formatTime(ts: string): string {
  if (!ts) return "";
  const p = parseApiTime(ts);
  if (!p) return ts;
  const d = new Date(Date.UTC(p.y, p.mo, p.d, p.h, p.mi, p.s));
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function formatClock(d: Date): string {
  return d.toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export function formatDateTime(ts: string): string {
  if (!ts) return "";
  const p = parseApiTime(ts);
  if (!p) return ts;
  const d = new Date(Date.UTC(p.y, p.mo, p.d, p.h, p.mi, p.s));
  return d.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** Relative "time since" text: "just now" / "8 min ago" / "5 hours ago".
 *  Stale sightings should read obviously old, never like a fresh fact.
 */
export function relTime(ts: string, now = new Date()): string {
  if (!ts) return "";
  const p = parseApiTime(ts);
  if (!p) return ts;
  const then = Date.UTC(p.y, p.mo, p.d, p.h, p.mi, p.s);
  const diffMs = now.getTime() - then;
  if (diffMs < 0) return "just now";
  const min = Math.floor(diffMs / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} minute${min === 1 ? "" : "s"} ago`;
  const hrs = Math.floor(min / 60);
  if (hrs < 24) return `${hrs} hour${hrs === 1 ? "" : "s"} ago`;
  const days = Math.floor(hrs / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}
