export type Role = "ADMIN" | "MANAGER" | "CASHIER" | "WAITER" | "KITCHEN";

export const ROLE_LABEL: Record<Role, string> = {
  ADMIN: "Owner / Admin",
  MANAGER: "Manager",
  CASHIER: "Cashier",
  WAITER: "Waiter / Captain",
  KITCHEN: "Kitchen",
};

export interface Staff {
  id: string;
  name: string;
  role: Role;
  /** Masked ('****') after hashing; plaintext is never persisted to Supabase once migrated. */
  pin: string;
  /** Salted SHA-256 local verifier for offline login/Manager-PIN fallback. */
  pinHash?: string;
  /** True when the staff member is still using a starter demo PIN (1111-5555). */
  isDemoPin?: boolean;
  active: boolean;
}

export interface Zone {
  id: string;
  name: string;
  /** Built-in zones (AC, Non-AC, Garden) can be renamed but not deleted. */
  builtIn: boolean;
  color: string;
}

export type TableStatus = "AVAILABLE" | "OCCUPIED" | "BILLED" | "BLOCKED";

export interface DiningTable {
  id: string;
  name: string;
  seats: number;
  zoneId: string;
  status: TableStatus;
  blockedReason?: string;
}

export interface KitchenStation {
  id: string;
  name: string;
  color: string;
  /** Built-in fallback station (Main Kitchen) can be renamed but not deleted. */
  builtIn: boolean;
  sort: number;
}

export interface Category {
  id: string;
  name: string;
  sort: number;
  /** Default kitchen station used when Multi-Station KOT Routing is enabled. */
  kitchenStationId?: string;
}

export type ModifierGroupKind = "PORTION" | "PREP" | "ADDON";

export interface ModifierOption {
  id: string;
  name: string;
  /** Price delta in INR relative to base dish price (e.g. -80 for Half, 0 for Medium, +25 for Extra Ghee). */
  priceDelta: number;
  isDefault?: boolean;
  /** Optional portion multiplier applied to base dish recipe deduction (e.g. 0.6 for Half, 1.0 for Full, 1.5 for Large). */
  recipeMultiplier?: number;
  /** Optional extra ingredient deducted from inventory when this add-on is selected. */
  extraRecipe?: RecipeLine;
}

export interface ModifierGroup {
  id: string;
  name: string;
  /** Rush-hour KOT display order: PORTION -> PREP -> ADDON. */
  kind?: ModifierGroupKind;
  required: boolean;
  multiSelect: boolean;
  options: ModifierOption[];
}

export interface SelectedModifier {
  groupId: string;
  groupName: string;
  kind?: ModifierGroupKind;
  optionId: string;
  optionName: string;
  priceDelta: number;
  recipeMultiplier?: number;
  extraRecipe?: RecipeLine;
}

export interface MenuItem {
  id: string;
  name: string;
  categoryId: string;
  price: number; // INR, before GST
  isVeg: boolean;
  available: boolean;
  imageUrl?: string;
  modifierGroups?: ModifierGroup[];
  /** Optional dish-level kitchen station override (overrides Category default in Multi-Station mode). */
  kitchenStationId?: string;
}

export type OrderChannel = "DINE_IN" | "TAKEAWAY" | "SWIGGY" | "ZOMATO";
export type OrderStatus = "OPEN" | "BILLED" | "PAID" | "CANCELLED";
export type KotStatus = "NEW" | "PREPARING" | "READY" | "SERVED";
export type PaymentMethod = "CASH" | "UPI" | "CARD";

export interface OrderItem {
  id: string;
  menuItemId: string;
  name: string;
  price: number;
  qty: number;
  isVeg: boolean;
  note?: string;
  /** Selected variants / prep preferences / paid add-ons for this line. */
  modifiers?: SelectedModifier[];
  /** Canonical signature of selected modifier option IDs so identical variants merge cleanly. */
  modifierKey?: string;
  /** Quantity already sent to the kitchen via KOT. */
  kotSentQty: number;
  /** Quantity already settled on earlier split bills for this order. */
  billedQty?: number;
}

