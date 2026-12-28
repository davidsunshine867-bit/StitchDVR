import React, { createContext, useCallback, useContext, useMemo } from "react";
import { safeLocalStorage } from "../utils";

export const MAP_PLAYER_NAMESPACE = "map_player";
export const MAP_PLAYER_SYNC_ENABLED_KEY = "stitch_dvr_map_player_sync_config_v1";
export const MAIN_PLAYER_CONFIG_UPDATED_EVENT = "stitch-main-player-config-updated";
export const MAP_PLAYER_RESYNC_EVENT = "stitch-map-player-resync";

const EXACT_SCOPED_KEYS = new Set<string>([
  "stitch_dvr_clock_overlay_open",
  "stitch_dvr_age_clock_overlay_open",
  "stitch_dvr_stopwatch_overlay_open",
  "stitch_dvr_growth_chart_overlay_open",
  "stitch_dvr_player_minimap_open",
  "stitch_dvr_player_minimap_rect_v1",
  "stitch_dvr_scrub_bar_mode",
  "stitch_dvr_scrub_bar_pinned",
  "stitch_dvr_compact_scrub_source",
  "stitch_dvr_wheel_scrub_mode",
  "stitch_dvr_wheel_scrub_frames",
  "stitch_dvr_wheel_scrub_ms",
  "stitch_dvr_core_timeline",
  "stitch_dvr_core_sync",
  "stitch_dvr_hover_preview_en",
  "stitch_dvr_full_viewport",
  "stitch_dvr_basic_info_pinned",
  "stitch_dvr_basic_info_pos",
  "stitch_dvr_basic_info_size",
  "stitch_dvr_detailed_info_pinned",
  "stitch_dvr_detailed_info_pos",
  "stitch_dvr_detailed_info_size",
  "stitch_dvr_playback_priority",
  "stitch_dvr_playhead_config",
  "stitch_dvr_scrub_hud_config",
  "stitch_dvr_growth_charts_layout",
]);

const PREFIX_SCOPED_KEYS = [
  "stitch_dvr_hud_",
  "stitch_dvr_age_clock_",
  "stitch_dvr_ageclock_",
  "stitch_dvr_stopwatch_",
  "stitch_dvr_growth_chart_",
];

export function isScopedPlayerConfigKey(key: string): boolean {
  if (!key || key.includes("__")) return false;
  if (EXACT_SCOPED_KEYS.has(key)) return true;
  for (let i = 0; i < PREFIX_SCOPED_KEYS.length; i++) {
    if (key.startsWith(PREFIX_SCOPED_KEYS[i])) return true;
  }
  return false;
}

export function getNamespacedConfigKey(namespace: string, key: string): string {
  return `stitch_${namespace}__${key}`;
}

export function forkAllPlayerConfigsToNamespace(namespace: string): void {
  if (typeof window === "undefined" || !namespace) return;
  try {
    const ls = window.localStorage;
    const toCopy: Array<[string, string]> = [];
    for (let i = 0; i < ls.length; i++) {
      const k = ls.key(i);
      if (!k || !isScopedPlayerConfigKey(k)) continue;
      const val = ls.getItem(k);
      if (val !== null) {
        toCopy.push([k, val]);
      }
    }
    for (let i = 0; i < toCopy.length; i++) {
      const [k, v] = toCopy[i];
      safeLocalStorage.setItem(getNamespacedConfigKey(namespace, k), v);
    }
  } catch {
    // ignore storage errors
  }
}

export function clearNamespacedPlayerConfigs(namespace: string): void {
  if (typeof window === "undefined" || !namespace) return;
  try {
    const prefix = `stitch_${namespace}__`;
    const ls = window.localStorage;
    const toRemove: string[] = [];
    for (let i = 0; i < ls.length; i++) {
      const k = ls.key(i);
      if (k && k.startsWith(prefix)) {
        toRemove.push(k);
      }
    }
    for (let i = 0; i < toRemove.length; i++) {
      safeLocalStorage.removeItem(toRemove[i]);
    }
  } catch {
    // ignore
  }
}

