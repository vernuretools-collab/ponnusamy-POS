import type {
  Category,
  DiningTable,
  InventoryItem,
  MenuItem,
  ModifierGroup,
  RecipeLine,
  RestaurantSettings,
  Staff,
  Zone,
} from "./types";
import { DEFAULT_CATEGORY_STATION_MAP, DEFAULT_KITCHEN_STATIONS } from "./stations";

export const SEED_SETTINGS: RestaurantSettings = {
  name: "Ponnusami Restaurant",
  address: "Address to be updated",
  phone: "+91 00000 00000",
  gstin: "GSTIN to be updated",
  fssai: "FSSAI to be updated",
  gstPercent: 5,
  serviceChargePercent: 0,
  upiId: "",
  upiPayeeName: "Ponnusami Restaurant",
  upiLockAmount: false,
  multiStationKotEnabled: false,
  kitchenStations: DEFAULT_KITCHEN_STATIONS,
};

// Demo PINs — change them in Admin → Staff once that screen is built.
export const SEED_STAFF: Staff[] = [
  { id: "s-admin", name: "Owner", role: "ADMIN", pin: "1111", active: true },
  { id: "s-manager", name: "Manager", role: "MANAGER", pin: "2222", active: true },
  { id: "s-cashier", name: "Cashier", role: "CASHIER", pin: "3333", active: true },
  { id: "s-waiter", name: "Waiter 1", role: "WAITER", pin: "4444", active: true },
  { id: "s-kitchen", name: "Kitchen", role: "KITCHEN", pin: "5555", active: true },
];

export const SEED_ZONES: Zone[] = [
  { id: "z-ac", name: "AC", builtIn: true, color: "#2563EB" },
  { id: "z-nonac", name: "Non-AC", builtIn: true, color: "#EA580C" },
  { id: "z-garden", name: "Garden", builtIn: true, color: "#16A34A" },
];

function makeTables(prefix: string, from: number, to: number, zoneId: string, seats = 4): DiningTable[] {
  const out: DiningTable[] = [];
  for (let n = from; n <= to; n++) {
    out.push({ id: `t-${prefix}${n}`, name: `${prefix}${n}`, seats, zoneId, status: "AVAILABLE" });
  }
  return out;
}

export const SEED_TABLES: DiningTable[] = [
  ...makeTables("T", 1, 8, "z-ac"),
  ...makeTables("T", 9, 16, "z-nonac"),
  ...makeTables("G", 1, 6, "z-garden", 6),
];

export const SEED_CATEGORIES: Category[] = [
  { id: "c-tiffin", name: "Tiffin", sort: 1, kitchenStationId: DEFAULT_CATEGORY_STATION_MAP["c-tiffin"] },
  { id: "c-dosa", name: "Dosa", sort: 2, kitchenStationId: DEFAULT_CATEGORY_STATION_MAP["c-dosa"] },
  { id: "c-meals", name: "Meals", sort: 3, kitchenStationId: DEFAULT_CATEGORY_STATION_MAP["c-meals"] },
  { id: "c-nonveg", name: "Non-Veg", sort: 4, kitchenStationId: DEFAULT_CATEGORY_STATION_MAP["c-nonveg"] },
  { id: "c-parotta", name: "Parotta", sort: 5, kitchenStationId: DEFAULT_CATEGORY_STATION_MAP["c-parotta"] },
  { id: "c-bev", name: "Beverages", sort: 6, kitchenStationId: DEFAULT_CATEGORY_STATION_MAP["c-bev"] },
  { id: "c-dessert", name: "Desserts", sort: 7, kitchenStationId: DEFAULT_CATEGORY_STATION_MAP["c-dessert"] },
];

const item = (
  id: string,
  name: string,
  categoryId: string,
  price: number,
  imageSlug: string,
  isVeg = true,
  modifierGroups?: ModifierGroup[]
): MenuItem => ({
  id,
  name,
  categoryId,
  price,
  isVeg,
  available: true,
  imageUrl: `/menu/${imageSlug}.jpg`,
  ...(modifierGroups && modifierGroups.length > 0 ? { modifierGroups } : {}),
});

const SPICE_GROUP: ModifierGroup = {
  id: "mg-spice",
  name: "Spice Level",
  kind: "PREP",
  required: true,
  multiSelect: false,
  options: [
    { id: "opt-mild", name: "Mild", priceDelta: 0 },
    { id: "opt-medium", name: "Medium", priceDelta: 0, isDefault: true },
    { id: "opt-spicy", name: "Extra Spicy", priceDelta: 0 },
  ],
};

