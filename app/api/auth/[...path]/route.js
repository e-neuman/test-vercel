import {auth} from '../../../../lib/session';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const {GET,POST,PUT,PATCH,DELETE}=auth.handler();