export function loadMapPlayerSyncConfigEnabled(): boolean {
  try {
    return safeLocalStorage.getItem(MAP_PLAYER_SYNC_ENABLED_KEY) !== "false";
  } catch {
    return true;
  }
}

export function saveMapPlayerSyncConfigEnabled(enabled: boolean): void {
  try {
    safeLocalStorage.setItem(MAP_PLAYER_SYNC_ENABLED_KEY, enabled ? "true" : "false");
  } catch {
    // ignore
  }
}

export interface PlayerConfigScope {
  namespace?: string;
  syncWithMain: boolean;
  configEpoch: number;
  onAutoDetachSync?: () => void;
}

export const PlayerConfigScopeContext = createContext<PlayerConfigScope>({
  namespace: undefined,
  syncWithMain: true,
  configEpoch: 0,
});

export const PlayerConfigScopeProvider: React.FC<{
  value: PlayerConfigScope;
  children: React.ReactNode;
}> = ({ value, children }) =>
  React.createElement(PlayerConfigScopeContext.Provider, { value }, children);

export function usePlayerConfigStorage() {
  const scope = useContext(PlayerConfigScopeContext);
  const { namespace, syncWithMain, configEpoch, onAutoDetachSync } = scope;
  const isMapPlayer = Boolean(namespace);

  const getItem = useCallback(
    (key: string): string | null => {
      if (!namespace || syncWithMain || !isScopedPlayerConfigKey(key)) {
        return safeLocalStorage.getItem(key);
      }
      const nsKey = getNamespacedConfigKey(namespace, key);
      const nsVal = safeLocalStorage.getItem(nsKey);
      if (nsVal !== null) return nsVal;
      return safeLocalStorage.getItem(key);
    },
    [namespace, syncWithMain],
  );

  const setItem = useCallback(
    (key: string, value: string): void => {
      if (!namespace || !isScopedPlayerConfigKey(key)) {
        const prev = safeLocalStorage.getItem(key);
        safeLocalStorage.setItem(key, value);
        if (prev !== value && typeof window !== "undefined") {
          window.dispatchEvent(
            new CustomEvent(MAIN_PLAYER_CONFIG_UPDATED_EVENT, {
              detail: { key },
            }),
          );
        }
        return;
      }

      if (syncWithMain) {
        const currentMain = safeLocalStorage.getItem(key);
        if (currentMain === value) {
          return;
        }
        forkAllPlayerConfigsToNamespace(namespace);
        safeLocalStorage.setItem(getNamespacedConfigKey(namespace, key), value);
        onAutoDetachSync?.();
        return;
      }

      safeLocalStorage.setItem(getNamespacedConfigKey(namespace, key), value);
    },
    [namespace, syncWithMain, onAutoDetachSync],
  );

  const removeItem = useCallback(
    (key: string): void => {
      if (!namespace || !isScopedPlayerConfigKey(key)) {
        safeLocalStorage.removeItem(key);
        if (typeof window !== "undefined") {
          window.dispatchEvent(
            new CustomEvent(MAIN_PLAYER_CONFIG_UPDATED_EVENT, {
              detail: { key },
            }),
          );
        }
        return;
      }
      if (syncWithMain) {
        forkAllPlayerConfigsToNamespace(namespace);
        safeLocalStorage.removeItem(getNamespacedConfigKey(namespace, key));
        onAutoDetachSync?.();
        return;
      }
      safeLocalStorage.removeItem(getNamespacedConfigKey(namespace, key));
    },
    [namespace, syncWithMain, onAutoDetachSync],
  );

  return useMemo(
    () => ({
      getItem,
      setItem,
      removeItem,
      namespace,
      isMapPlayer,
      syncWithMain,
      configEpoch,
    }),
    [getItem, setItem, removeItem, namespace, isMapPlayer, syncWithMain, configEpoch],
  );
}
