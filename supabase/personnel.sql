begin;
create table employees (
  id uuid primary key,
  restaurant_id uuid not null references restaurants(id) on delete cascade,
  name text not null, job text not null,
  active boolean not null default true,
  unique (restaurant_id,id)
);
create table staff_entries (
  id uuid primary key,
  restaurant_id uuid not null,
  employee_id uuid not null,
  period date not null check(extract(day from period)=1),
  entry_date date not null,
  kind text not null check(kind in ('salary','daily','overtime','bonus','advance','payment','insurance','meal','travel')),
  units numeric(7,2) not null check(units>0),
  rate numeric(12,2) not null check(rate>0),
  amount numeric(14,2) generated always as (round(units*rate,2)) stored,
  method text not null, note text not null default '',
  created_at timestamptz not null default now(),
  foreign key (restaurant_id,employee_id) references employees(restaurant_id,id)
);
create unique index staff_salary_once on staff_entries(employee_id,period) where kind='salary';
create index staff_period on staff_entries(restaurant_id,period);
create index staff_paid on staff_entries(restaurant_id,entry_date);
alter table employees enable row level security;
alter table staff_entries enable row level security;
commit;
