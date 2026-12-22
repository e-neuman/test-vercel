import {timingSafeEqual,randomUUID} from 'node:crypto';
import {addIngredient,addRecipe,searchIngredients,logMeal,getDailyLog,FoodlogError} from '../../../../lib/foodlog';
import {ensureSchema} from '../../../../lib/db';
export const runtime='nodejs';
export const maxDuration=60;
export async function POST(req){
 const token=process.env.FOODLOG_SETUP_TOKEN;if(!token)return Response.json({error:'Not found'},{status:404});
 const a=Buffer.from('Bearer '+token),b=Buffer.from(req.headers.get('authorization')||'');if(a.length!==b.length||!timingSafeEqual(a,b))return Response.json({error:'Unauthorized'},{status:401});
 const owner='test:'+randomUUID();let stage='schema';
 try{const sql=await ensureSchema();try{
 stage='catalog';const raw=await searchIngredients(owner,'rice',40,false,'raw'),cooked=await searchIngredients(owner,'rice',40,false,'cooked');
 if(!raw.length||!cooked.length||raw.some(x=>x.food_state!=='raw')||cooked.some(x=>x.food_state!=='cooked'))throw Error('Catalog mismatch');
 stage='manual';const f=await addIngredient(owner,{name:'Test raw grain',food_state:'raw',nutrients:{'1008':200,'1258':2}});
 if(f.food_state!=='raw')throw Error('Manual state mismatch');
 stage='recipe';const recipe=await addRecipe(owner,{name:'Test cooked recipe',food_state:'cooked',final_grams:200,items:[{ingredient:f.ingredient_id,grams:100,weight_state:'raw'}]});
 if(recipe.food_state!=='cooked'||recipe.recipe.items[0].weight_state!=='raw'||recipe.nutrients['1008']!==100)throw Error('Recipe state mismatch');
 let recipeBlocked=false;try{await addRecipe(owner,{name:'Mismatch',final_grams:100,items:[{ingredient:f.ingredient_id,grams:100,weight_state:'cooked'}]})}catch(e){recipeBlocked=e instanceof FoodlogError&&e.message.includes('Weight state')}
 if(!recipeBlocked)throw Error('Recipe mismatch not blocked');
 stage='meal';const make=(state)=>({request_id:randomUUID(),eaten_at:'2026-01-01T12:00:00Z',label:'Isolated test',items:[{ingredient:recipe.ingredient_id,grams:75,weight_state:state}]});
 let mealBlocked=false;try{await logMeal(owner,make('raw'))}catch(e){mealBlocked=e instanceof FoodlogError&&e.message.includes('Weight state')}
 if(!mealBlocked)throw Error('Meal mismatch not blocked');
 await logMeal(owner,make('cooked'));const log=await getDailyLog(owner,{date:'2026-01-01',timezone:'UTC'});if(log.items.length!==1||log.items[0].weight_state!=='cooked'||log.totals.kcal!==75)throw Error('Meal state mismatch');
 return Response.json({catalog:true,rawMatches:raw.length,cookedMatches:cooked.length,recipe:true,meal:true,mismatchBlocked:true});
 }finally{await sql.transaction([sql`delete from foodlog.meals where owner_id=${owner}`,sql`delete from foodlog.ingredients where owner_id=${owner}`,sql`delete from foodlog.preferences where owner_id=${owner}`])}
 }catch(e){console.error('State test',stage,e.code||e.name);return Response.json({error:'Test failed',stage,code:e.code||e.name},{status:500})}
}