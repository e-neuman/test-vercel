import {z} from 'zod';
import {ensureSchema} from './db';
import {byId} from './nutrients';
import {presets,percentFatIds,summarizeTargets} from './targets';
import {FoodlogError} from './foodlog';
const target=z.object({nutrient_id:z.string(),direction:z.enum(['min','max','track']),basis:z.enum(['daily','energy_percent']),amount:z.number().finite().min(0).max(100000000).nullable()});
export const targetSettingsShape={height_cm:z.number().finite().min(30).max(300).nullable().optional(),weight_kg:z.number().finite().min(1).max(1000).nullable().optional(),preset:z.enum(['ldl','general','custom']).optional(),targets:z.array(target).max(149).optional()};
function validateTargets(targets){
 if(new Set(targets.map(t=>t.nutrient_id)).size!==targets.length)throw new FoodlogError('Each nutrient can have only one target.');
 for(const t of targets){
  if(!Object.prototype.hasOwnProperty.call(byId,t.nutrient_id))throw new FoodlogError('Unknown nutrient ID');
  if(t.direction==='track'&&t.amount!==null||t.direction!=='track'&&t.amount===null)throw new FoodlogError('Choose an amount for a limit or minimum; track-only values have no threshold.');
  if(t.basis==='energy_percent'&&(!percentFatIds.includes(t.nutrient_id)||t.amount!==null&&t.amount>100))throw new FoodlogError('Energy percentage is only supported for fat quantities and must be between 0 and 100.');
 }
 return targets
}
export async function getTargets(owner){
 const sql=await ensureSchema();const [r]=await sql`select height_cm,weight_kg,preset,targets from foodlog.targets where owner_id=${owner}`;
 return r?{height_cm:r.height_cm===null?null:Number(r.height_cm),weight_kg:r.weight_kg===null?null:Number(r.weight_kg),preset:r.preset,targets:r.targets}:{height_cm:null,weight_kg:null,preset:'custom',targets:[]}
}
export async function setTargets(owner,raw){
 const a=z.object(targetSettingsShape).parse(raw),existing=await getTargets(owner);
 const targets=validateTargets(a.targets??(a.preset&&a.preset!=='custom'?presets[a.preset].targets:existing.targets));
 const height=a.height_cm===undefined?existing.height_cm:a.height_cm,weight=a.weight_kg===undefined?existing.weight_kg:a.weight_kg,preset=a.preset??existing.preset;
 const sql=await ensureSchema();await sql`insert into foodlog.targets(owner_id,height_cm,weight_kg,preset,targets) values(${owner},${height},${weight},${preset},${JSON.stringify(targets)}::jsonb) on conflict(owner_id) do update set height_cm=excluded.height_cm,weight_kg=excluded.weight_kg,preset=excluded.preset,targets=excluded.targets,updated_at=now()`;
 return {height_cm:height,weight_kg:weight,preset,targets}
}
export async function getTargetSummary(owner){
 const settings=await getTargets(owner),asOf=new Date(),start=new Date(asOf.getTime()-30*86400000);
 const sql=await ensureSchema();
 const rows=await sql`select eaten_at,grams,nutrients from foodlog.meals where owner_id=${owner} and eaten_at>${start.toISOString()}::timestamptz and eaten_at<=${asOf.toISOString()}::timestamptz`;
 return {settings,as_of:asOf.toISOString(),periods:summarizeTargets(rows,settings.targets,asOf)};
}
