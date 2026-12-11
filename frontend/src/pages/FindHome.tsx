import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { Search, Mic, MicOff } from "lucide-react";
import { motion, useReducedMotion } from "framer-motion";

import { imageUrl } from "@/ambient/api";
import { useBackend } from "@/ambient/use-backend";
import type { Detection } from "@/ambient/types";
// keep Detection in scope for the usePoll generic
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
  const [viewport, setViewport] = useState(() => typeof window === "undefined" ? 1440 : window.innerWidth);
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
  const { data: sightingsByItem } = usePoll(() => Promise.all(COMMON_ITEMS.map((item) => backend.detections({ label: item.className, limit: 4 }))), 20_000, source);
  const folderWidth = useFolderWidth();
  const [openItem, setOpenItem] = useState<string | null>(null);
  // A folder shows only the photos of its own object.
  const goToPhotos = (className: string) => navigate(`/photos/${encodeURIComponent(className)}`);

  const listening = voice.listening;
  const micSupported = voice.supported;

  /* ---- Scroll-linked effects (Find page only) ---- */
  const [scrollY, setScrollY] = useState(0);
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  const [bgFilter, setBgFilter] = useState("blur(0px) brightness(1)");

  const clamp = (num: number, min: number, max: number) => Math.max(min, Math.min(max, num));

  useEffect(() => {
    setScrollY(window.scrollY);
  }, []);

  useEffect(() => {
    const updateBgFilter = () => {
      const p = clamp((scrollY - 0.35 * vh) / (0.25 * vh), 0, 1);
      setBgFilter(`blur(${14 * p}px) brightness(${1 - 0.5 * p})`);
    };

    const handleScroll = () => {
      requestAnimationFrame(updateBgFilter);
    };

    window.addEventListener("scroll", handleScroll, { passive: true });
    updateBgFilter();

    return () => {
      window.removeEventListener("scroll", handleScroll);
    };
  }, [scrollY, vh, reduced]);

  const bgRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    bgRef.current = document.querySelector<HTMLElement>(".app-bg");
    if (bgRef.current && !reduced) {
      bgRef.current.style.filter = "blur(0px) brightness(1)";
      bgRef.current.style.willChange = "filter";
    }
    return () => {
      if (bgRef.current) {
        bgRef.current.style.filter = "";
        bgRef.current.style.willChange = "";
      }
    };
  }, [bgRef, reduced]);

  // Subscribe to the derived value.
  useEffect(() => {
    if (bgRef.current && !reduced) {
      bgRef.current.style.filter = bgFilter;
    }
    return () => {
      if (bgRef.current) {
        bgRef.current.style.filter = "";
      }
    };
  }, [bgFilter]);

  // On mount: scroll to top and set history scroll restoration
  useEffect(() => {
    history.scrollRestoration = "manual";
    window.scrollTo(0, 0);
  }, []);

  // Start camera amber rim CSS
  useEffect(() => {
    const style = document.createElement("style");
    style.textContent = `
      .start-camera::before {
        content: "";
        position: absolute;
        inset: 0;
        padding: 1px;
        border-radius: inherit;
        pointer-events: none;
        background: conic-gradient(from var(--edge-angle), rgba(247,185,128,0.15), rgba(247,185,128,0.95) 12%, rgba(247,185,128,0.15) 30%, rgba(247,185,128,0.15) 100%);
        -webkit-mask-image: linear-gradient(#000,#000), linear-gradient(#000,#000);
        -webkit-mask-clip: content-box, border-box;
        -webkit-mask-composite: xor;
        mask-image: linear-gradient(#000,#000), linear-gradient(#000,#000);
        mask-clip: content-box, border-box;
        mask-composite: exclude;
      }
      .start-camera {
        --edge-angle: 0deg;
        animation: rotate-rim 6s linear infinite;
        box-shadow: 0 0 24px rgba(247,185,128,0.22), inset 0 0 14px rgba(247,185,128,0.10);
      }
      .start-camera:hover {
        box-shadow: 0 0 24px rgba(247,185,128,0.35), inset 0 0 14px rgba(247,185,128,0.15);
      }
      .start-camera:focus-visible {
        box-shadow: 0 0 0 3px rgba(247,185,128,0.25);
      }
      @media (prefers-reduced-motion: reduce) {
        .start-camera {
          animation: none;
          --edge-angle: 0deg;
          box-shadow: 0 0 0 1px rgba(247,185,128,0.65), 0 0 24px rgba(247,185,128,0.22), inset 0 0 14px rgba(247,185,128,0.10);
        }
        @supports not ((-webkit-mask-composite: xor) or (mask-composite: exclude)) {
          .start-camera::before {
            background: rgba(247,185,128,0.3);
            -webkit-mask-image: none;
            mask-image: none;
          }
        }
      }
      @keyframes rotate-rim {
        to { --edge-angle: 360deg; }
      }
    `;
    document.head.appendChild(style);
    return () => {
      document.head.removeChild(style);
    };
  }, [reduced]);

  return (
    <>
      <div className="relative min-h-[100svh] px-4 sm:px-6 py-96 md:py-128 bg-transparent">
        {/* Two-column hero grid */}
        <section className="max-w-1280px mx-auto grid grid-cols-1 sm:grid-cols-2 gap-[clamp(48px,6vw,96px)] items-center overflow-hidden">

          {/* Left column: text content */}
          <div className="text-left col-span-1 sm:col-span-1">
            <p className="ebrower text-[var(--text-accent)] text-[0.85rem] sm:text-sm nowrap leading-none"
              style={{ textTransform: "none", fontWeight: "600", letterSpacing: "0.14em" }}
            >
              Ambient memory · search first
            </p>

            <h1 className="mt-4 text-[clamp(40px,4.6vw,72px)] leading-[1.05] text-[var(--text)]">
              <span className="relative inline-block">
                What are you <span className="bg-gradient-to-r from-[#F4F1EA] to-[#F7B980] bg-clip-text text-transparent">looking for?</span>
              </span>
            </h1>

            <p className="mt-6 max-w-[460px] text-[var(--text-muted)] leading-relaxed">
              Ask about anything the room has seen. It runs entirely on this device — nothing is uploaded, no photos are stored.
            </p>
          </div>

          {/* Right column: search bar and start camera */}
          <div className="sm:col-span-1 sm:row-span-1 self-center flex flex-col items-center gap-4">
            {/* Search bar - frosted pill */}
            <form
              role="search"
              onSubmit={submit}
              className="relative flex items-center gap-3 h-[64px] w-full max-w-[560px] rounded-full bg-[rgba(255,255,255,0.10)] border border-2 border-[rgba(255,255,255,0.22)] backdrop-filter blur(20px) saturate(140%) transition-300ms focus-visible:ring-0 focus-visible:outline-none focus-within:outline-none focus-within:ring-4 focus-within:ring-inset focus-within:border-2 focus-within:border-[rgba(255,255,255,0.35)] focus-within:ring-4 focus-within:ring-inset focus-within:ring-[rgba(255,255,255,0.06)]"
              style={{ padding: '0 12px 0 22px' }}
            >
              <Search className="size-5 shrink-0 text-ash/60" />
              <input
                type="text"
                value={listening ? voice.interim || "listening…" : query}
                onChange={(e) => setQuery(e.target.value)}
                maxLength={200}
                placeholder="mobile, keys yesterday…"
                aria-label="What are you looking for?"
                className="flex-1 bg-transparent text-base font-semibold text-bone placeholder:text-ash/55 outline-none"
              />
              {micSupported && (
                <button
                  type="button"
                  onClick={() => (listening ? voice.stop() : voice.start())}
                  title={listening ? "Stop listening" : "Search by voice"}
                  aria-label={listening ? "Stop voice search" : "Voice search"}
                  className="size-10 rounded-full bg-[rgba(255,255,255,0.08)] hover:bg-[rgba(255,255,255,0.12)] transition-colors absolute right-0 top-1/2 -translate-y-1/2"
                >
                  <Mic className="size-4.5" />
                </button>
              )}
              {!micSupported && (
                <span
                  aria-hidden
                  title="Voice search needs Chrome"
                  className="size-10 rounded-full bg-[secondary]/50 text-ash/50 absolute right-0 top-1/2 -translate-y-1/2"
                >
                  <MicOff className="size-4.5" />
                </span>
              )}
            </form>

            {/* Start camera button - frosted pill with amber rim animation */}
            <button
              type="button"
              className="mt-4 sm:mt-0 w-full sm:w-auto rounded-full border-soft bg-coal px-4 py-2.5 text-sm font-semibold text-[off-white] relative start-camera"
              onClick={() => window.dispatchEvent(new Event("start-camera"))}
            >
              Start camera
            </button>
          </div>
        </section>
      </div>

      {/* Compact search bar - appears on scroll */}
      {!reduced && (
        <motion.form
          role="search"
          onSubmit={submit}
          aria-hidden={true}
          aria-label="Search"
          className="compact-search frosted fixed left-1/2 top-5 z-40 -translate-x-1/2 flex items-center gap-2 rounded-full border-0 pl-4 pr-2 md:pl-4 focus-visible:ring-0 focus-visible:outline-none focus-within:outline-none focus-within:ring-4 focus-within:ring-[rgba(255,255,255,0.06)] focus-within:ring-inset focus-within:border-2 focus-within:border-[rgba(255,255,255,0.35)] transition-300ms"
          style={{
            width: "min(520px, 80vw)",
            height: 48,
            pointerEvents: "auto",
            opacity: 0,
            visibility: "hidden",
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

        <div className="grid grid-cols-1 justify-items-center gap-x-8 gap-y-[72px] min-[640px]:grid-cols-2 min-[1000px]:grid-cols-3 min-[1280px]:grid-cols-4">
          {COMMON_ITEMS.map((item, index) => {
            const sightings = sightingsByItem?.[index] ?? [] as Detection[];
            const latest = sightings[0];
            // The folder reads its files once on mount, so remount when the data changes.
            const key = `${item.className}-${latest?.id ?? "none"}-${sightings.length}`;
            const files = [...sightings].reverse().map((sighting) => ({
              name: sighting.zone ?? "somewhere",
              image: imageUrl(sighting.image_path),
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
                  onFileSelect={() => goToPhotos(item.className)}
                  menu={[{ label: "View all photos", onSelect: () => goToPhotos(item.className) }]}
                />
              </div>
            );
          })}
        </div>
      </section>
    </>
  );
}