export interface Order {
  id: string;
  orderNumber: number;
  channel: OrderChannel;
  tableId?: string;
  tableName?: string;
  externalOrderId?: string; // Swiggy / Zomato order reference
  items: OrderItem[];
  status: OrderStatus;
  discountPercent: number;
  createdAt: string;
  staffName: string;
}

export interface KotTicketItem {
  name: string;
  qty: number;
  isVeg: boolean;
  note?: string;
  modifiers?: SelectedModifier[];
  modifierKey?: string;
  cancelledQty?: number;
  cancelReason?: string;
  /** True when this item was added as an extra/add-on to an existing table KOT session. */
  isAddOn?: boolean;
  addedAt?: string;
}

export interface KotTicket {
  id: string;
  kotNumber: number;
  orderId: string;
  orderNumber: number;
  channel: OrderChannel;
  tableName?: string;
  externalOrderId?: string;
  /** Kitchen station ID & snapshot name when routed in Multi-Station mode. Undefined in Single Kitchen mode. */
  stationId?: string;
  stationName?: string;
  items: KotTicketItem[];
  status: KotStatus;
  createdAt: string;
  updatedAt: string;
}

export interface Bill {
  id: string;
  billNumber: number;
  orderId: string;
  channel: OrderChannel;
  tableName?: string;
  externalOrderId?: string;
  items: OrderItem[];
  subtotal: number;
  discountPercent: number;
  discountAmount: number;
  cgst: number;
  sgst: number;
  total: number;
  paymentMethod: PaymentMethod;
  paymentSplit?: Partial<Record<PaymentMethod, number>>;
  paidAt: string;
  staffName: string;
  voided?: boolean;
  voidReason?: string;
  voidedBy?: string;
  voidedAt?: string;
}

export interface RestaurantSettings {
  name: string;
  address: string;
  phone: string;
  gstin: string;
  fssai: string;
  gstPercent: number; // 5 => 2.5% CGST + 2.5% SGST
  serviceChargePercent: number;
  upiId?: string;
  upiPayeeName?: string;
  /** True only for Business/Merchant VPAs (pre-fills exact `am=` in QR). Keep false for personal VPAs so BHIM & all apps accept it. */
  upiLockAmount?: boolean;
  /** False (default) = Single Kitchen unified KOT screen. True = Multi-Station routed KOT screens. */
  multiStationKotEnabled?: boolean;
  /** Configured kitchen stations for Multi-Station KOT routing. */
  kitchenStations?: KitchenStation[];
}

export type InventoryUnit = "kg" | "g" | "L" | "ml" | "pcs";

export interface InventoryItem {
  id: string;
  name: string;
  unit: InventoryUnit;
  currentStock: number;
  minStock: number;
  costPerUnit: number;
  supplier?: string;
}

export interface RecipeLine {
  inventoryItemId: string;
  qtyPerDish: number;
}

export interface StockLog {
  id: string;
  inventoryItemId: string;
  itemName: string;
  delta: number;
  unit: InventoryUnit;
  reason: string;
  createdAt: string;
  staffName: string;
}

export type WaiterCallReason = "WAITER" | "WATER" | "BILL";

export interface WaiterCall {
  id: string;
  tableId: string;
  tableName: string;
  reason: WaiterCallReason;
  createdAt: string;
}

export type AuditAction = "CANCEL_KOT_ITEM" | "VOID_BILL" | "VOID_EXPENSE" | "APPLY_DISCOUNT" | "STAFF_UPDATED";

export type ExpenseCategory =
  | "INGREDIENTS"
  | "UTILITIES"
  | "STAFF_ADVANCE"
  | "PACKAGING"
  | "MAINTENANCE"
  | "OTHER";

export type ExpensePaymentSource = "CASH" | "UPI" | "BANK";

export interface Expense {
  id: string;
  title: string;
  category: ExpenseCategory;
  amount: number; // INR, positive integer
  paymentSource: ExpensePaymentSource;
  paidTo?: string;
  note?: string;
  createdAt: string;
  recordedBy: string;
  voided?: boolean;
  voidReason?: string;
  voidedBy?: string;
  voidedAt?: string;
}

export interface AuditLog {
  id: string;
  action: AuditAction;
  refLabel: string;
  details: string;
  amount: number;
  reason: string;
  requestedBy: string;
  approvedBy: string;
  createdAt: string;
}
