import {timingSafeEqual,randomUUID} from 'node:crypto';
import {addIngredient,logMeal,getDailyLog,editMeal,deleteMeal,deleteMealItem,FoodlogError} from '../../../../lib/foodlog';
import {ensureSchema} from '../../../../lib/db';
export const runtime='nodejs';
export const maxDuration=60;
export async function POST(req){
 const token=process.env.FOODLOG_SETUP_TOKEN;if(!token)return Response.json({error:'Not found'},{status:404});
 const a=Buffer.from('Bearer '+token),b=Buffer.from(req.headers.get('authorization')||'');if(a.length!==b.length||!timingSafeEqual(a,b))return Response.json({error:'Unauthorized'},{status:401});
 let stage='request';const owner='test:'+randomUUID(),other='test:'+randomUUID();
 try{
 stage='schema';const sql=await ensureSchema();try{
 const a=await addIngredient(owner,{name:'Test cooked',food_state:'cooked',nutrients:{'1008':100}}),b=await addIngredient(owner,{name:'Test raw',food_state:'raw',nutrients:{'1008':200}});
 const meal_id=randomUUID();stage='log';await logMeal(owner,{request_id:meal_id,eaten_at:'2026-01-01T12:00:00Z',label:'Test',items:[{ingredient:a.ingredient_id,grams:100,weight_state:'cooked'},{ingredient:a.ingredient_id,grams:50,weight_state:'cooked'}]});
 stage='privacy';let blocked=false;try{await editMeal(other,{meal_id,items:[{line_no:0,grams:20}]})}catch(e){blocked=e instanceof FoodlogError}if(!blocked)throw Error('Cross-user edit');
 stage='mismatch';blocked=false;try{await editMeal(owner,{meal_id,items:[{line_no:0,ingredient:b.ingredient_id,weight_state:'cooked'}]})}catch(e){blocked=e instanceof FoodlogError}if(!blocked)throw Error('Mismatch accepted');
 stage='edit';await editMeal(owner,{meal_id,items:[{line_no:0,ingredient:b.ingredient_id,weight_state:'raw'}]});
 const log=await getDailyLog(owner,{date:'2026-01-01',timezone:'UTC'});if(log.items.length!==2||log.items[0].id!==meal_id||log.items[0].weight_state!=='raw'||log.totals.kcal!==250||log.items[1].weight_state!=='cooked')throw Error('Edit not preserved');
 stage='delete';if((await deleteMeal(other,{meal_id})).status!=='not_found')throw Error('Cross-user delete');
 if((await deleteMealItem(owner,{meal_id,line_no:0})).status!=='deleted')throw Error('Line not deleted');
 if((await deleteMeal(owner,{meal_id})).deleted_items!==1)throw Error('Meal not deleted');
 return Response.json({edit:true,untouched:true,privacy:true,mismatch:true,delete:true});
 }finally{await sql.transaction([sql`delete from foodlog.meals where owner_id=${owner}`,sql`delete from foodlog.ingredients where owner_id=${owner}`,sql`delete from foodlog.preferences where owner_id=${owner}`])}
 }catch(e){console.error('Meal maintenance',stage,e.code||e.name);return Response.json({error:'Operation failed',stage,code:e.code||e.name},{status:500})}
}