import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { Search, Mic, MicOff } from "lucide-react";
import { motion, useMotionValueEvent, useReducedMotion, useScroll, useTransform } from "framer-motion";

import { useBackend } from "@/ambient/use-backend";
import type { Detection } from "@/ambient/types";
import { useNow, usePoll } from "@/hooks/use-poll";
import { useVoice } from "@/hooks/use-voice";
import { relTime } from "@/lib/format";
import GlassFolder, { type ArtRecipe } from "@/components/ui/glass-folder-cards";

const DUSK_ART: ArtRecipe = {
  style: "streak",
  colors: ["#0b1220", "#1c2f4a", "#3d5878", "#8794a8", "#d9c3ab"],
  scale: 0.7,
  warp: 1.5,
  angle: -0.5,
  gloss: 0.2,
  veins: 0,
};

/** The things that go missing most, with the app's object class names. */
const COMMON_ITEMS = [
  { label: "Phone", className: "phone" },
  { label: "Earbuds", className: "earbuds" },
  { label: "Headphones", className: "headphones" },
  { label: "Laptop", className: "laptop" },
  { label: "Keys", className: "keys" },
  { label: "Wallet", className: "wallet" },
  { label: "Glasses", className: "glasses" },
  { label: "Charger", className: "charger" },
] as const;

