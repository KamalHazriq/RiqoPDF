import { ALL_TOOLS } from "./tools-catalog";

export const API_BASE = process.env.NEXT_PUBLIC_API_BASE || "http://localhost:8000";

/** The server refuses anything bigger; see MAX_UPLOAD_BYTES in backend/app/config.py. */
const MAX_UPLOAD_MB = 100;

export class ApiError extends Error {
  /** Set when the server asked us to slow down. */
  retryAfterSeconds?: number;
  /** The device was the problem, not the file. */
  serverCanHelp = false;
}

/** The free server sleeps after 15 quiet minutes. */
const STAYS_AWAKE_MS = 10 * 60 * 1000;
let lastWoken = -Infinity;

/** Start the server before it's needed. Sends nothing about the user or their file. */
export function wakeServer() {
  if (performance.now() - lastWoken < STAYS_AWAKE_MS) return;
  lastWoken = performance.now();
  fetch(`${API_BASE}/api/health`).catch(() => {
    lastWoken = -Infinity; // The tool itself reports it if the server stays away.
  });
}

let serverAllowed = false;

/** Run something with the server doing a job this device couldn't. Only ever after the user said so. */
export async function withServer<T>(work: () => Promise<T>): Promise<T> {
  serverAllowed = true;
  try {
    return await work();
  } finally {
    serverAllowed = false;
  }
}

export async function callTool(path: string, formData: FormData): Promise<Response> {
  // Privacy-first: tools with a browser-side implementation run entirely
  // locally — the file never leaves the user's machine.
  const { clientEngines } = await import("./client-tools");
  const engine = clientEngines[path];
  if (engine && !serverAllowed) return engine(formData);

  for (const value of formData.values()) {
    if (value instanceof File && value.size > MAX_UPLOAD_MB * 1024 * 1024) {
      throw new ApiError(`${value.name} is over ${MAX_UPLOAD_MB} MB, the most this tool can take. Split or compress it first.`);
    }
  }

  let res: Response;
  try {
    res = await fetch(`${API_BASE}/api/tools/${path}`, {
      method: "POST",
      body: formData,
    });
  } catch {
    const needy = ALL_TOOLS.filter((tool) => tool.status === "available" && !tool.local).map((tool) => tool.name);
    throw new ApiError(
      `Couldn't reach the RiqoPDF server. Check your connection and try again in a minute. Only ${needy.join(", ")} need it. Every other tool works without it.`,
    );
  }

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    if (res.status === 429) message = "You're sending requests a bit fast — wait a minute and try again.";
    try {
      const body = await res.json();
      // FastAPI's own errors use "detail"; the rate limiter's ASGI
      // middleware responds before FastAPI's handlers run, so its 429s use
      // "error" instead — see backend/app/main.py.
      message = body.detail ?? body.error ?? message;
    } catch {
      // ignore — non-JSON error body
    }
    const error = new ApiError(message);
    const retryAfter = Number(res.headers.get("retry-after"));
    if (res.status === 429 && retryAfter) error.retryAfterSeconds = retryAfter;
    throw error;
  }

  return res;
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function filenameFromDisposition(res: Response, fallback: string): string {
  const disposition = res.headers.get("content-disposition");
  const match = disposition?.match(/filename="?([^"]+)"?/);
  return match?.[1] ?? fallback;
}
