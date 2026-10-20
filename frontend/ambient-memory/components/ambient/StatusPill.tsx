import { RefreshCw } from "lucide-react";

import { useBackend } from "@/ambient/use-backend";
import { cn } from "@/lib/utils";

export function StatusPill({ className }: { className?: string }) {
  const { connected, probing, probe } = useBackend();

  return (
    <button
      type="button"
      onClick={() => void probe()}
      title={
        connected
          ? "Connected to the detector API — click to re-check"
          : "Detector API offline — showing simulated data. Click to reconnect."
      }
      className={cn(
        "flex shrink-0 items-center gap-2 border-2 border-black px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.14em] transition-all active:translate-y-px",
        connected
          ? "bg-[#13210f] text-[#a3e635] shadow-[2px_2px_0_0_#000] hover:bg-[#182b13]"
          : "bg-[#26200a] text-acid shadow-[2px_2px_0_0_#000] hover:bg-[#2e250d]",
        className,
      )}
    >
      <span className="relative flex size-2">
        {connected && (
          <span className="absolute inline-flex h-full w-full animate-pulse rounded-full bg-[#a3e635] opacity-70" />
        )}
        <span
          className={cn(
            "relative inline-flex size-2 rounded-full",
            connected ? "bg-[#a3e635]" : "bg-acid",
          )}
        />
      </span>
      {connected ? "LIVE" : "DEMO"}
      {probing && <RefreshCw className="size-3 animate-spin" />}
    </button>
  );
}
