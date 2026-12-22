import {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js';
import {WebStandardStreamableHTTPServerTransport} from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import {z} from 'zod';
import {verify,unauthorized} from '../../lib/auth';
import {ingredientShape,mealShape,dateShape,addIngredient,searchIngredients,logMeal,getDailyLog,FoodlogError} from '../../lib/foodlog';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const result=value=>({content:[{type:'text',text:JSON.stringify(value)}]});
const safe=fn=>async a=>{try{return result(await fn(a))}catch(e){return {isError:true,content:[{type:'text',text:e instanceof FoodlogError?e.message:'Foodlog operation failed; no success confirmed. Retry a meal with the same request ID.'}]}}};
function serverFor(owner){
 const server=new McpServer({name:'Foodlog',version:'1.1.0'});
 server.registerTool('add_ingredient',{title:'Add ingredient',description:'Register an ingredient or prepared food with known or user-confirmed nutrition per 100g. Existing values are not overwritten.',inputSchema:ingredientShape,annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false}},safe(a=>addIngredient(owner,a)));
 server.registerTool('search_ingredients',{title:'Search ingredients',description:'Search shared USDA foods and private ingredients. Use ingredient_id from the results when logging; results include USDA nutrient IDs and per-100g amounts.',inputSchema:{query:z.string().max(160)},annotations:{readOnlyHint:true,openWorldHint:false}},safe(a=>searchIngredients(owner,a.query)));
 server.registerTool('log_meal',{title:'Log meal',description:'Log a meal using the ingredient_id returned by search_ingredients and gram amounts. Use actual date/time with UTC or a timezone offset, and a fresh UUID for request_id (reuse it only on retry). Nutrition values are snapshotted.',inputSchema:mealShape,annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false}},safe(a=>logMeal(owner,a)));
 server.registerTool('get_daily_log',{title:'Get daily food log',description:'Get meals and nutrient totals for a local calendar date and IANA timezone; missing values are counted, not assumed zero.',inputSchema:dateShape,annotations:{readOnlyHint:true,openWorldHint:false}},safe(a=>getDailyLog(owner,a)));
 return server;
}
export async function POST(request){const owner=await verify(request);if(!owner)return unauthorized();const server=serverFor(owner);const transport=new WebStandardStreamableHTTPServerTransport({sessionIdGenerator:undefined,enableJsonResponse:true});await server.connect(transport);return transport.handleRequest(request)}
export async function GET(request){if(!await verify(request))return unauthorized();return new Response(null,{status:405,headers:{Allow:'POST'}})}
export const DELETE=GET;
