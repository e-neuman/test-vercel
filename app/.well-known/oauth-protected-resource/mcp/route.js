import {metadata} from '../../../../lib/auth';
export const dynamic='force-dynamic';
export function GET(){return Response.json(metadata(),{headers:{'Cache-Control':'no-store','Access-Control-Allow-Origin':'*'}})}