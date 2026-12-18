import crypto from 'node:crypto';
import { HttpError } from './errors.js';

export const SESSION_COOKIE = 'wpc_session';
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;

/** Comparação em tempo constante, inclusive para tamanhos diferentes. */
export function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function parseCookies(header = '') {
  return Object.fromEntries(
    header.split(';').map((p) => p.trim()).filter(Boolean).map((p) => {
      const i = p.indexOf('=');
      return [p.slice(0, i), decodeURIComponent(p.slice(i + 1))];
    }),
  );
}

/** Sessão stateless: payload base64url + HMAC-SHA256, em cookie HttpOnly/SameSite=Strict. */
export function createAuth(config) {
  const sign = (data) => crypto.createHmac('sha256', config.sessionSecret).update(data).digest('base64url');

  function issue(email, extra = {}) {
    const data = Buffer.from(JSON.stringify({ sub: email, ...extra, exp: Date.now() + SESSION_TTL_MS })).toString('base64url');
    return `${data}.${sign(data)}`;
  }

  function verify(token) {
    if (!token || !token.includes('.')) return null;
    const [data, sig] = token.split('.');
    if (!safeEqual(sig, sign(data))) return null;
    try {
      const payload = JSON.parse(Buffer.from(data, 'base64url').toString());
      return payload.exp > Date.now() ? payload : null;
    } catch {
      return null;
    }
  }

  const sessionFrom = (req) => verify(parseCookies(req.headers.cookie)[SESSION_COOKIE]);
  const apiKeyValid = (req) => !!config.eventsApiKey && !!req.get('x-api-key') && safeEqual(req.get('x-api-key'), config.eventsApiKey);

  return {
    checkCredentials: (email, password) =>
      safeEqual(String(email).toLowerCase(), config.adminEmail.toLowerCase()) & safeEqual(password, config.adminPassword),
    setSession(res, email, extra) {
      res.cookie(SESSION_COOKIE, issue(email, extra), {
        httpOnly: true,
        sameSite: 'strict',
        secure: config.secureCookies ?? false,
        maxAge: SESSION_TTL_MS,
        path: '/',
      });
    },
    clearSession: (res) => res.clearCookie(SESSION_COOKIE, { path: '/', httpOnly: true, sameSite: 'strict', secure: config.secureCookies ?? false }),
    sessionFrom,
    requireSession(req, _res, next) {
      req.session = sessionFrom(req);
      if (!req.session) throw new HttpError(401, 'Sessão inválida ou expirada');
      next();
    },
    requireSessionOrApiKey(req, _res, next) {
      if (apiKeyValid(req)) {
        req.authKind = 'api_key';
        return next();
      }
      req.session = sessionFrom(req);
      if (!req.session) throw new HttpError(401, 'Autenticação necessária (sessão ou X-Api-Key)');
      req.authKind = 'session';
      next();
    },
  };
}
