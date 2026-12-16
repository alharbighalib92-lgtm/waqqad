import { z } from 'zod';
import { badRequest, notFound } from './errors.js';

export function parse(schema, data) {
  const r = schema.safeParse(data ?? {});
  if (!r.success) throw badRequest('validation_error', 'Invalid request', z.flattenError(r.error).fieldErrors);
  return r.data;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const isUuid = (v) => typeof v === 'string' && UUID.test(v);
// Route ids: anything malformed is simply "not found".
export function uuidParam(v, what) {
  if (!isUuid(v)) throw notFound(what);
  return v;
}

export const pagination = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).max(100000).default(0),
});
