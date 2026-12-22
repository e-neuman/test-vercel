import {neon} from '@neondatabase/serverless';
let ready;
export function db(){if(!process.env.DATABASE_URL)throw new Error('Database not configured');return neon(process.env.DATABASE_URL)}
export async function ensureSchema(){
 if(!ready){const sql=db();ready=sql.transaction([
 sql`select pg_advisory_xact_lock(2007345109)`,
 sql`create schema if not exists foodlog`,
 sql`revoke all on schema foodlog from public`,
 sql`create table if not exists foodlog.ingredients(owner_id text not null, name_key text not null, name text not null, kcal_per_100g numeric not null check(kcal_per_100g>=0), saturated_fat_per_100g numeric not null check(saturated_fat_per_100g between 0 and 100), primary key(owner_id,name_key))`,
 sql`create table if not exists foodlog.meals(owner_id text not null, meal_id uuid not null,line_no integer not null,eaten_at timestamptz not null,label text not null,ingredient_key text not null,ingredient_name text not null,grams numeric not null check(grams>0),kcal_per_100g numeric not null check(kcal_per_100g>=0),saturated_fat_per_100g numeric not null check(saturated_fat_per_100g>=0),primary key(owner_id,meal_id,line_no),foreign key(owner_id,ingredient_key) references foodlog.ingredients(owner_id,name_key))`,
 sql`revoke all on foodlog.ingredients,foodlog.meals from public`,
 sql`create index if not exists foodlog_meals_date on foodlog.meals(owner_id,eaten_at)`,
 sql`do $$ begin
 if to_regclass('public.foodlog_ingredients') is not null then
  insert into foodlog.ingredients(owner_id,name_key,name,kcal_per_100g,saturated_fat_per_100g) select owner_id,name_key,name,kcal,sat_fat from public.foodlog_ingredients on conflict do nothing;
 end if;
 if to_regclass('public.foodlog_meals') is not null and to_regclass('public.foodlog_items') is not null then
  insert into foodlog.ingredients(owner_id,name_key,name,kcal_per_100g,saturated_fat_per_100g) select distinct on(owner_id,lower(trim(ingredient_name))) owner_id,lower(trim(ingredient_name)),ingredient_name,kcal_per_100g,sat_fat_per_100g from public.foodlog_items order by owner_id,lower(trim(ingredient_name)),meal_id,line_no on conflict do nothing;
  insert into foodlog.meals(owner_id,meal_id,line_no,eaten_at,label,ingredient_key,ingredient_name,grams,kcal_per_100g,saturated_fat_per_100g) select i.owner_id,i.meal_id,i.line_no,m.eaten_at,m.label,lower(trim(i.ingredient_name)),i.ingredient_name,i.grams,i.kcal_per_100g,i.sat_fat_per_100g from public.foodlog_items i join public.foodlog_meals m on m.owner_id=i.owner_id and m.id=i.meal_id on conflict do nothing;
 end if;
 end $$`,
 sql`alter table foodlog.ingredients add column if not exists fdc_id integer, add column if not exists data_type text, add column if not exists food_category_id integer, add column if not exists food_category text, add column if not exists publication_date date, add column if not exists ndb_number text, add column if not exists nutrients jsonb not null default '{}'::jsonb, alter column kcal_per_100g drop not null, alter column saturated_fat_per_100g drop not null`,
 sql`alter table foodlog.meals add column if not exists ingredient_owner_id text, add column if not exists nutrients jsonb not null default '{}'::jsonb, alter column kcal_per_100g drop not null, alter column saturated_fat_per_100g drop not null`,
 sql`update foodlog.ingredients set nutrients=jsonb_strip_nulls(jsonb_build_object('1008',kcal_per_100g,'1258',saturated_fat_per_100g)) where owner_id<>'@usda' and nutrients='{}'::jsonb`,
 sql`update foodlog.meals set ingredient_owner_id=owner_id where ingredient_owner_id is null`,
 sql`update foodlog.meals set nutrients=jsonb_strip_nulls(jsonb_build_object('1008',kcal_per_100g,'1258',saturated_fat_per_100g)) where nutrients='{}'::jsonb`,
 sql`alter table foodlog.meals drop constraint if exists meals_owner_id_ingredient_key_fkey`,
 sql`do $$ begin if not exists(select 1 from pg_constraint where conrelid='foodlog.meals'::regclass and conname='meals_ingredient_ref') then alter table foodlog.meals add constraint meals_ingredient_ref foreign key(ingredient_owner_id,ingredient_key) references foodlog.ingredients(owner_id,name_key);end if;end $$`,
 sql`create index if not exists foodlog_name_fts on foodlog.ingredients using gin(to_tsvector('simple',name))`,
 sql`create unique index if not exists foodlog_fdc_id on foodlog.ingredients(fdc_id) where fdc_id is not null`,
 sql`create table if not exists foodlog.preferences(owner_id text primary key,tracked text[] not null)`,
 sql`alter table foodlog.ingredients add column if not exists recipe jsonb`,
 sql`alter table foodlog.ingredients add column if not exists food_state text check(food_state in ('raw','cooked','as_listed'))`,
 sql`alter table foodlog.meals add column if not exists weight_state text not null default 'as_listed' check(weight_state in ('raw','cooked','as_listed'))`,
 sql`update foodlog.ingredients set food_state=case when fdc_id is not null and name ~* '(^|,[[:space:]]*)(raw|uncooked)([[:space:]]*(,|$))' and name !~* '(^|,[[:space:]]*)(cooked|boiled|steamed|baked|roasted|broiled|fried|grilled|poached|braised|stewed|simmered|microwaved|sauteed|sautéed|pan-fried|deep-fried|stir-fried)([[:space:]]*(,|$))' then 'raw' when fdc_id is not null and name ~* '(^|,[[:space:]]*)(cooked|boiled|steamed|baked|roasted|broiled|fried|grilled|poached|braised|stewed|simmered|microwaved|sauteed|sautéed|pan-fried|deep-fried|stir-fried)([[:space:]]*(,|$))' and name !~* '(^|,[[:space:]]*)(raw|uncooked)([[:space:]]*(,|$))' then 'cooked' else 'as_listed' end where food_state is null`,
 sql`alter table foodlog.ingredients alter column food_state set default 'as_listed', alter column food_state set not null`,
 sql`create table if not exists foodlog.targets(owner_id text primary key,height_cm numeric check(height_cm>0),weight_kg numeric check(weight_kg>0),preset text not null default 'custom',targets jsonb not null default '[]'::jsonb,updated_at timestamptz not null default now())`,
 sql`alter table foodlog.targets add column if not exists sex text check(sex in ('male','female')), add column if not exists age_years integer check(age_years between 19 and 120), add column if not exists activity_level text check(activity_level in ('inactive','low_active','active','very_active')), add column if not exists energy_target_kcal numeric check(energy_target_kcal>0 and energy_target_kcal<=20000)`,
 sql`revoke all on foodlog.targets from public`,
 sql`revoke all on foodlog.preferences from public`,
 sql`create table if not exists foodlog.meal_edit_requests(owner_id text not null,meal_id uuid not null,request_id uuid not null,payload_hash text not null,primary key(owner_id,meal_id,request_id))`,
 sql`revoke all on foodlog.meal_edit_requests from public`
 ]).catch(e=>{ready=undefined;throw e})}await ready;return db()
}