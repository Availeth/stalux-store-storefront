-- Commerce data is accessed by the Next.js server through a restricted database role.
create schema if not exists commerce;
revoke all on schema commerce from public;

create table commerce.staff (
  user_id uuid primary key references auth.users(id),
  role text not null check (role in ('admin', 'catalog', 'operations'))
);
create table commerce.categories (
  id text primary key,
  handle text not null unique,
  name text not null,
  description text not null default '',
  rank integer not null default 0,
  parent_id text references commerce.categories(id),
  visible boolean not null default true,
  assignment jsonb not null default '{}',
  check (parent_id is distinct from id)
);
create table commerce.collections (
  id text primary key,
  handle text not null unique,
  title text not null
);
create table commerce.template_versions (
  template_id text not null,
  version integer not null check (version > 0),
  definition jsonb not null,
  created_at timestamptz not null default now(),
  primary key (template_id, version)
);
create table commerce.products (
  id text primary key,
  handle text not null unique,
  title text not null,
  manufacturer text not null default '',
  category_id text references commerce.categories(id),
  collection_id text references commerce.collections(id),
  type_id text,
  published boolean not null default false,
  display jsonb not null default '{}',
  spec_values jsonb not null default '{}',
  template_versions jsonb not null default '{}',
  facets text[] not null default '{}',
  search_text text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table commerce.product_categories (
  product_id text not null references commerce.products(id) on delete cascade,
  category_id text not null references commerce.categories(id),
  primary key (product_id, category_id)
);
create table commerce.suppliers (
  id text primary key,
  name text not null,
  contact_email text,
  origin jsonb not null,
  updated_at timestamptz not null default now()
);
create table commerce.items (
  id text primary key,
  product_id text not null references commerce.products(id),
  manufacturer_key text,
  part_number text,
  title text not null,
  price_cents integer check (price_cents > 0 and price_cents <= 100000000),
  supplier_id text references commerce.suppliers(id),
  origin_override jsonb,
  parcel jsonb,
  confirmed_quantity integer not null default 0 check (confirmed_quantity >= 0),
  reserved_quantity integer not null default 0 check (reserved_quantity >= 0),
  confirmed_until timestamptz,
  lead_days integer check (lead_days >= 0),
  active boolean not null default true,
  display jsonb not null default '{}',
  check (manufacturer_key is null or manufacturer_key <> ''),
  check (part_number is null or btrim(part_number) <> '')
);
create unique index items_manufacturer_part on commerce.items (manufacturer_key, lower(btrim(part_number)))
  where manufacturer_key is not null and part_number is not null and active;
create index items_product on commerce.items(product_id) where active;
create index items_supplier on commerce.items(supplier_id);
create index products_visible_category on commerce.products(category_id, created_at desc) where published;
create index products_visible_collection on commerce.products(collection_id, created_at desc) where published;
create index products_visible_facets on commerce.products using gin(facets) where published;
create index product_categories_reverse on commerce.product_categories(category_id, product_id);
create index categories_parent on commerce.categories(parent_id);
create index products_search on commerce.products using gin(to_tsvector('simple', search_text)) where published;

create table commerce.customers (
  id text primary key,
  user_id uuid unique references auth.users(id),
  email text not null unique check(email = lower(email)),
  profile jsonb not null default '{}'
);
create table commerce.addresses (
  id text primary key,
  customer_id text not null references commerce.customers(id),
  address jsonb not null
);
create index addresses_customer on commerce.addresses(customer_id);

create table commerce.tax_rules (
  state text primary key check (state ~ '^[A-Z]{2}$'),
  rate_bps integer not null check (rate_bps between 0 and 10000),
  tax_shipping boolean not null
);
create table commerce.promotions (
  code text primary key check(code = upper(code)),
  kind text not null check(kind in ('percent', 'fixed')),
  amount integer not null check (amount > 0 and (kind <> 'percent' or amount <= 10000)),
  active boolean not null default true,
  starts_at timestamptz,
  ends_at timestamptz
);
create table commerce.carts (
  id text primary key,
  customer_id text references commerce.customers(id),
  email text,
  shipping_address jsonb,
  billing_address jsonb,
  promo_code text,
  version integer not null default 0,
  quote jsonb,
  selected boolean not null default false,
  created_at timestamptz not null default now()
);
create table commerce.cart_items (
  id text unique not null,
  cart_id text not null references commerce.carts(id) on delete cascade,
  item_id text not null references commerce.items(id),
  quantity integer not null check (quantity between 1 and 999),
  primary key(cart_id, item_id)
);
create table commerce.payments (
  id text primary key,
  cart_id text not null references commerce.carts(id),
  status text not null check(status in ('creating','ready','capturing','paid','released','reversed')),
  paypal_order_id text unique,
  capture_id text unique,
  snapshot jsonb not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create unique index one_payment_per_active_cart on commerce.payments(cart_id) where status <> 'released';
create index payments_recovery on commerce.payments(expires_at) where status in ('creating','ready','capturing');

create sequence commerce.order_number;
create table commerce.orders (
  id text primary key,
  display_id bigint not null unique default nextval('commerce.order_number'),
  customer_id text references commerce.customers(id),
  guest_cart_id text,
  email text not null,
  payment_id text unique references commerce.payments(id),
  paypal_order_id text unique,
  capture_id text unique,
  total_cents bigint not null check(total_cents >= 0),
  status text not null default 'paid' check(status in ('paid','partially_refunded','refunded','cancelled','unpaid','reversed')),
  snapshot jsonb not null,
  created_at timestamptz not null default now()
);
create index orders_customer on commerce.orders(customer_id, created_at desc);
create unique index orders_guest_cart on commerce.orders(guest_cart_id) where guest_cart_id is not null;
create table commerce.purchase_orders (
  id text primary key,
  order_id text not null references commerce.orders(id),
  supplier_id text not null references commerce.suppliers(id),
  status text not null default 'prepared' check(status in ('prepared','submitted','acknowledged','declined','shipped')),
  external_reference text,
  supplier_snapshot jsonb not null,
  items jsonb not null,
  declined jsonb not null default '{}',
  updated_at timestamptz not null default now(),
  unique(order_id, supplier_id)
);
create index purchase_orders_status on commerce.purchase_orders(status, updated_at);
create table commerce.shipments (
  id text primary key,
  purchase_order_id text not null references commerce.purchase_orders(id),
  carrier text not null,
  tracking_number text not null,
  items jsonb not null,
  created_at timestamptz not null default now(),
  unique(purchase_order_id, carrier, tracking_number)
);
create table commerce.refunds (
  id text primary key,
  order_id text not null references commerce.orders(id),
  amount_cents bigint not null check(amount_cents > 0),
  status text not null check(status in ('requested','pending','completed','failed')),
  provider_id text unique,
  reason text not null,
  created_at timestamptz not null default now()
);
create index refunds_order on commerce.refunds(order_id);
create table commerce.provider_events (
  id text primary key,
  received_at timestamptz not null default now()
);
create table commerce.outbox (
  id text primary key,
  kind text not null,
  payload jsonb not null,
  attempts integer not null default 0,
  available_at timestamptz not null default now(),
  sent_at timestamptz
);
create index outbox_pending on commerce.outbox(available_at) where sent_at is null;
create table commerce.audit (
  id bigint generated always as identity primary key,
  actor uuid,
  action text not null,
  entity_id text not null,
  created_at timestamptz not null default now()
);

-- Optional on local Postgres verification; Supabase provides the Storage schema.
do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
    values ('catalog-media','catalog-media',true,4194304,array['image/jpeg','image/png','image/webp','image/avif'])
    on conflict (id) do nothing;
  end if;
end $$;

create table commerce.order_transfers (
  order_id text primary key references commerce.orders(id),
  customer_id text not null references commerce.customers(id),
  token_hash text not null,
  expires_at timestamptz not null
);

alter table commerce.products add column revision integer not null default 0;