const DOSA_PREP_GROUP: ModifierGroup = {
  id: "mg-dosa-prep",
  name: "Cooking Preference",
  kind: "PREP",
  required: false,
  multiSelect: true,
  options: [
    { id: "opt-less-oil", name: "Less Oil", priceDelta: 0 },
    { id: "opt-extra-crisp", name: "Extra Crisp", priceDelta: 0 },
  ],
};

const DOSA_ADDON_GROUP: ModifierGroup = {
  id: "mg-dosa-addon",
  name: "Add-Ons",
  kind: "ADDON",
  required: false,
  multiSelect: true,
  options: [
    {
      id: "opt-dosa-ghee",
      name: "Pure Ghee Topping (20ml)",
      priceDelta: 25,
      extraRecipe: { inventoryItemId: "inv-ghee", qtyPerDish: 0.02 },
    },
    { id: "opt-dosa-parcel", name: "Parcel Packing", priceDelta: 10 },
  ],
};

const SUGAR_GROUP: ModifierGroup = {
  id: "mg-sugar",
  name: "Sweetness",
  kind: "PREP",
  required: true,
  multiSelect: false,
  options: [
    { id: "opt-reg-sugar", name: "Regular Sugar", priceDelta: 0, isDefault: true },
    { id: "opt-less-sugar", name: "Less Sugar", priceDelta: 0 },
    { id: "opt-no-sugar", name: "No Sugar", priceDelta: 0 },
  ],
};

