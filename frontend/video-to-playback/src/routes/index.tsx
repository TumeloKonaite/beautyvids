import { createFileRoute } from "@tanstack/react-router";
import { VideoUploader } from "@/components/video/VideoUploader";
import { useMock } from "@/lib/video/config";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Reel — Upload & stream video" },
      { name: "description", content: "Upload a video, track processing and stream it when ready." },
    ],
  }),
  component: Index,
});

function Index() {
  return (
    <main className="min-h-screen bg-background px-4 py-10 text-foreground sm:py-20">
      <div className="mx-auto max-w-2xl">
        <header className="mb-10 grid grid-cols-[minmax(0,1fr)_auto] items-end gap-4">
          <div className="min-w-0">
            <p className="font-mono text-xs uppercase tracking-[0.25em] text-primary">Reel</p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">Upload a video</h1>
            <p className="mt-2 text-sm text-muted-foreground">Sent straight to storage, processed for streaming, ready to play.</p>
          </div>
          <div className="flex shrink-0 items-center gap-3">
            {useMock && (
              <span className="rounded-full border border-primary/40 px-3 py-1 font-mono text-[11px] uppercase tracking-wider text-primary">
                Demo mode
              </span>
            )}
            <a
              href="/library"
              className="rounded-md border border-border px-3 py-2 text-sm font-medium transition-colors hover:bg-muted"
            >
              Video library
            </a>
          </div>
        </header>
        <VideoUploader />
      </div>
    </main>
  );
}
