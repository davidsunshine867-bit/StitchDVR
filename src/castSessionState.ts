export interface SharedCastDevice {
  id: string;
  name: string;
  protocol: "dlna" | "roku" | "chromecast" | "kodi" | string;
  host: string;
  port: number;
  model: string;
  manufacturer: string;
  controlUrl: string | null;
  renderingControlUrl: string | null;
  note?: string | null;
}

export interface SharedCastSession {
  activeDevice: SharedCastDevice | null;
  mode: "mirror" | "media" | null;
  streamUrl: string | null;
  captureSource: "monitor" | "window";
}

export const CAST_SESSION_EVENT = "stitch-cast-session-changed";

let currentSession: SharedCastSession = {
  activeDevice: null,
  mode: null,
  streamUrl: null,
  captureSource: "monitor",
};

export function getSharedCastSession(): SharedCastSession {
  return currentSession;
}

export function setSharedCastSession(next: Partial<SharedCastSession>): SharedCastSession {
  currentSession = {
    ...currentSession,
    ...next,
  };
  try {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent(CAST_SESSION_EVENT, { detail: currentSession }));
    }
  } catch {
    // Ignore event dispatch errors
  }
  return currentSession;
}

export function clearSharedCastSession(): void {
  setSharedCastSession({
    activeDevice: null,
    mode: null,
    streamUrl: null,
  });
}
