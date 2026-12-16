import type { Category, KitchenStation, MenuItem, RestaurantSettings } from "./types";

export const MAIN_KITCHEN_STATION_ID = "st-main";

export const DEFAULT_KITCHEN_STATIONS: KitchenStation[] = [
  { id: MAIN_KITCHEN_STATION_ID, name: "Main Kitchen", color: "#B91C1C", builtIn: true, sort: 1 },
  { id: "st-tiffin", name: "Tiffin & Dosa", color: "#EA580C", builtIn: false, sort: 2 },
  { id: "st-bev", name: "Beverages", color: "#0284C7", builtIn: false, sort: 3 },
  { id: "st-dessert", name: "Desserts", color: "#9333EA", builtIn: false, sort: 4 },
];

export const DEFAULT_CATEGORY_STATION_MAP: Record<string, string> = {
  "c-tiffin": "st-tiffin",
  "c-dosa": "st-tiffin",
  "c-meals": MAIN_KITCHEN_STATION_ID,
  "c-nonveg": MAIN_KITCHEN_STATION_ID,
  "c-parotta": MAIN_KITCHEN_STATION_ID,
  "c-bev": "st-bev",
  "c-dessert": "st-dessert",
};

export const STATION_COLOR_PRESETS = [
  "#B91C1C", // Brand Crimson
  "#EA580C", // Tawa Orange
  "#D97706", // Saffron Amber
  "#16A34A", // Banana Leaf Green
  "#0284C7", // Beverage Sky
  "#2563EB", // Royal Blue
  "#9333EA", // Dessert Purple
  "#DB2777", // Rose Pink
] as const;

/**
 * Returns deterministically sorted kitchen stations, always guaranteeing
 * that the built-in Main Kitchen fallback exists.
 */
export function getKitchenStations(settings?: RestaurantSettings | null): KitchenStation[] {
  const configured = settings?.kitchenStations;
  const list =
    Array.isArray(configured) && configured.length > 0
      ? configured
      : DEFAULT_KITCHEN_STATIONS;

  const hasMain = list.some((s) => s.id === MAIN_KITCHEN_STATION_ID);
  const ensured = hasMain
    ? list
    : [DEFAULT_KITCHEN_STATIONS[0], ...list];

  return [...ensured].sort((a, b) => {
    if (a.sort !== b.sort) return a.sort - b.sort;
    return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
  });
}

export function getFallbackStation(stations: KitchenStation[]): KitchenStation {
  return (
    stations.find((s) => s.id === MAIN_KITCHEN_STATION_ID) ??
    stations[0] ??
    DEFAULT_KITCHEN_STATIONS[0]
  );
}

export function resolveStationById(
  stationId: string | undefined,
  stations: KitchenStation[]
): KitchenStation {
  if (stationId) {
    const exact = stations.find((s) => s.id === stationId);
    if (exact) return exact;
  }
  return getFallbackStation(stations);
}

/**
 * Resolves which kitchen station an order item should be routed to:
 * 1. Dish-level override (`menuItem.kitchenStationId`)
 * 2. Category default (`category.kitchenStationId`)
 * 3. Starter South Indian category default (`DEFAULT_CATEGORY_STATION_MAP`)
 * 4. Built-in Main Kitchen fallback
 */
export function resolveMenuItemStation(
  menuItemId: string,
  menu: MenuItem[],
  categories: Category[],
  stations: KitchenStation[]
): KitchenStation {
  const stationIds = new Set(stations.map((s) => s.id));
  const dish = menu.find((m) => m.id === menuItemId);

  if (dish?.kitchenStationId && stationIds.has(dish.kitchenStationId)) {
    return resolveStationById(dish.kitchenStationId, stations);
  }

  if (dish) {
    const cat = categories.find((c) => c.id === dish.categoryId);
    if (cat?.kitchenStationId && stationIds.has(cat.kitchenStationId)) {
      return resolveStationById(cat.kitchenStationId, stations);
    }
    const defaultMapped = DEFAULT_CATEGORY_STATION_MAP[dish.categoryId];
    if (defaultMapped && stationIds.has(defaultMapped)) {
      return resolveStationById(defaultMapped, stations);
    }
  }

  return getFallbackStation(stations);
}

export function resolveCategoryStationId(
  category: Category,
  stations: KitchenStation[]
): string {
  const stationIds = new Set(stations.map((s) => s.id));
  if (category.kitchenStationId && stationIds.has(category.kitchenStationId)) {
    return category.kitchenStationId;
  }
  const defaultMapped = DEFAULT_CATEGORY_STATION_MAP[category.id];
  if (defaultMapped && stationIds.has(defaultMapped)) {
    return defaultMapped;
  }
  return getFallbackStation(stations).id;
}
