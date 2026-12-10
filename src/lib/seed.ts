import type { Category, DiningTable, InventoryItem, MenuItem, RecipeLine, RestaurantSettings, Staff, Zone } from "./types";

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
  { id: "c-tiffin", name: "Tiffin", sort: 1 },
  { id: "c-dosa", name: "Dosa", sort: 2 },
  { id: "c-meals", name: "Meals", sort: 3 },
  { id: "c-nonveg", name: "Non-Veg", sort: 4 },
  { id: "c-parotta", name: "Parotta", sort: 5 },
  { id: "c-bev", name: "Beverages", sort: 6 },
  { id: "c-dessert", name: "Desserts", sort: 7 },
];

const item = (
  id: string,
  name: string,
  categoryId: string,
  price: number,
  imageSlug: string,
  isVeg = true
): MenuItem => ({
  id,
  name,
  categoryId,
  price,
  isVeg,
  available: true,
  imageUrl: `/menu/${imageSlug}.jpg`,
});

export const SEED_MENU: MenuItem[] = [
  item("m-idli", "Idli (2 pcs)", "c-tiffin", 40, "idli"),
  item("m-vada", "Medu Vada (1 pc)", "c-tiffin", 30, "medu-vada"),
  item("m-pongal", "Pongal", "c-tiffin", 60, "pongal"),
  item("m-poori", "Poori Masala", "c-tiffin", 70, "poori-masala"),
  item("m-plaindosa", "Plain Dosa", "c-dosa", 60, "plain-dosa"),
  item("m-masaladosa", "Masala Dosa", "c-dosa", 80, "masala-dosa"),
  item("m-gheeroast", "Ghee Roast", "c-dosa", 100, "ghee-roast"),
  item("m-uthappam", "Onion Uthappam", "c-dosa", 80, "onion-uthappam"),
  item("m-meals", "South Indian Veg Meals", "c-meals", 150, "veg-meals"),
  item("m-curdrice", "Curd Rice", "c-meals", 70, "curd-rice"),
  item("m-c65", "Chicken 65", "c-nonveg", 180, "chicken-65", false),
  item("m-chettinad", "Chettinad Chicken Curry", "c-nonveg", 220, "chettinad-chicken", false),
  item("m-muttonbiryani", "Mutton Biryani", "c-nonveg", 280, "mutton-biryani", false),
  item("m-chickenbiryani", "Chicken Biryani", "c-nonveg", 220, "chicken-biryani", false),
  item("m-fishfry", "Fish Fry", "c-nonveg", 200, "fish-fry", false),
  item("m-parotta", "Parotta (2 pcs)", "c-parotta", 50, "parotta"),
  item("m-kothu", "Kothu Parotta (Chicken)", "c-parotta", 160, "kothu-parotta", false),
  item("m-coffee", "Filter Coffee", "c-bev", 30, "filter-coffee"),
  item("m-tea", "Tea", "c-bev", 20, "tea"),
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
  "m-kothu": [{ inventoryItemId: "inv-maida", qtyPerDish: 0.16 }, { inventoryItemId: "inv-chicken", qtyPerDish: 0.12 }],
  "m-coffee": [{ inventoryItemId: "inv-milk", qtyPerDish: 0.12 }, { inventoryItemId: "inv-coffee", qtyPerDish: 0.015 }],
  "m-tea": [{ inventoryItemId: "inv-milk", qtyPerDish: 0.12 }],
};
