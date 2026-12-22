import {createRemoteJWKSet,jwtVerify} from 'jose';
export const resource='https://nutrition-tracker-sable-phi.vercel.app/mcp';
export function issuer(){const url=process.env.NEON_AUTH_BASE_URL;if(!url)throw new Error('Auth not configured');return url.replace(/\/$/,'')}
let keyset, keyIssuer;
export function metadata(){return {resource,authorization_servers:[issuer()],scopes_supported:['openid','profile','email','offline_access'],bearer_methods_supported:['header']}}
export async function verify(request){
 const token=request.headers.get('authorization')?.match(/^Bearer ([^ ]+)$/i)?.[1];if(!token)return null;
 const iss=issuer();if(keyIssuer!==iss){keyset=createRemoteJWKSet(new URL(iss+'/.well-known/jwks.json'));keyIssuer=iss}
 try{const {payload}=await jwtVerify(token,keyset,{issuer:iss,audience:resource,algorithms:['EdDSA'],requiredClaims:['sub','exp']});return typeof payload.sub==='string'&&payload.sub?payload.sub:null}catch{return null}
}
export function unauthorized(){return Response.json({error:'unauthorized'},{status:401,headers:{'WWW-Authenticate':'Bearer resource_metadata="https://nutrition-tracker-sable-phi.vercel.app/.well-known/oauth-protected-resource/mcp"','Cache-Control':'no-store'}})}