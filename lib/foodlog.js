import {z} from 'zod';
import {ensureSchema} from './db';
import {byId,defaultTracked,aggregate} from './nutrients';
const name=z.string().trim().min(1).max(160);
export const ingredientShape={name,kcal_per_100g:z.number().finite().min(0).max(10000),saturated_fat_per_100g:z.number().finite().min(0).max(100)};
export const mealShape={request_id:z.string().uuid(),eaten_at:z.iso.datetime({offset:true}),label:name,items:z.array(z.object({ingredient:name,grams:z.number().finite().positive().max(100000)})).min(1).max(50)};
export const dateShape={date:z.iso.date(),timezone:z.string().min(1).max(100)};
export const ingredientSchema=z.object(ingredientShape),mealSchema=z.object(mealShape),dateSchema=z.object(dateShape);
const key=s=>s.trim().toLowerCase();
export class FoodlogError extends Error{}
export async function addIngredient(owner,raw){
 const a=ingredientSchema.parse(raw),sql=await ensureSchema();
 if(/^fdc:\d+$/.test(key(a.name)))throw new FoodlogError('Reserved identifier');
 await sql`insert into foodlog.ingredients(owner_id,name_key,name,kcal_per_100g,saturated_fat_per_100g,nutrients) values(${owner},${key(a.name)},${a.name},${a.kcal_per_100g},${a.saturated_fat_per_100g},${JSON.stringify({'1008':a.kcal_per_100g,'1258':a.saturated_fat_per_100g})}::jsonb) on conflict(owner_id,name_key) do nothing`;
 const [row]=await sql`select name,kcal_per_100g,saturated_fat_per_100g from foodlog.ingredients where owner_id=${owner} and name_key=${key(a.name)}`;
 if(Number(row.kcal_per_100g)!==a.kcal_per_100g||Number(row.saturated_fat_per_100g)!==a.saturated_fat_per_100g)throw new FoodlogError('Ingredient already exists with different nutrition values.');
 return row
}
export async function searchIngredients(owner,query='',limit=40){
 const sql=await ensureSchema(),q=key(query),terms=q.split(/\s+/).filter(Boolean);
 return sql`select name_key as ingredient_id,name,fdc_id,food_category,kcal_per_100g,saturated_fat_per_100g,nutrients from foodlog.ingredients where owner_id in (${owner},'@usda') and (name_key=${q} or to_tsvector('simple',name) @@ plainto_tsquery('simple',${q}) or not exists(select 1 from jsonb_array_elements_text(${JSON.stringify(terms)}::jsonb) term where strpos(lower(name),term)=0)) order by (name_key=${q}) desc,(owner_id=${owner}) desc,(lower(name)=${q}) desc,(strpos(lower(name),${q})=1) desc,length(name),name limit ${limit}`
}
export async function getPreferences(owner){const sql=await ensureSchema();const [r]=await sql`select tracked from foodlog.preferences where owner_id=${owner}`;return r?.tracked??defaultTracked}
export async function setPreferences(owner,raw){
 const ids=z.array(z.string()).min(1).max(149).parse(raw);if(ids.some(id=>!byId[id]))throw new FoodlogError('Unknown nutrient');
 const tracked=[...new Set(ids)],sql=await ensureSchema();await sql`insert into foodlog.preferences(owner_id,tracked) values(${owner},array(select jsonb_array_elements_text(${JSON.stringify(tracked)}::jsonb))) on conflict(owner_id) do update set tracked=excluded.tracked`;return {tracked}
}
export async function logMeal(owner,raw){
 const a=mealSchema.parse(raw),sql=await ensureSchema();
 const input=JSON.stringify(a.items.map((x,i)=>({name_key:key(x.ingredient),grams:x.grams,line_no:i})));
 const [,rows]=await sql.transaction([
 sql`select pg_advisory_xact_lock(hashtextextended(${owner}||':'||${a.request_id},0))`,
 sql`with inputs as (select * from jsonb_to_recordset(${input}::jsonb) as i(name_key text,grams numeric,line_no int)),
 matched as (select i.*,f.owner_id as ingredient_owner_id,f.name_key as ingredient_key,f.name,f.kcal_per_100g,f.saturated_fat_per_100g,f.nutrients from inputs i left join lateral (select * from foodlog.ingredients f where f.owner_id in (${owner},'@usda') and (f.name_key=i.name_key or lower(f.name)=i.name_key) order by (f.name_key=i.name_key) desc,(f.owner_id=${owner}) desc,f.fdc_id limit 1) f on true),
 existing as (select 1 from foodlog.meals where owner_id=${owner} and meal_id=${a.request_id}::uuid limit 1),
 inserted as (insert into foodlog.meals(owner_id,meal_id,line_no,eaten_at,label,ingredient_owner_id,ingredient_key,ingredient_name,grams,kcal_per_100g,saturated_fat_per_100g,nutrients)
 select ${owner},${a.request_id}::uuid,line_no,${a.eaten_at}::timestamptz,${a.label},ingredient_owner_id,ingredient_key,name,grams,kcal_per_100g,saturated_fat_per_100g,nutrients from matched where not exists(select 1 from existing) and not exists(select 1 from matched where name is null) returning grams,nutrients)
 select exists(select 1 from existing) as already_logged,coalesce((select jsonb_agg(name_key) from matched where name is null),'[]'::jsonb) as missing,coalesce((select jsonb_agg(jsonb_build_object('nutrients',inserted.nutrients,'grams',inserted.grams)) from inserted),'[]'::jsonb) as items`
 ]);
 const row=rows[0];if(row.already_logged)return {status:'already_logged',meal_id:a.request_id};
 if(row.missing.length)throw new FoodlogError('Ingredient not registered: '+row.missing.join(', '));
 const scaled=row.items.map(r=>({nutrients:Object.fromEntries(Object.entries(r.nutrients).map(([k,v])=>[k,Number(v)*Number(r.grams)/100]))}));const totals=aggregate(scaled,await getPreferences(owner));return {status:'logged',meal_id:a.request_id,items:row.items.length,totals,kcal:aggregate(scaled,['1008'])['1008'].amount,saturated_fat_g:aggregate(scaled,['1258'])['1258'].amount}
}
export async function getDailyLog(owner,raw){
 const a=dateSchema.parse(raw);try{new Intl.DateTimeFormat('en',{timeZone:a.timezone})}catch{throw new FoodlogError('Invalid timezone')}
 const sql=await ensureSchema();
 const rows=await sql`select meal_id as id,line_no,label,eaten_at,ingredient_name,grams,nutrients from foodlog.meals where owner_id=${owner} and (eaten_at at time zone ${a.timezone})::date=${a.date}::date order by eaten_at desc,meal_id,line_no`;
 const items=rows.map(r=>{const nutrients=Object.fromEntries(Object.entries(r.nutrients).map(([k,v])=>[k,Number(v)*Number(r.grams)/100]));return {...r,nutrients,kcal:nutrients['1008']??null,saturated_fat_g:nutrients['1258']??null}});
 const tracked=await getPreferences(owner),totals=aggregate(items,Object.keys(byId));return {date:a.date,timezone:a.timezone,items,tracked,totals:{...totals,kcal:totals['1008'].amount,saturated_fat_g:totals['1258'].amount}}
}