import {z} from 'zod';
import {ensureSchema} from './db';
import {byId} from './nutrients';
import {presets,percentFatIds,summarizeTargets} from './targets';
import {energyReference,fatGramEquivalent} from './energy';
import {FoodlogError,dateShape,weightState} from './foodlog';
import {planPreview} from './plan';
const target=z.object({nutrient_id:z.string(),direction:z.enum(['min','max','track']),basis:z.enum(['daily','energy_percent']),amount:z.number().finite().min(0).max(100000000).nullable()});
export const targetSettingsShape={height_cm:z.number().finite().min(30).max(300).nullable().optional(),weight_kg:z.number().finite().min(1).max(1000).nullable().optional(),sex:z.enum(['male','female']).nullable().optional(),age_years:z.number().int().min(19).max(120).nullable().optional(),activity_level:z.enum(['inactive','low_active','active','very_active']).nullable().optional(),energy_target_kcal:z.number().finite().positive().max(20000).nullable().optional(),preset:z.enum(['ldl','general','custom']).optional(),targets:z.array(target).max(149).optional()};
function validateTargets(targets){
 if(new Set(targets.map(t=>t.nutrient_id)).size!==targets.length)throw new FoodlogError('Each nutrient can have only one target.');
 for(const t of targets){
  if(!Object.prototype.hasOwnProperty.call(byId,t.nutrient_id))throw new FoodlogError('Unknown nutrient ID');
  if(t.direction==='track'&&t.amount!==null||t.direction!=='track'&&t.amount===null)throw new FoodlogError('Choose an amount for a limit or minimum; track-only values have no threshold.');
  if(t.basis==='energy_percent'&&(!percentFatIds.includes(t.nutrient_id)||t.amount!==null&&t.amount>100))throw new FoodlogError('Energy percentage is only supported for fat quantities and must be between 0 and 100.');
 }
 return targets
}
function withEnergy(settings){
 const energy=energyReference(settings);
 return {...settings,energy,gram_equivalents:Object.fromEntries(settings.targets.filter(t=>t.basis==='energy_percent'&&t.direction!=='track').map(t=>[t.nutrient_id,fatGramEquivalent(t,energy.reference_kcal)]))};
}
const asNumber=v=>v===null||v===undefined?null:Number(v);
export async function getTargets(owner){
 const sql=await ensureSchema();const [r]=await sql`select height_cm,weight_kg,sex,age_years,activity_level,energy_target_kcal,preset,targets from foodlog.targets where owner_id=${owner}`;
 return withEnergy({height_cm:asNumber(r?.height_cm),weight_kg:asNumber(r?.weight_kg),sex:r?.sex??null,age_years:asNumber(r?.age_years),activity_level:r?.activity_level??null,energy_target_kcal:asNumber(r?.energy_target_kcal),preset:r?.preset??'custom',targets:r?.targets??[]});
}
export async function setTargets(owner,raw){
 const a=z.object(targetSettingsShape).parse(raw),existing=await getTargets(owner);
 const targets=validateTargets(a.targets??(a.preset&&a.preset!=='custom'?presets[a.preset].targets:existing.targets));
 const pick=key=>a[key]===undefined?existing[key]:a[key];
 const profile={height_cm:pick('height_cm'),weight_kg:pick('weight_kg'),sex:pick('sex'),age_years:pick('age_years'),activity_level:pick('activity_level'),energy_target_kcal:pick('energy_target_kcal'),preset:a.preset??existing.preset,targets};
 const sql=await ensureSchema();await sql`insert into foodlog.targets(owner_id,height_cm,weight_kg,sex,age_years,activity_level,energy_target_kcal,preset,targets) values(${owner},${profile.height_cm},${profile.weight_kg},${profile.sex},${profile.age_years},${profile.activity_level},${profile.energy_target_kcal},${profile.preset},${JSON.stringify(targets)}::jsonb) on conflict(owner_id) do update set height_cm=excluded.height_cm,weight_kg=excluded.weight_kg,sex=excluded.sex,age_years=excluded.age_years,activity_level=excluded.activity_level,energy_target_kcal=excluded.energy_target_kcal,preset=excluded.preset,targets=excluded.targets,updated_at=now()`;
 return withEnergy(profile)
}
export async function getTargetSummary(owner){
 const settings=await getTargets(owner),asOf=new Date(),start=new Date(asOf.getTime()-30*86400000);
 const sql=await ensureSchema();
 const rows=await sql`select eaten_at,grams,nutrients from foodlog.meals where owner_id=${owner} and eaten_at>${start.toISOString()}::timestamptz and eaten_at<=${asOf.toISOString()}::timestamptz`;
 const all=settings.targets.some(t=>t.nutrient_id==='1008')?settings.targets:[...settings.targets,{nutrient_id:'1008',direction:'track',basis:'daily',amount:null}];
 const periods=summarizeTargets(rows,all,asOf,settings.energy.reference_kcal).map(p=>({...p,energy_intake:p.metrics.find(m=>m.nutrient_id==='1008')?.known_daily_amount??null,energy_missing_items:p.metrics.find(m=>m.nutrient_id==='1008')?.missing_items??0,metrics:p.metrics.map(m=>({...m,reference_grams_per_day:settings.gram_equivalents[m.nutrient_id]??null}))}));
 return {settings,as_of:asOf.toISOString(),periods};
}

