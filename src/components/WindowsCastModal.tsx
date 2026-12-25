import React, { useState, useEffect, useCallback } from "react";
import {
  Cast,
  Tv,
  Monitor,
  Wifi,
  RefreshCw,
  Play,
  Pause,
  Square,
  Volume2,
  VolumeX,
  Copy,
  Check,
  ExternalLink,
  Plus,
  X,
  Maximize,
  Radio,
  RotateCcw,
  RotateCw,
  Loader2,
  Server,
  Film,
  AppWindow,
} from "lucide-react";
import {
  clearSharedCastSession,
  getSharedCastSession,
  setSharedCastSession,
} from "../castSessionState";

export interface CastCapabilities {
  isWindows: boolean;
  supportsMiracast: boolean;
  supportsDlna: boolean;
  supportsRoku: boolean;
  supportsKodi: boolean;
  supportsChromecastDiscovery: boolean;
  supportsChromecastDirect?: boolean;
  supportsLiveMirror?: boolean;
  supportsLanWebPlayer: boolean;
  supportsMultiMonitor: boolean;
  lanIp: string | null;
  serverPort: number | null;
}

export interface CastDeviceInfo {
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

export interface CastStreamInfo {
  token: string;
  lanIp: string;
  port: number;
  mediaUrl: string;
  watchUrl: string;
  title: string;
  mime: string;
  isPhoto: boolean;
}

export interface LiveMirrorInfo {
  active: boolean;
  token: string;
  hlsUrl: string;
  watchUrl: string;
  captureSource: string;
  width: number;
  height: number;
  message: string;
}

export interface CastSendResult {
  ok: boolean;
  mode: string;
  message: string;
  watchUrl: string;
  mediaUrl: string;
}

export interface CastMonitorInfo {
  index: number;
  name: string;
  width: number;
  height: number;
  x: number;
  y: number;
  isPrimary: boolean;
}

interface WindowsCastModalProps {
  isOpen: boolean;
  onClose: () => void;
  mediaPath: string | null;
  mediaTitle: string;
  isPhoto: boolean;
  currentTimeSec: number;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  activeDevice: CastDeviceInfo | null;
  onActiveDeviceChange: (
    dev: CastDeviceInfo | null,
    streamUrl?: string,
    mode?: "mirror" | "media",
  ) => void;
  defaultMode?: "mirror" | "media";
  allowMirrorOnly?: boolean;
}

async function callTauri<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}

const PROTOCOL_LABEL: Record<string, string> = {
  dlna: "DLNA",
  roku: "Roku",
  chromecast: "Chromecast",
  kodi: "Kodi",
};

const PROTOCOL_BADGE_CLASS: Record<string, string> = {
  dlna: "bg-emerald-950/90 border-emerald-700/60 text-emerald-300",
  roku: "bg-purple-950/90 border-purple-700/60 text-purple-300",
  chromecast: "bg-blue-950/90 border-blue-700/60 text-blue-300",
  kodi: "bg-sky-950/90 border-sky-700/60 text-sky-300",
};

