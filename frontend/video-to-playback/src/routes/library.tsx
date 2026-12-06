import { useCallback, useEffect, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { AlertCircle, CheckCircle2, Clock3, Film, Loader2, Play, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { HlsPlayer } from "@/components/video/HlsPlayer";
import { ApiError, type VideoRecord } from "@/lib/video/api";
import { getVideoApi } from "@/lib/video/config";

export const Route = createFileRoute("/library")({
  head: () => ({
    meta: [
      { title: "Reel — Video library" },
      { name: "description", content: "Browse uploaded videos and play published streams." },
    ],
  }),
  component: LibraryPage,
});

const api = getVideoApi();

function errorMessage(error: unknown) {
  return error instanceof ApiError || error instanceof Error
    ? error.message
    : "Couldn't load the video library. Please try again.";
}

function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let size = bytes / 1024;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit++;
  }
  return `${size.toFixed(size < 10 ? 1 : 0)} ${units[unit]}`;
}

function videoStatus(video: VideoRecord) {
  if (video.status === "failed" || video.processing_status === "failed") return "Failed";
  if (video.processing_status === "published") return "Ready to play";
  if (video.processing_status === "processing") return "Processing";
  if (video.status === "pending") return "Upload pending";
  return "Uploaded";
}

function LibraryPage() {
  const [videos, setVideos] = useState<VideoRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [selectedVideo, setSelectedVideo] = useState<VideoRecord | null>(null);
  const [playbackUrl, setPlaybackUrl] = useState<string | null>(null);
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [playbackLoading, setPlaybackLoading] = useState(false);
  const playbackRequest = useRef(0);
  const playerSectionRef = useRef<HTMLElement>(null);

  const loadVideos = useCallback(async () => {
    setLoading(true);
    setListError(null);
    try {
      const result = await api.listVideos();
      setVideos(result.videos);
      setTotal(result.total);
    } catch (error) {
      setListError(errorMessage(error));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadVideos();
  }, [loadVideos]);

  useEffect(() => {
    if (playbackUrl || playbackError) {
      playerSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [playbackUrl, playbackError]);

  const openVideo = async (video: VideoRecord) => {
    const requestId = ++playbackRequest.current;
    setSelectedVideo(video);
    setPlaybackUrl(null);
    setPlaybackError(null);
    setPlaybackLoading(true);
    try {
      const result = await api.getPlayback(video.upload_id);
      if (requestId !== playbackRequest.current) return;
      if (result.ready) {
        setPlaybackUrl(result.playback_url);
      } else {
        setPlaybackError(
          result.message ??
            (result.status === "failed"
              ? "This video failed processing."
              : "This video is still processing. Try again shortly."),
        );
      }
    } catch (error) {
      if (requestId === playbackRequest.current) setPlaybackError(errorMessage(error));
    } finally {
      if (requestId === playbackRequest.current) setPlaybackLoading(false);
    }
  };

  const refreshPlayback = useCallback(async () => {
    if (!selectedVideo) throw new Error("Select a video first.");
    const result = await api.getPlayback(selectedVideo.upload_id);
    if (!result.ready) {
      throw new Error(result.message ?? "This video is not ready for playback yet.");
    }
    return result.playback_url;
  }, [selectedVideo]);

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6 sm:py-12">
      <div className="mx-auto max-w-5xl space-y-8">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.25em] text-primary">Reel</p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">Video library</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Browse uploads and play videos once processing is complete.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={() => void loadVideos()} disabled={loading}>
              {loading ? <Loader2 className="animate-spin" aria-hidden /> : <RefreshCw aria-hidden />}
              Refresh
            </Button>
            <Link
              to="/"
              className="inline-flex h-10 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
            >
              Upload video
            </Link>
          </div>
        </header>

        {selectedVideo && (
          <section ref={playerSectionRef} aria-labelledby="selected-video-heading" className="scroll-mt-6 space-y-4 border-t border-border pt-7">
            <div>
              <p className="font-mono text-[11px] uppercase tracking-wider text-primary">Selected video</p>
              <h2 id="selected-video-heading" className="mt-1 truncate text-lg font-semibold" title={selectedVideo.filename}>
                {selectedVideo.filename}
              </h2>
            </div>
            {playbackLoading && (
              <div className="flex items-center gap-3 rounded-xl border border-border bg-card p-5 text-sm text-muted-foreground" role="status">
                <Loader2 className="size-5 animate-spin text-primary" aria-hidden />
                Requesting playback…
              </div>
            )}
            {playbackError && !playbackLoading && (
              <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-5">
                <p className="flex items-start gap-2 text-sm text-muted-foreground">
                  <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
                  {playbackError}
                </p>
                <Button variant="outline" size="sm" onClick={() => void openVideo(selectedVideo)}>
                  <RefreshCw aria-hidden /> Try again
                </Button>
              </div>
            )}
            {playbackUrl && !playbackLoading && (
              <HlsPlayer key={selectedVideo.upload_id} src={playbackUrl} refreshUrl={refreshPlayback} autoPlay />
            )}
          </section>
        )}

        <section aria-labelledby="library-list-heading" className="space-y-4">
          <div className="flex items-baseline justify-between gap-4">
            <h2 id="library-list-heading" className="text-lg font-semibold">All videos</h2>
            <span className="text-sm text-muted-foreground">{total} {total === 1 ? "video" : "videos"}</span>
          </div>

          {listError && (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm">
              <span className="flex items-center gap-2 text-destructive">
                <AlertCircle className="size-4 shrink-0" aria-hidden />
                {listError}
              </span>
              <Button variant="outline" size="sm" onClick={() => void loadVideos()}>Try again</Button>
            </div>
          )}

          {loading && videos.length === 0 ? (
            <div className="flex items-center justify-center gap-3 rounded-xl border border-border bg-card p-12 text-sm text-muted-foreground" role="status">
              <Loader2 className="size-5 animate-spin text-primary" aria-hidden />
              Loading videos…
            </div>
          ) : !listError && videos.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-card/50 p-12 text-center">
              <Film className="mx-auto size-8 text-muted-foreground" aria-hidden />
              <p className="mt-3 font-medium">No videos yet</p>
              <p className="mt-1 text-sm text-muted-foreground">Upload a video and it will appear here.</p>
            </div>
          ) : videos.length > 0 ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {videos.map((video) => {
                const status = videoStatus(video);
                const ready = video.processing_status === "published";
                const selected = selectedVideo?.upload_id === video.upload_id;
                const isOpening = playbackLoading && selected;
                return (
                  <button
                    key={video.upload_id}
                    type="button"
                    onClick={() => void openVideo(video)}
                    aria-label={`Request playback for ${video.filename}`}
                    className={`group rounded-xl border bg-card p-4 text-left transition-colors hover:border-primary/60 hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${selected ? "border-primary" : "border-border"}`}
                  >
                    <div className="flex items-start gap-3">
                      <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-muted text-primary">
                        {isOpening ? <Loader2 className="size-5 animate-spin" aria-hidden /> : ready ? <Play className="size-5" aria-hidden /> : <Film className="size-5" aria-hidden />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium" title={video.filename}>{video.filename}</span>
                        <span className="mt-1 block text-xs text-muted-foreground">
                          {formatFileSize(video.file_size)} · {new Date(video.created_at).toLocaleDateString()}
                        </span>
                      </span>
                    </div>
                    <span className="mt-4 flex items-center gap-2 text-xs text-muted-foreground">
                      {ready ? <CheckCircle2 className="size-3.5 text-primary" aria-hidden /> : <Clock3 className="size-3.5" aria-hidden />}
                      {status}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : null}
        </section>

      </div>
    </main>
  );
}
