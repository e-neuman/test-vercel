import AuthFlow from '../ui';
export const dynamic='force-dynamic';
export default function Consent(){return <AuthFlow mode="consent" issuer={process.env.NEON_AUTH_BASE_URL||''}/>}