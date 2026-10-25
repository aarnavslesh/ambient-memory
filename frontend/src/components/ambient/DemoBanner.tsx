import { Button } from "@/components/ui/button";
import { useBackend } from "@/ambient/use-backend";
import { FlaskConical, Loader2, Power } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

import { btnAcid } from "./neo";

export function DemoBanner() {
  const { connected, source, probing, startBackend } = useBackend();
  const [starting, setStarting] = useState(false);
  if (connected) return null;
  if (source === "live") return <p role="status" className="border-2 border-black bg-coal p-3 text-sm text-signal">Connection interrupted — showing the last received data while reconnecting.</p>;

  const busy = starting || probing;
  const start = () => {
    setStarting(true);
    void startBackend().catch((e: Error) => toast.error("Could not start detector", { description: e.message })).finally(() => setStarting(false));
  };

  return (
    <div className="flex flex-col gap-3 border-2 border-black bg-[#26200a] px-4 py-3 shadow-[4px_4px_0_0_rgba(0,0,0,0.55)] sm:flex-row sm:items-center">
      <FlaskConical className="size-4 shrink-0 text-acid" />
      <p className="flex-1 text-sm font-medium text-bone/90">
        Backend offline — browsing a{" "}
        <span className="font-bold text-acid">simulated dataset</span> so you can explore the
        interface. Press start to launch the detector API on{" "}
        <span className="whitespace-nowrap font-mono text-[13px]">127.0.0.1:8000</span> from here.
      </p>
      <Button
        type="button"
        size="sm"
        onClick={start}
        disabled={busy}
        className={cn(btnAcid, "self-start sm:self-auto")}
      >
        {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Power className="size-3.5" />}
        {busy ? "Starting…" : "Start detector"}
      </Button>
    </div>
  );
}
