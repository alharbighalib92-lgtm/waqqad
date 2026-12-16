// Public catalog (Visitor mode): approved stores, their products and reviews. No login,
// no personal data: reviewers are shown by first name only.
import { z } from 'zod';
import { notFound } from '../../lib/errors.js';
import { parse, uuidParam, pagination } from '../../lib/validate.js';

const publicStore = (s) => ({
  id: s.id,
  name: s.name,
  description: s.description,
  city: s.city,
  logo_url: s.logo_media_id ? `/v1/media/${s.logo_media_id}` : null,
  featured: Boolean(s.featured_until && new Date(s.featured_until) > new Date()),
  rating: s.rating_avg === null || s.rating_avg === undefined ? null : Number(Number(s.rating_avg).toFixed(1)),
  reviews_count: s.reviews_count ?? 0,
});
export const publicProduct = (p) => ({
  id: p.id,
  store_id: p.store_id,
  name: p.name,
  fabric_type: p.fabric_type,
  color: p.color,
  collar_type: p.collar_type,
  cuff_type: p.cuff_type,
  description: p.description,
  tailoring_days: p.tailoring_days,
  price_halalas: p.price_halalas,
  images: (p.image_ids ?? []).map((id) => `/v1/media/${id}`),
});

const STORE_SELECT = `
  SELECT s.*, r.avg AS rating_avg, COALESCE(r.n, 0)::int AS reviews_count FROM stores s
  LEFT JOIN (SELECT store_id, avg(rating) AS avg, count(*) AS n FROM reviews WHERE NOT hidden GROUP BY store_id) r ON r.store_id = s.id`;

export async function catalogRoutes(app, { db, storage }) {
  app.get('/v1/catalog/stores', async (req) => {
    const q = parse(pagination.extend({ q: z.string().trim().max(60).optional(), city: z.string().trim().max(60).optional() }), req.query);
    const { rows } = await db.query(
      `${STORE_SELECT}
        WHERE s.status = 'approved'
          AND ($1::text IS NULL OR s.name ILIKE '%' || $1 || '%' OR s.description ILIKE '%' || $1 || '%')
          AND ($2::text IS NULL OR s.city ILIKE $2)
        ORDER BY (s.featured_until > now()) IS TRUE DESC, r.avg DESC NULLS LAST, s.name
        LIMIT $3 OFFSET $4`,
      [q.q || null, q.city || null, q.limit, q.offset],
    );
    return { stores: rows.map(publicStore) };
  });

  app.get('/v1/catalog/stores/:id', async (req) => {
    const s = (await db.query(`${STORE_SELECT} WHERE s.id = $1 AND s.status = 'approved'`, [uuidParam(req.params.id, 'Store')])).rows[0];
    if (!s) throw notFound('Store');
    return publicStore(s);
  });

  app.get('/v1/catalog/stores/:id/products', async (req) => {
    const id = uuidParam(req.params.id, 'Store');
    const { rows } = await db.query(
      `SELECT p.* FROM products p JOIN stores s ON s.id = p.store_id WHERE p.store_id = $1 AND s.status = 'approved' AND p.active ORDER BY p.created_at DESC`,
      [id],
    );
    return { products: rows.map(publicProduct) };
  });

  app.get('/v1/catalog/products/:id', async (req) => {
    const p = (await db.query(
      `SELECT p.* FROM products p JOIN stores s ON s.id = p.store_id WHERE p.id = $1 AND s.status = 'approved' AND p.active`,
      [uuidParam(req.params.id, 'Product')],
    )).rows[0];
    if (!p) throw notFound('Product');
    return publicProduct(p);
  });

  app.get('/v1/catalog/stores/:id/reviews', async (req) => {
    const id = uuidParam(req.params.id, 'Store');
    const { rows } = await db.query(
      `SELECT r.rating, r.comment, r.created_at, split_part(u.full_name, ' ', 1) AS first_name
         FROM reviews r JOIN users u ON u.id = r.customer_id JOIN stores s ON s.id = r.store_id
        WHERE r.store_id = $1 AND NOT r.hidden AND s.status = 'approved' ORDER BY r.created_at DESC LIMIT 50`,
      [id],
    );
    return { reviews: rows };
  });

  // Product images and store logos of approved stores only.
  app.get('/v1/media/:id', async (req, reply) => {
    const m = (await db.query(
      `SELECT m.* FROM media m JOIN stores s ON s.id = m.store_id WHERE m.id = $1 AND s.status = 'approved'`,
      [uuidParam(req.params.id, 'Image')],
    )).rows[0];
    if (!m) throw notFound('Image');
    return reply.header('Content-Type', m.mime).header('Cache-Control', 'public, max-age=86400').header('X-Content-Type-Options', 'nosniff')
      .send(await storage.get(m.storage_key));
  });
}
