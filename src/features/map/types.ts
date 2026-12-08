export type MapScale = "World" | "Continent" | "Region" | "City" | "Dungeon" | "Other";

export type MapKind = "image" | "generated";

export type MapViewStyle = "hybrid" | "political" | "terrain" | "biome";

export type MapTemplateId = "continents" | "pangea" | "archipelago" | "drowned" | "island";

export type HeightSourceId = "hybrid" | "noise" | "structured";

export type ProvinceStatus =
  | "peace"
  | "warzone"
  | "occupied"
  | "besieged"
  | "rebellion"
  | "treaty"
  | "devastated";

export type ProvinceTerrainType = "plain" | "hill" | "mountain";

export type MapGenerationConfig = {
  seed: string;
  template: MapTemplateId;
  heightSource: HeightSourceId;
  width: number;
  height: number;
  cellsDesired: number;
  landRatio: number;
  continentScale: number;
  warpStrength: number;
  edgeSea: number;
  islands: number;
  coastErosionAmp: number;
  stateCount: number;
  averageCellsPerProvince: number;
  temperatureOffset: number;
  precipitation: number;
  locale: "zh-CN" | "en-US";
};

export type MapProvinceGeometry = {
  id: string;
  name: string;
  capitalName: string;
  biomeId: number;
  avgElevation: number;
  terrain: ProvinceTerrainType;
  center: [number, number];
  rings: [number, number][][];
  neighbors: string[];
  area: number;
};

export type MapRiverPath = {
  id: string;
  points: [number, number][];
  width: number;
};

export type MapStateRecord = {
  id: string;
  name: string;
  color: string;
  capitalProvinceId: string | null;
  description: string;
  linkedEntryId: string | null;
};

export type ProvinceStageState = {
  name?: string;
  capitalName?: string;
  ownerStateId: string | null;
  status: ProvinceStatus;
  contestedWithStateId: string | null;
  description: string;
  customColor: string | null;
  linkedEntryIds: string[];
};

export type MapWarRecord = {
  id: string;
  name: string;
  attackerStateId: string;
  defenderStateId: string;
  active: boolean;
  notes: string;
};

export type GeneratedMapData = {
  config: MapGenerationConfig;
  width: number;
  height: number;
  provinces: MapProvinceGeometry[];
  rivers: MapRiverPath[];
  baseStates: MapStateRecord[];
  baseProvinces: Record<string, ProvinceStageState>;
  baseWars: MapWarRecord[];
};

export type MapHistoricalSnapshot = {
  id: string;
  mapId: string;
  timelineItemId: string | null;
  year: number;
  title: string;
  summary: string;
  states: MapStateRecord[];
  provinces: Record<string, ProvinceStageState>;
  wars: MapWarRecord[];
  previewDataUrl: string | null;
  updatedAt: string;
};

export type MarkerCategory =
  | "Settlement" | "Capital" | "Kingdom" | "Landmark" | "Ruin" | "Dungeon"
  | "Event" | "Battle" | "Character" | "Faction" | "Quest" | "Religion"
  | "Resource" | "Transport" | "Geography" | "Custom";

export type ConnectionType =
  | "Road" | "Trade route" | "River" | "Border" | "Migration"
  | "Campaign" | "Journey" | "Alliance" | "Custom";

export type WorldMap = {
  id: string;
  name: string;
  scale: MapScale;
  description: string;
  createdAt: string;
  kind?: MapKind;
  viewStyle?: MapViewStyle;
};

export type MapLayer = {
  id: string;
  mapId: string;
  name: string;
  color: string;
  visible: boolean;
};

export type MapMarker = {
  id: string;
  mapId: string;
  layerId: string;
  entryIds: string[];
  title: string;
  description: string;
  category: MarkerCategory;
  x: number;
  y: number;
  color: string;
  size: "Small" | "Medium" | "Large";
  startYear: number | null;
  endYear: number | null;
};

export type MapConnection = {
  id: string;
  mapId: string;
  fromMarkerId: string;
  toMarkerId: string;
  type: ConnectionType;
  label: string;
  color: string;
  dashed: boolean;
};
