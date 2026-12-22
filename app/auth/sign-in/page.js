import AuthFlow from '../ui';
export const dynamic='force-dynamic';
export default function SignIn(){return <AuthFlow mode="login" issuer={process.env.NEON_AUTH_BASE_URL||''}/>}