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
  pin: string; // 4 digits (local demo only — will be hashed on the server later)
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

export interface Category {
  id: string;
  name: string;
  sort: number;
}

export interface MenuItem {
  id: string;
  name: string;
  categoryId: string;
  price: number; // INR, before GST
  isVeg: boolean;
  available: boolean;
  imageUrl?: string;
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

export type AuditAction = "CANCEL_KOT_ITEM" | "VOID_BILL";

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
