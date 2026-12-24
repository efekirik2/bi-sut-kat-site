begin;
alter table tables add column qr_key uuid not null default gen_random_uuid() unique;

create table table_requests (
 id uuid primary key, restaurant_id uuid not null references restaurants on delete cascade,
 table_id uuid not null references tables on delete cascade,
 kind text not null check(kind in ('waiter','order')),
 state text not null default 'pending' check(state in ('pending','approved','rejected')),
 items jsonb not null default '[]', note text not null default '',
 created_at timestamptz not null default now(), resolved_at timestamptz
);
create index requests_pending on table_requests(restaurant_id,created_at) where state='pending';
create unique index single_call on table_requests(table_id) where kind='waiter' and state='pending';
create table inventory (
 restaurant_id uuid not null references restaurants on delete cascade, name text not null,
 quantity int not null check(quantity>=0), minimum int not null check(minimum>=0),
 primary key(restaurant_id,name)
);
create table expenses (
 id uuid primary key, restaurant_id uuid not null references restaurants on delete cascade,
 spent_on date not null, category text not null, amount numeric(12,2) not null check(amount>0),
 note text not null default '', created_at timestamptz not null default now()
);
create index expenses_period on expenses(restaurant_id,spent_on);
alter table table_requests enable row level security;
alter table inventory enable row level security;
alter table expenses enable row level security;

-- A line only restores stock that it previously consumed.
alter table order_items add column stocked boolean not null default false;
create function adjust_inventory() returns trigger language plpgsql as $$
declare delta int;
begin
 if tg_op='DELETE' then
   if old.stocked and exists(select 1 from orders where id=old.order_id and status='open') then
     update inventory set quantity=quantity+old.quantity where restaurant_id=old.restaurant_id and name=old.name;
   end if;
   return old;
 end if;
 if new.quantity < 1 then raise exception 'invalid_quantity'; end if;
 perform 1 from orders where id=new.order_id and restaurant_id=new.restaurant_id and status='open' for update;
 if not found then raise exception 'closed_order'; end if;
 delta:=new.quantity;
 if tg_op='UPDATE' then
   if not old.stocked then return new; end if;
   delta:=new.quantity-old.quantity;
 end if;
 perform 1 from inventory where restaurant_id=new.restaurant_id and name=new.name for update;
 if found then
   update inventory set quantity=quantity-delta where restaurant_id=new.restaurant_id and name=new.name and quantity>=delta;
   if not found then raise exception 'low_stock'; end if;
   new.stocked:=true;
 end if;
 return new;
end $$;
create trigger inventory_line before insert or update of quantity or delete on order_items
 for each row execute function adjust_inventory();

-- Serialize a table's guest requests and staff decisions.
create function handle_ticket(p_rid uuid,p_table uuid,p_id uuid,p_action text,p_items jsonb,p_note text)
returns text language plpgsql as $$
declare ticket table_requests%rowtype; oid uuid;
begin
 perform 1 from tables where restaurant_id=p_rid and id=p_table for update;
 if not found then return 'missing'; end if;
 select * into ticket from table_requests where restaurant_id=p_rid and table_id=p_table and id=p_id for update;
 if p_action in ('order','waiter','staff') then
   if found then return ticket.state; end if;
   if p_action<>'staff' and (
     exists(select 1 from table_requests where table_id=p_table and kind=p_action and
       (created_at>now()-interval '10 seconds' or (p_action='waiter' and state='pending')))
     or (p_action='order' and (select count(*) from table_requests where table_id=p_table and state='pending' and kind='order')>=8)
   ) then return 'busy'; end if;
   insert into table_requests(id,restaurant_id,table_id,kind,items,note)
   values(p_id,p_rid,p_table,case when p_action='staff' then 'order' else p_action end,p_items,p_note)
   returning * into ticket;
   if p_action<>'staff' then return 'pending'; end if;
 elsif p_action in ('approved','rejected') then
   if not found then return 'missing'; end if;
   if ticket.state<>'pending' then return ticket.state; end if;
 else return 'missing';
 end if;
 if p_action<>'rejected' and ticket.kind='order' then
   if jsonb_array_length(ticket.items)=0 then raise exception 'empty_order'; end if;
   insert into orders(restaurant_id,table_id) values(p_rid,p_table)
     on conflict(table_id) where status='open' do update set table_id=excluded.table_id
     returning id into oid;
   insert into order_items(restaurant_id,order_id,name,quantity,price,note)
     select p_rid,oid,i.name,i.quantity,i.price,nullif(ticket.note,'')
     from jsonb_to_recordset(ticket.items) as i(name text,quantity int,price numeric)
     order by i.name;
 end if;
 update table_requests set state=case when p_action='rejected' then 'rejected' else 'approved' end,resolved_at=now()
 where id=p_id returning state into ticket.state;
 return ticket.state;
end $$;
commit;
