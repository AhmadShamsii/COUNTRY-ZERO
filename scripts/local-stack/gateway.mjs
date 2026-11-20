// Minimal local API gateway that mimics the routing a hosted Supabase project
// exposes: /auth/v1/* -> Supabase Auth, /rest/v1/* -> PostgREST.
// Local development only. It requires a valid apikey header like Supabase's gateway.
import http from 'node:http';

const PORT = Number(process.env.GATEWAY_PORT ?? 54321);
const AUTH = { host: '127.0.0.1', port: Number(process.env.AUTH_PORT ?? 9999) };
const REST = { host: '127.0.0.1', port: Number(process.env.REST_PORT ?? 3000) };
const KEYS = new Set([process.env.ANON_KEY, process.env.SERVICE_ROLE_KEY].filter(Boolean));

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers':
    'authorization, x-client-info, apikey, content-type, prefer, range, accept-profile, content-profile, x-supabase-api-version, accept',
  'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  'access-control-expose-headers': 'content-range, x-supabase-api-version',
};

const server = http.createServer((req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, CORS);
    return res.end();
  }
  if (req.url === '/__health') {
    res.writeHead(200, { 'content-type': 'text/plain', ...CORS });
    return res.end('ok');
  }
  const url = new URL(req.url ?? '/', 'http://localhost');
  const apikey = req.headers['apikey'] ?? url.searchParams.get('apikey');
  let target;
  let path;
  if (url.pathname.startsWith('/auth/v1/')) {
    target = AUTH;
    path = url.pathname.slice('/auth/v1'.length) + url.search;
  } else if (url.pathname.startsWith('/rest/v1/')) {
    target = REST;
    path = url.pathname.slice('/rest/v1'.length) + url.search;
  } else {
    res.writeHead(404, { 'content-type': 'application/json', ...CORS });
    return res.end(JSON.stringify({ message: 'no route' }));
  }
  // Like Supabase's gateway, links opened from emails and OAuth redirects need no apikey.
  const open = target === AUTH && ['/verify', '/callback', '/authorize'].includes(url.pathname.slice('/auth/v1'.length));
  if (!open && (!apikey || !KEYS.has(String(apikey)))) {
    res.writeHead(401, { 'content-type': 'application/json', ...CORS });
    return res.end(JSON.stringify({ message: 'Invalid API key' }));
  }
  const headers = { ...req.headers, host: `${target.host}:${target.port}` };
  // Like Supabase's gateway: if no user JWT is sent, forward the apikey as the bearer.
  if (!headers.authorization && apikey) headers.authorization = `Bearer ${apikey}`;
  const upstream = http.request({ ...target, method: req.method, path, headers }, (up) => {
    res.writeHead(up.statusCode ?? 502, { ...up.headers, ...CORS });
    up.pipe(res);
  });
  upstream.on('error', () => {
    if (!res.headersSent) res.writeHead(502, { 'content-type': 'application/json', ...CORS });
    res.end(JSON.stringify({ message: 'upstream unavailable' }));
  });
  req.pipe(upstream);
});

server.listen(PORT, '127.0.0.1', () => console.log(`gateway listening on ${PORT}`));
