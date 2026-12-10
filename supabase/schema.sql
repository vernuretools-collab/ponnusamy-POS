-- ============================================================================
-- Ponnusami Restaurant POS — Supabase PostgreSQL Schema & Realtime Setup
-- Paste this entire file into Supabase Dashboard -> SQL Editor -> Run
-- ============================================================================

-- 1. Restaurant Settings (single row id = 'default')
create table if not exists public.restaurant_settings (
  id text primary key default 'default',
  name text not null,
  address text not null default '',
  phone text not null default '',
  gstin text not null default '',
  fssai text not null default '',
  gst_percent numeric not null default 5,
  service_charge_percent numeric not null default 0,
  upi_id text not null default '',
  upi_payee_name text not null default '',
  upi_lock_amount boolean not null default false,
  updated_at timestamptz not null default now()
);

-- Safe idempotent migration for existing databases:
alter table public.restaurant_settings add column if not exists upi_id text not null default '';
alter table public.restaurant_settings add column if not exists upi_payee_name text not null default '';
alter table public.restaurant_settings add column if not exists upi_lock_amount boolean not null default false;

-- 2. Staff Accounts (PIN login & roles)
create table if not exists public.staff (
  id text primary key,
  name text not null,
  role text not null check (role in ('ADMIN', 'MANAGER', 'CASHIER', 'WAITER', 'KITCHEN')),
  pin text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- 3. Dining Zones (AC, Non-AC, Garden, custom)
create table if not exists public.zones (
  id text primary key,
  name text not null,
  built_in boolean not null default false,
  color text not null default '#2563EB',
  created_at timestamptz not null default now()
);

-- 4. Dining Tables
create table if not exists public.dining_tables (
  id text primary key,
  name text not null,
  seats integer not null default 4,
  zone_id text not null references public.zones(id) on delete restrict,
  status text not null default 'AVAILABLE' check (status in ('AVAILABLE', 'OCCUPIED', 'BILLED', 'BLOCKED')),
  blocked_reason text,
  created_at timestamptz not null default now()
);

-- 5. Menu Categories
create table if not exists public.categories (
  id text primary key,
  name text not null,
  sort integer not null default 0
);

-- 6. Menu Items
create table if not exists public.menu_items (
  id text primary key,
  name text not null,
  category_id text not null references public.categories(id) on delete restrict,
  price numeric not null default 0,
  is_veg boolean not null default true,
  available boolean not null default true,
  image_url text,
  created_at timestamptz not null default now()
);

-- 7. Inventory Items
create table if not exists public.inventory_items (
  id text primary key,
  name text not null,
  unit text not null check (unit in ('kg', 'g', 'L', 'ml', 'pcs')),
  current_stock numeric not null default 0,
  min_stock numeric not null default 0,
  cost_per_unit numeric not null default 0,
  supplier text,
  updated_at timestamptz not null default now()
);

-- 8. Dish Recipes (maps menu_items -> inventory_items for auto-deduction on KOT)
create table if not exists public.dish_recipes (
  menu_item_id text not null references public.menu_items(id) on delete cascade,
  inventory_item_id text not null references public.inventory_items(id) on delete cascade,
  qty_per_dish numeric not null default 0,
  primary key (menu_item_id, inventory_item_id)
);

-- 9. Stock Logs (auto KOT deductions, restocks, wastage adjustments)
create table if not exists public.stock_logs (
  id text primary key,
  inventory_item_id text not null,
  item_name text not null,
  delta numeric not null,
  unit text not null,
  reason text not null default '',
  created_at timestamptz not null default now(),
  staff_name text not null default 'Staff'
);

-- 10. Orders (Dine-in, Takeaway, Swiggy, Zomato)
create table if not exists public.orders (
  id text primary key,
  order_number integer not null,
  channel text not null check (channel in ('DINE_IN', 'TAKEAWAY', 'SWIGGY', 'ZOMATO')),
  table_id text,
  table_name text,
  external_order_id text,
  items jsonb not null default '[]'::jsonb,
  status text not null default 'OPEN' check (status in ('OPEN', 'BILLED', 'PAID', 'CANCELLED')),
  discount_percent numeric not null default 0,
  created_at timestamptz not null default now(),
  staff_name text not null default 'Staff'
);

-- 11. Kitchen Order Tickets (KOT)
create table if not exists public.kot_tickets (
  id text primary key,
  kot_number integer not null,
  order_id text not null,
  order_number integer not null,
  channel text not null check (channel in ('DINE_IN', 'TAKEAWAY', 'SWIGGY', 'ZOMATO')),
  table_name text,
  external_order_id text,
  items jsonb not null default '[]'::jsonb,
  status text not null default 'NEW' check (status in ('NEW', 'PREPARING', 'READY', 'SERVED')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 12. Settled Bills (for 80mm thermal receipts & Sales Reports)
create table if not exists public.bills (
  id text primary key,
  bill_number integer not null,
  order_id text not null,
  channel text not null check (channel in ('DINE_IN', 'TAKEAWAY', 'SWIGGY', 'ZOMATO')),
  table_name text,
  external_order_id text,
  items jsonb not null default '[]'::jsonb,
  subtotal numeric not null default 0,
  discount_percent numeric not null default 0,
  discount_amount numeric not null default 0,
  cgst numeric not null default 0,
  sgst numeric not null default 0,
  total numeric not null default 0,
  payment_method text not null check (payment_method in ('CASH', 'UPI', 'CARD')),
  paid_at timestamptz not null default now(),
  staff_name text not null default 'Cashier',
  voided boolean not null default false,
  void_reason text,
  voided_by text,
  voided_at timestamptz
);

-- Safe idempotent migration for voided bills:
alter table public.bills add column if not exists voided boolean not null default false;
alter table public.bills add column if not exists void_reason text;
alter table public.bills add column if not exists voided_by text;
alter table public.bills add column if not exists voided_at timestamptz;

-- 13. Anti-Theft Audit Logs (Void Bills & Cancelled KOT Items)
create table if not exists public.audit_logs (
  id text primary key,
  action text not null check (action in ('CANCEL_KOT_ITEM', 'VOID_BILL')),
  ref_label text not null,
  details text not null,
  amount numeric not null default 0,
  reason text not null default '',
  requested_by text not null default 'Staff',
  approved_by text not null default 'Manager',
  created_at timestamptz not null default now()
);

-- Helpful indexes for fast restaurant lookups & reports
create index if not exists idx_orders_status on public.orders(status);
create index if not exists idx_orders_created_at on public.orders(created_at desc);
create index if not exists idx_kot_status on public.kot_tickets(status);
create index if not exists idx_kot_created_at on public.kot_tickets(created_at desc);
create index if not exists idx_bills_paid_at on public.bills(paid_at desc);
create index if not exists idx_stock_logs_created_at on public.stock_logs(created_at desc);
create index if not exists idx_audit_logs_created_at on public.audit_logs(created_at desc);

-- ============================================================================
-- Row Level Security (RLS) & API Access Policies
-- Enables RLS on all tables and grants POS app (anon/authenticated) access.
-- ============================================================================
do $$
declare
  tbl text;
  tables text[] := array[
    'restaurant_settings',
    'staff',
    'zones',
    'dining_tables',
    'categories',
    'menu_items',
    'inventory_items',
    'dish_recipes',
    'stock_logs',
    'orders',
    'kot_tickets',
    'bills',
    'audit_logs'
  ];
begin
  foreach tbl in array tables loop
    execute format('grant select, insert, update, delete on table public.%I to anon, authenticated;', tbl);
    execute format('alter table public.%I enable row level security;', tbl);
    execute format('drop policy if exists "pos_full_access" on public.%I;', tbl);
    execute format(
      'create policy "pos_full_access" on public.%I for all to anon, authenticated using (true) with check (true);',
      tbl
    );
  end loop;
end $$;

-- ============================================================================
-- Enable Supabase Realtime on live POS tables (multi-device sync)
-- ============================================================================
do $$
declare
  tbl text;
  live_tables text[] := array[
    'restaurant_settings',
    'staff',
    'zones',
    'dining_tables',
    'categories',
    'menu_items',
    'inventory_items',
    'dish_recipes',
    'stock_logs',
    'orders',
    'kot_tickets',
    'bills',
    'audit_logs'
  ];
begin
  foreach tbl in array live_tables loop
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = tbl
    ) then
      execute format('alter publication supabase_realtime add table public.%I;', tbl);
    end if;
  end loop;
end $$;
