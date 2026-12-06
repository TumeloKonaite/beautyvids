import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, type UploadSession } from "./api";
import { getVideoApi } from "./config";
import { GarageUploadError, putToGarage } from "./garage-put";

export type FailedStage = "prepare" | "upload" | "complete" | "processing";

export type FlowState =
  | { phase: "idle" }
  | { phase: "selected" }
  | { phase: "preparing" }
  | { phase: "uploading"; loaded: number; total: number }
  | { phase: "completing" }
  | { phase: "processing"; status: string; startedAt: number }
  | { phase: "ready"; uploadId: string; playbackUrl: string }
  | { phase: "error"; stage: FailedStage; message: string; retryWithNewSession?: boolean };

const POLL_START_MS = 2000;
const POLL_MAX_MS = 15000;
const PROCESSING_TIMEOUT_MS = 10 * 60_000;
const MAX_TRANSIENT_POLL_ERRORS = 3;

const describe = (e: unknown, fallback: string) =>
  e instanceof ApiError || e instanceof GarageUploadError ? e.message : fallback;

export function useVideoUpload() {
  const api = getVideoApi();
  const [file, setFile] = useState<File | null>(null);
  const [state, setState] = useState<FlowState>({ phase: "idle" });
  const session = useRef<UploadSession | null>(null);
  const uploaded = useRef(false); // bytes for the current session are in Garage
  const completed = useRef(new Set<string>()); // guards duplicate /complete calls
  const completing = useRef<Promise<void> | null>(null);
  const abort = useRef<AbortController | null>(null);
  const pollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stopAll = useCallback(() => {
    abort.current?.abort();
    abort.current = null;
    if (pollTimer.current) clearTimeout(pollTimer.current);
    pollTimer.current = null;
  }, []);
  useEffect(() => stopAll, [stopAll]);

  const poll = useCallback(
    (uploadId: string) => {
      const startedAt = Date.now();
      let delay = POLL_START_MS;
      let transient = 0;
      setState({ phase: "processing", status: "processing", startedAt });
      const tick = async () => {
        try {
          const r = await api.getPlayback(uploadId);
          transient = 0;
          if (r.ready) return setState({ phase: "ready", uploadId, playbackUrl: r.playback_url });
          if (r.status === "failed")
            return setState({
              phase: "error",
              stage: "processing",
              message: r.message ?? "The video couldn't be processed. Try uploading again or a different file.",
            });
          setState({ phase: "processing", status: r.status, startedAt });
        } catch (e) {
          if (e instanceof ApiError && e.retryable && ++transient <= MAX_TRANSIENT_POLL_ERRORS) {
            // transient: keep polling
          } else {
            return setState({ phase: "error", stage: "processing", message: describe(e, "Couldn't check processing status.") });
          }
        }
        if (Date.now() - startedAt > PROCESSING_TIMEOUT_MS)
          return setState({ phase: "error", stage: "processing", message: "Processing is taking longer than expected." });
        delay = Math.min(POLL_MAX_MS, Math.round(delay * 1.5));
        pollTimer.current = setTimeout(tick, delay);
      };
      pollTimer.current = setTimeout(tick, POLL_START_MS);
    },
    [api],
  );

  const complete = useCallback(async () => {
    const s = session.current;
    if (!s) return;
    if (completed.current.has(s.upload_id)) return poll(s.upload_id);
    if (completing.current) return completing.current; // in-flight: don't send twice
    setState({ phase: "completing" });
    completing.current = (async () => {
      try {
        await api.completeUpload(s.upload_id);
        completed.current.add(s.upload_id);
        poll(s.upload_id);
      } catch (e) {
        setState({
          phase: "error",
          stage: "complete",
          message: describe(e, "Couldn't finish the upload."),
          // The backend uses 409 for a missing object or metadata mismatch, not for
          // an already-completed request. A fresh session and PUT is the useful retry.
          retryWithNewSession: e instanceof ApiError && e.status === 409,
        });
      } finally {
        completing.current = null;
      }
    })();
    return completing.current;
  }, [api, poll]);

  const newSession = useCallback(
    async (f: File) =>
      api.createUpload({ filename: f.name, content_type: f.type, file_size: f.size }),
    [api],
  );

  const upload = useCallback(
    async (f: File, forceNewSession = false) => {
      stopAll();
      const ctrl = new AbortController();
      abort.current = ctrl;
      if (forceNewSession || !session.current) {
        setState({ phase: "preparing" });
        try {
          session.current = await newSession(f);
          uploaded.current = false;
        } catch (e) {
          if (ctrl.signal.aborted) return;
          return setState({ phase: "error", stage: "prepare", message: describe(e, "Couldn't start the upload.") });
        }
      }
      let refreshedOnce = false;
      while (!ctrl.signal.aborted) {
        const s: UploadSession = session.current!;
        setState({ phase: "uploading", loaded: 0, total: f.size });
        try {
          await putToGarage(s.upload_url, s.headers, f, (loaded, total) =>
            setState({ phase: "uploading", loaded, total }), ctrl.signal);
          uploaded.current = true;
          return complete();
        } catch (e) {
          if (ctrl.signal.aborted) return;
          if (e instanceof GarageUploadError && e.kind === "expired" && !refreshedOnce) {
            refreshedOnce = true;
            setState({ phase: "preparing" });
            try {
              session.current = api.refreshUploadUrl
                ? await api.refreshUploadUrl(s.upload_id)
                : await newSession(f); // no refresh endpoint: new session, new upload_id
              continue;
            } catch (err) {
              return setState({ phase: "error", stage: "prepare", message: describe(err, "Couldn't get a new upload link.") });
            }
          }
          const expired = e instanceof GarageUploadError && e.kind === "expired";
          if (expired) session.current = null; // next retry starts a fresh session
          return setState({
            phase: "error",
            stage: "upload",
            message: expired ? "The upload link expired again." : describe(e, "The upload failed."),
          });
        }
      }
    },
    [api, complete, newSession, stopAll],
  );

  const select = useCallback(
    (f: File) => {
      stopAll();
      session.current = null;
      uploaded.current = false;
      setFile(f);
      setState({ phase: "selected" });
    },
    [stopAll],
  );

  const reset = useCallback(() => {
    stopAll();
    session.current = null;
    uploaded.current = false;
    setFile(null);
    setState({ phase: "idle" });
  }, [stopAll]);

  const cancel = useCallback(() => {
    stopAll();
    setState({ phase: "selected" });
  }, [stopAll]);

  const retry = useCallback(() => {
    if (!file || state.phase !== "error") return;
    switch (state.stage) {
      case "prepare":
        return upload(file, true);
      case "upload":
        return upload(file); // reuses session if still valid
      case "complete":
        return state.retryWithNewSession ? upload(file, true) : complete();
      case "processing": {
        const id = session.current?.upload_id;
        if (id && completed.current.has(id)) return poll(id);
        return upload(file, true);
      }
    }
  }, [file, state, upload, complete, poll]);

  const start = useCallback(() => file && upload(file, !session.current || uploaded.current), [file, upload]);

  return { api, file, state, select, start, retry, reset, cancel, uploadId: session.current?.upload_id ?? null };
}
