import { MOCK_PUT_PREFIX, mockPut } from "./mock-api";

export class GarageUploadError extends Error {
  constructor(
    message: string,
    public readonly kind: "expired" | "network" | "rejected" | "aborted",
    public readonly status: number | null,
  ) {
    super(message);
    this.name = "GarageUploadError";
  }
}

// Headers the browser refuses to let scripts set; skipped rather than failing the upload.
const FORBIDDEN = new Set(["host", "content-length", "connection", "expect", "date", "origin", "referer"]);

function isExpired(status: number, body: string) {
  if (status !== 403 && status !== 400) return false;
  return /expired|ExpiredToken/i.test(body);
}

function storageErrorMessage(body: string) {
  const message = body.match(/<Message>([\s\S]*?)<\/Message>/i)?.[1]?.trim();
  return message ? ` ${message}` : "";
}

/** PUT the File straight to Garage with XHR (for progress). URL is used verbatim. */
export function putToGarage(
  url: string,
  headers: Record<string, string>,
  file: File,
  onProgress: (loaded: number, total: number) => void,
  signal: AbortSignal,
): Promise<void> {
  const signedLength = Object.entries(headers).find(([name]) => name.toLowerCase() === "content-length")?.[1];
  if (signedLength !== undefined && signedLength !== String(file.size)) {
    return Promise.reject(
      new GarageUploadError(
        "The upload link was signed for a different file size. Select the file again and retry.",
        "rejected",
        null,
      ),
    );
  }

  if (url.startsWith(MOCK_PUT_PREFIX)) {
    return mockPut(file.size, (l) => onProgress(l, file.size), signal).catch(() => {
      throw new GarageUploadError("Upload cancelled.", "aborted", null);
    });
  }
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url, true);
    for (const [k, v] of Object.entries(headers)) {
      // Browsers forbid scripts from setting Content-Length. Sending the File body
      // makes the browser emit its actual byte length, which must match the signed value.
      if (FORBIDDEN.has(k.toLowerCase())) continue;
      try {
        xhr.setRequestHeader(k, v);
      } catch {
        reject(
          new GarageUploadError(
            `The browser couldn't apply Garage's signed ${k} header.`,
            "rejected",
            null,
          ),
        );
        return;
      }
    }
    xhr.upload.onprogress = (e) => onProgress(e.loaded, e.lengthComputable ? e.total : file.size);
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve();
      const body = xhr.responseText ?? "";
      if (isExpired(xhr.status, body))
        return reject(new GarageUploadError("The upload link expired.", "expired", xhr.status));
      reject(
        new GarageUploadError(
          `Garage rejected the upload (${xhr.status}).${storageErrorMessage(body)}`,
          "rejected",
          xhr.status,
        ),
      );
    };
    xhr.onerror = () =>
      reject(
        new GarageUploadError(
          "Couldn't reach storage. This is often a network or CORS problem.",
          "network",
          null,
        ),
      );
    xhr.onabort = () => reject(new GarageUploadError("Upload cancelled.", "aborted", null));
    signal.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(file);
  });
}