export const SEED_MENU: MenuItem[] = [
  item("m-idli", "Idli (2 pcs)", "c-tiffin", 40, "idli"),
  item("m-vada", "Medu Vada (1 pc)", "c-tiffin", 30, "medu-vada"),
  item("m-pongal", "Pongal", "c-tiffin", 60, "pongal", true, [
    {
      id: "mg-pongal-addon",
      name: "Add-Ons",
      kind: "ADDON",
      required: false,
      multiSelect: true,
      options: [
        {
          id: "opt-pongal-ghee",
          name: "Extra Pure Ghee (20ml)",
          priceDelta: 25,
          extraRecipe: { inventoryItemId: "inv-ghee", qtyPerDish: 0.02 },
        },
      ],
    },
  ]),
  item("m-poori", "Poori Masala", "c-tiffin", 70, "poori-masala"),
  item("m-plaindosa", "Plain Dosa", "c-dosa", 60, "plain-dosa", true, [DOSA_PREP_GROUP, DOSA_ADDON_GROUP]),
  item("m-masaladosa", "Masala Dosa", "c-dosa", 80, "masala-dosa", true, [DOSA_PREP_GROUP, DOSA_ADDON_GROUP]),
  item("m-gheeroast", "Ghee Roast", "c-dosa", 100, "ghee-roast", true, [
    {
      id: "mg-roast-addon",
      name: "Add-Ons",
      kind: "ADDON",
      required: false,
      multiSelect: true,
      options: [
        {
          id: "opt-roast-extra-ghee",
          name: "Double Pure Ghee (20ml)",
          priceDelta: 25,
          extraRecipe: { inventoryItemId: "inv-ghee", qtyPerDish: 0.02 },
        },
        { id: "opt-roast-parcel", name: "Parcel Packing", priceDelta: 10 },
      ],
    },
  ]),
  item("m-uthappam", "Onion Uthappam", "c-dosa", 80, "onion-uthappam"),
  item("m-meals", "South Indian Veg Meals", "c-meals", 150, "veg-meals"),
  item("m-curdrice", "Curd Rice", "c-meals", 70, "curd-rice"),
  item("m-c65", "Chicken 65", "c-nonveg", 180, "chicken-65", false, [
    {
      id: "mg-c65-portion",
      name: "Portion Size",
      kind: "PORTION",
      required: true,
      multiSelect: false,
      options: [
        { id: "opt-c65-full", name: "Full", priceDelta: 0, isDefault: true, recipeMultiplier: 1 },
        { id: "opt-c65-half", name: "Half", priceDelta: -60, recipeMultiplier: 0.6 },
      ],
    },
    SPICE_GROUP,
  ]),
  item("m-chettinad", "Chettinad Chicken Curry", "c-nonveg", 220, "chettinad-chicken", false, [
    {
      id: "mg-chet-portion",
      name: "Portion Size",
      kind: "PORTION",
      required: true,
      multiSelect: false,
      options: [
        { id: "opt-chet-full", name: "Full", priceDelta: 0, isDefault: true, recipeMultiplier: 1 },
        { id: "opt-chet-half", name: "Half", priceDelta: -80, recipeMultiplier: 0.6 },
      ],
    },
    SPICE_GROUP,
  ]),
  item("m-muttonbiryani", "Mutton Biryani", "c-nonveg", 280, "mutton-biryani", false, [
    {
      id: "mg-mb-portion",
      name: "Portion Size",
      kind: "PORTION",
      required: true,
      multiSelect: false,
      options: [
        { id: "opt-mb-full", name: "Full", priceDelta: 0, isDefault: true, recipeMultiplier: 1 },
        { id: "opt-mb-half", name: "Half", priceDelta: -100, recipeMultiplier: 0.6 },
      ],
    },
    SPICE_GROUP,
    {
      id: "mg-mb-addon",
      name: "Paid Add-Ons",
      kind: "ADDON",
      required: false,
      multiSelect: true,
      options: [
        {
          id: "opt-mb-ghee",
          name: "Extra Pure Ghee (20ml)",
          priceDelta: 25,
          extraRecipe: { inventoryItemId: "inv-ghee", qtyPerDish: 0.02 },
        },
        {
          id: "opt-mb-mutton",
          name: "Extra Mutton (80g)",
          priceDelta: 95,
          extraRecipe: { inventoryItemId: "inv-mutton", qtyPerDish: 0.08 },
        },
        { id: "opt-mb-parcel", name: "Parcel Packing", priceDelta: 15 },
      ],
    },
  ]),
  item("m-chickenbiryani", "Chicken Biryani", "c-nonveg", 220, "chicken-biryani", false, [
    {
      id: "mg-cb-portion",
      name: "Portion Size",
      kind: "PORTION",
      required: true,
      multiSelect: false,
      options: [
        { id: "opt-cb-full", name: "Full", priceDelta: 0, isDefault: true, recipeMultiplier: 1 },
        { id: "opt-cb-half", name: "Half", priceDelta: -80, recipeMultiplier: 0.6 },
      ],
    },
    SPICE_GROUP,
    {
      id: "mg-cb-addon",
      name: "Paid Add-Ons",
      kind: "ADDON",
      required: false,
      multiSelect: true,
      options: [
        {
          id: "opt-cb-ghee",
          name: "Extra Pure Ghee (20ml)",
          priceDelta: 25,
          extraRecipe: { inventoryItemId: "inv-ghee", qtyPerDish: 0.02 },
        },
        {
          id: "opt-cb-chicken",
          name: "Extra Chicken (100g)",
          priceDelta: 60,
          extraRecipe: { inventoryItemId: "inv-chicken", qtyPerDish: 0.1 },
        },
        { id: "opt-cb-parcel", name: "Parcel Packing", priceDelta: 15 },
      ],
    },
  ]),
  item("m-fishfry", "Fish Fry", "c-nonveg", 200, "fish-fry", false),
  item("m-parotta", "Parotta (2 pcs)", "c-parotta", 50, "parotta"),
  item("m-kothu", "Kothu Parotta (Chicken)", "c-parotta", 160, "kothu-parotta", false, [SPICE_GROUP]),
  item("m-coffee", "Filter Coffee", "c-bev", 30, "filter-coffee", true, [
    {
      id: "mg-coffee-size",
      name: "Cup Size",
      kind: "PORTION",
      required: true,
      multiSelect: false,
      options: [
        { id: "opt-coffee-reg", name: "Regular", priceDelta: 0, isDefault: true, recipeMultiplier: 1 },
        { id: "opt-coffee-lg", name: "Large", priceDelta: 15, recipeMultiplier: 1.5 },
      ],
    },
    SUGAR_GROUP,
    {
      id: "mg-coffee-addon",
      name: "Add-Ons",
      kind: "ADDON",
      required: false,
      multiSelect: true,
      options: [
        {
          id: "opt-coffee-strong",
          name: "Extra Strong Decoction (8g)",
          priceDelta: 10,
          extraRecipe: { inventoryItemId: "inv-coffee", qtyPerDish: 0.008 },
        },
      ],
    },
  ]),
  item("m-tea", "Tea", "c-bev", 20, "tea", true, [
    {
      id: "mg-tea-size",
      name: "Cup Size",
      kind: "PORTION",
      required: true,
      multiSelect: false,
      options: [
        { id: "opt-tea-reg", name: "Regular", priceDelta: 0, isDefault: true, recipeMultiplier: 1 },
        { id: "opt-tea-lg", name: "Large", priceDelta: 10, recipeMultiplier: 1.5 },
      ],
    },
    SUGAR_GROUP,
  ]),
  item("m-limesoda", "Fresh Lime Soda", "c-bev", 50, "lime-soda"),
  item("m-kesari", "Kesari", "c-dessert", 50, "kesari"),
  item("m-payasam", "Payasam", "c-dessert", 60, "payasam"),
];

