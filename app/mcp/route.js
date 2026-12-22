import {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js';
import {WebStandardStreamableHTTPServerTransport} from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import {z} from 'zod';
import {ensureSchema} from '../../lib/db';
import {verify,unauthorized} from '../../lib/auth';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const name=z.string().trim().min(1).max(160);
const number=z.number().finite().min(0).max(10000);
const key=s=>s.trim().toLowerCase();
const result=value=>({content:[{type:'text',text:JSON.stringify(value)}]});
const fail=message=>({isError:true,content:[{type:'text',text:message}]});
const safe=fn=>async args=>{try{return await fn(args)}catch{return fail('Foodlog operation failed. No success was confirmed; retry with the same meal request ID.')}};
function createServer(owner){
 const server=new McpServer({name:'Foodlog',version:'1.0.0'});
 server.registerTool('add_ingredient',{title:'Add ingredient',description:'Save a new ingredient or prepared food with known or user-confirmed nutrition per 100 g. Existing ingredients are not overwritten.',inputSchema:{name,kcal_per_100g:number,saturated_fat_per_100g:z.number().finite().min(0).max(100)},annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false}},safe(async a=>{
 const sql=await ensureSchema();await sql`insert into foodlog_ingredients(owner_id,name,name_key,kcal,sat_fat) values(${owner},${a.name},${key(a.name)},${a.kcal_per_100g},${a.saturated_fat_per_100g}) on conflict(owner_id,name_key) do nothing`;
 const [row]=await sql`select name,kcal as kcal_per_100g,sat_fat as saturated_fat_per_100g from foodlog_ingredients where owner_id=${owner} and name_key=${key(a.name)}`;return result(row)
 }));
 server.registerTool('search_ingredients',{title:'Search ingredients',description:'Find previously saved foods by name. Empty query lists up to 50 ingredients.',inputSchema:{query:z.string().max(160)},annotations:{readOnlyHint:true,openWorldHint:false}},safe(async a=>{
 const sql=await ensureSchema();return result(await sql`select name,kcal as kcal_per_100g,sat_fat as saturated_fat_per_100g from foodlog_ingredients where owner_id=${owner} and strpos(name_key,${key(a.query)})>0 order by name limit 50`)
 }));
 server.registerTool('log_meal',{title:'Log meal',description:'Save an eaten meal with date/time and one or more saved foods and gram amounts. Register missing ingredients first. Use the actual time with timezone offset or UTC, and a unique UUID request_id reused only for retries of that same meal. Nutrition is snapshotted.',inputSchema:{request_id:z.string().uuid(),eaten_at:z.iso.datetime({offset:true}),label:name,items:z.array(z.object({ingredient:name,grams:z.number().finite().positive().max(100000)})).min(1).max(50)},annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false}},safe(async a=>{
 const sql=await ensureSchema();const existing=await sql`select id,eaten_at,label from foodlog_meals where owner_id=${owner} and id=${a.request_id}::uuid`;
 if(existing.length)return result({status:'already_logged',meal:existing[0]});
 const input=JSON.stringify(a.items.map((x,i)=>({name_key:key(x.ingredient),grams:x.grams,line_no:i})));
 const missing=await sql`select i.name_key from jsonb_to_recordset(${input}::jsonb) as i(name_key text,grams numeric,line_no int) left join foodlog_ingredients f on f.owner_id=${owner} and f.name_key=i.name_key where f.name_key is null`;
 if(missing.length)return fail('Ingredient not registered: '+missing.map(x=>x.name_key).join(', '));
 const rows=await sql`with inputs as (select * from jsonb_to_recordset(${input}::jsonb) as i(name_key text,grams numeric,line_no int)), meal as (insert into foodlog_meals(owner_id,id,eaten_at,label) values(${owner},${a.request_id}::uuid,${a.eaten_at}::timestamptz,${a.label}) on conflict(owner_id,id) do nothing returning id), saved as (insert into foodlog_items(owner_id,meal_id,line_no,ingredient_name,grams,kcal_per_100g,sat_fat_per_100g) select ${owner},meal.id,i.line_no,f.name,i.grams,f.kcal,f.sat_fat from meal cross join inputs i join foodlog_ingredients f on f.owner_id=${owner} and f.name_key=i.name_key returning grams,kcal_per_100g,sat_fat_per_100g) select count(*)::int as items,round(sum(grams*kcal_per_100g/100),2) as kcal,round(sum(grams*sat_fat_per_100g/100),2) as saturated_fat_g from saved`;
 return result({status:rows[0].items?'logged':'already_logged',meal_id:a.request_id,...rows[0]})
 }));
 server.registerTool('get_daily_log',{title:'Get daily food log',description:'Return meals and totals for a calendar day in the supplied IANA timezone, such as America/Argentina/Buenos_Aires.',inputSchema:{date:z.iso.date(),timezone:z.string().min(1).max(100)},annotations:{readOnlyHint:true,openWorldHint:false}},safe(async a=>{
 try{new Intl.DateTimeFormat('en',{timeZone:a.timezone})}catch{return fail('Invalid IANA timezone.')}
 const sql=await ensureSchema();const items=await sql`select m.id,m.label,m.eaten_at,i.ingredient_name,i.grams,round(i.grams*i.kcal_per_100g/100,2) as kcal,round(i.grams*i.sat_fat_per_100g/100,2) as saturated_fat_g from foodlog_meals m join foodlog_items i on i.owner_id=m.owner_id and i.meal_id=m.id where m.owner_id=${owner} and (m.eaten_at at time zone ${a.timezone})::date=${a.date}::date order by m.eaten_at,i.line_no`;
 return result({date:a.date,timezone:a.timezone,items,totals:{kcal:Math.round(items.reduce((s,i)=>s+Number(i.kcal),0)*100)/100,saturated_fat_g:Math.round(items.reduce((s,i)=>s+Number(i.saturated_fat_g),0)*100)/100}})
 }));
 return server;
}
export async function POST(request){
 const owner=await verify(request);if(!owner)return unauthorized();
 const server=createServer(owner);const transport=new WebStandardStreamableHTTPServerTransport({sessionIdGenerator:undefined,enableJsonResponse:true});
 await server.connect(transport);return transport.handleRequest(request);
}
export async function GET(request){if(!await verify(request))return unauthorized();return new Response(null,{status:405,headers:{Allow:'POST'}})}
export const DELETE=GET;
