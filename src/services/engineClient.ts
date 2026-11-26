import { invoke } from '@tauri-apps/api/core';

export interface EngineResponse<T> {
  ok: boolean;
  data?: T;
  error?: string;
  kind?: string;
}

declare global {
  interface Window {
    __TAURI_INTERNALS__?: unknown;
  }
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && Boolean(window.__TAURI_INTERNALS__);
}

let cachedPort: number | null = null;

async function getEngineBaseUrl(): Promise<string> {
  if (isTauriRuntime()) {
    if (cachedPort === null) {
      try {
        cachedPort = await invoke<number>('get_engine_port');
      } catch {
        cachedPort = 8765;
      }
    }
    return `http://127.0.0.1:${cachedPort}`;
  }
  return '';
}

export async function callEngine<T>(
  route: string,
  payload: Record<string, unknown> = {},
): Promise<T> {
  const baseUrl = await getEngineBaseUrl();
  const url = `${baseUrl}${route}`;

  if (isTauriRuntime() && cachedPort === null) {
    // Fallback direct Rust stdio command if HTTP port wasn't started
    try {
      const raw = await invoke<string>('call_engine_stdio', {
        route,
        payloadJson: JSON.stringify(payload),
      });
      const parsed = JSON.parse(raw) as EngineResponse<T>;
      if (!parsed.ok || parsed.data === undefined) {
        throw new Error(parsed.error || 'Scientific engine error');
      }
      return parsed.data;
    } catch {
      // Continue to fetch fallback below
    }
  }

  const method = route === '/api/v1/health' ? 'GET' : 'POST';
  const response = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: method === 'POST' ? JSON.stringify(payload) : undefined,
  });
  const json = (await response.json()) as EngineResponse<T> & { version?: string; engine?: string };
  if (!response.ok || json.ok === false) {
    throw new Error(json.error || `Engine HTTP ${response.status}`);
  }
  if (route === '/api/v1/health') {
    return json as unknown as T;
  }
  if (json.data === undefined) {
    throw new Error('Scientific engine returned empty response payload.');
  }
  return json.data;
}
