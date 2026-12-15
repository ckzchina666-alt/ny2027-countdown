const MAX_LENGTH = 36;
const MAX_BODY_BYTES = 1024;
const COOLDOWN_MS = 5000;
const DUPLICATE_WINDOW_MS = 120000;
const HOURLY_LIMIT = 30;
const BLOCKED_WORDS = [
  '傻逼',
  '操你',
  '妈逼',
  '草泥马',
  '滚蛋',
  '色情',
  '黄网',
  '裸聊',
  '约炮',
  '博彩',
  '菠菜',
  '网赌',
  '赌场',
  '葡京',
  '威尼斯人',
  '加微',
  '加v',
  'v信',
  'vx',
  '微信号',
  'qq群',
  '刷单',
  '代刷',
  '兼职日结',
  '成人视频',
  '嫖娼',
  '卖淫',
  '迷药'
];
const EDGE_CACHE_URL = 'https://ny2027-cache.internal/api/danmaku/latest';
const INVISIBLE_CHAR_RE = /[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;
const HTML_SCRIPT_RE = /<[^>]*>|<script|javascript:|vbscript:|data:text\/html|on[a-z]+\s*=/i;
const URL_DOMAIN_RE =
  /https?:\/\/|www\.|[a-z0-9-]+\.(?:com|cn|net|org|vip|top|xyz|cc|tv|me|app|io|icu|buzz|shop|site|club|live|fun|hk|tw)(?:[^a-z0-9]|$)|点(?:com|cn|net|org|vip|top|xyz|cc|tv|icu)/i;

let tableEnsured = false;

function jsonResponse(payload, status = 200, cacheControl = 'no-store', extraHeaders = null) {
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': cacheControl
  };
  if (extraHeaders) {
    Object.assign(headers, extraHeaders);
  }
  return new Response(JSON.stringify(payload), {
    status,
    headers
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

async function hashIp(ip, env) {
  const salt = env && env.IP_HASH_SALT ? String(env.IP_HASH_SALT) : 'ny2027:';
  const data = new TextEncoder().encode(salt + (ip || 'unknown'));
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

function sanitizeInputText(raw) {
  return String(raw || '')
    .replace(INVISIBLE_CHAR_RE, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function toHalfWidthLower(text) {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code === 0x3000) {
      out += ' ';
    } else if (code >= 0xff01 && code <= 0xff5e) {
      out += String.fromCharCode(code - 0xfee0);
    } else {
      out += text[i];
    }
  }
  return out.toLowerCase();
}

function inspectContentRisk(text) {
  const normalized = toHalfWidthLower(text);
  const compact = normalized.replace(/[\s\-_*~|/\\·•]+/g, '');

  if (HTML_SCRIPT_RE.test(normalized) || HTML_SCRIPT_RE.test(compact)) {
    return '请勿包含网页标签或脚本内容';
  }
  if (URL_DOMAIN_RE.test(normalized) || URL_DOMAIN_RE.test(compact)) {
    return '请勿在弹幕中发送网址或推广链接';
  }
  if (BLOCKED_WORDS.some((w) => normalized.includes(w) || compact.includes(w))) {
    return '请发送友善温暖的新年祝福';
  }
  return null;
}

function isSameOriginRequest(request) {
  const secFetchSite = (request.headers.get('Sec-Fetch-Site') || '').trim().toLowerCase();
  if (secFetchSite === 'cross-site') {
    return false;
  }

  let expectedOrigin;
  try {
    expectedOrigin = new URL(request.url).origin;
  } catch (err) {
    return false;
  }

  const origin = request.headers.get('Origin');
  if (origin !== null) {
    return origin.trim() === expectedOrigin;
  }

  const referer = request.headers.get('Referer');
  if (referer !== null) {
    try {
      return new URL(referer).origin === expectedOrigin;
    } catch (err) {
      return false;
    }
  }

  return true;
}

export async function onRequestOptions() {
  return jsonResponse(
    { ok: false, error: 'METHOD_NOT_ALLOWED', reason: '不支持的请求方法' },
    405,
    'no-store',
    { Allow: 'GET, POST' }
  );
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
  if (env && String(env.DANMAKU_READONLY || '').trim() === '1') {
    return jsonResponse(
      { ok: false, error: 'READONLY_MODE', reason: '当前为只读观赏模式，稍后再开放发弹幕' },
      503
    );
  }

  if (!isSameOriginRequest(request)) {
    return jsonResponse(
      { ok: false, error: 'FORBIDDEN_ORIGIN', reason: '请求来源不受支持' },
      403
    );
  }

  const contentType = (request.headers.get('Content-Type') || '').toLowerCase();
  if (!contentType.includes('application/json')) {
    return jsonResponse(
      { ok: false, error: 'UNSUPPORTED_MEDIA_TYPE', reason: '请求类型不受支持' },
      415
    );
  }

  const contentLength = Number(request.headers.get('Content-Length') || '0');
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return jsonResponse(
      { ok: false, error: 'PAYLOAD_TOO_LARGE', reason: '请求内容过大' },
      413
    );
  }

  let rawBody;
  try {
    rawBody = await request.text();
  } catch (err) {
    return jsonResponse({ ok: false, error: 'INVALID_JSON', reason: '请求格式不正确' }, 400);
  }

  if (new TextEncoder().encode(rawBody).length > MAX_BODY_BYTES) {
    return jsonResponse(
      { ok: false, error: 'PAYLOAD_TOO_LARGE', reason: '请求内容过大' },
      413
    );
  }

  let body;
  try {
    body = JSON.parse(rawBody);
  } catch (err) {
    return jsonResponse({ ok: false, error: 'INVALID_JSON', reason: '请求格式不正确' }, 400);
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return jsonResponse({ ok: false, error: 'INVALID_JSON', reason: '请求格式不正确' }, 400);
  }

  if (typeof body.website === 'string' && body.website.trim() !== '') {
    return jsonResponse({ ok: false, error: 'INVALID_REQUEST', reason: '提交校验未通过' }, 400);
  }

  const text = sanitizeInputText(body.text);

  if (!text) {
    return jsonResponse({ ok: false, error: 'EMPTY_TEXT', reason: '请输入新年愿望后再发送' }, 400);
  }
  if (text.length > MAX_LENGTH) {
    return jsonResponse(
      { ok: false, error: 'TOO_LONG', reason: `弹幕请控制在 ${MAX_LENGTH} 字以内` },
      400
    );
  }

  const riskReason = inspectContentRisk(text);
  if (riskReason) {
    return jsonResponse({ ok: false, error: 'BLOCKED_WORD', reason: riskReason }, 400);
  }

  if (!env || !env.DB) {
    return jsonResponse({ ok: false, error: 'DB_NOT_BOUND' }, 503);
  }

  try {
    await ensureTable(env.DB);
    const now = Date.now();
    const ipHash = await hashIp(getClientIp(request), env);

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

    const dupRow = await env.DB.prepare(
      'SELECT id FROM danmaku WHERE ip_hash = ? AND text = ? AND created_at > ? LIMIT 1'
    )
      .bind(ipHash, text, now - DUPLICATE_WINDOW_MS)
      .first();

    if (dupRow) {
      return jsonResponse(
        { ok: false, error: 'DUPLICATE_TEXT', reason: '这条祝福刚刚发过啦，换一句新愿望吧' },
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
