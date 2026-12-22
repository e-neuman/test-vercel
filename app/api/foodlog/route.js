import {auth} from '../../../lib/session';
import {addIngredient,searchIngredients,logMeal,getDailyLog,FoodlogError} from '../../../lib/foodlog';
export const dynamic='force-dynamic';
export const runtime='nodejs';
const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}});
async function owner(){const {data}=await auth.getSession();return data?.user?.id||null}
function failure(error){return reply({error:error instanceof FoodlogError?error.message:error?.name==='ZodError'?'Invalid input':'Foodlog operation failed. Please retry.'},error instanceof FoodlogError||error?.name==='ZodError'?400:500)}
export async function GET(request){
 try{const id=await owner();if(!id)return reply({error:'Sign in required'},401);
 const p=new URL(request.url).searchParams;
 const [ingredients,log]=await Promise.all([searchIngredients(id),getDailyLog(id,{date:p.get('date'),timezone:p.get('timezone')})]);return reply({ingredients,log})
 }catch(e){return failure(e)}
}
export async function POST(request){
 if(request.headers.get('origin')!=='https://nutrition-tracker-sable-phi.vercel.app'||!request.headers.get('content-type')?.startsWith('application/json'))return reply({error:'Invalid origin or content type'},403);
 try{const id=await owner();if(!id)return reply({error:'Sign in required'},401);const {action,...data}=await request.json();
 if(action==='add_ingredient')return reply(await addIngredient(id,data),201);
 if(action==='log_meal')return reply(await logMeal(id,data),201);
 return reply({error:'Unknown action'},400)
 }catch(e){return failure(e)}
}