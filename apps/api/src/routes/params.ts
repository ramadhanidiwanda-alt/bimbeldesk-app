import { notFound } from '../../../../packages/modules/src/errors.js';

const uuidPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** An id parameter that isn't a UUID gets a 404, not a 500 from Postgres. */
export function uuid(value:string):string { if(!uuidPattern.test(value))throw notFound();return value; }
export type IdParams={Params:{id:string}};
