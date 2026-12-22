import {timingSafeEqual} from 'node:crypto';
import {ensureSchema} from '../../../../lib/db';
export const dynamic='force-dynamic';
export const runtime='nodejs';
export async function POST(request){
 const expected=process.env.FOODLOG_SETUP_TOKEN,provided=request.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1];
 if(!expected||!provided||Buffer.byteLength(expected)!==Buffer.byteLength(provided)||!timingSafeEqual(Buffer.from(expected),Buffer.from(provided)))return Response.json({error:'Unauthorized'},{status:401});
 try{const sql=await ensureSchema();const tables=await sql`select tablename from pg_tables where schemaname='foodlog' and tablename in ('ingredients','meals') order by tablename`;return Response.json({tables:tables.map(x=>x.tablename),ready:tables.length===2},{headers:{'Cache-Control':'no-store'}})}catch(e){return Response.json({error:'Schema initialization failed',code:typeof e.code==='string'?e.code:'unknown'},{status:500})}
}