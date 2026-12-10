import { RetryableError } from "./types";

/** fetch with a timeout. Timeouts, network errors, 429 and 5xx become RetryableError. */
export async function callApi(
  url: string,
  init: RequestInit & { timeoutMs?: number } = {},
): Promise<{ status: number; json: unknown; text: string }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), init.timeoutMs ?? 15_000);
  const host = new URL(url).host;
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    const text = await res.text();
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    if (res.status === 429 || res.status >= 500) throw new RetryableError(`${res.status} from ${host}`);
    return { status: res.status, json, text };
  } catch (e) {
    if (e instanceof RetryableError) throw e;
    if (e instanceof Error && e.name === "AbortError") throw new RetryableError(`Timed out calling ${host}`);
    throw new RetryableError(`Couldn't reach ${host}: ${e instanceof Error ? e.message : String(e)}`);
  } finally {
    clearTimeout(timer);
  }
}

/** A short "status: message" from whatever error shape an API returned. */
export function apiError(json: unknown, status: number): string {
  const j = json as { error?: { message?: string } | string; detail?: string; message?: string } | null;
  const m = typeof j?.error === "string" ? j.error : j?.error?.message ?? j?.detail ?? j?.message;
  return `${status}${m ? `: ${m}` : ""}`;
}
