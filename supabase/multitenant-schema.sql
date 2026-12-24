begin;
-- ============================================================================
--  Çok-kiracılı (multi-tenant) geçiş — Faz 1
--  Tek-restoran veritabanını, birçok restoranın kullanabileceği yapıya taşır.
--
--  Supabase SQL Editor'de BİR KEZ çalıştır.
--  Mevcut veriyi SİLMEZ: var olan tüm menü/masa/sipariş verisi 'bi-ust-kat'
--  adlı ilk restorana bağlanır.
--
--  Önkoşul (daha önce çalıştırılmış olmalı):
--    schema.sql, menu-schema.sql, tables-order.sql, payment-method.sql,
--    menu-photos-migration.sql, order-extras.sql
-- ============================================================================

-- 1) KİRACI TABLOLARI ---------------------------------------------------------
create table if not exists restaurants (
  id            uuid primary key default gen_random_uuid(),
  slug          text not null unique,                 -- URL: /r/<slug>
  name          text not null,
  owner_user_id uuid,                                 -- Supabase Auth kullanıcısı (Faz 2'de atanır)
  plan          text not null default 'free',
  branding      jsonb not null default '{}'::jsonb,   -- {accent, logo, hero_bg, atmosphere, phone, instagram, map:{lat,lng}}
  created_at    timestamptz not null default now()
);

create table if not exists restaurant_members (
  restaurant_id uuid not null references restaurants(id) on delete cascade,
  user_id       uuid not null,                        -- auth.users.id
  role          text not null default 'owner' check (role in ('owner','staff')),
  created_at    timestamptz not null default now(),
  primary key (restaurant_id, user_id)
);
create index if not exists restaurant_members_user_idx on restaurant_members(user_id);

create table if not exists restaurant_domains (
  restaurant_id uuid not null references restaurants(id) on delete cascade,
  host          text not null unique,                 -- ör. menu.filancarestoran.com
  verified      boolean not null default false,
  created_at    timestamptz not null default now()
);

alter table restaurants         enable row level security;
alter table restaurant_members  enable row level security;
alter table restaurant_domains  enable row level security;
-- Not: Üyelik bazlı RLS politikaları Faz 2'de (Supabase Auth ile) eklenecek.
-- Şimdilik yalnız service_role (Netlify Functions) erişir.

-- 2) MEVCUT VERİYİ TAŞIYACAK İLK RESTORAN -------------------------------------
insert into restaurants (slug, name, branding)
select 'bi-ust-kat', 'Bi Üst Kat Gümüşlük', '{}'::jsonb
where not exists (select 1 from restaurants where slug = 'bi-ust-kat');

-- 3) HER KİRACI TABLOSUNA restaurant_id (önce NULL → backfill → NOT NULL) ------
--    Var olan satırların hepsi ilk restorana aittir.
do $$
declare def_id uuid;
begin
  select id into def_id from restaurants where slug = 'bi-ust-kat';

  -- --- Menü ---
  alter table menu_categories add column if not exists restaurant_id uuid references restaurants(id) on delete cascade;
  update menu_categories set restaurant_id = def_id where restaurant_id is null;
  alter table menu_categories alter column restaurant_id set not null;

  alter table menu_items add column if not exists restaurant_id uuid references restaurants(id) on delete cascade;
  update menu_items set restaurant_id = def_id where restaurant_id is null;
  alter table menu_items alter column restaurant_id set not null;

  alter table featured_dishes add column if not exists restaurant_id uuid references restaurants(id) on delete cascade;
  update featured_dishes set restaurant_id = def_id where restaurant_id is null;
  alter table featured_dishes alter column restaurant_id set not null;

  -- --- Site ayarları (hero/logo/manzara) ---
  alter table site_settings add column if not exists restaurant_id uuid references restaurants(id) on delete cascade;
  update site_settings set restaurant_id = def_id where restaurant_id is null;
  alter table site_settings alter column restaurant_id set not null;

  -- POS kayıtlarını ilk restorana bağla.
  alter table tables add column if not exists restaurant_id uuid references restaurants(id) on delete cascade;
  update tables set restaurant_id = def_id where restaurant_id is null;
  alter table tables alter column restaurant_id set not null;

  alter table orders add column if not exists restaurant_id uuid references restaurants(id) on delete cascade;
  update orders set restaurant_id = def_id where restaurant_id is null;
  alter table orders alter column restaurant_id set not null;

  alter table order_items add column if not exists restaurant_id uuid references restaurants(id) on delete cascade;
  update order_items set restaurant_id = def_id where restaurant_id is null;
  alter table order_items alter column restaurant_id set not null;
end $$;

-- site_settings: birincil anahtar key → (restaurant_id, key)
do $$
begin
  if exists (
    select 1 from pg_constraint
    where conrelid = 'site_settings'::regclass and contype = 'p'
  ) then
    alter table site_settings drop constraint site_settings_pkey;
  end if;
  alter table site_settings add constraint site_settings_pkey primary key (restaurant_id, key);
exception when duplicate_table then null;  -- zaten varsa yoksay
end $$;

-- İzolasyon ve hız için indeksler
create index if not exists menu_categories_rid_idx on menu_categories(restaurant_id);
create index if not exists menu_items_rid_idx      on menu_items(restaurant_id);
create index if not exists featured_dishes_rid_idx on featured_dishes(restaurant_id);
create index if not exists tables_rid_idx          on tables(restaurant_id);
create index if not exists orders_rid_idx          on orders(restaurant_id);
create index if not exists order_items_rid_idx     on order_items(restaurant_id);

-- 4) replace_menu RPC'sini restaurant_id'ye göre yeniden yaz -------------------
--    Artık yalnız ilgili restoranın menüsünü değiştirir (diğer restoranlara dokunmaz).
--    DELETE'ler restaurant_id ile sınırlı (WHERE var → Supabase reddetmez).
drop function if exists replace_menu(jsonb);

create or replace function replace_menu(p_restaurant_id uuid, data jsonb)
returns void
language plpgsql
as $$
declare
  cat        jsonb;
  itm        jsonb;
  feat       jsonb;
  new_cat_id uuid;
  ci int := 0;
  ii int;
  fi int := 0;
begin
  delete from menu_items      where restaurant_id = p_restaurant_id;
  delete from menu_categories where restaurant_id = p_restaurant_id;
  delete from featured_dishes where restaurant_id = p_restaurant_id;

  for feat in select * from jsonb_array_elements(coalesce(data->'featured', '[]'::jsonb)) loop
    insert into featured_dishes(restaurant_id, name, description, price, image, position)
    values (
      p_restaurant_id,
      coalesce(feat->>'name',''),
      feat->>'desc',
      coalesce(feat->>'price',''),
      feat->>'image',
      fi
    );
    fi := fi + 1;
  end loop;

  for cat in select * from jsonb_array_elements(coalesce(data->'categories', '[]'::jsonb)) loop
    insert into menu_categories(restaurant_id, title, position)
    values (p_restaurant_id, coalesce(cat->>'title',''), ci)
    returning id into new_cat_id;

    ii := 0;
    for itm in select * from jsonb_array_elements(coalesce(cat->'items', '[]'::jsonb)) loop
      insert into menu_items(restaurant_id, category_id, name, description, price, image, position)
      values (
        p_restaurant_id,
        new_cat_id,
        coalesce(itm->>'name',''),
        itm->>'desc',
        coalesce(itm->>'price',''),
        itm->>'image',
        ii
      );
      ii := ii + 1;
    end loop;

    ci := ci + 1;
  end loop;
end;
$$;

commit;
