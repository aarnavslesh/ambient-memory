import { cn } from "@/lib/utils";

/** Neobrutal press effect shared by buttons. */
export const btnNeo =
  "rounded-lg border-2 border-black shadow-[2px_2px_0_0_rgba(0,0,0,0.55)] transition-all duration-75 hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-none active:translate-x-[2px] active:translate-y-[2px] active:shadow-none";

export const btnSignal = cn(btnNeo, "bg-signal text-[#161009] hover:bg-signal/90");
export const btnAcid = cn(btnNeo, "bg-acid text-[#161009] hover:bg-acid/90");
export const btnGhost = cn(btnNeo, "bg-coal text-bone hover:bg-secondary");
export const btnDanger = cn(btnNeo, "bg-danger text-white hover:bg-danger/90");

const LABEL_PALETTE = [
  "bg-acid text-[#161009]",
  "bg-[#6ee7d9] text-[#0c1512]",
  "bg-[#f9a8d4] text-[#1a0f14]",
  "bg-[#c4b5fd] text-[#12101c]",
  "bg-[#fcd34d] text-[#181204]",
  "bg-bone text-[#161009]",
  "bg-[#fca5a5] text-[#1c0e0b]",
];

/** Deterministic, per-label chip color. */
export function labelColor(label: string): string {
  let hash = 0;
  for (let i = 0; i < label.length; i++) {
    hash = (hash * 31 + label.charCodeAt(i)) >>> 0;
  }
  return LABEL_PALETTE[hash % LABEL_PALETTE.length];
}
