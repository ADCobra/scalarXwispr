const crypto = require('crypto');

function rateLimit({ windowMs, max, name }) {
  const hits = new Map();
  setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [k, list] of hits) {
      const kept = list.filter(t => t > cutoff);
      kept.length ? hits.set(k, kept) : hits.delete(k);
    }
  }, windowMs).unref();
  return (req, res, next) => {
    const key = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const list = (hits.get(key) || []).filter(t => t > now - windowMs);
    if (list.length >= max) {
      res.set('Retry-After', String(Math.ceil((list[0] + windowMs - now) / 1000)));
      return res.status(429).json({ error: `Too many ${name} requests, please wait a moment` });
    }
    list.push(now);
    hits.set(key, list);
    next();
  };
}

const pin = () => process.env.OFFICER_PIN || '';

function pinOk(given) {
  const want = pin();
  if (!want) return true;
  const a = Buffer.from(String(given || ''));
  const b = Buffer.from(want);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function officerOnly(req, res, next) {
  if (pinOk(req.get('x-officer-pin') || req.query.pin)) return next();
  res.status(401).json({ error: 'Officer PIN required', pinRequired: true });
}

module.exports = { rateLimit, officerOnly, pinOk, pinRequired: () => Boolean(pin()) };
