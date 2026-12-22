import AuthFlow from '../auth/ui';
export const dynamic='force-dynamic';
export default function OAuthReturn(){return <AuthFlow mode="login" issuer={process.env.NEON_AUTH_BASE_URL||''}/>}