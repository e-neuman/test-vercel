import { neon } from '@neondatabase/serverless';
let ready;
export function db(){ if(!process.env.DATABASE_URL) throw new Error('Database not configured'); return neon(process.env.DATABASE_URL); }
export async function ensureSchema(){
 if(!ready){const sql=db();ready=sql.transaction([
 sql`select pg_advisory_xact_lock(2007345108)`,
 sql`create table if not exists foodlog_ingredients(owner_id text not null, name text not null, name_key text not null, kcal numeric not null check(kcal>=0), sat_fat numeric not null check(sat_fat>=0), primary key(owner_id,name_key))`,
 sql`create table if not exists foodlog_meals(owner_id text not null, id uuid not null, eaten_at timestamptz not null, label text not null, primary key(owner_id,id))`,
 sql`create table if not exists foodlog_items(owner_id text not null, meal_id uuid not null, line_no integer not null, ingredient_name text not null, grams numeric not null check(grams>0), kcal_per_100g numeric not null check(kcal_per_100g>=0), sat_fat_per_100g numeric not null check(sat_fat_per_100g>=0), primary key(owner_id,meal_id,line_no), foreign key(owner_id,meal_id) references foodlog_meals(owner_id,id))`,
 sql`create index if not exists foodlog_meals_owner_date on foodlog_meals(owner_id,eaten_at)`
 ]).catch(e=>{ready=undefined;throw e})}await ready;return db();
}