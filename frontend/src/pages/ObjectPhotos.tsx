import { Link, useParams } from "react-router";
import { ArrowLeft, Camera } from "lucide-react";

import { imageUrl } from "@/ambient/api";
import { useBackend } from "@/ambient/use-backend";
import { useNow, usePoll } from "@/hooks/use-poll";
import { formatDateTime, relTime } from "@/lib/format";

/** All saved photos that contain one object, newest first. */
export function ObjectPhotos() {
  const { label = "" } = useParams();
  const { backend, source } = useBackend();
  const now = useNow(15_000);

  const { data, loading, error } = usePoll(
    () => backend.detections({ label, limit: 200 }),
    20_000,
    `${source}:${label}`,
  );

  // Exact label match: "cup" must not pull in "cupboard" rows.
  const wanted = label.trim().toLowerCase();
  const photos = (data ?? []).filter(
    (d) => d.label.trim().toLowerCase() === wanted && imageUrl(d.image_path),
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            to="/"
            className="flex items-center gap-1 text-xs text-ash hover:text-bone"
          >
            <ArrowLeft className="size-3.5" />
            Back
          </Link>
          <h2 className="text-lg font-bold tracking-tight capitalize">{label} photos</h2>
        </div>
        <span className="text-[11px] text-ash">
          {loading ? "loading…" : `${photos.length} ${photos.length === 1 ? "photo" : "photos"}`}
        </span>
      </div>

      {error ? (
        <p className="text-sm text-ash">Could not load photos: {error.message}</p>
      ) : loading ? (
        <div className="flex items-center justify-center py-16">
          <div className="h-8 w-8 animate-spin rounded-full border-soft/40 border-t-acid" />
        </div>
      ) : photos.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-lg border-soft bg-coal px-6 py-16 text-center">
          <Camera className="size-6 text-ash" />
          <p className="text-sm font-semibold text-bone">No photos yet</p>
          <p className="text-xs text-ash">
            The camera has not saved a {label} frame yet. Photos appear here as the detector finds it.
          </p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {photos.map((d) => {
            const src = imageUrl(d.image_path);
            if (!src) return null;
            return (
              <a
                key={`${d.id}-${d.timestamp}`}
                href={src}
                target="_blank"
                rel="noreferrer"
                className="group block overflow-hidden rounded-lg border-soft bg-coal"
              >
                <img
                  src={src}
                  alt={`${label} seen ${formatDateTime(d.timestamp)}`}
                  loading="lazy"
                  className="aspect-video w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                />
                <div className="flex items-center justify-between gap-2 px-3 py-2 text-[11px] text-ash">
                  <span className="truncate">{d.zone ?? "somewhere"}</span>
                  <span className="shrink-0">{relTime(d.timestamp, now)}</span>
                </div>
              </a>
            );
          })}
        </div>
      )}
    </div>
  );
}
