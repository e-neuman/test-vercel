import {timingSafeEqual,randomUUID} from 'node:crypto';
import {addIngredient,addRecipe,searchIngredients,logMeal,getDailyLog} from '../../../../lib/foodlog';
import {ensureSchema} from '../../../../lib/db';
export const runtime='nodejs';
export const maxDuration=60;
export async function POST(req){
 const token=process.env.FOODLOG_SETUP_TOKEN;if(!token)return Response.json({error:'Not found'},{status:404});
 const a=Buffer.from('Bearer '+token),b=Buffer.from(req.headers.get('authorization')||'');if(a.length!==b.length||!timingSafeEqual(a,b))return Response.json({error:'Unauthorized'},{status:401});
 const owner='test:'+randomUUID(),other='test:'+randomUUID();let stage='schema';
 try{
 const sql=await ensureSchema();try{
 stage='manual';const f=await addIngredient(owner,{name:'Test A',nutrients:{'1008':200,'1258':2,'1079':0}});const g=await addIngredient(owner,{name:'Test B',nutrients:{'1008':100,'1258':0}});
 stage='recipe';const recipe=await addRecipe(owner,{name:'Test recipe',final_grams:150,items:[{ingredient:f.ingredient_id,grams:100},{ingredient:g.ingredient_id,grams:100}]});
 if(recipe.nutrients['1008']!==200||Math.abs(recipe.nutrients['1258']-4/3)>1e-9||'1079' in recipe.nutrients)throw Error('Recipe arithmetic mismatch');
 stage='search';const mine=await searchIngredients(owner,'test recipe',40,true),theirs=await searchIngredients(other,'test recipe',40,true);if(!mine.some(x=>x.ingredient_id===recipe.ingredient_id)||theirs.length)throw Error('Privacy mismatch');
 stage='meal';const meal=await logMeal(owner,{request_id:randomUUID(),eaten_at:'2026-01-01T12:00:00Z',label:'Isolated test',items:[{ingredient:recipe.ingredient_id,grams:75}]});
 const log=await getDailyLog(owner,{date:'2026-01-01',timezone:'UTC'});if(meal.status!=='logged'||log.totals.kcal!==150||log.totals['1079'].missing!==1)throw Error('Meal totals mismatch');
 return Response.json({manual:true,recipe:true,missing:true,private:true,meal:true});
 }finally{await sql.transaction([sql`delete from foodlog.meals where owner_id=${owner}`,sql`delete from foodlog.ingredients where owner_id=${owner}`,sql`delete from foodlog.preferences where owner_id=${owner}`])}
 }catch(e){console.error('Custom food test',stage,e.code||e.name);return Response.json({error:'Test failed',stage,code:e.code||e.name},{status:500})}
}