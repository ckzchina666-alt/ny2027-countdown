const BLOCKED_PATHS = new Set(['/wrangler.toml', '/schema.sql', '/.gitignore']);

function isSensitivePath(pathname) {
  const lower = pathname.toLowerCase();
  if (BLOCKED_PATHS.has(lower)) {
    return true;
  }
  return lower.startsWith('/.env') || lower.startsWith('/.git');
}

export async function onRequest(context) {
  const { request, next } = context;
  const url = new URL(request.url);

  if (isSensitivePath(url.pathname)) {
    return new Response('Not Found', {
      status: 404,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store'
      }
    });
  }

  const res = await next();
  if (!res) {
    return new Response('Not Found', { status: 404 });
  }

  // 复制头部以避免 Cloudflare caches.default 返回不可变 Headers 时抛出 TypeError
  const headers = new Headers(res.headers);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  headers.set('Referrer-Policy', 'no-referrer');
  headers.set('Cross-Origin-Resource-Policy', 'same-origin');

  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers
  });
}
