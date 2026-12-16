// 원미지역아동센터 – 네이버 로그인 → Firebase 로그인 연결 서버 (Cloudflare Worker, 무료)
//
// 하는 일: 홈페이지가 보낸 네이버 접근 토큰을 네이버에 직접 물어 확인하고,
//          확인된 네이버 회원에게만 Firebase 로그인 표(커스텀 토큰)를 만들어 줘요.
//
// Cloudflare에 넣어야 하는 비밀 값 (Settings → Variables and Secrets, 유형: Secret)
//   FIREBASE_SA : Firebase 서비스 계정 비공개 키 JSON 파일 내용 전체
//   ※ 이 값은 절대 홈페이지나 채팅에 붙여 넣지 마세요.

const ALLOWED_ORIGINS = ['https://tjdghd1206-wq.github.io', 'http://localhost:5500'];

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin') || '';
    const ok = ALLOWED_ORIGINS.includes(origin);
    const cors = {
      'Access-Control-Allow-Origin': ok ? origin : ALLOWED_ORIGINS[0],
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Vary': 'Origin'
    };
    const json = (obj, status = 200) =>
      new Response(JSON.stringify(obj), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (req.method !== 'POST' || !ok) return json({ error: 'forbidden' }, 403);
    if (!env.FIREBASE_SA) return json({ error: 'not_configured' }, 500);

    let body;
    try { body = await req.json(); } catch { return json({ error: 'bad_request' }, 400); }
    const accessToken = String(body.accessToken || '');
    if (!accessToken || accessToken.length > 1000) return json({ error: 'bad_request' }, 400);

    // 1) 네이버에 토큰이 진짜인지, 누구의 것인지 확인
    const r = await fetch('https://openapi.naver.com/v1/nid/me', { headers: { Authorization: 'Bearer ' + accessToken } });
    const p = await r.json().catch(() => null);
    if (!r.ok || !p || p.resultcode !== '00' || !p.response || !p.response.id) return json({ error: 'naver_invalid' }, 401);
    const nv = p.response;

    // 2) Firebase 커스텀 토큰 만들기 (uid = naver_ + 네이버 고유번호)
    let sa;
    try { sa = JSON.parse(env.FIREBASE_SA); } catch { return json({ error: 'not_configured' }, 500); }
    const uid = 'naver_' + String(nv.id).replace(/[^A-Za-z0-9_-]/g, '');
    const token = await firebaseCustomToken(sa, uid);

    return json({ token, name: nv.name || nv.nickname || '', email: nv.email || '' });
  }
};

/* ---------- Firebase 커스텀 토큰 (RS256 JWT) ---------- */
async function firebaseCustomToken(sa, uid) {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: 'RS256', typ: 'JWT' };
  const payload = {
    iss: sa.client_email,
    sub: sa.client_email,
    aud: 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit',
    iat: now,
    exp: now + 3600,
    uid,
    claims: { provider: 'naver' }
  };
  const enc = obj => b64url(new TextEncoder().encode(JSON.stringify(obj)));
  const data = enc(header) + '.' + enc(payload);
  const key = await crypto.subtle.importKey(
    'pkcs8', pemToDer(sa.private_key),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']
  );
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(data));
  return data + '.' + b64url(new Uint8Array(sig));
}
function pemToDer(pem) {
  const b64 = pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}
function b64url(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
