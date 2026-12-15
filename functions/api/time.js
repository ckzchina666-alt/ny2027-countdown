const TARGET_TS = 1798732800000; // 2027-01-01T00:00:00+08:00

export async function onRequestGet() {
  return new Response(
    JSON.stringify({
      ok: true,
      now: Date.now(),
      target: TARGET_TS,
      timezone: 'Asia/Shanghai'
    }),
    {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store'
      }
    }
  );
}
