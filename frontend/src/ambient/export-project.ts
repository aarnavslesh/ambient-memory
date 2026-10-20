import { buildZip, type ZipEntry } from "./zip";

const SOURCE_FILES: string[] = [
  "package.json",
  "tsconfig.json",
  "tsconfig.node.json",
  "components.json",
  "vite.config.ts",
  "index.html",
  "src/main.tsx",
  "src/App.tsx",
  "src/index.css",
  "src/lib/utils.ts",
  "src/lib/format.ts",
  "src/hooks/use-poll.ts",
  "src/ambient/api.ts",
  "src/ambient/types.ts",
  "src/ambient/simulator.ts",
  "src/ambient/use-backend.tsx",
  "src/ambient/zip.ts",
  "src/ambient/export-project.ts",
  "src/components/AppShell.tsx",
  "src/components/ambient/AnimatedNumber.tsx",
  "src/components/ambient/DemoBanner.tsx",
  "src/components/ambient/DetectionRow.tsx",
  "src/components/ambient/LabelChip.tsx",
  "src/components/ambient/NeoEmpty.tsx",
  "src/components/ambient/Panel.tsx",
  "src/components/ambient/StatCard.tsx",
  "src/components/ambient/StatusPill.tsx",
  "src/components/ambient/ZoneCanvas.tsx",
  "src/components/ambient/ZoneTrail.tsx",
  "src/components/ambient/neo.ts",
  "src/components/ui/accordion.tsx",
  "src/components/ui/alert-dialog.tsx",
  "src/components/ui/alert.tsx",
  "src/components/ui/aspect-ratio.tsx",
  "src/components/ui/avatar.tsx",
  "src/components/ui/badge.tsx",
  "src/components/ui/breadcrumb.tsx",
  "src/components/ui/button-group.tsx",
  "src/components/ui/button.tsx",
  "src/components/ui/calendar.tsx",
  "src/components/ui/card.tsx",
  "src/components/ui/carousel.tsx",
  "src/components/ui/chart.tsx",
  "src/components/ui/checkbox.tsx",
  "src/components/ui/collapsible.tsx",
  "src/components/ui/command.tsx",
  "src/components/ui/context-menu.tsx",
  "src/components/ui/dialog.tsx",
  "src/components/ui/drawer.tsx",
  "src/components/ui/dropdown-menu.tsx",
  "src/components/ui/empty.tsx",
  "src/components/ui/field.tsx",
  "src/components/ui/form.tsx",
  "src/components/ui/hover-card.tsx",
  "src/components/ui/index.ts",
  "src/components/ui/input-group.tsx",
  "src/components/ui/input-otp.tsx",
  "src/components/ui/input.tsx",
  "src/components/ui/item.tsx",
  "src/components/ui/label.tsx",
  "src/components/ui/separator.tsx",
  "src/components/ui/textarea.tsx",
  "src/components/ui/sonner.tsx",
  "src/assets/logo.svg",
];

export async function exportProjectZip(): Promise<{
  ok: boolean;
  count?: number;
  error?: string;
}> {
  const entries: ZipEntry[] = [];

  for (const file of SOURCE_FILES) {
    try {
      const res = await fetch(file);
      if (!res.ok) {
        return {
          ok: false,
          error: `failed to fetch ${file}: ${res.status} ${res.statusText}`,
        };
      }
      const text = await res.text();
      entries.push({
        name: file,
        data: new TextEncoder().encode(text),
      });
    } catch (err) {
      return {
        ok: false,
        error: `failed to fetch ${file}: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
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