export const planDayShape={...dateShape,items:z.array(z.object({ingredient:z.string().trim().min(1).max(160),grams:z.number().finite().min(.01).max(100000),weight_state:weightState.optional()})).max(100).optional()};
export async function getPlanContext(owner,raw){
 const {date,timezone}=z.object(dateShape).parse(raw);
 try{new Intl.DateTimeFormat('en',{timeZone:timezone})}catch{throw new FoodlogError('Invalid timezone')}
 const settings=await getTargets(owner),sql=await ensureSchema();
 const rows=await sql`select to_char((eaten_at at time zone ${timezone})::date,'YYYY-MM-DD') as local_date,grams,nutrients from foodlog.meals where owner_id=${owner} and eaten_at>=((${date}::date-6)::timestamp at time zone ${timezone}) and eaten_at<((${date}::date+1)::timestamp at time zone ${timezone})`;
 return {date,timezone,settings,rows};
}
export async function previewDayPlan(owner,raw){
 const a=z.object(planDayShape).parse(raw),context=await getPlanContext(owner,a),items=a.items??[];
 if(!items.length)return planPreview(context,[]);
 const sql=await ensureSchema(),inputs=JSON.stringify(items.map((i,index)=>({name_key:i.ingredient.toLowerCase(),grams:i.grams,weight_state:i.weight_state??'as_listed',idx:index})));
 const rows=await sql`select i.*,f.name,f.name_key as ingredient_id,f.nutrients,f.food_state from jsonb_to_recordset(${inputs}::jsonb) as i(name_key text,grams numeric,weight_state text,idx int) left join lateral (select name,name_key,nutrients,food_state from foodlog.ingredients f where f.owner_id in (${owner},'@usda') and (f.name_key=i.name_key or lower(f.name)=i.name_key) order by (f.name_key=i.name_key) desc,(f.owner_id=${owner}) desc,f.fdc_id limit 1) f on true order by i.idx`;
 const missing=rows.filter(r=>!r.ingredient_id);if(missing.length)throw new FoodlogError('Ingredient not registered: '+missing.map(r=>r.name_key).join(', '));
 const mismatch=rows.find(r=>r.weight_state!=='as_listed'&&r.food_state!=='as_listed'&&r.weight_state!==r.food_state);if(mismatch)throw new FoodlogError('Weight state does not match '+mismatch.name+'. Choose the matching raw or cooked food.');
 return {...planPreview(context,rows),planned_items:rows.map(r=>({ingredient_id:r.ingredient_id,name:r.name,grams:Number(r.grams),weight_state:r.weight_state==='as_listed'?r.food_state:r.weight_state}))};
}