export const SEED_INVENTORY: InventoryItem[] = [
  { id: "inv-batter", name: "Idli / Dosa Batter", unit: "kg", currentStock: 18, minStock: 5, costPerUnit: 55, supplier: "In-house Kitchen" },
  { id: "inv-rice", name: "Basmati Rice", unit: "kg", currentStock: 25, minStock: 8, costPerUnit: 95, supplier: "Kaveri Agro Traders" },
  { id: "inv-chicken", name: "Fresh Chicken", unit: "kg", currentStock: 12, minStock: 4, costPerUnit: 220, supplier: "Suguna Poultry" },
  { id: "inv-mutton", name: "Fresh Mutton", unit: "kg", currentStock: 2.5, minStock: 3, costPerUnit: 780, supplier: "Madurai Meat Mart" },
  { id: "inv-fish", name: "Seer Fish", unit: "kg", currentStock: 5, minStock: 2, costPerUnit: 650, supplier: "Marina Seafoods" },
  { id: "inv-maida", name: "Maida Flour", unit: "kg", currentStock: 14, minStock: 4, costPerUnit: 45, supplier: "Kaveri Agro Traders" },
  { id: "inv-ghee", name: "Pure Cow Ghee", unit: "L", currentStock: 1.5, minStock: 2, costPerUnit: 620, supplier: "Aavin Dairy" },
  { id: "inv-oil", name: "Cooking Oil", unit: "L", currentStock: 15, minStock: 5, costPerUnit: 145, supplier: "Kaveri Agro Traders" },
  { id: "inv-milk", name: "Fresh Milk", unit: "L", currentStock: 10, minStock: 4, costPerUnit: 56, supplier: "Aavin Dairy" },
  { id: "inv-coffee", name: "Filter Coffee Powder", unit: "kg", currentStock: 2, minStock: 1, costPerUnit: 480, supplier: "Kumbakonam Coffee Works" },
];

export const SEED_RECIPES: Record<string, RecipeLine[]> = {
  "m-idli": [{ inventoryItemId: "inv-batter", qtyPerDish: 0.12 }],
  "m-plaindosa": [{ inventoryItemId: "inv-batter", qtyPerDish: 0.15 }, { inventoryItemId: "inv-oil", qtyPerDish: 0.02 }],
  "m-masaladosa": [{ inventoryItemId: "inv-batter", qtyPerDish: 0.15 }, { inventoryItemId: "inv-oil", qtyPerDish: 0.03 }],
  "m-gheeroast": [{ inventoryItemId: "inv-batter", qtyPerDish: 0.15 }, { inventoryItemId: "inv-ghee", qtyPerDish: 0.04 }],
  "m-c65": [{ inventoryItemId: "inv-chicken", qtyPerDish: 0.2 }, { inventoryItemId: "inv-oil", qtyPerDish: 0.05 }],
  "m-chettinad": [{ inventoryItemId: "inv-chicken", qtyPerDish: 0.22 }, { inventoryItemId: "inv-oil", qtyPerDish: 0.04 }],
  "m-chickenbiryani": [{ inventoryItemId: "inv-chicken", qtyPerDish: 0.2 }, { inventoryItemId: "inv-rice", qtyPerDish: 0.18 }, { inventoryItemId: "inv-ghee", qtyPerDish: 0.02 }],
  "m-muttonbiryani": [{ inventoryItemId: "inv-mutton", qtyPerDish: 0.2 }, { inventoryItemId: "inv-rice", qtyPerDish: 0.18 }, { inventoryItemId: "inv-ghee", qtyPerDish: 0.02 }],
  "m-fishfry": [{ inventoryItemId: "inv-fish", qtyPerDish: 0.18 }, { inventoryItemId: "inv-oil", qtyPerDish: 0.05 }],
  "m-parotta": [{ inventoryItemId: "inv-maida", qtyPerDish: 0.16 }, { inventoryItemId: "inv-oil", qtyPerDish: 0.03 }],
  "m-kothu": [{ inventoryItemId: "inv-maida", qtyPerDish: 0.16 }, { inventoryItemId: "inv-chicken", qtyPerDish: 0.12 }, { inventoryItemId: "inv-oil", qtyPerDish: 0.03 }],
  "m-coffee": [{ inventoryItemId: "inv-milk", qtyPerDish: 0.12 }, { inventoryItemId: "inv-coffee", qtyPerDish: 0.015 }],
  "m-tea": [{ inventoryItemId: "inv-milk", qtyPerDish: 0.12 }],
};
