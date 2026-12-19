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
  multi_station_kot_enabled boolean not null default false,
  kitchen_stations jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

-- Safe idempotent migration for existing databases:
alter table public.restaurant_settings add column if not exists upi_id text not null default '';
alter table public.restaurant_settings add column if not exists upi_payee_name text not null default '';
alter table public.restaurant_settings add column if not exists upi_lock_amount boolean not null default false;
alter table public.restaurant_settings add column if not exists multi_station_kot_enabled boolean not null default false;
alter table public.restaurant_settings add column if not exists kitchen_stations jsonb not null default '[]'::jsonb;

-- 2. Staff Accounts (PIN login & roles — production bcrypt pin_hash)
create extension if not exists pgcrypto;

create table if not exists public.staff (
  id text primary key,
  name text not null,
  role text not null check (role in ('ADMIN', 'MANAGER', 'CASHIER', 'WAITER', 'KITCHEN')),
  pin text not null default '****',
  pin_hash text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.staff add column if not exists pin_hash text;

-- Backfill existing plaintext PINs into bcrypt hashes and mask legacy plaintext column
update public.staff
set pin_hash = crypt(pin, gen_salt('bf')),
    pin = '****'
where pin_hash is null
  and pin is not null
  and pin <> '****'
  and length(trim(pin)) = 4;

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
  sort integer not null default 0,
  kitchen_station_id text
);

alter table public.categories add column if not exists kitchen_station_id text;

-- 6. Menu Items
create table if not exists public.menu_items (
  id text primary key,
  name text not null,
  category_id text not null references public.categories(id) on delete restrict,
  price numeric not null default 0,
  is_veg boolean not null default true,
  available boolean not null default true,
  image_url text,
  modifier_groups jsonb not null default '[]'::jsonb,
  kitchen_station_id text,
  created_at timestamptz not null default now()
);

-- Safe idempotent migration for existing databases:
alter table public.menu_items add column if not exists modifier_groups jsonb not null default '[]'::jsonb;
alter table public.menu_items add column if not exists kitchen_station_id text;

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
  station_id text,
  station_name text,
  items jsonb not null default '[]'::jsonb,
  status text not null default 'NEW' check (status in ('NEW', 'PREPARING', 'READY', 'SERVED')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.kot_tickets add column if not exists station_id text;
alter table public.kot_tickets add column if not exists station_name text;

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
  payment_split jsonb,
  paid_at timestamptz not null default now(),
  staff_name text not null default 'Cashier',
  voided boolean not null default false,
  void_reason text,
  voided_by text,
  voided_at timestamptz
);

-- Safe idempotent migration for split payments & voided bills:
alter table public.bills add column if not exists payment_split jsonb;
alter table public.bills add column if not exists voided boolean not null default false;
alter table public.bills add column if not exists void_reason text;
alter table public.bills add column if not exists voided_by text;
alter table public.bills add column if not exists voided_at timestamptz;

-- 13. Anti-Theft Audit Logs (Void Bills, Cancelled KOT Items, Voided Expenses & Discounts)
create table if not exists public.audit_logs (
  id text primary key,
  action text not null check (action in ('CANCEL_KOT_ITEM', 'VOID_BILL', 'VOID_EXPENSE', 'APPLY_DISCOUNT', 'STAFF_UPDATED')),
  ref_label text not null,
  details text not null,
  amount numeric not null default 0,
  reason text not null default '',
  requested_by text not null default 'Staff',
  approved_by text not null default 'Manager',
  created_at timestamptz not null default now()
);

-- Safe idempotent migration for existing databases that predated VOID_EXPENSE / APPLY_DISCOUNT / STAFF_UPDATED:
alter table public.audit_logs drop constraint if exists audit_logs_action_check;
alter table public.audit_logs
  add constraint audit_logs_action_check
  check (action in ('CANCEL_KOT_ITEM', 'VOID_BILL', 'VOID_EXPENSE', 'APPLY_DISCOUNT', 'STAFF_UPDATED'));

