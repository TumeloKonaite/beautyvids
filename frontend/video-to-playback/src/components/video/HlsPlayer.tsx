import { useEffect, useRef, useState, type ChangeEvent } from "react";
import type Hls from "hls.js";
import { AlertTriangle, Loader2, Play, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";

interface Props {
  src: string;
  /** Returns a fresh playback URL (expired signed URLs). */
  refreshUrl: () => Promise<string>;
  autoPlay?: boolean;
}

interface QualityLevel {
  index: number;
  height: number;
  bitrate: number;
}

const MAX_REFRESHES = 2; // per load attempt; prevents endless refresh loops

export function HlsPlayer({ src, refreshUrl, autoPlay = false }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const autoplayAttempted = useRef(false);
  const hlsRef = useRef<Hls | null>(null);
  const [url, setUrl] = useState(src);
  const [qualities, setQualities] = useState<QualityLevel[]>([]);
  const [selectedQuality, setSelectedQuality] = useState("auto");
  const [loading, setLoading] = useState(true);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const refreshes = useRef(0);
  const resumeAt = useRef(0);
  const resumePlaying = useRef(false);
  const hasPlayed = useRef(false);
  const selectedQualityRef = useRef("auto");

  useEffect(() => {
    setLoading(true);
    setAutoplayBlocked(false);
    setError(null);
    setQualities([]);
    selectedQualityRef.current = "auto";
    setSelectedQuality("auto");
    setUrl(src);
  }, [src]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    let hls: Hls | null = null;
    let disposed = false;
    hlsRef.current = null;
    autoplayAttempted.current = false;
    setAutoplayBlocked(false);
    setQualities([]);
    setLoading(true);

    const onLoading = () => setLoading(true);
    const onReady = () => {
      setLoading(false);
      if (autoPlay && !autoplayAttempted.current) {
        autoplayAttempted.current = true;
        void video.play().then(
          () => setAutoplayBlocked(false),
          (playError: unknown) => {
            if (playError instanceof DOMException && playError.name === "NotAllowedError") {
              setAutoplayBlocked(true);
            }
          },
        );
      }
    };
    const onPlaying = () => {
      hasPlayed.current = true;
      setLoading(false);
    };
    const setPlayerError = (message: string) => {
      setLoading(false);
      setError(message);
    };

    const onExpired = async () => {
      resumeAt.current = video.currentTime || resumeAt.current;
      resumePlaying.current = !video.paused;
      if (refreshes.current >= MAX_REFRESHES) {
        setPlayerError("The playback link keeps failing. Try again in a moment.");
        return;
      }
      refreshes.current++;
      setLoading(true);
      try {
        const next = await refreshUrl();
        if (!disposed) setUrl(next);
      } catch {
        if (!disposed) setPlayerError("Couldn't get a fresh playback link.");
      }
    };

    const onLoaded = () => {
      if (resumeAt.current > 0) video.currentTime = resumeAt.current;
      if (resumePlaying.current) {
        resumePlaying.current = false;
        void video.play().catch(() => undefined);
      }
    };
    video.addEventListener("loadedmetadata", onLoaded);
    video.addEventListener("loadstart", onLoading);
    video.addEventListener("emptied", onLoading);
    video.addEventListener("waiting", onLoading);
    video.addEventListener("stalled", onLoading);
    video.addEventListener("loadeddata", onReady);
    video.addEventListener("canplay", onReady);
    video.addEventListener("playing", onPlaying);

    const useNative = video.canPlayType("application/vnd.apple.mpegurl") !== "";
    const onNativeError = () => {
      const code = video.error?.code;
      if (code === MediaError.MEDIA_ERR_NETWORK) void onExpired();
      else setPlayerError("This video can't be played on this device.");
    };

    void import("hls.js").then(({ default: HlsCtor }) => {
      if (disposed) return;
      if (!HlsCtor.isSupported()) {
        if (useNative) {
          video.src = url;
          video.addEventListener("error", onNativeError);
        } else {
          setPlayerError("Your browser doesn't support streaming video.");
        }
        return;
      }

      hls = new HlsCtor();
      hlsRef.current = hls;
      hls.on(HlsCtor.Events.MANIFEST_PARSED, () => {
        if (!hls) return;
        const available = hls.levels
          .map((level, index) => ({ index, height: level.height, bitrate: level.bitrate }))
          .sort((a, b) => a.height - b.height || a.bitrate - b.bitrate);
        setQualities(available);

        const selection = selectedQualityRef.current;
        if (selection !== "auto" && Number(selection) < available.length) {
          hls.nextLevel = Number(selection);
        } else if (selection !== "auto") {
          selectedQualityRef.current = "auto";
          setSelectedQuality("auto");
        }
      });
      hls.on(HlsCtor.Events.ERROR, (_e, data) => {
        if (!data.fatal) return;
        const status = data.response?.code;
        if (data.type === HlsCtor.ErrorTypes.NETWORK_ERROR) {
          if (status === 401 || status === 403 || status === 410 || status === 404) void onExpired();
          else setPlayerError("Network problem while streaming the video.");
        } else if (data.type === HlsCtor.ErrorTypes.MEDIA_ERROR) {
          hls?.recoverMediaError();
        } else setPlayerError("Playback failed.");
      });
      hls.loadSource(url);
      hls.attachMedia(video);
    });
    return () => {
      disposed = true;
      video.removeEventListener("loadedmetadata", onLoaded);
      video.removeEventListener("loadstart", onLoading);
      video.removeEventListener("emptied", onLoading);
      video.removeEventListener("waiting", onLoading);
      video.removeEventListener("stalled", onLoading);
      video.removeEventListener("loadeddata", onReady);
      video.removeEventListener("canplay", onReady);
      video.removeEventListener("playing", onPlaying);
      video.removeEventListener("error", onNativeError);
      if (hlsRef.current === hls) hlsRef.current = null;
      hls?.destroy();
    };
  }, [url, attempt, refreshUrl]);

  const changeQuality = (event: ChangeEvent<HTMLSelectElement>) => {
    const selection = event.currentTarget.value;
    selectedQualityRef.current = selection;
    setSelectedQuality(selection);
    if (hlsRef.current) {
      hlsRef.current.nextLevel = selection === "auto" ? -1 : Number(selection);
    }
  };

  const retry = async () => {
    setLoading(true);
    setError(null);
    refreshes.current = 0;
    try {
      setUrl(await refreshUrl());
    } catch {
      setLoading(false);
      setError("Couldn't get a fresh playback link.");
    }
    setAttempt((a) => a + 1);
  };

  return (
    <div className="relative overflow-hidden rounded-xl border border-border bg-black">
      <video
        ref={videoRef}
        crossOrigin="anonymous"
        controls
        autoPlay={autoPlay}
        preload="auto"
        playsInline
        className="aspect-video w-full bg-black"
        aria-label="Uploaded video"
      />
      {qualities.length > 1 && (
        <label className="absolute right-3 top-3 z-20 flex items-center gap-2 rounded-md bg-black/75 px-3 py-2 text-xs text-white shadow-lg">
          <span>Quality</span>
          <select
            aria-label="Video quality"
            value={selectedQuality}
            onChange={changeQuality}
            className="cursor-pointer bg-transparent font-medium outline-none"
          >
            <option value="auto" className="bg-background text-foreground">Auto</option>
            {qualities.map((quality) => {
              const sameHeight = qualities.filter((candidate) => candidate.height === quality.height).length > 1;
              const label = quality.height
                ? `${quality.height}p${sameHeight ? ` · ${Math.round(quality.bitrate / 1000)} kbps` : ""}`
                : `${Math.round(quality.bitrate / 1000)} kbps`;
              return (
                <option key={quality.index} value={String(quality.index)} className="bg-background text-foreground">
                  {label}
                </option>
              );
            })}
          </select>
        </label>
      )}
      {loading && !error && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-black/65 p-6 text-center text-white"
        >
          <Loader2 className="size-8 animate-spin text-primary" aria-hidden />
          <p className="text-sm font-medium">
            {hasPlayed.current ? "Buffering video…" : "Loading video…"}
          </p>
          {!hasPlayed.current && (
            <p className="max-w-sm text-xs text-white/70">Getting the first part of the stream ready.</p>
          )}
        </div>
      )}
      {autoplayBlocked && !loading && !error && (
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-black/45 p-6 text-center text-white">
          <p className="text-sm">Press play to start this video.</p>
          <Button
            onClick={() => {
              const video = videoRef.current;
              if (video) void video.play().then(() => setAutoplayBlocked(false)).catch(() => setAutoplayBlocked(true));
            }}
            variant="secondary"
          >
            <Play aria-hidden /> Play video
          </Button>
        </div>
      )}
      {error && (
        <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/85 p-6 text-center">
          <AlertTriangle className="size-8 text-destructive" aria-hidden />
          <p className="max-w-sm text-sm text-white">{error}</p>
          <Button onClick={retry} variant="secondary" size="sm">
            <RotateCw aria-hidden /> Retry playback
          </Button>
        </div>
      )}
    </div>
  );
}
