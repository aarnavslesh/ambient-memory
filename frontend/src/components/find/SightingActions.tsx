import { useId, useState } from "react";
import { Pencil, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { useBackend } from "@/ambient/use-backend";
import type { Sighting, Zone } from "@/ambient/types";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { canonicalLabel } from "@/lib/search";
import { formatDateTime } from "@/lib/format";

export function SightingActions({ sighting: s, zones, onChange }: {
  sighting: Sighting; zones: Zone[]; onChange(): void;
}) {
  const { backend, source } = useBackend();
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState(s);
  const [label, setLabel] = useState(s.label);
  const [zone, setZone] = useState(s.zone);
  const [dismissed, setDismissed] = useState(s.dismissed);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const listId = useId();

  const undo = async () => {
    setBusy(true); setError("");
    try {
      await backend.undoCorrection(s.kind, s.id);
      onChange(); toast.success("Original sighting restored");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not undo correction"); }
    finally { setBusy(false); }
  };

  return <div className="space-y-2">
    <div className="flex flex-wrap gap-2">
      <Button size="sm" variant="outline" disabled={busy} onClick={() => {
        setTarget(s); setLabel(s.label); setZone(s.zone); setDismissed(s.dismissed); setError(""); setOpen(true);
      }}><Pencil className="size-3" /> Correct sighting</Button>
      {s.corrected && <Button size="sm" variant="ghost" disabled={busy} onClick={() => void undo()}>
        <Undo2 className="size-3" /> Undo correction
      </Button>}
    </div>
    {error && !open && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <Dialog open={open} onOpenChange={(next) => { if (!busy) setOpen(next); }}>
      <DialogContent showCloseButton={!busy}>
        <DialogTitle>Correct this sighting</DialogTitle>
        <DialogDescription>
          Update this {target.kind === "appearance" ? "visit" : "observation"} from {formatDateTime(target.timestamp)} only. The original is kept so you can undo.
          {source === "sim" ? " Demo changes last until you reload." : " Changes are saved on this device."}
        </DialogDescription>
        <form className="space-y-4" onSubmit={async (event) => {
          event.preventDefault(); setBusy(true); setError("");
          try {
            const nextLabel = canonicalLabel(label);
            const nextZone = zone.trim();
            await backend.correctSighting(target.kind, target.id, {
              label: nextLabel === target.original_label ? null : nextLabel,
              zone: nextZone === target.original_zone ? null : nextZone,
              dismissed,
            });
            setOpen(false); onChange();
            toast.success(dismissed ? "Sighting excluded from results" : "Sighting corrected", {
              description: "Review or undo it in Corrections.",
            });
          } catch (e) { setError(e instanceof Error ? e.message : "Could not save correction"); }
          finally { setBusy(false); }
        }}>
          <label className="block space-y-1 text-sm">Object name
            <input required maxLength={120} disabled={busy} value={label} onChange={(e) => setLabel(e.target.value)}
              className="block w-full rounded-md border-2 border-black bg-coal px-3 py-2" />
          </label>
          <label className="block space-y-1 text-sm">Location
            <input required maxLength={120} disabled={busy} list={listId} value={zone} onChange={(e) => setZone(e.target.value)}
              className="block w-full rounded-md border-2 border-black bg-coal px-3 py-2" />
          </label>
          <datalist id={listId}>{zones.map((z) => <option key={z.name} value={z.name} />)}</datalist>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" disabled={busy} checked={dismissed} onChange={(e) => setDismissed(e.target.checked)} className="mt-1" />
            This sighting is wrong — exclude it from results
          </label>
          <p className="text-xs text-ash">This corrects remembered data. It does not retrain the camera model or change other sightings.</p>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" disabled={busy} onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={busy || !label.trim() || !zone.trim()}>{busy ? "Saving…" : "Save correction"}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  </div>;
}