-- 14. Daily Expenses & Petty Cash Ledger (Cash Drawer, UPI, Bank payouts)
create table if not exists public.expenses (
  id text primary key,
  title text not null,
  category text not null check (category in ('INGREDIENTS', 'UTILITIES', 'STAFF_ADVANCE', 'PACKAGING', 'MAINTENANCE', 'OTHER')),
  amount numeric not null default 0,
  payment_source text not null default 'CASH' check (payment_source in ('CASH', 'UPI', 'BANK')),
  paid_to text,
  note text,
  created_at timestamptz not null default now(),
  recorded_by text not null default 'Cashier',
  voided boolean not null default false,
  void_reason text,
  voided_by text,
  voided_at timestamptz
);

-- 15. Day-End Z-Reports (Cloud-synced shift & cash drawer closings)
create table if not exists public.z_reports (
  id text primary key,
  closed_at timestamptz not null default now(),
  closed_by text not null default 'Manager',
  total_bills integer not null default 0,
  gross_subtotal numeric not null default 0,
  total_revenue numeric not null default 0,
  cash_sales numeric not null default 0,
  upi_sales numeric not null default 0,
  card_sales numeric not null default 0,
  channel_totals jsonb,
  total_gst numeric not null default 0,
  total_discount numeric not null default 0,
  voided_bills_count integer not null default 0,
  voided_bills_total numeric not null default 0,
  opening_float numeric not null default 0,
  cash_payouts numeric not null default 0,
  expected_cash numeric not null default 0,
  counted_cash numeric not null default 0,
  variance numeric not null default 0,
  note text,
  created_at timestamptz not null default now()
);

-- Atomic Postgres Sequences for multi-device GST Bill / Order / KOT numbering
create sequence if not exists public.pos_order_number_seq start with 101;
create sequence if not exists public.pos_kot_number_seq start with 1;
create sequence if not exists public.pos_bill_number_seq start with 1001;

do $$
declare
  v_max_order bigint;
  v_max_kot bigint;
  v_max_bill bigint;
begin
  select coalesce(max(order_number), 100) into v_max_order from public.orders;
  select coalesce(max(kot_number), 0) into v_max_kot from public.kot_tickets;
  select coalesce(max(bill_number), 1000) into v_max_bill from public.bills;
  perform setval('public.pos_order_number_seq', greatest(v_max_order, 100), true);
  perform setval('public.pos_kot_number_seq', greatest(v_max_kot, 1), v_max_kot > 0);
  perform setval('public.pos_bill_number_seq', greatest(v_max_bill, 1000), true);
end $$;

create or replace function public.next_pos_number(p_kind text)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
begin
  if upper(trim(coalesce(p_kind, ''))) = 'ORDER' then
    return nextval('public.pos_order_number_seq');
  elsif upper(trim(coalesce(p_kind, ''))) = 'KOT' then
    return nextval('public.pos_kot_number_seq');
  elsif upper(trim(coalesce(p_kind, ''))) = 'BILL' then
    return nextval('public.pos_bill_number_seq');
  else
    raise exception 'Unknown sequence kind: %', p_kind;
  end if;
end;
$$;

revoke all on function public.next_pos_number(text) from public, anon, authenticated;
grant execute on function public.next_pos_number(text) to service_role;

-- Helpful indexes for fast restaurant lookups, FKs & reports
create index if not exists idx_dining_tables_zone_id on public.dining_tables(zone_id);
create index if not exists idx_menu_items_category_id on public.menu_items(category_id);
create index if not exists idx_dish_recipes_inventory_item_id on public.dish_recipes(inventory_item_id);
create index if not exists idx_orders_status on public.orders(status);
create index if not exists idx_orders_created_at on public.orders(created_at desc);
create index if not exists idx_orders_order_number_desc on public.orders(order_number desc);
create unique index if not exists idx_orders_external_order_id_unique
  on public.orders(external_order_id)
  where external_order_id is not null;