export const WindowsCastModal: React.FC<WindowsCastModalProps> = ({
  isOpen,
  onClose,
  mediaPath,
  mediaTitle,
  isPhoto,
  currentTimeSec,
  isFullscreen,
  onToggleFullscreen,
  activeDevice,
  onActiveDeviceChange,
  defaultMode = "mirror",
  allowMirrorOnly = false,
}) => {
  const [caps, setCaps] = useState<CastCapabilities | null>(null);
  const [devices, setDevices] = useState<CastDeviceInfo[]>([]);
  const [monitors, setMonitors] = useState<CastMonitorInfo[]>([]);
  const [streamInfo, setStreamInfo] = useState<CastStreamInfo | null>(null);
  const [mirrorInfo, setMirrorInfo] = useState<LiveMirrorInfo | null>(null);
  const [startingMirrorLink, setStartingMirrorLink] = useState(false);

  const [castMode, setCastMode] = useState<"mirror" | "media">(defaultMode);
  const [captureSource, setCaptureSource] = useState<"monitor" | "window">("monitor");
  const [selectedMonitorIndex, setSelectedMonitorIndex] = useState<number>(0);

  const [scanning, setScanning] = useState(false);
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string>("");
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [copiedUrl, setCopiedUrl] = useState(false);

  // Remote transport controls
  const [remotePlaying, setRemotePlaying] = useState(true);
  const [remoteMuted, setRemoteMuted] = useState(false);
  const [remoteVolume, setRemoteVolume] = useState(65);

  // Add custom device (Kodi / Roku / DLNA IP)
  const [showAddCustom, setShowAddCustom] = useState(false);
  const [customKind, setCustomKind] = useState<"kodi" | "roku" | "dlna">("kodi");
  const [customHost, setCustomHost] = useState("");
  const [customPort, setCustomPort] = useState("8080");
  const [addingCustom, setAddingCustom] = useState(false);

  const runScan = useCallback(async () => {
    setScanning(true);
    setErrorMsg("");
    try {
      const found = await callTauri<CastDeviceInfo[]>("cast_discover_devices");
      setDevices((prev) => {
        const map = new Map<string, CastDeviceInfo>();
        for (const d of prev) {
          if (d.protocol === "kodi") map.set(d.id, d);
        }
        for (const d of found) {
          map.set(d.id, d);
        }
        return Array.from(map.values());
      });
    } catch (err) {
      setErrorMsg(String(err || "Network scan failed."));
    } finally {
      setScanning(false);
    }
  }, []);

  const ensureStream = useCallback(async (): Promise<CastStreamInfo | null> => {
    if (!mediaPath) return null;
    try {
      const info = await callTauri<CastStreamInfo>("cast_start_stream", {
        filePath: mediaPath,
        title: mediaTitle,
      });
      setStreamInfo(info);
      return info;
    } catch (err) {
      setErrorMsg(String(err || "Could not start local media stream."));
      return null;
    }
  }, [mediaPath, mediaTitle]);

  const ensureMirrorLink = useCallback(async (): Promise<LiveMirrorInfo | null> => {
    setStartingMirrorLink(true);
    setErrorMsg("");
    try {
      const info = await callTauri<LiveMirrorInfo>("cast_start_live_mirror", {
        captureSource,
        monitorIndex: captureSource === "monitor" ? selectedMonitorIndex : null,
      });
      setMirrorInfo(info);
      setStatusMsg("Live mirror link is ready for phones, tablets, and smart TV browsers.");
      return info;
    } catch (err) {
      setErrorMsg(String(err || "Could not start live screen mirror."));
      return null;
    } finally {
      setStartingMirrorLink(false);
    }
  }, [captureSource, selectedMonitorIndex]);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg("");
    setStatusMsg("");

    const shared = getSharedCastSession();
    setCaptureSource(shared.captureSource || "monitor");
    if (shared.mode === "mirror" || shared.mode === "media") {
      setCastMode(shared.mode === "media" && !mediaPath ? "mirror" : shared.mode);
    } else if (allowMirrorOnly && !mediaPath) {
      setCastMode("mirror");
    } else {
      setCastMode(defaultMode);
    }

    void callTauri<CastCapabilities>("cast_get_capabilities")
      .then(setCaps)
      .catch(() => {});
    void callTauri<CastMonitorInfo[]>("cast_list_monitors")
      .then((list) => {
        setMonitors(list);
        const primary = list.find((m) => m.isPrimary);
        if (primary) setSelectedMonitorIndex(primary.index);
      })
      .catch(() => {});
    void callTauri<LiveMirrorInfo | null>("cast_get_live_mirror_status")
      .then((info) => {
        setMirrorInfo(info && info.active ? info : null);
      })
      .catch(() => {});
    void runScan();
    if (mediaPath) {
      void ensureStream();
    } else {
      setStreamInfo(null);
    }
  }, [isOpen, mediaPath, defaultMode, allowMirrorOnly, runScan, ensureStream]);

  const handleSendToDevice = async (dev: CastDeviceInfo) => {
    setSendingId(dev.id);
    setErrorMsg("");
    setStatusMsg("");
    try {
      if (castMode === "mirror") {
        const res = await callTauri<CastSendResult>("cast_send_live_mirror", {
          deviceId: dev.id,
          captureSource,
          monitorIndex: captureSource === "monitor" ? selectedMonitorIndex : null,
        });
        setStatusMsg(res.message);
        if (res.ok && res.mode === "direct") {
          setRemotePlaying(true);
          setMirrorInfo({
            active: true,
            token: "live",
            hlsUrl: res.mediaUrl,
            watchUrl: res.watchUrl,
            captureSource,
            width: 1280,
            height: 720,
            message: res.message,
          });
          setSharedCastSession({
            activeDevice: dev,
            mode: "mirror",
            streamUrl: res.watchUrl,
            captureSource,
          });
          onActiveDeviceChange(dev, res.watchUrl, "mirror");
        } else if (!res.ok) {
          setErrorMsg(res.message);
        }
        return;
      }

      if (!mediaPath) {
        setErrorMsg("Play or select a local video or photo before casting a single file.");
        return;
      }
      const res = await callTauri<CastSendResult>("cast_send_media", {
        deviceId: dev.id,
        filePath: mediaPath,
        title: mediaTitle,
        startSec: currentTimeSec > 1 ? currentTimeSec : 0,
      });
      setStatusMsg(res.message);
      if (res.mode === "direct" && res.ok) {
        setRemotePlaying(true);
        setSharedCastSession({
          activeDevice: dev,
          mode: "media",
          streamUrl: res.watchUrl,
          captureSource,
        });
        onActiveDeviceChange(dev, res.watchUrl, "media");
      } else if (!res.ok) {
        setErrorMsg(res.message);
      }
    } catch (err) {
      setErrorMsg(String(err || "Failed to cast to device."));
    } finally {
      setSendingId(null);
    }
  };

  const handleRemoteControl = async (
    action: "play" | "pause" | "stop" | "seek" | "volume" | "mute",
    value?: number,
  ) => {
    if (!activeDevice) return;
    try {
      const currentMode = getSharedCastSession().mode;
      await callTauri("cast_control", {
        deviceId: activeDevice.id,
        action,
        value,
      });
      if (action === "play") setRemotePlaying(true);
      if (action === "pause") setRemotePlaying(false);
      if (action === "mute") setRemoteMuted(Boolean(value && value > 0.5));
      if (action === "stop") {
        if (currentMode === "mirror") {
          void callTauri("cast_stop_live_mirror").catch(() => {});
          setMirrorInfo(null);
        }
        clearSharedCastSession();
        onActiveDeviceChange(null);
        setStatusMsg("Stopped casting.");
      }
    } catch (err) {
      setErrorMsg(String(err || "Remote control command failed."));
    }
  };

  const handleAddCustomDevice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customHost.trim()) return;
    setAddingCustom(true);
    setErrorMsg("");
    try {
      const parsedPort = parseInt(customPort, 10);
      const dev = await callTauri<CastDeviceInfo>("cast_add_custom_device", {
        host: customHost.trim(),
        port: Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : null,
        kind: customKind,
      });
      setDevices((prev) => {
        const filtered = prev.filter((d) => d.id !== dev.id);
        return [dev, ...filtered];
      });
      setStatusMsg(`Added ${dev.name}.`);
      setCustomHost("");
      setShowAddCustom(false);
    } catch (err) {
      setErrorMsg(String(err || "Could not connect to that IP address."));
    } finally {
      setAddingCustom(false);
    }
  };

  const handleMiracast = async () => {
    setErrorMsg("");
    try {
      await callTauri("cast_open_miracast");
      setStatusMsg("Opened Windows Wireless Display (Miracast). Choose your TV in the sidebar or press Win + K.");
    } catch (err) {
      setErrorMsg(String(err || "Could not open Windows Wireless Display picker."));
    }
  };

  const handleOpenMonitorWindow = async (mon: CastMonitorInfo) => {
    if (!mediaPath) {
      setErrorMsg("Select a local video or photo first to open it on another display.");
      return;
    }
    setErrorMsg("");
    try {
      await callTauri("cast_open_tv_window", {
        mediaPath,
        title: mediaTitle,
        monitorIndex: mon.index,
      });
      setStatusMsg(`Opened fullscreen TV display on ${mon.name}.`);
    } catch (err) {
      setErrorMsg(String(err || "Could not open TV display window."));
    }
  };

  const activeWatchUrl =
    castMode === "mirror" ? mirrorInfo?.watchUrl || null : streamInfo?.watchUrl || null;

  const handleCopyWatchUrl = async () => {
    let url = activeWatchUrl;
    if (!url) {
      if (castMode === "mirror") {
        const info = await ensureMirrorLink();
        url = info?.watchUrl || null;
      } else {
        const info = await ensureStream();
        url = info?.watchUrl || null;
      }
    }
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      setErrorMsg("Could not copy URL automatically. You can select and copy it below.");
    }
  };

  const handleOpenWatchInBrowser = async () => {
    let url = activeWatchUrl;
    if (!url) {
      if (castMode === "mirror") {
        const info = await ensureMirrorLink();
        url = info?.watchUrl || null;
      } else {
        const info = await ensureStream();
        url = info?.watchUrl || null;
      }
    }
    if (!url) return;
    try {
      await callTauri("cast_open_in_browser", {
        url,
        preferCastBrowser: true,
      });
      setStatusMsg("Opened LAN stream link in your browser.");
    } catch (err) {
      setErrorMsg(String(err || "Could not open browser."));
    }
  };

  if (!isOpen) return null;

  const secondaryMonitors = monitors.filter((m) => !m.isPrimary);
  const sharedSession = getSharedCastSession();
  const activeModeLabel = sharedSession.mode === "mirror" ? "Live App Mirror" : "File Cast";

  return (
    <div
      className="fixed inset-0 z-[240] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-zinc-900 border border-zinc-800 rounded-2xl overflow-hidden shadow-2xl flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-zinc-800 bg-zinc-950 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Cast className="w-5 h-5 text-blue-400 shrink-0" />
            <div className="min-w-0">
              <h3 className="text-white text-sm sm:text-base font-semibold tracking-tight leading-tight">
                Cast & TV Output
              </h3>
              <p className="text-[11px] text-zinc-400 truncate">
                {castMode === "mirror"
                  ? "Mirror full StitchDVR view (menus, Player, Fullscreen, Map & Discovery Mode)"
                  : mediaPath
                    ? mediaTitle
                    : "No local file selected"}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void runScan()}
              disabled={scanning}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 text-zinc-100 text-xs font-medium cursor-pointer transition-colors"
              title="Scan local network for Chromecast, DLNA, Roku, and Kodi devices"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${scanning ? "animate-spin text-blue-400" : ""}`} />
              <span>{scanning ? "Scanning..." : "Scan Network"}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="text-zinc-400 hover:text-white bg-zinc-900 hover:bg-zinc-800 p-1.5 rounded-full transition-colors cursor-pointer"
              title="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Active Connected Device Remote Bar */}
          {activeDevice && (
            <div className="bg-blue-950/35 border border-blue-500/40 rounded-xl p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Tv className="w-5 h-5 text-blue-400 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-white truncate">
                      {activeDevice.name}
                    </div>
                    <div className="text-[11px] font-mono text-emerald-300 flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                      <span>
                        {activeModeLabel} via {PROTOCOL_LABEL[activeDevice.protocol] || activeDevice.protocol}
                      </span>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleRemoteControl("stop")}
                  className="px-2.5 py-1 rounded-lg bg-red-950/90 hover:bg-red-900 border border-red-800/70 text-red-200 text-xs font-medium cursor-pointer transition-colors"
                >
                  Stop & Disconnect
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleRemoteControl(remotePlaying ? "pause" : "play")}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold cursor-pointer"
                >
                  {remotePlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  <span>{remotePlaying ? "Pause" : "Play"}</span>
                </button>
                {sharedSession.mode === "media" &&
                  (activeDevice.protocol === "dlna" || activeDevice.protocol === "chromecast") &&
                  !isPhoto && (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleRemoteControl("seek", Math.max(0, currentTimeSec - 15))}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-xs cursor-pointer"
                        title="Back 15 seconds"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>-15s</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleRemoteControl("seek", Math.max(0, currentTimeSec + 15))}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-xs cursor-pointer"
                        title="Forward 15 seconds"
                      >
                        <RotateCw className="w-3.5 h-3.5" />
                        <span>+15s</span>
                      </button>
                    </>
                  )}
                <button
                  type="button"
                  onClick={() => void handleRemoteControl("stop")}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-xs cursor-pointer"
                >
                  <Square className="w-3 h-3" />
                  <span>Stop</span>
                </button>

                {(activeDevice.protocol === "dlna" ||
                  activeDevice.protocol === "kodi" ||
                  activeDevice.protocol === "chromecast") && (
                  <div className="flex items-center gap-2 ml-auto">
                    <button
                      type="button"
                      onClick={() => void handleRemoteControl("mute", remoteMuted ? 0 : 1)}
                      className="p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100 cursor-pointer"
                      title={remoteMuted ? "Unmute TV" : "Mute TV"}
                    >
                      {remoteMuted ? (
                        <VolumeX className="w-3.5 h-3.5 text-red-300" />
                      ) : (
                        <Volume2 className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={remoteVolume}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        setRemoteVolume(v);
                        void handleRemoteControl("volume", v);
                      }}
                      className="w-24 accent-blue-500 cursor-pointer"
                      title={`TV Volume: ${remoteVolume}%`}
                    />
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Cast Mode Switcher */}
          <div className="space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-1 bg-zinc-950 border border-zinc-800 rounded-xl">
              <button
                type="button"
                onClick={() => setCastMode("mirror")}
                className={`flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-left transition-colors cursor-pointer ${
                  castMode === "mirror"
                    ? "bg-blue-600 text-white shadow-sm"
                    : "text-zinc-300 hover:bg-zinc-800/80"
                }`}
              >
                <AppWindow className="w-4 h-4 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold leading-tight">Cast Entire App</div>
                  <div
                    className={`text-[10px] leading-tight mt-0.5 ${
                      castMode === "mirror" ? "text-blue-100" : "text-zinc-400"
                    }`}
                  >
                    Menus, Player, Fullscreen & Map Discovery
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setCastMode("media")}
                disabled={allowMirrorOnly && !mediaPath}
                title={
                  allowMirrorOnly && !mediaPath
                    ? "Open a video or photo first to cast a single file"
                    : "Stream only the active local video or photo at original quality"
                }
                className={`flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-left transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                  castMode === "media"
                    ? "bg-blue-600 text-white shadow-sm"
                    : "text-zinc-300 hover:bg-zinc-800/80"
                }`}
              >
                <Film className="w-4 h-4 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold leading-tight">Cast This File</div>
                  <div
                    className={`text-[10px] leading-tight mt-0.5 ${
                      castMode === "media" ? "text-blue-100" : "text-zinc-400"
                    }`}
                  >
                    {mediaPath ? "Direct original quality video or photo" : "Select a media file first"}
                  </div>
                </div>
              </button>
            </div>

            {castMode === "mirror" && (
              <div className="bg-zinc-950/70 border border-zinc-800 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-mono uppercase text-zinc-400 mr-1">Capture:</span>
                  <button
                    type="button"
                    onClick={() => {
                      setCaptureSource("monitor");
                      setSharedCastSession({ captureSource: "monitor" });
                    }}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer transition-colors ${
                      captureSource === "monitor"
                        ? "bg-blue-600/30 border border-blue-400/70 text-blue-100"
                        : "bg-zinc-900 border border-zinc-800 text-zinc-300 hover:bg-zinc-800"
                    }`}
                  >
                    Full Monitor (Follows Fullscreen & Map)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCaptureSource("window");
                      setSharedCastSession({ captureSource: "window" });
                    }}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer transition-colors ${
                      captureSource === "window"
                        ? "bg-blue-600/30 border border-blue-400/70 text-blue-100"
                        : "bg-zinc-900 border border-zinc-800 text-zinc-300 hover:bg-zinc-800"
                    }`}
                  >
                    App Window Area
                  </button>
                </div>

                {captureSource === "monitor" && monitors.length > 1 && (
                  <select
                    value={selectedMonitorIndex}
                    onChange={(e) => setSelectedMonitorIndex(Number(e.target.value))}
                    className="bg-zinc-900 border border-zinc-700 rounded-md px-2 py-1 text-[11px] text-white outline-none"
                    title="Choose which monitor to cast"
                  >
                    {monitors.map((m) => (
                      <option key={m.index} value={m.index}>
                        {m.name} ({m.width}x{m.height}){m.isPrimary ? " Primary" : ""}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}
          </div>

          {/* Feedback messages */}
          {errorMsg && (
            <div className="bg-red-950/50 border border-red-800/70 rounded-xl px-3.5 py-2.5 text-xs text-red-200">
              {errorMsg}
            </div>
          )}
          {statusMsg && !errorMsg && (
            <div className="bg-emerald-950/40 border border-emerald-800/60 rounded-xl px-3.5 py-2.5 text-xs text-emerald-200">
              {statusMsg}
            </div>
          )}

          {/* Section 1: Network TVs, Streaming Boxes & Media Stations */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="text-[11px] font-mono uppercase tracking-wider text-zinc-400 font-semibold flex items-center gap-1.5">
                <Wifi className="w-3.5 h-3.5 text-blue-400" />
                <span>Network Devices (Chromecast, DLNA, Roku, Kodi)</span>
              </div>
              <button
                type="button"
                onClick={() => setShowAddCustom((v) => !v)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[11px] font-medium cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <span>Add by IP</span>
              </button>
            </div>

            {showAddCustom && (
              <form
                onSubmit={handleAddCustomDevice}
                className="bg-zinc-950 border border-zinc-800 rounded-xl p-3 flex flex-wrap items-end gap-2"
              >
                <div className="space-y-1">
                  <label className="text-[10px] font-mono text-zinc-400 uppercase block">Type</label>
                  <select
                    value={customKind}
                    onChange={(e) => {
                      const next = e.target.value as "kodi" | "roku" | "dlna";
                      setCustomKind(next);
                      setCustomPort(next === "kodi" ? "8080" : next === "roku" ? "8060" : "49152");
                    }}
                    className="bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1.5 text-xs text-white outline-none"
                  >
                    <option value="kodi">Kodi Media Station</option>
                    <option value="roku">Roku TV / Stick</option>
                    <option value="dlna">DLNA XML / IP</option>
                  </select>
                </div>
                <div className="flex-1 min-w-[160px] space-y-1">
                  <label className="text-[10px] font-mono text-zinc-400 uppercase block">IP Address or URL</label>
                  <input
                    type="text"
                    value={customHost}
                    onChange={(e) => setCustomHost(e.target.value)}
                    placeholder={customKind === "dlna" ? "192.168.1.50 or full XML URL" : "192.168.1.50"}
                    className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-blue-500"
                  />
                </div>
                <div className="w-20 space-y-1">
                  <label className="text-[10px] font-mono text-zinc-400 uppercase block">Port</label>
                  <input
                    type="text"
                    value={customPort}
                    onChange={(e) => setCustomPort(e.target.value)}
                    className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1.5 text-xs text-white font-mono outline-none focus:border-blue-500"
                  />
                </div>
                <button
                  type="submit"
                  disabled={addingCustom || !customHost.trim()}
                  className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                >
                  {addingCustom ? "Checking..." : "Add"}
                </button>
              </form>
            )}

            {devices.length === 0 ? (
              <div className="bg-zinc-950/70 border border-zinc-800 rounded-xl p-5 text-center space-y-1.5">
                {scanning ? (
                  <div className="flex items-center justify-center gap-2 text-xs text-zinc-300">
                    <Loader2 className="w-4 h-4 animate-spin text-blue-400" />
                    <span>Searching your Wi-Fi and Ethernet for Chromecast, TVs, and media boxes...</span>
                  </div>
                ) : (
                  <>
                    <div className="text-xs font-medium text-zinc-200">
                      No Chromecast, DLNA, or Roku devices responded yet
                    </div>
                    <div className="text-[11px] text-zinc-400 max-w-md mx-auto leading-relaxed">
                      Make sure your PC and TV are on the same network, or use <strong>Add by IP</strong> for Kodi/DLNA, <strong>Miracast</strong>, or the <strong>LAN Web Stream</strong> below.
                    </div>
                  </>
                )}
              </div>
            ) : (
              <div className="space-y-1.5">
                {devices.map((dev) => {
                  const isConnected = activeDevice?.id === dev.id;
                  const isSending = sendingId === dev.id;
                  const badgeCls =
                    PROTOCOL_BADGE_CLASS[dev.protocol] ||
                    "bg-zinc-800 border-zinc-700 text-zinc-200";
                  const disableCast = isSending || (castMode === "media" && !mediaPath);
                  return (
                    <div
                      key={dev.id}
                      className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border transition-colors ${
                        isConnected
                          ? "bg-blue-950/35 border-blue-500/60"
                          : "bg-zinc-950/80 border-zinc-800 hover:border-zinc-700"
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {dev.protocol === "kodi" ? (
                          <Server className="w-4 h-4 text-sky-400 shrink-0" />
                        ) : (
                          <Tv className={`w-4 h-4 shrink-0 ${isConnected ? "text-blue-400" : "text-zinc-400"}`} />
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-xs sm:text-[13px] font-semibold text-white truncate">
                              {dev.name}
                            </span>
                            <span className={`px-1.5 py-0.5 rounded border text-[9.5px] font-mono uppercase shrink-0 ${badgeCls}`}>
                              {PROTOCOL_LABEL[dev.protocol] || dev.protocol}
                            </span>
                          </div>
                          <div className="text-[10.5px] text-zinc-400 truncate">
                            {[dev.manufacturer, dev.model, dev.host].filter(Boolean).join(" | ")}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleSendToDevice(dev)}
                        disabled={disableCast}
                        className={`shrink-0 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors disabled:opacity-45 ${
                          isConnected
                            ? "bg-emerald-600/90 hover:bg-emerald-500 text-white"
                            : dev.protocol === "chromecast"
                              ? "bg-blue-600 hover:bg-blue-500 text-white"
                              : "bg-zinc-800 hover:bg-blue-600 text-zinc-100 hover:text-white"
                        }`}
                      >
                        {isSending
                          ? castMode === "mirror"
                            ? "Starting..."
                            : "Sending..."
                          : isConnected
                            ? castMode === "mirror"
                              ? "Restart Mirror"
                              : "Resend"
                            : castMode === "mirror"
                              ? "Cast App"
                              : "Cast"}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Section 2: Windows Wireless Display (Miracast) & Multi-Monitor TV Output */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {caps?.supportsMiracast !== false && (
              <div className="bg-zinc-950/75 border border-zinc-800 rounded-xl p-3.5 flex flex-col justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-xs font-semibold text-white">
                    <Radio className="w-4 h-4 text-amber-400 shrink-0" />
                    <span>Miracast / Wireless Display</span>
                  </div>
                  <p className="text-[11px] text-zinc-400 leading-relaxed">
                    Mirror your full screen, player overlays, photos, and audio to any Miracast TV or receiver (shortcut: Win + K).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleMiracast()}
                  className="w-full px-3 py-2 rounded-lg bg-amber-600/90 hover:bg-amber-500 text-white text-xs font-semibold cursor-pointer transition-colors"
                >
                  Open Windows Wireless Display
                </button>
              </div>
            )}

            <div className="bg-zinc-950/75 border border-zinc-800 rounded-xl p-3.5 flex flex-col justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs font-semibold text-white">
                  <Monitor className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>TV / Second Monitor Output</span>
                </div>
                <p className="text-[11px] text-zinc-400 leading-relaxed">
                  {secondaryMonitors.length > 0
                    ? "Send a clean borderless fullscreen window directly to a connected HDMI TV or projector."
                    : "Connect an HDMI TV or second display to send borderless fullscreen video from your desk."}
                </p>
              </div>
              <div className="space-y-1.5">
                {(secondaryMonitors.length > 0 ? secondaryMonitors : monitors.slice(0, 1)).map((mon) => (
                  <button
                    key={mon.index}
                    type="button"
                    disabled={!mediaPath}
                    onClick={() => void handleOpenMonitorWindow(mon)}
                    className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-emerald-700 disabled:opacity-45 text-zinc-100 text-[11px] font-medium cursor-pointer transition-colors"
                  >
                    <span className="truncate">
                      {mon.name} {mon.isPrimary ? "(Primary)" : "(External)"}
                    </span>
                    <span className="font-mono text-[10px] opacity-80 shrink-0 ml-2">
                      {mon.width}x{mon.height}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Section 3: Built-in LAN Web Stream (Any Smart TV, Xbox, PlayStation, Fire TV, Phone, Tablet) */}
          <div className="bg-zinc-950/75 border border-zinc-800 rounded-xl p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-white">
                <ExternalLink className="w-4 h-4 text-sky-400 shrink-0" />
                <span>
                  {castMode === "mirror"
                    ? "Live Mirror Link (Any Smart TV, Phone, Tablet, Browser)"
                    : "LAN Web Stream (Any Smart TV, Phone, Xbox, Fire TV)"}
                </span>
              </div>
              {caps?.lanIp && (
                <span className="text-[10px] font-mono text-zinc-400">{caps.lanIp}</span>
              )}
            </div>
            {activeWatchUrl ? (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={activeWatchUrl}
                  onFocus={(e) => e.currentTarget.select()}
                  className="flex-1 min-w-[200px] bg-zinc-900 border border-zinc-700 rounded-lg px-2.5 py-1.5 text-[11px] font-mono text-sky-200 outline-none"
                />
                <button
                  type="button"
                  onClick={() => void handleCopyWatchUrl()}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-xs font-medium cursor-pointer"
                >
                  {copiedUrl ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedUrl ? "Copied" : "Copy"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleOpenWatchInBrowser()}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-xs font-medium cursor-pointer"
                  title="Open this LAN stream link in your browser"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open</span>
                </button>
              </div>
            ) : castMode === "mirror" ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] text-zinc-400">
                  Start casting to a Chromecast above, or generate a live mirror link for any browser on your Wi-Fi.
                </p>
                <button
                  type="button"
                  onClick={() => void ensureMirrorLink()}
                  disabled={startingMirrorLink}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 text-zinc-100 text-xs font-medium cursor-pointer"
                >
                  {startingMirrorLink ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-400" />
                  ) : (
                    <Cast className="w-3.5 h-3.5 text-sky-400" />
                  )}
                  <span>{startingMirrorLink ? "Starting..." : "Start Live Link"}</span>
                </button>
              </div>
            ) : (
              <p className="text-[11px] text-zinc-400">
                Play a local video or photo to generate a private LAN streaming link for devices on your Wi-Fi.
              </p>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-zinc-950 border-t border-zinc-800 flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              onClose();
              onToggleFullscreen();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-xs font-medium cursor-pointer transition-colors"
          >
            <Maximize className="w-3.5 h-3.5" />
            <span>{isFullscreen ? "Exit Fullscreen" : "Fullscreen"}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-white transition-colors text-xs font-semibold cursor-pointer border border-zinc-700"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
