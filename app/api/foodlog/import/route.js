import {timingSafeEqual} from 'node:crypto';
import {z} from 'zod';
import {ensureSchema} from '../../../../lib/db';
import {byId} from '../../../../lib/nutrients';
export const runtime='nodejs';
export const maxDuration=60;
const food=z.object({fdc_id:z.number().int().positive(),description:z.string().min(1).max(200),data_type:z.literal('sr_legacy_food'),food_category_id:z.number().int().nullable(),food_category:z.string().nullable(),publication_date:z.iso.date(),ndb_number:z.string().nullable(),nutrients:z.record(z.string(),z.number().finite().nonnegative())});
export async function POST(req){
 const token=process.env.FOODLOG_SETUP_TOKEN;
 if(!token)return Response.json({error:'Not found'},{status:404});
 const expected=Buffer.from('Bearer '+token),got=Buffer.from(req.headers.get('authorization')||'');
 if(expected.length!==got.length||!timingSafeEqual(expected,got))return Response.json({error:'Unauthorized'},{status:401});
 try{
 const {foods}=z.object({foods:z.array(food).max(150)}).parse(await req.json());
 if(foods.some(f=>Object.keys(f.nutrients).some(id=>!byId[id])))return Response.json({error:'Invalid nutrient'},{status:400});
 const sql=await ensureSchema();
 if(foods.length)await sql`insert into foodlog.ingredients(owner_id,name_key,name,fdc_id,data_type,food_category_id,food_category,publication_date,ndb_number,nutrients,kcal_per_100g,saturated_fat_per_100g)
 select '@usda','fdc:'||fdc_id,description,fdc_id,data_type,food_category_id,food_category,publication_date,ndb_number,nutrients,(nutrients->>'1008')::numeric,(nutrients->>'1258')::numeric
 from jsonb_to_recordset(${JSON.stringify(foods)}::jsonb) as x(fdc_id integer,description text,data_type text,food_category_id integer,food_category text,publication_date date,ndb_number text,nutrients jsonb)
 on conflict(owner_id,name_key) do update set name=excluded.name,nutrients=excluded.nutrients,kcal_per_100g=excluded.kcal_per_100g,saturated_fat_per_100g=excluded.saturated_fat_per_100g,food_category=excluded.food_category,food_category_id=excluded.food_category_id,publication_date=excluded.publication_date,ndb_number=excluded.ndb_number,data_type=excluded.data_type`;
 const [row]=await sql`select count(*)::int as count from foodlog.ingredients where owner_id='@usda'`;
 return Response.json({accepted:foods.length,count:row.count})
 }catch(e){console.error('USDA import',e.code||e.name);return Response.json({error:'Import failed',code:e.code||e.name},{status:500})}
}