create index if not exists idx_kot_status on public.kot_tickets(status);
create index if not exists idx_kot_order_id on public.kot_tickets(order_id);
create index if not exists idx_kot_created_at on public.kot_tickets(created_at desc);
create index if not exists idx_kot_kot_number_desc on public.kot_tickets(kot_number desc);
create index if not exists idx_bills_order_id on public.bills(order_id);
create index if not exists idx_bills_paid_at on public.bills(paid_at desc);
create index if not exists idx_stock_logs_created_at on public.stock_logs(created_at desc);
create index if not exists idx_audit_logs_created_at on public.audit_logs(created_at desc);
create index if not exists idx_expenses_created_at on public.expenses(created_at desc);
create index if not exists idx_z_reports_closed_at on public.z_reports(closed_at desc);

-- ============================================================================
-- Row Level Security (RLS) & Hardened API Access Policies
-- All writes are enforced by authenticated Next.js API routes (/api/pos/sync,
-- /api/admin/staff, /api/pos/z-reports, /api/webhooks/urbanpiper) using
-- SUPABASE_SERVICE_ROLE_KEY. Browser anon/authenticated keys are READ-ONLY
-- for live Realtime sync and completely blocked from writes, deletes,
-- z_reports, staff PIN columns, and direct PIN verification RPCs.
-- ============================================================================
do $$
declare
  tbl text;
  all_tables text[] := array[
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
    'audit_logs',
    'expenses',
    'z_reports'
  ];
  realtime_read_tables text[] := array[
    'restaurant_settings',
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
    'audit_logs',
    'expenses'
  ];
begin
  -- 1. Enable RLS, revoke all direct anon/authenticated privileges, and ensure service_role has full access
  foreach tbl in array all_tables loop
    execute format('revoke all on table public.%I from anon, authenticated;', tbl);
    execute format('grant all on table public.%I to service_role;', tbl);
    execute format('alter table public.%I enable row level security;', tbl);
    execute format('drop policy if exists "pos_full_access" on public.%I;', tbl);
    execute format('drop policy if exists "pos_read_only" on public.%I;', tbl);
  end loop;

  -- 2. Grant SELECT-only for live Realtime multi-device sync (zero direct INSERT/UPDATE/DELETE)
  foreach tbl in array realtime_read_tables loop
    execute format('grant select on table public.%I to anon, authenticated;', tbl);
    execute format(
      'create policy "pos_read_only" on public.%I for select to anon, authenticated using (true);',
      tbl
    );
  end loop;

  -- 3. Lock down public.staff: column-restricted SELECT only (never pin or pin_hash)
  grant select (id, name, role, active, created_at) on table public.staff to anon, authenticated;
  create policy "pos_read_only" on public.staff for select to anon, authenticated using (true);

  -- 4. public.z_reports remains completely inaccessible to anon/authenticated
  --    (read & written exclusively via authenticated /api/pos/z-reports using service_role).
end $$;

-- ============================================================================
-- Production Server-Side PIN Verification & Admin Staff Management RPCs
-- ============================================================================
create or replace function public.verify_staff_pin(
  p_pin text,
  p_required_roles text[] default null
)
returns table (
  id text,
  name text,
  role text,
  active boolean
)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_pin text := trim(coalesce(p_pin, ''));
begin
  if v_pin !~ '^\d{4}$' then
    return;
  end if;

  return query
  select s.id, s.name, s.role, s.active
  from public.staff s
  where s.active = true
    and (p_required_roles is null or s.role = any(p_required_roles))
    and (
      (s.pin_hash is not null and s.pin_hash = crypt(v_pin, s.pin_hash))
      or (s.pin_hash is null and s.pin <> '****' and s.pin = v_pin)
    )
  limit 1;
end;
$$;

