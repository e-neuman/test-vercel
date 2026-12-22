import {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js';
import {WebStandardStreamableHTTPServerTransport} from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import {z} from 'zod';
import {nutrients} from '../../lib/nutrients';
import {verify,unauthorized} from '../../lib/auth';
import {ingredientShape,recipeShape,mealShape,dateShape,addIngredient,addRecipe,searchIngredients,logMeal,getDailyLog,FoodlogError} from '../../lib/foodlog';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const result=value=>({content:[{type:'text',text:JSON.stringify(value)}]});
const safe=fn=>async a=>{try{return result(await fn(a))}catch(e){return {isError:true,content:[{type:'text',text:e instanceof FoodlogError?e.message:'Foodlog operation failed; no success confirmed. Retry a meal with the same request ID.'}]}}};
function serverFor(owner){
 const server=new McpServer({name:'Foodlog',version:'1.2.0'});
 server.registerTool('add_ingredient',{title:'Add ingredient',description:'Register a custom food with known or user-confirmed nutrients per 100g. Use list_nutrients to find nutrient IDs and units. Supply a nutrient ID to amount mapping using USDA units, or legacy kcal and saturated fat fields. Omit unknown values; existing foods are not overwritten.',inputSchema:ingredientShape,annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false}},safe(a=>addIngredient(owner,a)));
 server.registerTool('add_recipe',{title:'Save reusable recipe',description:'Combine registered foods using their ingredient_id and gram amounts. The final prepared weight in grams is required. Nutrient values are computed per 100g; unknown values are omitted. Saved recipes are private and reusable as ingredients.',inputSchema:recipeShape,annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false}},safe(a=>addRecipe(owner,a)));
 server.registerTool('list_nutrients',{title:'List nutrient definitions',description:'Find supported USDA nutrient IDs, names and units for manual foods and daily tracking.',inputSchema:{query:z.string().max(160).optional()},annotations:{readOnlyHint:true,openWorldHint:false}},safe(a=>nutrients.filter(n=>!a.query||n.id===a.query||n.name.toLowerCase().includes(a.query.toLowerCase()))));
 server.registerTool('search_ingredients',{title:'Search ingredients',description:'Search shared USDA foods and private ingredients. Use ingredient_id from the results when logging; results include USDA nutrient IDs and per-100g amounts.',inputSchema:{query:z.string().max(160),custom_only:z.boolean().optional()},annotations:{readOnlyHint:true,openWorldHint:false}},safe(a=>searchIngredients(owner,a.query,40,a.custom_only??false)));
 server.registerTool('log_meal',{title:'Log meal',description:'Log a meal using the ingredient_id returned by search_ingredients and gram amounts. Use actual date/time with UTC or a timezone offset, and a fresh UUID for request_id (reuse it only on retry). Nutrition values are snapshotted.',inputSchema:mealShape,annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false}},safe(a=>logMeal(owner,a)));
 server.registerTool('get_daily_log',{title:'Get daily food log',description:'Get meals and nutrient totals for a local calendar date and IANA timezone; missing values are counted, not assumed zero.',inputSchema:dateShape,annotations:{readOnlyHint:true,openWorldHint:false}},safe(a=>getDailyLog(owner,a)));
 return server;
}
export async function POST(request){const owner=await verify(request);if(!owner)return unauthorized();const server=serverFor(owner);const transport=new WebStandardStreamableHTTPServerTransport({sessionIdGenerator:undefined,enableJsonResponse:true});await server.connect(transport);return transport.handleRequest(request)}
export async function GET(request){if(!await verify(request))return unauthorized();return new Response(null,{status:405,headers:{Allow:'POST'}})}
export const DELETE=GET;
