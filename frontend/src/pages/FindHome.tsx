import { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { Boxes, Mic, MicOff, Search, Sparkles } from "lucide-react";

import { useBackend } from "@/ambient/use-backend";
import { usePoll } from "@/hooks/use-poll";
import { useVoice } from "@/hooks/use-voice";
import { labelColor } from "@/components/ambient/neo";
import { StatusPill } from "@/components/ambient/StatusPill";
import { cn } from "@/lib/utils";

/** The four most-lost items. One tap instead of typing. */
const QUICK_ACCESS = [
  { label: "Phone", q: "phone" },
  { label: "Keys", q: "keys" },
  { label: "Wallet", q: "wallet" },
  { label: "Earbuds", q: "earbuds" },
] as const;

export function FindHome() {
  const { backend } = useBackend();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");

  const go = (q: string) => {
    const term = q.trim();
    if (!term) return;
    navigate(`/find/${encodeURIComponent(term)}`);
  };
  const voice = useVoice(go);

  // Known labels from history → "or try" suggestions (works in demo mode too).
  const { data: hotAll } = usePoll(() => backend.hotzones(), 20_000);
  const suggestions = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const h of hotAll ?? []) {
      if (!seen.has(h.label.toLowerCase())) {
        seen.add(h.label.toLowerCase());
        out.push(h.label);
      }
      if (out.length >= 8) break;
    }
    return out;
  }, [hotAll]);

  const listening = voice.listening;
  const micSupported = voice.supported;

  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-8 text-center">
      <div className="space-y-2">
        <p className="eyebrow">ambient memory · search first</p>
        <h1 className="text-3xl font-bold tracking-tight text-bone sm:text-4xl">
          What are you looking for?
        </h1>
        <p className="mx-auto max-w-md text-sm text-ash">
          Ask about anything the room has seen. It runs entirely on this device —
          nothing is uploaded, no photos are stored.
        </p>
      </div>

      {/* Big search bar */}
      <form
        className="flex w-full max-w-2xl items-stretch border-2 border-black bg-coal shadow-[4px_4px_0_0_rgba(0,0,0,0.55)] rounded-lg"
        onSubmit={(e) => {
          e.preventDefault();
          go(query);
        }}
      >
        <label className="flex flex-1 items-center gap-3 px-5">
          <Search className="size-5 shrink-0 text-ash" />
          <input
            type="text"
            value={listening ? voice.interim || "listening…" : query}
            onChange={(e) => setQuery(e.target.value)}
            maxLength={200}
            placeholder="mobile, keys yesterday…"
            aria-label="What are you looking for?"
            className="w-full bg-transparent py-4 text-xl font-semibold text-bone placeholder:text-ash/60 outline-none"
          />
        </label>
        {micSupported && (
          <button
            type="button"
            onClick={() => (listening ? voice.stop() : voice.start())}
            title={listening ? "Stop listening" : "Search by voice"}
            aria-label={listening ? "Stop voice search" : "Voice search"}
            className={cn(
              "flex shrink-0 items-center border-l-2 border-black px-5 transition-all",
              listening
                ? "bg-acid text-[#161009]"
                : "bg-secondary text-ash hover:bg-accent hover:text-bone",
            )}
          >
            <Mic className={cn("size-5", listening && "animate-pulse")} />
          </button>
        )}
        {!micSupported && (
          <span
            aria-hidden
            title="Voice search needs Chrome"
            className="flex shrink-0 items-center border-l-2 border-black bg-secondary px-5 text-ash/50"
          >
            <MicOff className="size-5" />
          </span>
        )}
      </form>

      <div className="flex max-w-2xl flex-wrap justify-center gap-2 text-xs text-ash">
        <span>Try:</span>
        {["where is my mobile?", "keys yesterday", "what was on my desk?"].map((example) => (
          <button key={example} type="button" className="underline underline-offset-4 hover:text-bone" onClick={() => go(example)}>{example}</button>
        ))}
      </div>

      {/* Quick-access chips */}
      <div className="flex flex-wrap items-center justify-center gap-2">
        {QUICK_ACCESS.map((chip) => (
          <button
            key={chip.q}
            type="button"
            onClick={() => go(chip.q)}
            className="border-2 border-black bg-signal px-4 py-2.5 text-sm font-bold text-[#161009] shadow-[2px_2px_0_0_rgba(0,0,0,0.55)] transition-all hover:translate-x-px hover:translate-y-px hover:shadow-none active:translate-x-0.5 active:translate-y-0.5 active:shadow-none rounded-lg"
          >
            {chip.label}
          </button>
        ))}
      </div>

      {/* Secondary: history-grounded suggestions + browse all */}
      {suggestions.length > 0 && (
        <div className="max-w-xl space-y-2">
          <p className="eyebrow flex items-center justify-center gap-1.5">
            <Sparkles className="size-3" /> or try one of these
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            {suggestions.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => go(s)}
                className={cn(
                  "border-2 border-black px-3 py-1.5 text-xs font-bold uppercase tracking-wide transition-all hover:text-[#161009] rounded-md",
                  labelColor(s),
                )}
              >
                {s}
              </button>
            ))}
          </div>
        </div>
      )}
      <button
        type="button"
        onClick={() => navigate("/objects")}
        className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-ash transition-colors hover:text-bone"
      >
        <Boxes className="size-3.5" />
        browse everything the room has seen
      </button>

      <StatusPill />
    </div>
  );
}
