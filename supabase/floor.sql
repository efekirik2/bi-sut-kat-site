begin;
alter table tables
 add column floor_slot int,
 add column floor_width int not null default 4,
 add column seats int not null default 4,
 add column in_service boolean not null default true,
 add column floor_version int not null default 0;
with ranked as (
 select id,row_number() over(partition by restaurant_id order by position,created_at,id)-1 as slot from tables
)
update tables t set floor_slot=ranked.slot from ranked where t.id=ranked.id;
create function save_floor(p_rid uuid,p_version int,p_width int,p_rows jsonb)
returns text language plpgsql as $$
declare r record;
begin
 perform 1 from restaurants where id=p_rid for update;
 if not found then return 'invalid'; end if;
 perform 1 from tables where restaurant_id=p_rid order by id for update;
 if exists(select 1 from tables where restaurant_id=p_rid and floor_version<>p_version)
   or (select count(*) from tables where restaurant_id=p_rid)<>
      (select count(distinct x.id) from jsonb_to_recordset(p_rows) x(id uuid))
   or exists(select 1 from jsonb_to_recordset(p_rows) x(id uuid) where x.id is not null and
     not exists(select 1 from tables where id=x.id and restaurant_id=p_rid))
 then return 'stale'; end if;
 if exists(select 1 from jsonb_to_recordset(p_rows) x(id uuid,active boolean)
   where not x.active and (exists(select 1 from orders where table_id=x.id and status='open')
   or exists(select 1 from table_requests where table_id=x.id and state='pending')))
 then return 'busy'; end if;
 for r in select * from jsonb_to_recordset(p_rows) x(id uuid,name text,slot int,seats int,active boolean)
 loop
   if r.id is null then
     insert into tables(restaurant_id,name,position,floor_slot,floor_width,seats,in_service,floor_version)
     values(p_rid,r.name,r.slot+1,r.slot,p_width,r.seats,true,p_version+1);
   else
     update tables set name=r.name,position=r.slot+1,floor_slot=r.slot,floor_width=p_width,
       seats=r.seats,in_service=r.active,floor_version=p_version+1
       where id=r.id and restaurant_id=p_rid;
   end if;
 end loop;
 return 'ok';
end $$;
create function check_service_table() returns trigger language plpgsql as $$
begin
 perform 1 from tables where id=new.table_id and restaurant_id=new.restaurant_id and in_service for update;
 if not found then raise exception 'inactive_table'; end if;
 return new;
end $$;
create trigger check_active_request before insert on table_requests for each row execute function check_service_table();
commit;
