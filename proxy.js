import {NextResponse} from 'next/server';
import {auth} from './lib/session';
const exchange=auth.middleware({loginUrl:'/auth/sign-in'});
export default function proxy(request){
 if(request.nextUrl.searchParams.has('neon_auth_session_verifier'))return exchange(request);
 return NextResponse.next();
}
export const config={matcher:['/','/oauth-return']};