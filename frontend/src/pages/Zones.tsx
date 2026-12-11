import { useMemo, useState } from "react";
import { useBackend } from "@/ambient/use-backend";
import { usePoll } from "@/hooks/use-poll";
import {
  Panel,
  NeoEmpty,
  ZonePreview,
  ZoneDrawer,
  StatusPill,
} from "@/components/ambient";
import { Button } from "@/components/ui/button";
import { MapPin, Plus, Trash2, Clock, Upload } from "lucide-react";
import type { Zone, Hotzone } from "@/ambient/types";
import { imageUrl } from "@/ambient/api";
import { relTime } from "@/lib/format";

export function Zones() {
  const { backend } = useBackend();
  const [revision, setRevision] = useState(0);
  const { data: zones, loading, error } = usePoll(() => backend.zones(), 8000, String(revision));
  const { data: detections } = usePoll(() => backend.detections({ limit: 500 }), 8000, String(revision));
  const { data: hotzones } = usePoll(() => backend.hotzones(), 8000, String(revision));
  const { data: activeNow } = usePoll(() => backend.activeNow(), 8000, String(revision));

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [draft, setDraft] = useState<Zone | null>(null);
  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);

  // Upload state for room photos
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [uploadSuccess, setUploadSuccess] = useState(false);
  const [uploadingName, setUploadingName] = useState("");

  // Build per-zone summary data
  const zoneSummaries = useMemo(() => {
    const summaries: Record<string, { mostSeen: { label: string; count: number }[]; newestPhoto: string | null; newestTime: string | null; newestLabel: string | null }> = {};

    if (!detections || detections.length === 0) return summaries;

    for (const d of detections) {
      const zoneName = d.zone ?? "(no place)";
      if (!summaries[zoneName]) {
        summaries[zoneName] = { mostSeen: [], newestPhoto: null, newestTime: null, newestLabel: null };
      }
      const s = summaries[zoneName];
      // Track newest per zone
      if (!s.newestTime || d.timestamp > s.newestTime) {
        s.newestTime = d.timestamp;
        s.newestLabel = d.label;
        if (d.image_path) s.newestPhoto = d.image_path;
      }
      // Count labels
      const existingObj = s.mostSeen.find((item) => item.label === d.label);
      if (existingObj) existingObj.count += 1;
      else s.mostSeen.push({ label: d.label, count: 1 });
    }

    // Sort mostSeen by count descending, keep top 3
    for (const key of Object.keys(summaries)) {
      summaries[key].mostSeen = summaries[key].mostSeen
        .sort((a, b) => b.count - a.count)
        .slice(0, 3);
    }

    return summaries;
  }, [detections]);

  // Hotzones per zone (for fallback)
  const hotzoneByZone = useMemo(() => {
    const map: Record<string, Hotzone[]> = {};
    if (!hotzones) return map;
    for (const h of hotzones) {
      if (!map[h.zone]) map[h.zone] = [];
      map[h.zone].push(h);
    }
    return map;
  }, [hotzones]);

  // Active objects in frame per zone
  const activeByZone = useMemo(() => {
    const map: Record<string, string[]> = {};
    if (!activeNow) return map;
    for (const a of activeNow) {
      if (!map[a.zone]) map[a.zone] = [];
      map[a.zone].push(a.label);
    }
    return map;
  }, [activeNow]);

  const startCreate = () => {
    setDraft(null);
    setSaveError("");
    setName("");
    setCreating(true);
  };

  const commit = async () => {
    if (saving || !draft || draft.w < 4 || draft.h < 4 || !name.trim()) return;
    if (zones?.some((z) => z.name.toLowerCase() === name.trim().toLowerCase())) {
      setSaveError("That name already exists. Choose a different zone name.");
      return;
    }
    setSaving(true);
    setSaveError("");
    try {
      await backend.createZone({ ...draft, name: name.trim() });
      setCreating(false);
      setDraft(null);
      setName("");
      setRevision((v) => v + 1);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Could not save zone");
    } finally {
      setSaving(false);
    }
  };

  const cancelCreate = () => {
    if (saving) return;
    setCreating(false);
    setDraft(null);
    setName("");
  };

  const confirmDelete = (zoneName: string) => setDeleteTarget(zoneName);

  const remove = async () => {
    if (!deleteTarget || saving) return;
    setSaving(true);
    setSaveError("");
    try {
      await backend.deleteZone(deleteTarget);
      setDeleteTarget(null);
      setRevision((v) => v + 1);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Could not delete zone");
    } finally {
      setSaving(false);
    }
  };

  const now = useMemo(() => new Date(), [revision]);

  // Upload zone photo handler
  const handleUploadPhoto = async (file: File) => {
    setUploading(true);
    setUploadError("");
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch(`${import.meta.env.VITE_API_BASE || "http://127.0.0.1:8000"}/zones/upload-photo`, {
        method: "POST",
        body: formData,
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setUploadError((err as any).detail || (err as any).message || "Upload failed");
      } else {
        const data = await res.json();
        const origName = (data as any).original_name;
        setUploadSuccess(true);
        setUploadingName(origName ? origName.replace(/\.[^/.]+$/, "") : "new place");
        setRevision((v) => v + 1);
      }
    } catch (e) {
      setUploadError(e instanceof Error ? e.message : "Upload failed");
    }
    setUploading(false);
  };

  return (
    <div className="space-y-6">
      {saveError && <p role="alert" className="text-sm text-signal">{saveError}</p>}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <StatusPill />
          <h2 className="text-lg font-bold tracking-tight">Places</h2>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              const input = document.getElementById("zone-photo-upload") as HTMLInputElement | null;
              if (input) input.click();
            }}
            disabled={uploading}
            className="rounded-lg"
          >
            <Upload className="size-3.5 shrink-0" />
            Upload photo
          </Button>
          <input
            id="zone-photo-upload"
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                handleUploadPhoto(file);
                setUploadError("");
                setUploadSuccess(false);
              }
              e.target.value = "";
            }}
          />
          {uploadError && (
            <span role="alert" className="text-[10px] text-signal">{uploadError}</span>
          )}
          {uploadSuccess && uploadingName && (
            <span className="text-[10px] text-acid">Uploaded {uploadingName}</span>
          )}
          {uploading && (
            <span className="text-[10px] text-ash/80">Uploading…</span>
          )}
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
            New place
          </Button>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-16">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-signal/40 border-t-signal" />
        </div>
      ) : error ? (
        <Panel title="Places" icon={<MapPin />}>
          <div className="flex items-center gap-3 rounded-lg border-2 border-black bg-coal p-4 text-sm text-ash">
            <span className="font-semibold text-bone">Could not load places.</span>
            <span className="text-ash/80">{error.message}</span>
          </div>
        </Panel>
      ) : !zones || zones.length === 0 ? (
        <NeoEmpty
          icon={<MapPin />}
          title="Name 3 places to start"
          description="Give names like desk, door, shelf. The diary will show where objects appeared as readable place names instead of raw frame positions. Click “New place” to draw one on the camera grid."
          action={
            <Button type="button" variant="outline" size="sm" onClick={startCreate} className="rounded-lg">
              <Plus className="size-3.5 shrink-0" />
              New place
            </Button>
          }
        />
      ) : (
        <Panel title="Places" icon={<MapPin />}>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {(zones ?? []).map((zone) => {
              const summary = zoneSummaries[zone.name];
              const hot = hotzoneByZone[zone.name] ?? [];
              const activeLabels = activeByZone[zone.name] ?? [];

              const mostSeenItems =
                summary?.mostSeen.length > 0
                  ? summary.mostSeen
                  : hot.slice(0, 3).map((h) => ({ label: h.label, count: h.sightings }));

              // Use uploaded zone photo first, then the newest detection image.
                             const zonePhotoPath = zone.photo_path ?? summary?.newestPhoto;
              const zonePhoto = zonePhotoPath ? imageUrl(zonePhotoPath) : null;

              const newestTime = summary?.newestTime ? relTime(summary.newestTime, now) : null;
              const newestLabel = summary?.newestLabel;

              return (
                <div
                  key={zone.name}
                  className="flex flex-col gap-3 border-soft bg-coal p-4"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-[color:var(--text)]">
                        {zone.name}
                      </p>
                      {activeLabels.length > 0 && (
                        <p className="mt-0.5 text-[11px] text-acid">
                          Live: {activeLabels.join(", ")}
                        </p>
                      )}
                      <p className="mt-0.5 text-[11px] text-ash flex items-center gap-1">
                        <Clock className="size-3 shrink-0" />
                        {newestTime ? `Last seen ${newestTime}${newestLabel ? ` (${newestLabel})` : ""}` : "No sightings yet"}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => confirmDelete(zone.name)}
                      className="rounded-lg text-[color:var(--text)] hover:text-[color:var(--destructive)]"
                      title={`Delete “${zone.name}”`}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>

                  {zonePhoto ? (
                    <img
                      src={zonePhoto}
                      alt={`Room photo for ${zone.name}`}
                      className="h-[200px] w-full object-cover rounded-md border-soft"
                      loading="lazy"
                    />
                  ) : (
                    <ZonePreview zone={zone} className="h-[110px]" />
                  )}

                  {mostSeenItems.length > 0 ? (
                    <div className="space-y-1">
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-ash">
                        Most seen here
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {mostSeenItems.map((item) => (
                          <span
                            key={item.label}
                            className="inline-flex items-center gap-1 rounded-md border-soft px-2 py-1 text-[11px] text-bone"
                          >
                            {item.label}
                            <span className="tnum text-ash">{item.count}×</span>
                          </span>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <p className="text-[11px] text-ash">Nothing seen here yet.</p>
                  )}
                </div>
              );
            })}
          </div>
        </Panel>
      )}

      {creating && (
        <Panel
          title="New place"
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
                {saving ? "Saving…" : "Save place"}
              </Button>
            </div>
          }
        >
          <div className="space-y-4">
            <ZoneDrawer
              value={draft}
              onChange={setDraft}
              className="h-[200px] cursor-crosshair touch-none border-soft"
            />
            <div className="space-y-1.5">
              <label className="text-xs text-[color:var(--text)]">
                Place name
              </label>
              <input
                maxLength={120}
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. my desk"
                className="w-full border-soft bg-coal px-3 py-2 text-sm text-[color:var(--text)] placeholder:text-[color:var(--text-muted)] outline-none focus:border-[var(--ring)] focus:text-[var(--text)]"
                onKeyDown={(e) => {
                  if (e.key === "Enter") commit();
                  if (e.key === "Escape") cancelCreate();
                }}
                autoFocus
              />
              <p className="text-[11px] text-ash">
                Draw a rectangle on the grid above, then give the place a name.
              </p>
            </div>
          </div>
        </Panel>
      )}

      {deleteTarget && (
        <Panel title="Delete place" icon={<Trash2 />}>
          <div className="flex items-center gap-3">
            <span className="text-sm text-bone">
              Delete place “{deleteTarget}”?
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

