import type { FilterSelectionItem } from "../components/FilterSelectionModal";
import type { CalculatedGpsMatch, GpsCoordinates, ReverseGeocodeResult } from "../gpsUtils";
import type { GpsSource, VideoFile } from "../types";

export interface PlottedMediaPoint {
  video: VideoFile;
  coords: GpsCoordinates;
  isCalculated: boolean;
  gpsSource?: GpsSource;
  gpsConfidence?: number;
  gpsReasoning?: string;
  gpsPlaceName?: string;
  /** True when the item has neither real nor calculated GPS and is placed in the Bermuda Triangle. */
  isUnassigned?: boolean;
  isPhotoItem: boolean;
  geo: ReverseGeocodeResult;
  locationLabel: string;
  folderPath: string;
  timestampMs: number;
  albumIds: string[];
  /** The same recording at other paths. */
  copies?: VideoFile[];
  calcMatch?: CalculatedGpsMatch;
}

export interface BuiltMapDataset {
  poolCount: number;
  allPoints: PlottedMediaPoint[];
  /** Media with no real or calculated GPS, grouped by folder in the Bermuda Triangle. */
  unassignedPoints: PlottedMediaPoint[];
  realCount: number;
  calcCount: number;
  missingCount: number;
  cityFilterItems: FilterSelectionItem[];
  pointIndexById: Map<string, number>;
  datasetVersion: number;
  /** Changes when anything the map shows changes. */
  fingerprint: number;
  /** How many files were already read for GPS. A file in several albums counts once. */
  gpsScan: {
    total: number;
    checked: number;
  };
}

export const EMPTY_BUILT_MAP_DATASET: BuiltMapDataset = {
  poolCount: 0,
  allPoints: [],
  unassignedPoints: [],
  realCount: 0,
  calcCount: 0,
  missingCount: 0,
  cityFilterItems: [],
  pointIndexById: new Map(),
  datasetVersion: 0,
  fingerprint: 0,
  gpsScan: { total: 0, checked: 0 },
};

export const getNormalizedCityKey = (pt: PlottedMediaPoint): string =>
  (pt.geo.nearestCity || pt.locationLabel || "").trim() || "Unknown Location";
