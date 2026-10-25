import { buildZip, type ZipEntry } from "./zip";

export async function exportProjectZip(): Promise<{
  ok: boolean;
  count?: number;
  error?: string;
}> {
  let entries: ZipEntry[];
  try {
    const res = await fetch("/source-manifest.json");
    if (!res.ok) throw new Error(`Could not load source files (${res.status})`);
    const manifest = await res.json() as { files: { name: string; text: string }[] };
    if (!Array.isArray(manifest.files) || manifest.files.length === 0) throw new Error("Source files are unavailable");
    entries = manifest.files.map(({ name, text }) => ({ name, data: new TextEncoder().encode(text) }));
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }

  const zip = buildZip(entries);
  const blob = new Blob([zip], { type: "application/zip" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "ambient-memory.zip";
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);

  return { ok: true, count: entries.length };
}
