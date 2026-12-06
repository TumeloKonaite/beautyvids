import { useCallback, useId, useRef, useState, type DragEvent } from "react";
import { AlertCircle, CheckCircle2, FileVideo, Loader2, RotateCw, UploadCloud, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import { useVideoUpload, type FlowState } from "@/lib/video/use-video-upload";
import { HlsPlayer } from "./HlsPlayer";

export function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  const u = ["KB", "MB", "GB", "TB"];
  let v = n / 1024, i = 0;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${v.toFixed(v < 10 ? 1 : 0)} ${u[i]}`;
}

const STEPS = ["Select", "Upload", "Process", "Play"] as const;
function stepIndex(s: FlowState) {
  switch (s.phase) {
    case "idle": case "selected": return 0;
    case "preparing": case "uploading": case "completing": return 1;
    case "processing": return 2;
    case "ready": return 3;
    case "error": return s.stage === "processing" ? 2 : 1;
  }
}

const RETRY_LABEL = {
  prepare: "Retry starting upload",
  upload: "Retry upload",
  complete: "Retry finishing upload",
  processing: "Retry",
} as const;

export function VideoUploader() {
  const { api, file, state, select, start, retry, reset, cancel } = useVideoUpload();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [pickError, setPickError] = useState<string | null>(null);
  const inputId = useId();

  const pick = useCallback((f: File | undefined) => {
    if (!f) return;
    if (!f.type.startsWith("video/")) { setPickError(`"${f.name}" isn't a video file.`); return; }
    setPickError(null);
    select(f);
  }, [select]);

  const onDrop = (e: DragEvent) => { e.preventDefault(); setDragging(false); pick(e.dataTransfer.files[0]); };
  const busy = ["preparing", "uploading", "completing", "processing"].includes(state.phase);
  const current = stepIndex(state);

  const refreshPlayback = useCallback(async () => {
    if (state.phase !== "ready") throw new Error("not ready");
    const r = await api.getPlayback(state.uploadId);
    if (!r.ready) throw new Error("not ready");
    return r.playback_url;
  }, [api, state]);

  return (
    <div className="space-y-6">
      <ol className="grid grid-cols-4 gap-2" aria-label="Progress">
        {STEPS.map((label, i) => (
          <li key={label} aria-current={i === current ? "step" : undefined}>
            <div className={cn("h-1 rounded-full transition-colors", i <= current ? "bg-primary" : "bg-muted")} />
            <span className={cn("mt-2 block text-xs font-medium uppercase tracking-wider", i <= current ? "text-foreground" : "text-muted-foreground")}>
              {label}
            </span>
          </li>
        ))}
      </ol>

      {state.phase === "ready" ? (
        <div className="space-y-4">
          <HlsPlayer src={state.playbackUrl} refreshUrl={refreshPlayback} />
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
            <p className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
              <CheckCircle2 className="size-4 shrink-0 text-primary" aria-hidden />
              <span className="truncate">{file?.name} is ready to play</span>
            </p>
            <Button variant="outline" onClick={reset}>Upload another</Button>
          </div>
        </div>
      ) : (
        <>
          {!file ? (
            <label
              htmlFor={inputId}
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
              className={cn(
                "flex cursor-pointer flex-col items-center justify-center gap-4 rounded-xl border-2 border-dashed p-10 text-center transition-colors sm:p-16",
                "focus-within:border-primary focus-within:ring-3 focus-within:ring-ring/50",
                dragging ? "border-primary bg-primary/10" : "border-border hover:border-primary/60 hover:bg-muted/40",
              )}
            >
              <span className="grid size-14 place-items-center rounded-full bg-primary/15 text-primary">
                <UploadCloud className="size-7" aria-hidden />
              </span>
              <span>
                <span className="block text-lg font-semibold">Drop a video here</span>
                <span className="mt-1 block text-sm text-muted-foreground">or press to browse · MP4, MOV, WebM…</span>
              </span>
            </label>
          ) : (
            <div className="rounded-xl border border-border bg-card p-4 sm:p-5">
              <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3">
                <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-muted text-primary">
                  <FileVideo className="size-5" aria-hidden />
                </span>
                <div className="min-w-0">
                  <p className="truncate font-medium" title={file.name}>{file.name}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {file.type || "unknown type"} · {formatBytes(file.size)} ({file.size.toLocaleString()} bytes)
                  </p>
                </div>
                {!busy && (
                  <Button variant="ghost" size="sm" onClick={() => inputRef.current?.click()}>Replace</Button>
                )}
              </div>
              <StatusPanel state={state} onStart={start} onRetry={retry} onCancel={cancel} onReset={reset} />
            </div>
          )}
          <input
            ref={inputRef}
            id={inputId}
            type="file"
            accept="video/*"
            className="sr-only"
            onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }}
          />
          {pickError && <p role="alert" className="text-sm text-destructive">{pickError}</p>}
        </>
      )}
    </div>
  );
}

function StatusPanel({ state, onStart, onRetry, onCancel, onReset }: {
  state: FlowState; onStart: () => void; onRetry: () => void; onCancel: () => void; onReset: () => void;
}) {
  return (
    <div className="mt-5 border-t border-border pt-5" aria-live="polite">
      {state.phase === "selected" && (
        <Button className="w-full sm:w-auto" onClick={onStart}><UploadCloud aria-hidden /> Upload video</Button>
      )}
      {state.phase === "preparing" && <Busy label="Preparing upload…" />}
      {state.phase === "uploading" && (() => {
        const pct = state.total ? Math.floor((state.loaded / state.total) * 100) : 0;
        return (
          <div className="space-y-3">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-sm font-medium">Uploading</span>
              <span className="font-mono text-2xl font-semibold tabular-nums">{pct}%</span>
            </div>
            <Progress value={pct} aria-label="Upload progress" />
            <div className="flex items-center justify-between gap-3">
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                {formatBytes(state.loaded)} / {formatBytes(state.total)}
              </span>
              <Button variant="ghost" size="sm" onClick={onCancel}><X aria-hidden /> Cancel</Button>
            </div>
          </div>
        );
      })()}
      {state.phase === "completing" && <Busy label="Finishing upload…" />}
      {state.phase === "processing" && (
        <Busy label="Processing video" detail={`Status: ${state.status}. This can take a few minutes — you can keep this page open.`} />
      )}
      {state.phase === "error" && (
        <div role="alert" className="space-y-3">
          <p className="flex items-start gap-2 text-sm">
            <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
            <span>{state.message}</span>
          </p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={onRetry}>
              <RotateCw aria-hidden />
              {state.stage === "complete" && state.retryWithNewSession ? "Retry upload" : RETRY_LABEL[state.stage]}
            </Button>
            <Button variant="ghost" onClick={onReset}>Start over</Button>
          </div>
        </div>
      )}
    </div>
  );
}

function Busy({ label, detail }: { label: string; detail?: string }) {
  return (
    <div className="flex items-start gap-3">
      <Loader2 className="mt-0.5 size-5 shrink-0 animate-spin text-primary" aria-hidden />
      <div>
        <p className="text-sm font-medium">{label}</p>
        {detail && <p className="mt-1 text-xs text-muted-foreground">{detail}</p>}
      </div>
    </div>
  );
}
