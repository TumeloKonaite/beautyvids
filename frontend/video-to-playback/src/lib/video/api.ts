// The wire types here match backend/api/schema.py. UploadSession and
// PlaybackResult normalize the backend's `url` field for use in the UI.

export interface CreateUploadRequest {
  filename: string;
  content_type: string;
  file_size: number;
}

export interface UploadSession {
  upload_id: string;
  upload_url: string;
  headers: Record<string, string>;
  expires_in: number;
}

export interface CompleteUploadResponse {
  upload_id: string;
  status: "uploaded";
  uploaded_at?: string | null;
}

export interface VideoRecord {
  upload_id: string;
  filename: string;
  content_type: string;
  file_size: number;
  status: string;
  processing_status: string;
  created_at: string;
  uploaded_at: string | null;
}

export interface VideoListResponse {
  videos: VideoRecord[];
  total: number;
}

export type ProcessingStatus = "processing" | "published" | "failed";

export type PlaybackResult =
  | { ready: true; playback_url: string; expires_in: number }
  | { ready: false; status: ProcessingStatus; message?: string };

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number | null,
    public readonly retryable: boolean,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export interface VideoApi {
  readonly mode: "live" | "mock";
  createUpload(req: CreateUploadRequest): Promise<UploadSession>;
  /** The backend has no URL-refresh route; a new upload session is used instead. */
  refreshUploadUrl: ((uploadId: string) => Promise<UploadSession>) | null;
  completeUpload(uploadId: string): Promise<CompleteUploadResponse>;
  listVideos(): Promise<VideoListResponse>;
  getPlayback(uploadId: string): Promise<PlaybackResult>;
}

interface BackendUploadResponse {
  upload_id: string;
  url: string;
  headers: Record<string, string>;
  expires_in: number;
}

interface BackendPlaybackResponse {
  upload_id?: string;
  url?: string;
  expires_in?: number;
  content_type?: string;
  detail?: unknown;
}

function errorDetail(detail: unknown): string | undefined {
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    const messages = detail.flatMap((item) => {
      if (typeof item !== "object" || item === null || !("msg" in item)) return [];
      return typeof item.msg === "string" ? [item.msg] : [];
    });
    return messages.length ? messages.join("; ") : undefined;
  }
  return undefined;
}

async function readError(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as {
      detail?: unknown;
      message?: unknown;
      error?: unknown;
    };
    const detail = errorDetail(body.detail);
    if (detail) return detail;
    const msg = body.message ?? body.error;
    if (typeof msg === "string") return msg;
  } catch {
    /* non-JSON body */
  }
  return `Request failed (${res.status})`;
}

export function createHttpApi(baseUrl: string): VideoApi {
  const base = baseUrl.replace(/\/+$/, "");

  async function call<T>(
    path: string,
    init?: RequestInit,
    acceptedStatuses: number[] = [],
  ): Promise<{ res: Response; body: T }> {
    let res: Response;
    try {
      res = await fetch(`${base}${path}`, {
        ...init,
        headers: {
          Accept: "application/json",
          ...(init?.body ? { "Content-Type": "application/json" } : {}),
        },
      });
    } catch {
      throw new ApiError("Couldn't reach the server. Check your connection.", null, true);
    }

    if (!res.ok && !acceptedStatuses.includes(res.status)) {
      throw new ApiError(await readError(res), res.status, res.status >= 500 || res.status === 429);
    }

    let body: T;
    try {
      body = (res.status === 204 ? {} : await res.json()) as T;
    } catch {
      throw new ApiError("The server returned an unreadable response.", res.status, false);
    }
    return { res, body };
  }

  return {
    mode: "live",
    async createUpload(req) {
      const { body } = await call<BackendUploadResponse>("/uploads", {
        method: "POST",
        body: JSON.stringify(req),
      });
      if (!body.upload_id || !body.url || !body.headers || !Number.isFinite(body.expires_in)) {
        throw new ApiError("The server returned an invalid upload session.", null, false);
      }
      return {
        upload_id: body.upload_id,
        upload_url: body.url,
        headers: body.headers,
        expires_in: body.expires_in,
      };
    },
    refreshUploadUrl: null,
    async completeUpload(id) {
      return (
        await call<CompleteUploadResponse>(`/uploads/${encodeURIComponent(id)}/complete`, {
          method: "POST",
        })
      ).body;
    },
    async listVideos() {
      return (await call<VideoListResponse>("/videos")).body;
    },
    async getPlayback(id) {
      const { res, body } = await call<BackendPlaybackResponse>(
        `/videos/${encodeURIComponent(id)}/playback`,
        undefined,
        [202, 409],
      );
      if (res.ok && body.url) {
        return {
          ready: true,
          playback_url: body.url,
          expires_in: body.expires_in ?? 0,
        };
      }

      const message = errorDetail(body.detail);
      const status: ProcessingStatus = /failed/i.test(message ?? "") ? "failed" : "processing";
      return { ready: false, status, message };
    },
  };
}
