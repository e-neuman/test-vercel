import {z} from 'zod';
import {ensureSchema} from './db';
import {byId,defaultTracked,aggregate,recipeNutrients} from './nutrients';
const name=z.string().trim().min(1).max(160);
export const weightState=z.enum(['raw','cooked','as_listed']);
export const ingredientShape={name,food_state:weightState.optional(),kcal_per_100g:z.number().finite().min(0).max(10000).optional(),saturated_fat_per_100g:z.number().finite().min(0).max(100).optional(),nutrients:z.record(z.string(),z.number().finite().min(0).max(1e8)).optional()};
export const recipeShape={name,food_state:weightState.optional(),final_grams:z.number().finite().min(.01).max(5000000),items:z.array(z.object({ingredient:name,grams:z.number().finite().min(.01).max(100000),weight_state:weightState.optional()})).min(1).max(50)};
export const mealShape={request_id:z.string().uuid(),eaten_at:z.iso.datetime({offset:true}),label:name,items:z.array(z.object({ingredient:name,grams:z.number().finite().positive().max(100000),weight_state:weightState.optional()})).min(1).max(50)};
export const dateShape={date:z.iso.date(),timezone:z.string().min(1).max(100)};
export const ingredientSchema=z.object(ingredientShape),mealSchema=z.object(mealShape),dateSchema=z.object(dateShape);
const key=s=>s.trim().toLowerCase();
export class FoodlogError extends Error{}
function validateNutrients(values,manual=false){
 if(!Object.keys(values).length)throw new FoodlogError('Provide at least one known nutrient value.');
 if(Object.keys(values).some(id=>!Object.prototype.hasOwnProperty.call(byId,id)))throw new FoodlogError('Unknown USDA nutrient ID.');
 for(const [id,value] of Object.entries(values)){
  if(!Number.isFinite(value)||value<0||value>1e8||id==='1008'&&value>10000||id==='1258'&&value>100||manual&&byId[id].unit==='g'&&value>100)throw new FoodlogError('Invalid per-100g amount for '+byId[id].name+'. Check the units and final weight.');
 }
}
async function saveCustom(owner,a,values,recipe=null){
 if(/^fdc:\d+$/.test(key(a.name)))throw new FoodlogError('Reserved identifier');
 const sql=await ensureSchema(),kind=recipe?'custom_recipe':'custom_manual',state=a.food_state??'as_listed';
 const [row]=await sql`insert into foodlog.ingredients(owner_id,name_key,name,data_type,kcal_per_100g,saturated_fat_per_100g,nutrients,recipe,food_state) values(${owner},${key(a.name)},${a.name},${kind},${values['1008']??null},${values['1258']??null},${JSON.stringify(values)}::jsonb,${recipe?JSON.stringify(recipe):null}::jsonb,${state}) on conflict(owner_id,name_key) do nothing returning name_key as ingredient_id,name,data_type,kcal_per_100g,saturated_fat_per_100g,nutrients,recipe,food_state`;
 if(row)return row;
 const [existing]=await sql`select name_key as ingredient_id,name,data_type,kcal_per_100g,saturated_fat_per_100g,nutrients,recipe,food_state,(food_state=${state} and nutrients=${JSON.stringify(values)}::jsonb and recipe is not distinct from ${recipe?JSON.stringify(recipe):null}::jsonb) as same from foodlog.ingredients where owner_id=${owner} and name_key=${key(a.name)}`;
 if(!existing?.same)throw new FoodlogError('A food with this name already exists. Choose a new name.');
 const {same,...result}=existing;return result
}
export async function addIngredient(owner,raw){
 const a=ingredientSchema.parse(raw),values={...a.nutrients};
 for(const [id,value] of [['1008',a.kcal_per_100g],['1258',a.saturated_fat_per_100g]])if(value!==undefined){if(values[id]!==undefined&&values[id]!==value)throw new FoodlogError('Conflicting nutrient values.');values[id]=value}
 validateNutrients(values,true);return saveCustom(owner,a,values)
}
export async function addRecipe(owner,raw){
 const a=z.object(recipeShape).parse(raw),sql=await ensureSchema();
 const inputs=JSON.stringify(a.items.map((x,i)=>({name_key:key(x.ingredient),grams:x.grams,weight_state:x.weight_state??'as_listed',line_no:i})));
 const rows=await sql`select i.line_no,i.grams,i.weight_state,i.name_key as requested,f.name_key as ingredient_id,f.name,f.nutrients,f.food_state from jsonb_to_recordset(${inputs}::jsonb) as i(name_key text,grams numeric,weight_state text,line_no int) left join lateral (select name_key,name,nutrients,food_state from foodlog.ingredients where owner_id in (${owner},'@usda') and (name_key=i.name_key or lower(name)=i.name_key) order by (name_key=i.name_key) desc,(owner_id=${owner}) desc,fdc_id limit 1) f on true order by i.line_no`;
 if(rows.some(r=>!r.ingredient_id))throw new FoodlogError('Ingredient not registered: '+rows.filter(r=>!r.ingredient_id).map(r=>r.requested).join(', '));
 const mismatch=rows.find(r=>r.weight_state!=='as_listed'&&r.food_state!=='as_listed'&&r.weight_state!==r.food_state);if(mismatch)throw new FoodlogError('Weight state does not match '+mismatch.name+'. Choose the matching raw or cooked food.');
 const components=rows.map(r=>({ingredient:r.ingredient_id,name:r.name,grams:Number(r.grams),weight_state:r.weight_state==='as_listed'?r.food_state:r.weight_state,nutrients:r.nutrients}));
 const values=recipeNutrients(components,a.final_grams);validateNutrients(values);
 return saveCustom(owner,a,values,{final_grams:a.final_grams,items:components.map(({ingredient,name,grams,weight_state})=>({ingredient,name,grams,weight_state}))});
}
export async function searchIngredients(owner,query='',limit=40,customOnly=false,state='as_listed'){
 state=weightState.parse(state);const sql=await ensureSchema(),q=key(query),terms=q.split(/\s+/).filter(Boolean);
 return sql`select name_key as ingredient_id,name,fdc_id,data_type,food_category,kcal_per_100g,saturated_fat_per_100g,nutrients,recipe,food_state from foodlog.ingredients where owner_id in (${owner},'@usda') and (not ${customOnly}::boolean or owner_id=${owner}) and (${state}='as_listed' or food_state=${state}) and (name_key=${q} or to_tsvector('simple',name) @@ plainto_tsquery('simple',${q}) or not exists(select 1 from jsonb_array_elements_text(${JSON.stringify(terms)}::jsonb) term where strpos(lower(name),term)=0)) order by (name_key=${q}) desc,(owner_id=${owner}) desc,(lower(name)=${q}) desc,(strpos(lower(name),${q})=1) desc,length(name),name limit ${limit}`
}
export async function getPreferences(owner){const sql=await ensureSchema();const [r]=await sql`select tracked from foodlog.preferences where owner_id=${owner}`;return r?.tracked??defaultTracked}
export async function setPreferences(owner,raw){
 const ids=z.array(z.string()).min(1).max(149).parse(raw);if(ids.some(id=>!byId[id]))throw new FoodlogError('Unknown nutrient');
 const tracked=[...new Set(ids)],sql=await ensureSchema();await sql`insert into foodlog.preferences(owner_id,tracked) values(${owner},array(select jsonb_array_elements_text(${JSON.stringify(tracked)}::jsonb))) on conflict(owner_id) do update set tracked=excluded.tracked`;return {tracked}
}
export async function logMeal(owner,raw){
 const a=mealSchema.parse(raw),sql=await ensureSchema();
 const input=JSON.stringify(a.items.map((x,i)=>({name_key:key(x.ingredient),grams:x.grams,weight_state:x.weight_state??'as_listed',line_no:i})));
 const [,rows]=await sql.transaction([
 sql`select pg_advisory_xact_lock(hashtextextended(${owner}||':'||${a.request_id},0))`,
 sql`with inputs as (select * from jsonb_to_recordset(${input}::jsonb) as i(name_key text,grams numeric,weight_state text,line_no int)),
 matched as (select i.*,f.owner_id as ingredient_owner_id,f.name_key as ingredient_key,f.name,f.kcal_per_100g,f.saturated_fat_per_100g,f.nutrients,f.food_state from inputs i left join lateral (select * from foodlog.ingredients f where f.owner_id in (${owner},'@usda') and (f.name_key=i.name_key or lower(f.name)=i.name_key) order by (f.name_key=i.name_key) desc,(f.owner_id=${owner}) desc,f.fdc_id limit 1) f on true),
 invalid as (select name from matched where weight_state<>'as_listed' and food_state<>'as_listed' and weight_state<>food_state),
 existing as (select 1 from foodlog.meals where owner_id=${owner} and meal_id=${a.request_id}::uuid limit 1),
 inserted as (insert into foodlog.meals(owner_id,meal_id,line_no,eaten_at,label,ingredient_owner_id,ingredient_key,ingredient_name,grams,kcal_per_100g,saturated_fat_per_100g,nutrients,weight_state)
 select ${owner},${a.request_id}::uuid,line_no,${a.eaten_at}::timestamptz,${a.label},ingredient_owner_id,ingredient_key,name,grams,kcal_per_100g,saturated_fat_per_100g,nutrients,case when weight_state='as_listed' then food_state else weight_state end from matched where not exists(select 1 from existing) and not exists(select 1 from matched where name is null) and not exists(select 1 from invalid) returning grams,nutrients)
 select exists(select 1 from existing) as already_logged,coalesce((select jsonb_agg(name_key) from matched where name is null),'[]'::jsonb) as missing,coalesce((select jsonb_agg(name) from invalid),'[]'::jsonb) as mismatched,coalesce((select jsonb_agg(jsonb_build_object('nutrients',inserted.nutrients,'grams',inserted.grams)) from inserted),'[]'::jsonb) as items`
 ]);
 const row=rows[0];if(row.already_logged)return {status:'already_logged',meal_id:a.request_id};
 if(row.mismatched.length)throw new FoodlogError('Weight state does not match: '+row.mismatched.join(', ')+'. Choose the matching raw or cooked food.');
 if(row.missing.length)throw new FoodlogError('Ingredient not registered: '+row.missing.join(', '));
 const scaled=row.items.map(r=>({nutrients:Object.fromEntries(Object.entries(r.nutrients).map(([k,v])=>[k,Number(v)*Number(r.grams)/100]))}));const totals=aggregate(scaled,await getPreferences(owner));return {status:'logged',meal_id:a.request_id,items:row.items.length,totals,kcal:aggregate(scaled,['1008'])['1008'].amount,saturated_fat_g:aggregate(scaled,['1258'])['1258'].amount}
}
export async function getDailyLog(owner,raw){
 const a=dateSchema.parse(raw);try{new Intl.DateTimeFormat('en',{timeZone:a.timezone})}catch{throw new FoodlogError('Invalid timezone')}
 const sql=await ensureSchema();
 const rows=await sql`select meal_id as id,line_no,label,eaten_at,ingredient_name,grams,nutrients,weight_state from foodlog.meals where owner_id=${owner} and (eaten_at at time zone ${a.timezone})::date=${a.date}::date order by eaten_at desc,meal_id,line_no`;
 const items=rows.map(r=>{const nutrients=Object.fromEntries(Object.entries(r.nutrients).map(([k,v])=>[k,Number(v)*Number(r.grams)/100]));return {...r,nutrients,kcal:nutrients['1008']??null,saturated_fat_g:nutrients['1258']??null}});
 const tracked=await getPreferences(owner),totals=aggregate(items,Object.keys(byId));return {date:a.date,timezone:a.timezone,items,tracked,totals:{...totals,kcal:totals['1008'].amount,saturated_fat_g:totals['1258'].amount}}
}