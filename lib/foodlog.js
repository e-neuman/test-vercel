import {z} from 'zod';
import {ensureSchema} from './db';
const name=z.string().trim().min(1).max(160);
export const ingredientShape={name,kcal_per_100g:z.number().finite().min(0).max(10000),saturated_fat_per_100g:z.number().finite().min(0).max(100)};
export const mealShape={request_id:z.string().uuid(),eaten_at:z.iso.datetime({offset:true}),label:name,items:z.array(z.object({ingredient:name,grams:z.number().finite().positive().max(100000)})).min(1).max(50)};
export const dateShape={date:z.iso.date(),timezone:z.string().min(1).max(100)};
export const ingredientSchema=z.object(ingredientShape),mealSchema=z.object(mealShape),dateSchema=z.object(dateShape);
const key=s=>s.trim().toLowerCase();
export class FoodlogError extends Error{}
export async function addIngredient(owner,raw){
 const a=ingredientSchema.parse(raw),sql=await ensureSchema();
 await sql`insert into foodlog.ingredients(owner_id,name_key,name,kcal_per_100g,saturated_fat_per_100g) values(${owner},${key(a.name)},${a.name},${a.kcal_per_100g},${a.saturated_fat_per_100g}) on conflict(owner_id,name_key) do nothing`;
 const [row]=await sql`select name,kcal_per_100g,saturated_fat_per_100g from foodlog.ingredients where owner_id=${owner} and name_key=${key(a.name)}`;
 if(Number(row.kcal_per_100g)!==a.kcal_per_100g||Number(row.saturated_fat_per_100g)!==a.saturated_fat_per_100g)throw new FoodlogError('An ingredient with this name already exists with different nutrition values.');
 return row
}
export async function searchIngredients(owner,query=''){
 const sql=await ensureSchema();
 return sql`select name,kcal_per_100g,saturated_fat_per_100g from foodlog.ingredients where owner_id=${owner} and strpos(name_key,${key(query)})>0 order by name limit 500`
}
export async function logMeal(owner,raw){
 const a=mealSchema.parse(raw),sql=await ensureSchema();
 const input=JSON.stringify(a.items.map((x,i)=>({name_key:key(x.ingredient),grams:x.grams,line_no:i})));
 const [,rows]=await sql.transaction([
 sql`select pg_advisory_xact_lock(hashtextextended(${owner}||':'||${a.request_id},0))`,
 sql`with inputs as (select * from jsonb_to_recordset(${input}::jsonb) as i(name_key text,grams numeric,line_no int)),
 matched as (select i.*,f.name,f.kcal_per_100g,f.saturated_fat_per_100g from inputs i left join foodlog.ingredients f on f.owner_id=${owner} and f.name_key=i.name_key),
 existing as (select 1 from foodlog.meals where owner_id=${owner} and meal_id=${a.request_id}::uuid limit 1),
 inserted as (insert into foodlog.meals(owner_id,meal_id,line_no,eaten_at,label,ingredient_key,ingredient_name,grams,kcal_per_100g,saturated_fat_per_100g)
 select ${owner},${a.request_id}::uuid,line_no,${a.eaten_at}::timestamptz,${a.label},name_key,name,grams,kcal_per_100g,saturated_fat_per_100g from matched where not exists(select 1 from existing) and not exists(select 1 from matched where name is null) returning grams,kcal_per_100g,saturated_fat_per_100g)
 select exists(select 1 from existing) as already_logged, coalesce((select jsonb_agg(name_key) from matched where name is null),'[]'::jsonb) as missing, count(*)::int as items,round(sum(grams*kcal_per_100g/100),2) as kcal,round(sum(grams*saturated_fat_per_100g/100),2) as saturated_fat_g from inserted`
 ]);
 const row=rows[0];if(row.already_logged)return {status:'already_logged',meal_id:a.request_id};
 if(row.missing.length)throw new FoodlogError('Ingredient not registered: '+row.missing.join(', '));
 return {status:'logged',meal_id:a.request_id,items:row.items,kcal:Number(row.kcal),saturated_fat_g:Number(row.saturated_fat_g)}
}
export async function getDailyLog(owner,raw){
 const a=dateSchema.parse(raw);try{new Intl.DateTimeFormat('en',{timeZone:a.timezone})}catch{throw new FoodlogError('Invalid timezone')}
 const sql=await ensureSchema();const items=await sql`select meal_id as id,line_no,label,eaten_at,ingredient_name,grams,round(grams*kcal_per_100g/100,2) as kcal,round(grams*saturated_fat_per_100g/100,2) as saturated_fat_g from foodlog.meals where owner_id=${owner} and (eaten_at at time zone ${a.timezone})::date=${a.date}::date order by eaten_at desc,meal_id,line_no`;
 return {date:a.date,timezone:a.timezone,items,totals:{kcal:Math.round(items.reduce((s,i)=>s+Number(i.kcal),0)*100)/100,saturated_fat_g:Math.round(items.reduce((s,i)=>s+Number(i.saturated_fat_g),0)*100)/100}}
}