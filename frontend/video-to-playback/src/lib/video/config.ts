import { createHttpApi, type VideoApi } from "./api";
import { createMockApi } from "./mock-api";

const baseUrl = (import.meta.env["VITE_API_BASE_URL"] as string | undefined)?.trim();

/** Mock mode when no API base URL is configured, or VITE_USE_MOCK_API=true. */
export const useMock = !baseUrl || import.meta.env["VITE_USE_MOCK_API"] === "true";

let api: VideoApi | undefined;
export function getVideoApi(): VideoApi {
  api ??= useMock ? createMockApi() : createHttpApi(baseUrl!);
  return api;
}
