const MAX_LENGTH = 36;
const COOLDOWN_MS = 5000;
const HOURLY_LIMIT = 30;
const BLOCKED_WORDS = ['傻逼', '操你', '妈逼', '草泥马', '滚蛋'];
const EDGE_CACHE_URL = 'https://ny2027-cache.internal/api/danmaku/latest';

let tableEnsured = false;

function jsonResponse(payload, status = 200, cacheControl = 'no-store') {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheControl
    }
  });
}

async function ensureTable(db) {
  if (tableEnsured) return;
  await db
    .prepare(
      'CREATE TABLE IF NOT EXISTS danmaku (id INTEGER PRIMARY KEY AUTOINCREMENT, text TEXT NOT NULL, ip_hash TEXT, created_at INTEGER NOT NULL)'
    )
    .run();
  await db
    .prepare('CREATE INDEX IF NOT EXISTS idx_danmaku_created ON danmaku(created_at DESC)')
    .run();
  await db
    .prepare('CREATE INDEX IF NOT EXISTS idx_danmaku_ip_time ON danmaku(ip_hash, created_at DESC)')
    .run();
  tableEnsured = true;
}

async function hashIp(ip) {
  const data = new TextEncoder().encode('ny2027:' + (ip || 'unknown'));
  const digest = await crypto.subtle.digest('SHA-256', data);
  const bytes = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < 8; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

function getClientIp(request) {
  const cfIp = request.headers.get('CF-Connecting-IP');
  if (cfIp) return cfIp.trim();
  const xff = request.headers.get('X-Forwarded-For');
  if (xff) return xff.split(',')[0].trim();
  return '127.0.0.1';
}

function containsBlockedWord(text) {
  const lower = text.toLowerCase();
  return BLOCKED_WORDS.some((w) => lower.includes(w));
}

export async function onRequestGet(context) {
  const { request, env, waitUntil } = context || {};
  if (!env || !env.DB) {
    return jsonResponse({ ok: false, error: 'DB_NOT_BOUND' }, 503);
  }

  try {
    const url = new URL(request.url);
    const sinceIdRaw = Number(url.searchParams.get('sinceId') || '0');
    const sinceId = Number.isFinite(sinceIdRaw) && sinceIdRaw > 0 ? Math.floor(sinceIdRaw) : 0;

    // 常规公共拉取走 Cloudflare 边缘缓存（s-maxage=5），大幅削减高并发 D1 读取压力
    const edgeCache =
      sinceId === 0 && typeof caches !== 'undefined' && caches.default ? caches.default : null;
    const cacheKey = edgeCache ? new Request(EDGE_CACHE_URL, { method: 'GET' }) : null;

    if (edgeCache && cacheKey) {
      const cached = await edgeCache.match(cacheKey);
      if (cached) {
        return cached;
      }
    }

    await ensureTable(env.DB);

    let rows = [];
    if (sinceId > 0) {
      const res = await env.DB.prepare(
        'SELECT id, text, created_at AS createdAt FROM danmaku WHERE id > ? ORDER BY id ASC LIMIT 50'
      )
        .bind(sinceId)
        .all();
      rows = (res && res.results) || [];
      return jsonResponse(
        {
          ok: true,
          items: rows,
          serverNow: Date.now()
        },
        200,
        'no-store'
      );
    }

    const res = await env.DB.prepare(
      'SELECT id, text, created_at AS createdAt FROM danmaku ORDER BY id DESC LIMIT 60'
    ).all();
    rows = ((res && res.results) || []).slice().reverse();

    const response = jsonResponse(
      {
        ok: true,
        items: rows,
        serverNow: Date.now()
      },
      200,
      'public, max-age=3, s-maxage=5'
    );

    if (edgeCache && cacheKey) {
      const putPromise = edgeCache.put(cacheKey, response.clone()).catch(() => {});
      if (typeof waitUntil === 'function') {
        waitUntil(putPromise);
      } else {
        await putPromise;
      }
    }

    return response;
  } catch (err) {
    return jsonResponse({ ok: false, error: 'INTERNAL_ERROR' }, 500);
  }
}

export async function onRequestPost({ request, env }) {
  if (!env || !env.DB) {
    return jsonResponse({ ok: false, error: 'DB_NOT_BOUND' }, 503);
  }

  let body;
  try {
    body = await request.json();
  } catch (err) {
    return jsonResponse({ ok: false, error: 'INVALID_JSON', reason: '请求格式不正确' }, 400);
  }

  const text = String((body && body.text) || '')
    .trim()
    .replace(/\s+/g, ' ');

  if (!text) {
    return jsonResponse({ ok: false, error: 'EMPTY_TEXT', reason: '请输入新年愿望后再发送' }, 400);
  }
  if (text.length > MAX_LENGTH) {
    return jsonResponse(
      { ok: false, error: 'TOO_LONG', reason: `弹幕请控制在 ${MAX_LENGTH} 字以内` },
      400
    );
  }
  if (containsBlockedWord(text)) {
    return jsonResponse(
      { ok: false, error: 'BLOCKED_WORD', reason: '请发送友善温暖的新年祝福' },
      400
    );
  }

  try {
    await ensureTable(env.DB);
    const now = Date.now();
    const ipHash = await hashIp(getClientIp(request));

    const lastRow = await env.DB.prepare(
      'SELECT created_at AS createdAt FROM danmaku WHERE ip_hash = ? ORDER BY created_at DESC LIMIT 1'
    )
      .bind(ipHash)
      .first();

    if (lastRow && now - Number(lastRow.createdAt) < COOLDOWN_MS) {
      const sec = Math.ceil((COOLDOWN_MS - (now - Number(lastRow.createdAt))) / 1000);
      return jsonResponse(
        { ok: false, error: 'RATE_LIMITED', reason: `发送太快啦，请 ${sec} 秒后再试` },
        429
      );
    }

    const hourRes = await env.DB.prepare(
      'SELECT COUNT(*) AS cnt FROM danmaku WHERE ip_hash = ? AND created_at > ?'
    )
      .bind(ipHash, now - 3600 * 1000)
      .first();

    if (hourRes && Number(hourRes.cnt) >= HOURLY_LIMIT) {
      return jsonResponse(
        { ok: false, error: 'HOURLY_LIMIT', reason: '发送次数已达每小时上限，稍后再许愿吧' },
        429
      );
    }

    const insertRes = await env.DB.prepare(
      'INSERT INTO danmaku (text, ip_hash, created_at) VALUES (?, ?, ?)'
    )
      .bind(text, ipHash, now)
      .run();

    const newId =
      (insertRes && insertRes.meta && insertRes.meta.last_row_id) ||
      (await env.DB.prepare('SELECT last_insert_rowid() AS id').first()).id;

    return jsonResponse(
      {
        ok: true,
        item: {
          id: Number(newId),
          text,
          createdAt: now
        }
      },
      201
    );
  } catch (err) {
    return jsonResponse({ ok: false, error: 'INTERNAL_ERROR', reason: '服务器开小差了，请稍后再试' }, 500);
  }
}
