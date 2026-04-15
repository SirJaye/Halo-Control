import type { SystemSnapshot } from "../types/metrics";
import { fetchBrowserSystemSnapshot } from "./browserSystemMetrics";
import { fetchNativeSystemSnapshot } from "./nativeSystemMetrics";

function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function fetchSystemSnapshot(): Promise<SystemSnapshot> {
  if (isTauriRuntime()) {
    try {
      return await fetchNativeSystemSnapshot();
    } catch (error) {
      console.error("Native telemetry failed, falling back to browser mode.", error);
      return fetchBrowserSystemSnapshot();
    }
  }

  return fetchBrowserSystemSnapshot();
}

export async function buildBrowserFallbackSnapshot(): Promise<SystemSnapshot> {
  return fetchBrowserSystemSnapshot();
}
