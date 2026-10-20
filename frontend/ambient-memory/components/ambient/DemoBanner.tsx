import { Button } from "@/components/ui/button";
import { useBackend } from "@/ambient/use-backend";
import { FlaskConical, Loader2, RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";

import { btnAcid } from "./neo";

export function DemoBanner() {
  const { connected, probing, probe } = useBackend();
  if (connected) return null;

  return (
    <div className="flex flex-col gap-3 border-2 border-black bg-[#26200a] px-4 py-3 shadow-[4px_4px_0_0_#000] sm:flex-row sm:items-center">
      <FlaskConical className="size-4 shrink-0 text-acid" />
      <p className="flex-1 text-sm font-medium text-bone/90">
        Backend offline — browsing a{" "}
        <span className="font-bold text-acid">simulated dataset</span> so you can explore the
        interface. Start the detector API on{" "}
        <span className="whitespace-nowrap font-mono text-[13px]">127.0.0.1:8000</span> to connect
        live data.
      </p>
      <Button
        type="button"
        size="sm"
        onClick={() => void probe()}
        disabled={probing}
        className={cn(btnAcid, "self-start sm:self-auto")}
      >
        {probing ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
        {probing ? "Connecting…" : "Reconnect"}
      </Button>
    </div>
  );
}
