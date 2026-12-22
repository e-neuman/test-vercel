import {issuer} from './auth';
export async function discover(kind){
 const iss=issuer();
 const location=iss+'/.well-known/'+kind;
 try {
  const response=await fetch(location,{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(8000)});
  if(!response.ok)return Response.json({error:'Neon authorization metadata unavailable',upstream_status:response.status},{status:502});
  const data=await response.json();
  if(data.issuer!==iss||!data.authorization_endpoint||!data.token_endpoint||!data.code_challenge_methods_supported?.includes('S256'))return Response.json({error:'Neon authorization metadata invalid or missing PKCE S256'},{status:502});
  return Response.json(data,{headers:{'Cache-Control':'no-store','Access-Control-Allow-Origin':'*'}});
 } catch {return Response.json({error:'Could not fetch Neon authorization metadata'},{status:502})}
}