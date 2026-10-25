import { useCallback, useEffect, useRef, useState } from "react";

/* Minimal shapes for the Web Speech API (Chrome-only, no TS lib types). */
interface SpeakerEvent {
  results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>;
}
interface RecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((e: SpeakerEvent) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: unknown) => void) | null;
  start(): void;
  stop(): void;
}
type RecognitionCtor = new () => RecognitionLike;

function getRecognitionCtor(): RecognitionCtor | null {
  const w = window as unknown as {
    SpeechRecognition?: RecognitionCtor;
    webkitSpeechRecognition?: RecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const get = getRecognitionCtor();

export interface Voice {
  supported: boolean;
  listening: boolean;
  interim: string;
  start(): void;
  stop(): void;
}

/** Push-to-talk speech search. `onFinal` fires once with the full phrase. */
export function useVoice(onFinal: (text: string) => void): Voice {
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState("");
  const recRef = useRef<RecognitionLike | null>(null);
  const finalRef = useRef(onFinal);
  finalRef.current = onFinal;

  useEffect(() => {
    return () => {
      const rec = recRef.current;
      recRef.current = null;
      if (rec) { rec.onresult = null; rec.onend = null; rec.onerror = null; }
      try {
        rec?.stop();
      } catch {
        /* already stopped */
      }
    };
  }, []);

  const start = useCallback(() => {
    if (!get || recRef.current) return;
    try {
      const rec = new get();
      rec.lang = "en-US";
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 1;
      rec.onresult = (e) => {
        let final = "";
        let partial = "";
        for (let i = 0; i < e.results.length; i++) {
          const r = e.results[i];
          const text = r[0]?.transcript ?? "";
          if (r.isFinal) final += text;
          else partial += text;
        }
        if (final.trim()) {
          finalRef.current(final.trim());
          try {
            rec.stop();
          } catch {
            /* noop */
          }
        } else {
          setInterim(partial);
        }
      };
      rec.onend = () => {
        recRef.current = null;
        setListening(false);
        setInterim("");
      };
      rec.onerror = () => {
        recRef.current = null;
        setListening(false);
        setInterim("");
      };
      recRef.current = rec;
      rec.start();
      setListening(true);
      setInterim("");
    } catch {
      recRef.current = null;
      setListening(false);
      setInterim("");
    }
  }, []);

  const stop = useCallback(() => {
    try {
      recRef.current?.stop();
    } catch {
      /* noop */
    }
  }, []);

  return { supported: get != null, listening, interim, start, stop };
}
