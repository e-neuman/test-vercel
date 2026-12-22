import {z} from 'zod';
import {createHash} from 'node:crypto';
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
 const rows=await sql`select meal_id as id,line_no,label,eaten_at,ingredient_key as ingredient_id,ingredient_name,grams,nutrients,weight_state from foodlog.meals where owner_id=${owner} and (eaten_at at time zone ${a.timezone})::date=${a.date}::date order by eaten_at desc,meal_id,line_no`;
 const items=rows.map(r=>{const nutrients=Object.fromEntries(Object.entries(r.nutrients).map(([k,v])=>[k,Number(v)*Number(r.grams)/100]));return {...r,nutrients,kcal:nutrients['1008']??null,saturated_fat_g:nutrients['1258']??null}});
 const tracked=await getPreferences(owner),totals=aggregate(items,Object.keys(byId));return {date:a.date,timezone:a.timezone,items,tracked,totals:{...totals,kcal:totals['1008'].amount,saturated_fat_g:totals['1258'].amount}}
}
export const editMealShape={meal_id:z.string().uuid(),label:name.optional(),eaten_at:z.iso.datetime({offset:true}).optional(),items:z.array(z.object({line_no:z.number().int().nonnegative(),ingredient:name.optional(),grams:z.number().finite().positive().max(100000).optional(),weight_state:weightState.optional()})).max(50).optional(),add_items:z.array(z.object({ingredient:name,grams:z.number().finite().positive().max(100000),weight_state:weightState.optional()})).min(1).max(50).optional(),edit_request_id:z.string().uuid().optional()};
export const deleteMealShape={meal_id:z.string().uuid()};
export const deleteItemShape={...deleteMealShape,line_no:z.number().int().nonnegative()};
export async function editMeal(owner,raw){
 const a=z.object(editMealShape).parse(raw),items=a.items??[],additions=a.add_items??[];
 if(additions.length&&!a.edit_request_id)throw new FoodlogError('Provide a fresh edit_request_id when adding ingredients; reuse it only to retry the same edit.');
 if(!items.length&&!additions.length&&!a.label&&!a.eaten_at)throw new FoodlogError('Provide a meal or ingredient change.');
 if(new Set(items.map(i=>i.line_no)).size!==items.length)throw new FoodlogError('Duplicate line numbers.');
 if(items.some(i=>i.ingredient===undefined&&i.grams===undefined&&i.weight_state===undefined))throw new FoodlogError('Each item must include a change.');
 const input=JSON.stringify(items.map(i=>({...i,ingredient:i.ingredient===undefined?null:key(i.ingredient)}))),sql=await ensureSchema();
 const addInput=JSON.stringify(additions.map((i,index)=>({name_key:key(i.ingredient),grams:i.grams,weight_state:i.weight_state??'as_listed',idx:index}))),payloadHash=createHash('sha256').update(JSON.stringify(a)).digest('hex');
 const [,rows]=await sql.transaction([
 sql`select pg_advisory_xact_lock(hashtextextended(${owner}||':'||${a.meal_id},0))`,
 sql`with current as (select * from foodlog.meals where owner_id=${owner} and meal_id=${a.meal_id}::uuid for update),
 patches as (select * from jsonb_to_recordset(${input}::jsonb) as p(line_no int,ingredient text,grams numeric,weight_state text)),
 matched as (select c.line_no,p.ingredient,p.grams,p.weight_state,c.weight_state as old_state,
 f.owner_id as new_owner,f.name_key as new_key,f.name as new_name,f.kcal_per_100g as new_kcal,f.saturated_fat_per_100g as new_sat,f.nutrients as new_nutrients,f.food_state,
 (f.owner_id is distinct from c.ingredient_owner_id or f.name_key is distinct from c.ingredient_key) and p.ingredient is not null as source_changed
 from patches p join current c using(line_no)
 left join lateral (select * from foodlog.ingredients f where f.owner_id in (${owner},'@usda') and ((p.ingredient is null and f.owner_id=c.ingredient_owner_id and f.name_key=c.ingredient_key) or (p.ingredient is not null and (f.name_key=p.ingredient or lower(f.name)=p.ingredient))) order by (f.name_key=p.ingredient) desc,(f.owner_id=${owner}) desc,f.fdc_id limit 1) f on true),
 resolved as (select *,case when weight_state is null and not source_changed then old_state when coalesce(weight_state,old_state)='as_listed' then coalesce(food_state,'as_listed') else coalesce(weight_state,old_state) end as effective_state from matched),
 additions as (select * from jsonb_to_recordset(${addInput}::jsonb) as i(name_key text,grams numeric,weight_state text,idx int)),
 new_foods as (select i.*,f.owner_id as ingredient_owner_id,f.name_key as ingredient_key,f.name,f.kcal_per_100g,f.saturated_fat_per_100g,f.nutrients,f.food_state from additions i left join lateral (select * from foodlog.ingredients f where f.owner_id in (${owner},'@usda') and (f.name_key=i.name_key or lower(f.name)=i.name_key) order by (f.name_key=i.name_key) desc,(f.owner_id=${owner}) desc,f.fdc_id limit 1) f on true),
 prior as (select payload_hash from foodlog.meal_edit_requests where owner_id=${owner} and meal_id=${a.meal_id}::uuid and request_id=${a.edit_request_id??null}::uuid),
 checks as (select (select count(*) from current) as meal_count,(select count(*) from additions) as additions_count,(select count(*) from patches)-(select count(*) from matched) as absent_lines,(select count(*) from resolved where ingredient is not null and new_key is null)+(select count(*) from new_foods where ingredient_key is null) as absent_foods,(select count(*) from resolved where effective_state<>'as_listed' and food_state<>'as_listed' and effective_state<>food_state)+(select count(*) from new_foods where weight_state<>'as_listed' and food_state<>'as_listed' and weight_state<>food_state) as mismatch,exists(select 1 from prior) as applied,exists(select 1 from prior where payload_hash<>${payloadHash}) as conflicts),
 valid as (select * from checks where meal_count>0 and absent_lines=0 and absent_foods=0 and mismatch=0 and (additions_count=0 or meal_count+additions_count<=50) and not applied),
 updated as (update foodlog.meals m set label=coalesce(${a.label??null}::text,c.label),eaten_at=coalesce(${a.eaten_at??null}::timestamptz,c.eaten_at),grams=coalesce(r.grams,c.grams),weight_state=coalesce(r.effective_state,c.weight_state),
 ingredient_owner_id=case when r.source_changed then r.new_owner else c.ingredient_owner_id end,
 ingredient_key=case when r.source_changed then r.new_key else c.ingredient_key end,
 ingredient_name=case when r.source_changed then r.new_name else c.ingredient_name end,
 kcal_per_100g=case when r.source_changed then r.new_kcal else c.kcal_per_100g end,
 saturated_fat_per_100g=case when r.source_changed then r.new_sat else c.saturated_fat_per_100g end,
 nutrients=case when r.source_changed then r.new_nutrients else c.nutrients end
 from current c left join resolved r on r.line_no=c.line_no cross join valid x where m.owner_id=c.owner_id and m.meal_id=c.meal_id and m.line_no=c.line_no returning m.line_no,m.ingredient_name,m.grams,m.weight_state),
 meal_info as (select label,eaten_at,(select max(line_no) from current) as max_line from current order by line_no limit 1),
 inserted as (insert into foodlog.meals(owner_id,meal_id,line_no,eaten_at,label,ingredient_owner_id,ingredient_key,ingredient_name,grams,kcal_per_100g,saturated_fat_per_100g,nutrients,weight_state)
 select ${owner},${a.meal_id}::uuid,m.max_line+1+f.idx,coalesce(${a.eaten_at??null}::timestamptz,m.eaten_at),coalesce(${a.label??null}::text,m.label),f.ingredient_owner_id,f.ingredient_key,f.name,f.grams,f.kcal_per_100g,f.saturated_fat_per_100g,f.nutrients,case when f.weight_state='as_listed' then f.food_state else f.weight_state end from new_foods f cross join meal_info m cross join valid returning line_no,ingredient_name,grams,weight_state),
 recorded as (insert into foodlog.meal_edit_requests(owner_id,meal_id,request_id,payload_hash) select ${owner},${a.meal_id}::uuid,${a.edit_request_id??null}::uuid,${payloadHash} from valid where ${a.edit_request_id??null}::uuid is not null returning request_id),
 combined as (select * from updated union all select * from inserted)
 select *,coalesce((select jsonb_agg(to_jsonb(combined) order by line_no) from combined),'[]'::jsonb) as items,coalesce((select jsonb_agg(jsonb_build_object('line_no',line_no,'ingredient_name',ingredient_name,'grams',grams,'weight_state',weight_state) order by line_no) from current),'[]'::jsonb) as current_items from checks`
 ]);
 const r=rows[0];if(r.conflicts)throw new FoodlogError('This edit request ID was already used for a different edit. Reload the meal before trying again.');
 if(r.applied)return {status:'already_updated',meal_id:a.meal_id,items:r.current_items};
 if(!Number(r.meal_count))throw new FoodlogError('Meal not found.');
 if(Number(r.absent_lines))throw new FoodlogError('An ingredient line no longer exists.');
 if(Number(r.absent_foods))throw new FoodlogError('Replacement or added ingredient not found.');
 if(Number(r.additions_count)&&Number(r.meal_count)+Number(r.additions_count)>50)throw new FoodlogError('A meal can contain at most 50 ingredients.');
 if(Number(r.mismatch))throw new FoodlogError('Weight state does not match the selected ingredient. Choose the matching raw or cooked food.');
 return {status:'updated',meal_id:a.meal_id,items:r.items}
}
export async function deleteMeal(owner,raw){
 const a=z.object(deleteMealShape).parse(raw),sql=await ensureSchema();
 const [,rows]=await sql.transaction([sql`select pg_advisory_xact_lock(hashtextextended(${owner}||':'||${a.meal_id},0))`,sql`delete from foodlog.meals where owner_id=${owner} and meal_id=${a.meal_id}::uuid returning line_no`]);
 return {status:rows.length?'deleted':'not_found',meal_id:a.meal_id,deleted_items:rows.length}
}
export async function deleteMealItem(owner,raw){
 const a=z.object(deleteItemShape).parse(raw),sql=await ensureSchema();
 const [,rows]=await sql.transaction([sql`select pg_advisory_xact_lock(hashtextextended(${owner}||':'||${a.meal_id},0))`,sql`delete from foodlog.meals where owner_id=${owner} and meal_id=${a.meal_id}::uuid and line_no=${a.line_no} returning line_no`]);
 return {status:rows.length?'deleted':'not_found',meal_id:a.meal_id,line_no:a.line_no}
}