/** 280px, or viewport minus 48 on very small screens. */
function useFolderWidth(): number {
  const [viewport, setViewport] = useState(() =>
    typeof window === "undefined" ? 1440 : window.innerWidth,
  );
  useEffect(() => {
    const onResize = () => setViewport(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return viewport < 420 ? viewport - 48 : 280;
}

export function FindHome() {
  useEffect(() => {
    document.body.classList.add("loaded");
  }, []);

  const reduced = useReducedMotion();
  const { backend, source } = useBackend();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");

  // One submit path for the hero bar, the compact bar and voice.
  const runSearch = useCallback(
    (text: string) => {
      const term = text.trim();
      if (!term) return;
      navigate(`/find/${encodeURIComponent(term)}`);
    },
    [navigate],
  );
  const voice = useVoice(runSearch);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    runSearch(query);
  };

  // Latest sightings per object class, newest first. One poll, same backend source.
  const now = useNow(30_000);
  const { data: sightingsByItem } = usePoll<Detection[][]>(
    () => Promise.all(COMMON_ITEMS.map((item) => backend.detections({ label: item.className, limit: 4 }))),
    20_000,
    source,
  );
  const folderWidth = useFolderWidth();
  const [openItem, setOpenItem] = useState<string | null>(null);
  const goToItem = (className: string) => navigate(`/objects?item=${encodeURIComponent(className)}`);

  const listening = voice.listening;
  const micSupported = voice.supported;

  /* ---- Scroll-linked effects (Find page only) ---- */
  const { scrollY } = useScroll();
  const [vh, setVh] = useState(() => (typeof window === "undefined" ? 800 : window.innerHeight));

  useEffect(() => {
    const onResize = () => setVh(window.innerHeight);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Background: filter only on the fixed .app-bg layer, never on a UI parent.
  const bgRef = useRef<HTMLElement | null>(null);
  const bgFilter = useTransform(scrollY, [0, vh], ["blur(0px) brightness(1)", "blur(14px) brightness(0.5)"]);

  useEffect(() => {
    bgRef.current = document.querySelector<HTMLElement>(".app-bg");
    bgRef.current?.style.setProperty("will-change", "filter");
    if (bgRef.current && !reduced) bgRef.current.style.filter = bgFilter.get();
    return () => {
      if (bgRef.current) {
        bgRef.current.style.filter = "";
        bgRef.current.style.willChange = "";
      }
    };
  }, []);

  // Subscribe to the derived value, not to scrollY, so the filter is never one frame behind.
  useMotionValueEvent(bgFilter, "change", (v) => {
    if (!bgRef.current) bgRef.current = document.querySelector<HTMLElement>(".app-bg");
    if (!bgRef.current) return;
    bgRef.current.style.filter = reduced ? "" : v;
  });

  // Hero content: fade out and lift over the first ~60vh.
  const heroY = useTransform(scrollY, [0, vh * 0.6], [0, -40]);
  const heroOpacity = useTransform(scrollY, [0, vh * 0.6], [1, 0]);
  const [heroInert, setHeroInert] = useState(false);
  useMotionValueEvent(heroOpacity, "change", (v) => setHeroInert(v < 0.1));

  // Compact bar: fade in after ~70vh, hide again near the top.
  const compactOpacity = useTransform(scrollY, [vh * 0.68, vh * 0.75], [0, 1]);
  const compactY = useTransform(scrollY, [vh * 0.68, vh * 0.75], [-12, 0]);
  const [compactVisible, setCompactVisible] = useState(false);
  useMotionValueEvent(compactOpacity, "change", (v) => setCompactVisible(v > 0.05));

  const heroStyle = {
    ...(reduced ? {} : { y: heroY, opacity: heroOpacity }),
    willChange: "transform" as const,
    pointerEvents: !reduced && heroInert ? ("none" as const) : ("auto" as const),
  };

  return (
    <div className="relative min-h-[100dvh] px-4 sm:px-6 py-80 pb-140 bg-transparent">
      {/* Compact search bar: same state and submit path as the hero bar */}
      {!reduced && (
      <motion.form
        role="search"
        onSubmit={submit}
        aria-hidden={!compactVisible}
        aria-label="Search"
        className="compact-search frosted fixed left-1/2 top-5 z-40 -translate-x-1/2 flex items-center gap-2 rounded-full border-0 pl-4 pr-2 md:pl-4 focus-visible:ring-0 focus-visible:outline-none focus-within:outline-none focus-within:ring-4 focus-within:ring-[rgba(255,255,255,0.06)] focus-within:ring-inset focus-within:border-2 focus-within:border-[rgba(255,255,255,0.35)] transition-300ms"
        style={{
          ...(reduced ? {} : { opacity: compactOpacity, y: compactY }),
          width: "min(520px, 80vw)",
          height: 48,
          pointerEvents: compactVisible ? "auto" : "none",
        }}
      >
        <Search className="size-4 shrink-0 text-ash/60" />
        <input
          type="text"
          value={listening ? voice.interim || "listening…" : query}
          onChange={(e) => setQuery(e.target.value)}
          maxLength={200}
          placeholder="mobile, keys yesterday…"
          aria-label="What are you looking for?"
          className="w-full min-w-0 flex-1 bg-transparent text-sm font-semibold text-bone placeholder:text-ash/50 outline-none"
        />
        {micSupported && (
          <button
            type="button"
            onClick={() => (listening ? voice.stop() : voice.start())}
            title={listening ? "Stop listening" : "Search by voice"}
            aria-label={listening ? "Stop voice search" : "Voice search"}
            className="size-7 shrink-0 rounded-full bg-[rgba(255,255,255,0.08)] hover:bg-[rgba(255,255,255,0.12)] transition-colors"
          >
            <Mic className="size-4.5 mx-auto" />
          </button>
        )}
        {!micSupported && (
          <span
            aria-hidden
            title="Voice search needs Chrome"
            className="size-7 shrink-0 rounded-full bg-[secondary]/50 text-ash/50"
          >
            <MicOff className="size-4.5 mx-auto" />
          </span>
        )}
      </motion.form>
      )}

      <motion.main
        className="max-w-2xl mx-auto w-full grid sm:grid-cols-2 gap-[clamp(48px,6vw,96px)] sm:gap-12 items-center"
        style={heroStyle}
      >
        {/* Left column: text content */}
        <div className="self-start sm:self-start text-left sm:text-left">
          <p className="ebrower text-[var(--text-accent)] text-[0.85rem] sm:text-sm nowrap capitalize leading-none">
            Ambient memory · search first
          </p>

          <h1 className="mt-4 text-[clamp(40px,4.6vw,72px)] leading-[1.05] text-[var(--text)] sm:text-4xl">
            <span className="relative inline-block">
              What are you <span className="bg-gradient-to-r from-[#F4F1EA] to-[#F7B980] bg-clip-text text-transparent">looking for?</span>
            </span>
          </h1>

          <p className="mt-6 max-w-[460px] text-[var(--text-muted)] leading-relaxed shadow-sm">
            Ask about anything the room has seen. It runs entirely on this device — nothing is uploaded, no photos are stored.
          </p>
        </div>

        {/* Right column: search bar and start camera */}
        <div className="sm:col-span-1 sm:row-span-2">
          {/* Search bar - frosted pill */}
          <form
            role="search"
            onSubmit={submit}
            className="mt-6 sm:mt-0 w-full sm:w-full max-w-xs rounded-full bg-[var(--frosted)] border-0 py-4 pr-12 shadow-sm focus-visible:ring-0 focus-visible:outline-none focus-within:outline-none focus-within:ring-4 focus-within:ring-[rgba(255,255,255,0.06)] focus-within:ring-inset focus-within:border-2 focus-within:border-[rgba(255,255,255,0.35)] transition-300ms"
          >
            <label
              className="absolute left-3 top-1/2 -translate-y-1/2 size-4.5 shrink-0"
            >
              <Search className="size-full text-ash/60" />
            </label>
            <input
              type="text"
              value={listening ? voice.interim || "listening…" : query}
              onChange={(e) => setQuery(e.target.value)}
              maxLength={200}
              placeholder="mobile, keys yesterday…"
              aria-label="What are you looking for?"
              className="w-full bg-transparent text-base font-semibold text-bone placeholder:text-ash/50 outline-none"
            />
            {micSupported && (
              <button
                type="button"
                onClick={() => (listening ? voice.stop() : voice.start())}
                title={listening ? "Stop listening" : "Search by voice"}
                aria-label={listening ? "Stop voice search" : "Voice search"}
                className="absolute right-3 top-1/2 -translate-y-1/2 size-7 shrink-0 rounded-full bg-[rgba(255,255,255,0.08)] hover:bg-[rgba(255,255,255,0.12)] transition-colors"
              >
                <Mic className="size-4.5" />
              </button>
            )}
            {!micSupported && (
              <span
                aria-hidden
                title="Voice search needs Chrome"
                className="absolute right-3 top-1/2 -translate-y-1/2 size-7 shrink-0 rounded-full bg-[secondary]/50 text-ash/50"
              >
                <MicOff className="size-4.5" />
              </span>
            )}
          </form>

          {/* Start camera button - frosted pill with amber rim animation */}
          <button
            type="button"
            className="mt-4 sm:mt-0 w-full sm:w-auto rounded-full border-soft bg-coal px-4 py-2.5 text-sm font-semibold text-[off-white] relative start-camera"
            onClick={() => void window.dispatchEvent(new Event("start-camera"))}
          >
            Start camera
          </button>
        </div>
      </motion.main>

      {/* Faint gradient so the hero does not end on a hard edge */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-48 bg-gradient-to-b from-transparent to-[rgba(0,0,0,0.25)]"
      />

      <section className="relative mx-auto w-full max-w-[1280px] px-6 py-[120px] min-[420px]:px-12">
        <motion.div
          className="section-reveal"
          initial={reduced ? false : { opacity: 0, y: 24 }}
          whileInView={reduced ? undefined : { opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.5 }}
          transition={{ duration: 0.6, ease: "ease-out" }}
        >
          <h2 className="text-[clamp(24px,3vw,36px)] font-semibold tracking-tight text-[var(--text)]">
            Commonly forgotten
          </h2>
          <p className="mt-2 text-[var(--text-muted)]">
            Jump straight to the things that go missing most.
          </p>
        </motion.div>

        <div className="mt-[72px] grid grid-cols-1 justify-items-center gap-x-8 gap-y-[72px] min-[640px]:grid-cols-2 min-[1000px]:grid-cols-3 min-[1280px]:grid-cols-4">
          {COMMON_ITEMS.map((item, index) => {
            const sightings = sightingsByItem?.[index] ?? [];
            const latest = sightings[0];
            // The folder reads its files once on mount, so remount when the data changes.
            const key = `${item.className}-${latest?.id ?? "none"}-${sightings.length}`;
            const files = [...sightings].reverse().map((sighting) => ({
              name: sighting.zone ?? "somewhere",
              meta: relTime(sighting.timestamp, now),
            }));
            return (
              <div
                key={key}
                className="relative"
                style={openItem === item.className ? { zIndex: 30 } : undefined}
              >
                <GlassFolder
                  label={item.label}
                  tone="dark"
                  art={DUSK_ART}
                  seed={index + 3}
                  width={folderWidth}
                  action="more"
                  meta={latest ? `Last seen ${relTime(latest.timestamp, now)}` : "Not seen yet"}
                  files={files}
                  appear
                  appearDelay={index * 60}
                  open={openItem === item.className}
                  onOpenChange={(o) => setOpenItem(o ? item.className : null)}
                  onFileSelect={() => goToItem(item.className)}
                  menu={[{ label: "View all sightings", onSelect: () => goToItem(item.className) }]}
                />
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
