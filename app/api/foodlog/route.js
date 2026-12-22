import {auth} from '../../../lib/session';
import {addIngredient,addRecipe,searchIngredients,logMeal,getDailyLog,editMeal,deleteMeal,deleteMealItem,setPreferences,FoodlogError} from '../../../lib/foodlog';
import {getTargets,setTargets,getTargetSummary,getPlanContext} from '../../../lib/target-store';
export const dynamic='force-dynamic';
export const runtime='nodejs';
const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}});
async function owner(){const {data}=await auth.getSession();return data?.user?.id||null}
function failure(error){return reply({error:error instanceof FoodlogError?error.message:error?.name==='ZodError'?'Invalid input':'Foodlog operation failed. Please retry.'},error instanceof FoodlogError||error?.name==='ZodError'?400:500)}
export async function GET(request){
 try{const id=await owner();if(!id)return reply({error:'Sign in required'},401);
 const p=new URL(request.url).searchParams;
 if(p.get('view')==='plan')return reply(await getPlanContext(id,{date:p.get('date'),timezone:p.get('timezone')}));
 if(p.get('view')==='targets')return reply(await getTargetSummary(id));
 if(p.has('q'))return reply({ingredients:await searchIngredients(id,p.get('q').slice(0,160),40,p.get('scope')==='custom',p.get('weight_state')||'as_listed')});const log=await getDailyLog(id,{date:p.get('date'),timezone:p.get('timezone')});return reply({log})
 }catch(e){return failure(e)}
}
export async function POST(request){
 if(request.headers.get('origin')!=='https://nutrition-tracker-sable-phi.vercel.app'||!request.headers.get('content-type')?.startsWith('application/json'))return reply({error:'Invalid origin or content type'},403);
 try{const id=await owner();if(!id)return reply({error:'Sign in required'},401);const {action,...data}=await request.json();
 if(action==='set_targets')return reply(await setTargets(id,data));
 if(action==='preferences')return reply(await setPreferences(id,data.tracked));
 if(action==='add_ingredient')return reply(await addIngredient(id,data),201);
 if(action==='add_recipe')return reply(await addRecipe(id,data),201);
 if(action==='edit_meal')return reply(await editMeal(id,data));
 if(action==='delete_meal')return reply(await deleteMeal(id,data));
 if(action==='delete_meal_item')return reply(await deleteMealItem(id,data));
 if(action==='log_meal')return reply(await logMeal(id,data),201);
 return reply({error:'Unknown action'},400)
 }catch(e){return failure(e)}
}