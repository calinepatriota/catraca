import { createHash, timingSafeEqual } from 'node:crypto';

const digest = (s) => createHash('sha256').update(String(s)).digest();

export default async function (app) {
  await app.register(async (api) => {
    // Autenticação por chave, comparação em tempo constante.
    api.addHook('onRequest', async (req, reply) => {
      const expected = process.env.PARTNER_API_KEY || 'catraca-partner-key-123';
      const got = req.headers['x-api-key'];
      const ok = typeof got === 'string' && timingSafeEqual(digest(got), digest(expected));
      if (!ok) return reply.code(401).send({ error: 'unauthorized' });
    });
  }, { prefix: '/api/partner' });
}