create or replace function public.admin_upsert_staff(
  p_admin_pin text,
  p_id text,
  p_name text,
  p_role text,
  p_pin text default null,
  p_active boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_admin record;
  v_clean_pin text := nullif(trim(coalesce(p_pin, '')), '');
  v_existing record;
  v_other_admins integer;
  v_dup_exists boolean;
begin
  -- Verify caller holds a valid active ADMIN PIN (allow initial seed if staff table is empty)
  if exists (select 1 from public.staff) then
    select s.id, s.name, s.role into v_admin
    from public.staff s
    where s.active = true
      and s.role = 'ADMIN'
      and (
        (s.pin_hash is not null and s.pin_hash = crypt(trim(coalesce(p_admin_pin, '')), s.pin_hash))
        or (s.pin_hash is null and s.pin <> '****' and s.pin = trim(coalesce(p_admin_pin, '')))
      )
    limit 1;

    if v_admin.id is null then
      return jsonb_build_object('ok', false, 'error', 'Invalid Owner/Admin PIN.');
    end if;
  end if;

  if p_role not in ('ADMIN', 'MANAGER', 'CASHIER', 'WAITER', 'KITCHEN') then
    return jsonb_build_object('ok', false, 'error', 'Invalid staff role.');
  end if;

  select * into v_existing from public.staff where id = p_id;

  -- Enforce PIN format & uniqueness when creating or changing PIN
  if v_existing.id is null and (v_clean_pin is null or v_clean_pin !~ '^\d{4}$') then
    return jsonb_build_object('ok', false, 'error', 'PIN must be exactly 4 digits.');
  end if;

  if v_clean_pin is not null then
    if v_clean_pin !~ '^\d{4}$' then
      return jsonb_build_object('ok', false, 'error', 'PIN must be exactly 4 digits.');
    end if;

    select exists (
      select 1 from public.staff s
      where s.id <> p_id
        and (
          (s.pin_hash is not null and s.pin_hash = crypt(v_clean_pin, s.pin_hash))
          or (s.pin_hash is null and s.pin <> '****' and s.pin = v_clean_pin)
        )
    ) into v_dup_exists;

    if v_dup_exists then
      return jsonb_build_object('ok', false, 'error', 'This 4-digit PIN is already used by another staff member.');
    end if;
  end if;

  -- Prevent deactivating or demoting the last active Owner/Admin
  if v_existing.id is not null and v_existing.role = 'ADMIN' and v_existing.active = true then
    if p_role <> 'ADMIN' or p_active = false then
      select count(*) into v_other_admins
      from public.staff
      where role = 'ADMIN' and active = true and id <> p_id;
      if v_other_admins = 0 then
        return jsonb_build_object('ok', false, 'error', 'At least one active Owner/Admin account is required.');
      end if;
    end if;
  end if;

  if v_existing.id is null then
    insert into public.staff (id, name, role, pin, pin_hash, active)
    values (p_id, trim(p_name), p_role, '****', crypt(v_clean_pin, gen_salt('bf')), p_active);
  else
    update public.staff
    set name = trim(p_name),
        role = p_role,
        active = p_active,
        pin = '****',
        pin_hash = case when v_clean_pin is not null then crypt(v_clean_pin, gen_salt('bf')) else pin_hash end
    where id = p_id;
  end if;

  return jsonb_build_object('ok', true, 'id', p_id);
end;
$$;

-- Restrict PIN verification & admin staff RPCs exclusively to server-side service_role
-- so attackers cannot call PostgREST directly to brute-force 4-digit PINs.
revoke all on function public.verify_staff_pin(text, text[]) from public, anon, authenticated;
grant execute on function public.verify_staff_pin(text, text[]) to service_role;

revoke all on function public.admin_upsert_staff(text, text, text, text, text, boolean) from public, anon, authenticated;
grant execute on function public.admin_upsert_staff(text, text, text, text, text, boolean) to service_role;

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
    'audit_logs',
    'expenses',
    'z_reports'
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
