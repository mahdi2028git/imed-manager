import { Hono } from 'hono';
import { api } from './services/imed-api.js';

const app = new Hono();
app.onError((error, c) => {
  console.error('IMED_API_ERROR', c.req.path, error);
  return c.json({ error: 'خطای داخلی سرور', code: 'IMED_API_ERROR' }, 500);
});
app.get('/health', c => c.json({ ok: true, app: 'imed-manager', db: Boolean(c.env.DB) }));
app.all('/api/*', c => api(c.req.raw, c.env));
app.notFound(c => c.json({ error: 'Not found' }, 404));

export default app;
