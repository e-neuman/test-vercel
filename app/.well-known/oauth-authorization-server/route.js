import {discover} from '../../../lib/discovery';
export const dynamic='force-dynamic';
export function GET(){return discover('oauth-authorization-server')}