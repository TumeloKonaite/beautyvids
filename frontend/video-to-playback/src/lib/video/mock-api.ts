import type { VideoApi, UploadSession, VideoRecord } from "./api";
import { ApiError } from "./api";

// Mock mode: realistic latency, a fake Garage PUT URL handled by mockPut, and a public HLS demo.
export const MOCK_HLS_URL = "https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8";
export const MOCK_PUT_PREFIX = "mock://garage/";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const jitter = (min: number, max: number) => sleep(min + Math.random() * (max - min));

const completedAt = new Map<string, number>();
const videos = new Map<string, VideoRecord>();
const PROCESSING_MS = 9000;

export function createMockApi(): VideoApi {
  const session = (req: { filename: string; content_type: string; file_size: number }): UploadSession => {
    const id = `upl_${Math.random().toString(36).slice(2, 10)}`;
    videos.set(id, {
      upload_id: id,
      filename: req.filename,
      content_type: req.content_type,
      file_size: req.file_size,
      status: "pending",
      processing_status: "not_started",
      created_at: new Date().toISOString(),
      uploaded_at: null,
    });
    return {
      upload_id: id,
      upload_url: `${MOCK_PUT_PREFIX}${id}?X-Amz-Signature=demo`,
      headers: {},
      expires_in: 15 * 60,
    };
  };
  return {
    mode: "mock",
    async createUpload(req) {
      await jitter(400, 900);
      if (!req.content_type.startsWith("video/")) throw new ApiError("Only video files are accepted.", 422, false);
      const s = session(req);
      return { ...s, headers: { "Content-Type": req.content_type } };
    },
    refreshUploadUrl: null,
    async completeUpload(id) {
      await jitter(500, 1000);
      if (!completedAt.has(id)) completedAt.set(id, Date.now());
      const video = videos.get(id);
      if (video) {
        video.status = "uploaded";
        video.processing_status = "processing";
        video.uploaded_at = new Date().toISOString();
      }
      return { upload_id: id, status: "uploaded" };
    },
    async listVideos() {
      await jitter(200, 400);
      const items = [...videos.values()].sort((a, b) => b.created_at.localeCompare(a.created_at));
      return { videos: items, total: items.length };
    },
    async getPlayback(id) {
      await jitter(150, 400);
      const t = completedAt.get(id);
      if (t === undefined) throw new ApiError("Video not found.", 404, false);
      if (Date.now() - t < PROCESSING_MS) return { ready: false, status: "processing" };
      const video = videos.get(id);
      if (video) video.processing_status = "published";
      return { ready: true, playback_url: MOCK_HLS_URL, expires_in: 15 * 60 };
    },
  };
}

/** Simulates Garage PUT progress without sending bytes anywhere. */
export function mockPut(size: number, onProgress: (loaded: number) => void, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const duration = Math.min(6000, Math.max(2500, size / 4_000_000));
    const start = performance.now();
    const tick = () => {
      if (signal.aborted) return reject(new DOMException("Aborted", "AbortError"));
      const p = Math.min(1, (performance.now() - start) / duration);
      onProgress(Math.round(size * p));
      if (p >= 1) resolve();
      else setTimeout(tick, 120);
    };
    tick();
  });
}
