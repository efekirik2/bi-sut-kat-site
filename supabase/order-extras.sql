-- Bi Üst Kat — Hesap kapatırken cari (müşteri adı) ve indirim
-- Supabase SQL Editor'de bir kez çalıştırın.
-- Bu kolonlar olmadan da sistem çalışır; ekleyince cari müşteri adı ve
-- indirim tutarları raporda kalıcı olarak saklanır.

alter table orders add column if not exists customer text;
alter table orders add column if not exists discount numeric(10,2) not null default 0;
