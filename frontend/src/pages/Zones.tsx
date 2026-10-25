import { useState } from "react";
import { useBackend } from "@/ambient/use-backend";
import { usePoll } from "@/hooks/use-poll";
import { cn } from "@/lib/utils";
import {
  Panel,
  NeoEmpty,
  ZonePreview,
  ZoneDrawer,
  StatusPill,
} from "@/components/ambient";
import { Button } from "@/components/ui/button";
import { MapPin, Plus, Trash2 } from "lucide-react";
import type { Zone } from "@/ambient/types";

export function Zones() {
  const { backend } = useBackend();
  const [revision, setRevision] = useState(0);
  const { data: zones, loading, error } = usePoll(() => backend.zones(), 4000, String(revision));
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [draft, setDraft] = useState<Zone | null>(null);
  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);

  const startCreate = () => {
    setDraft(null);
    setSaveError("");
    setName("");
    setCreating(true);
  };

  const commit = async () => {
    if (saving || !draft || draft.w < 4 || draft.h < 4 || !name.trim()) return;
    if (zones?.some((z) => z.name.toLowerCase() === name.trim().toLowerCase())) {
      setSaveError("That name already exists. Choose a different zone name."); return;
    }
    setSaving(true); setSaveError("");
    try {
      await backend.createZone({ ...draft, name: name.trim() });
      setCreating(false);
      setDraft(null);
      setName("");
      setRevision((v) => v + 1);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Could not save zone");
    } finally { setSaving(false); }
  };

  const cancelCreate = () => {
    if (saving) return;
    setCreating(false);
    setDraft(null);
    setName("");
  };

  const confirmDelete = (name: string) => setDeleteTarget(name);

  const remove = async () => {
    if (!deleteTarget || saving) return;
    setSaving(true); setSaveError("");
    try {
      await backend.deleteZone(deleteTarget);
      setDeleteTarget(null);
      setRevision((v) => v + 1);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Could not delete zone");
    } finally { setSaving(false); }
  };

  return (
    <div className="space-y-6">
      {saveError && <p role="alert" className="text-sm text-signal">{saveError}</p>}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <StatusPill />
          <h2 className="text-lg font-bold tracking-tight">Named zones</h2>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={startCreate}
            disabled={creating}
            className="rounded-lg"
          >
            <Plus className="size-3.5 shrink-0" />
            New zone
          </Button>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-16">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-signal/40 border-t-signal" />
        </div>
      ) : error ? (
        <Panel title="Zones" icon={<MapPin />}>
          <div className="flex items-center gap-3 rounded-lg border-2 border-black bg-coal p-4 text-sm text-ash">
            <span className="font-semibold text-bone">Could not load zones.</span>
            <span className="text-ash/80">{error.message}</span>
          </div>
        </Panel>
      ) : !zones || zones.length === 0 ? (
        <NeoEmpty
          icon={<MapPin />}
          title="No zones yet"
          description={
            "Define zones once and the diary will show where objects appeared as readable place names instead of raw coordinates. Click “New zone” to draw one on the camera grid."
          }
          action={
            <Button type="button" variant="outline" size="sm" onClick={startCreate} className="rounded-lg">
              <Plus className="size-3.5 shrink-0" />
              New zone
            </Button>
          }
        />
      ) : (
        <Panel title="Zones" icon={<MapPin />}>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {(zones ?? []).map((zone) => (
              <div
                key={zone.name}
                className="flex flex-col gap-3 border-2 border-black bg-coal p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold uppercase tracking-wide text-bone">
                      {zone.name}
                    </p>
                    <p className="tnum text-[11px] text-ash">
                      {zone.w}×{zone.h}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => confirmDelete(zone.name)}
                    className="rounded-lg text-ash hover:text-destructive"
                    title={`Delete “${zone.name}”`}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
                <ZonePreview zone={zone} className="h-[140px]" />
              </div>
            ))}
          </div>
        </Panel>
      )}

      {creating && (
        <Panel
          title="New zone"
          icon={<MapPin />}
          action={
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={cancelCreate}
                className="rounded-lg"
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={commit}
                disabled={saving || !name.trim() || !draft || draft.w < 4 || draft.h < 4}
                className="rounded-lg"
              >
                {saving ? "Saving…" : "Save zone"}
              </Button>
            </div>
          }
        >
          <div className="space-y-4">
            <ZoneDrawer
              value={draft}
              onChange={setDraft}
              className="h-[200px] cursor-crosshair touch-none border-2 border-black"
            />
            <div className="space-y-1.5">
              <label className="text-xs font-semibold uppercase tracking-wide text-ash">
                Zone name
              </label>
              <input
                maxLength={120}
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. my desk"
                className={cn(
                  "w-full border-2 border-black bg-coal px-3 py-2 text-sm text-bone placeholder:text-ash/70 outline-none focus:border-acid focus:text-bone",
                )}
                onKeyDown={(e) => {
                  if (e.key === "Enter") commit();
                  if (e.key === "Escape") cancelCreate();
                }}
                autoFocus
              />
              <p className="text-[11px] text-ash">
                Draw a rectangle on the grid above, then give the zone a name.
              </p>
            </div>
          </div>
        </Panel>
      )}

      {deleteTarget && (
        <Panel title="Delete zone" icon={<Trash2 />}>
          <div className="flex items-center gap-3">
            <span className="text-sm text-bone">
              Delete zone “{deleteTarget}”?
            </span>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setDeleteTarget(null)}
                className="rounded-lg"
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={remove}
                disabled={saving}
                className="rounded-lg"
              >
                Delete
              </Button>
            </div>
          </div>
        </Panel>
      )}
    </div>
  );
}
