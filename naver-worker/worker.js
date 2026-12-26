// 원미지역아동센터 – 네이버 로그인 → Firebase 로그인 연결 서버 (Cloudflare Worker, 무료)
//
// 하는 일: 홈페이지가 보낸 네이버 교환권(code)을 Client Secret으로 토큰으로 바꿔 네이버에 직접 물어 확인하고,
//          확인된 네이버 회원에게만 Firebase 로그인 표(커스텀 토큰)를 만들어 줘요.
//
// Cloudflare에 넣어야 하는 비밀 값 (Settings → Variables and Secrets, 유형: Secret)
//   FIREBASE_SA : Firebase 서비스 계정 비공개 키 JSON 파일 내용 전체
//   NAVER_SECRET : 네이버 개발자센터 → 내 애플리케이션의 Client Secret
//   ※ 이 값들은 절대 홈페이지나 채팅에 붙여 넣지 마세요.

const ALLOWED_ORIGINS = ['https://tjdghd1206-wq.github.io', 'https://www.wonmionnuri.org', 'https://wonmionnuri.org', 'http://localhost:5500'];
const NAVER_CLIENT_ID = '8vnbPe4VqrHnyN6fo2Yn';   // 공개돼도 되는 값 (홈페이지 fb.js와 같아요)
const ALLOW_OLD_TOKEN = false;                    // 예전 방식(토큰 직접 보내기): 막음 (다른 사이트용 토큰을 쓸 수 있어서)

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

    // 관리자 기능: 로그인 계정 목록·삭제·아이디 바꾸기·임시 비밀번호 (관리자만)
    if (body.action === 'admin') {
      let sa;
      try { sa = JSON.parse(env.FIREBASE_SA); } catch { return json({ error: 'not_configured' }, 500); }
      try { return json(await adminAction(sa, body)); }
      catch (e) { return json({ error: String(e.message || e) }, e.status || 500); }
    }

    // 구글 사용 허가는 네이버 확인을 기다리는 동안 미리 받아 둬요 (한 번 받으면 서버가 기억해서 다시 써요)
    let sa;
    try { sa = JSON.parse(env.FIREBASE_SA); } catch { return json({ error: 'not_configured' }, 500); }
    const warm = body.code ? googleAccessToken(sa).catch(() => {}) : null;

    // 0) 네이버 접근 토큰 얻기
    //    새 방식(권장): 홈페이지가 받은 한 번용 교환권(code)을 우리 Client Secret으로 네이버에서 토큰으로 바꿔요.
    //    → 다른 사이트용으로 발급된 토큰은 여기서 쓸 수 없어요.
    //    예전 방식(accessToken 직접 보내기)은 홈페이지가 새 방식으로 바뀌는 동안만 받아요.
    let accessToken = '';
    if (body.code) {
      if (!env.NAVER_SECRET) return json({ error: 'naver_not_configured' }, 500);
      const code = String(body.code), state = String(body.state || '');
      if (code.length > 500 || state.length > 200) return json({ error: 'bad_request' }, 400);
      const tr = await fetch('https://nid.naver.com/oauth2.0/token?grant_type=authorization_code'
        + '&client_id=' + encodeURIComponent(NAVER_CLIENT_ID)
        + '&client_secret=' + encodeURIComponent(env.NAVER_SECRET)
        + '&code=' + encodeURIComponent(code) + '&state=' + encodeURIComponent(state));
      const td = await tr.json().catch(() => null);
      if (!tr.ok || !td || !td.access_token) return json({ error: 'naver_invalid' }, 401);
      accessToken = td.access_token;
    } else if (ALLOW_OLD_TOKEN) {
      accessToken = String(body.accessToken || '');
    }
    if (!accessToken || accessToken.length > 1000) return json({ error: 'bad_request' }, 400);

    // 1) 네이버에 토큰이 진짜인지, 누구의 것인지 확인
    const r = await fetch('https://openapi.naver.com/v1/nid/me', { headers: { Authorization: 'Bearer ' + accessToken } });
    const p = await r.json().catch(() => null);
    if (!r.ok || !p || p.resultcode !== '00' || !p.response || !p.response.id) return json({ error: 'naver_invalid' }, 401);
    const nv = p.response;

    // 2) Firebase 커스텀 토큰 만들기 (uid = naver_ + 네이버 고유번호)
    const uid = 'naver_' + String(nv.id).replace(/[^A-Za-z0-9_-]/g, '');
    const token = await firebaseCustomToken(sa, uid);

    // 3) Firebase 콘솔 '식별자' 칸에 누군지 보이게: 로그인 계정에 네이버 이메일·이름 적기 (실패해도 로그인은 계속)
    try { await warm; await labelNaverUser(sa, uid, (nv.email || '').toLowerCase(), nv.name || nv.nickname || ''); } catch (e) {}

    // 가입 칸을 미리 채울 정보 (여기에는 저장하지 않아요): 성별, 생년월일(출생연도+생일), 휴대전화번호
    const birth = `${nv.birthyear || ''}-${nv.birthday || ''}`;
    return json({
      token, name: nv.name || nv.nickname || '', email: nv.email || '',
      gender: { M: '남', F: '여' }[nv.gender] || '',
      birth: /^\d{4}-\d{2}-\d{2}$/.test(birth) ? birth : '',
      phone: String(nv.mobile || '').replace(/\D/g, '')
    });
  }
};

/* ---------- 관리자 기능 ---------- */
const API_KEY = 'AIzaSyBpBkHUbL16yrIX4UQibIavhLmZlLU7nqI';   // 홈페이지에도 공개된 값
const ID_DOMAIN = 'id.wonmi-center.firebaseapp.com';         // 아이디 가입 계정의 로그인 주소 (아이디@이 주소)
function fail(msg, status) { const e = new Error(msg); e.status = status; return e; }

async function adminAction(sa, body) {
  // 1) 요청한 사람이 누구인지: 홈페이지 로그인 표(ID 토큰)를 Google에 직접 확인
  const idToken = String(body.idToken || '');
  if (!idToken || idToken.length > 5000) throw fail('login_required', 401);
  const lr = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + API_KEY, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Referer: 'https://tjdghd1206-wq.github.io/' }, body: JSON.stringify({ idToken })
  });
  const lu = (await lr.json().catch(() => ({}))).users?.[0];
  if (!lr.ok || !lu) throw fail('login_required', 401);

  // 2) 관리자인지: 최고 관리자 목록 또는 '홈페이지 관리' 권한을 받은 승인된 센터장·선생님
  const token = await googleAccessToken(sa);
  const fs = path => fetch(`https://firestore.googleapis.com/v1/projects/${sa.project_id}/databases/(default)/documents/${path}`,
    { headers: { Authorization: 'Bearer ' + token } }).then(r => r.ok ? r.json() : null);
  const [admins, me] = await Promise.all([fs('config/admins'), fs('users/' + lu.localId)]);
  const emails = (admins?.fields?.emails?.arrayValue?.values || []).map(v => v.stringValue);
  const owner = lu.emailVerified && emails.includes((lu.email || '').toLowerCase());
  const f = me?.fields || {};
  const staffAdmin = f.status?.stringValue === 'approved' && f.admin?.booleanValue === true && ['센터장', '선생님'].includes(f.type?.stringValue);
  if (!owner && !staffAdmin) throw fail('not_admin', 403);

  const idt = (op, payload) => fetch(`https://identitytoolkit.googleapis.com/v1/projects/${sa.project_id}/accounts${op}`, {
    method: payload ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: payload ? JSON.stringify(payload) : undefined
  }).then(async r => { const d = await r.json().catch(() => ({})); if (!r.ok) throw fail(d.error?.message || 'auth_error', 400); return d; });

  const uid = String(body.uid || '');

  // 3) 최고 관리자 계정 보호: 비밀번호·아이디는 본인만 바꾸고, 다른 관리자는 손댈 수 없어요
  const ownerEmails = emails.map(e => String(e || '').toLowerCase());
  const isOwnerEmail = e => ownerEmails.includes(String(e || '').trim().toLowerCase());
  if (['delete', 'setLoginId', 'label', 'setPassword'].includes(body.op) && uid) {
    if (!ownerEmails.length) throw fail('owner_check_failed', 503);   // 최고 관리자 목록을 못 읽었으면 바꾸지 않아요
    const target = (await idt(':lookup', { localId: [uid] })).users?.[0];
    const self = owner && uid === lu.localId;
    if (target && isOwnerEmail(target.email) && !self) throw fail('owner_protected', 403);
    // 다른 계정에 최고 관리자의 이메일을 붙이는 것도 막아요
    if (((body.op === 'setLoginId' && isOwnerEmail(body.loginId)) || (body.op === 'label' && isOwnerEmail(body.email))) && !self) throw fail('owner_protected', 403);
  }

  switch (body.op) {
    case 'list': {   // 로그인 계정 목록 (가입 정보가 없는 계정을 찾을 때)
      const d = await idt(':batchGet?maxResults=1000');
      return { users: (d.users || []).map(u => ({ uid: u.localId, email: u.email || '', created: +u.createdAt || 0, lastLogin: +u.lastLoginAt || 0 })) };
    }
    case 'delete': {   // 로그인 계정 지우기 (자기 자신은 못 지워요)
      if (!uid) throw fail('bad_request', 400);
      if (uid === lu.localId) throw fail('cannot_delete_self', 400);
      await idt(':delete', { localId: uid });
      return { ok: true };
    }
    case 'setLoginId': {   // 로그인 아이디(또는 예전 방식 이메일) 바꾸기
      const id = String(body.loginId || '').trim().toLowerCase();
      const okId = /^[a-z0-9][a-z0-9._-]{3,19}$/.test(id), okEmail = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(id);
      if (!uid || !(okId || okEmail)) throw fail('bad_login_id', 400);
      await idt(':update', { localId: uid, email: okId ? id + '@' + ID_DOMAIN : id });
      return { ok: true };
    }
    case 'label': {   // 네이버 로그인 계정에 홈페이지 회원 정보의 이메일·이름 적기 (콘솔 '식별자'에 보이게)
      if (!uid.startsWith('naver_')) throw fail('bad_request', 400);
      const email = String(body.email || '').trim().toLowerCase();
      if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw fail('bad_request', 400);
      await labelNaverUser(sa, uid, email, String(body.name || ''));
      return { ok: true };
    }
    case 'setPassword': {   // 임시 비밀번호로 바꾸기 (비밀번호를 잊은 회원)
      const pw = String(body.password || '');
      if (!uid || pw.length < 8 || pw.length > 64) throw fail('bad_password', 400);
      await idt(':update', { localId: uid, password: pw });
      return { ok: true };
    }
    default: throw fail('bad_request', 400);
  }
}

/* 네이버 계정에 이메일·이름 표시 (처음이면 계정을 미리 만들어요. 같은 이메일을 다른 계정이 쓰고 있으면 이름만) */
async function labelNaverUser(sa, uid, email, name) {
  const token = await googleAccessToken(sa);
  const call = (op, payload) => fetch(`https://identitytoolkit.googleapis.com/v1/projects/${sa.project_id}/accounts${op}`, {
    method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify(payload)
  }).then(async r => ({ ok: r.ok, msg: (await r.json().catch(() => ({}))).error?.message || '' }));
  const info = { localId: uid, ...(name ? { displayName: name.slice(0, 40) } : {}) };
  const look = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${sa.project_id}/accounts:lookup`, {
    method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify({ localId: [uid] })
  }).then(r => r.json()).catch(() => ({}));
  const cur = look.users?.[0];
  if (cur && (cur.email || '') === email && (!name || cur.displayName === info.displayName)) return;   // 이미 적혀 있음
  const op = cur ? ':update' : '';
  let r = await call(op, email ? { ...info, email } : info);
  if (!r.ok && /EMAIL_EXISTS|DUPLICATE_EMAIL/.test(r.msg)) await call(op, info);
}

/* 서비스 계정으로 Google API 사용 허가(액세스 토큰) 받기: 1시간짜리라 50분 동안은 받은 것을 다시 써요 */
let tokenCache = null;   // { value, until }
async function googleAccessToken(sa) {
  if (tokenCache && Date.now() < tokenCache.until) return tokenCache.value;
  const value = await newAccessToken(sa);
  tokenCache = { value, until: Date.now() + 50 * 60000 };
  return value;
}
async function newAccessToken(sa) {
  const now = Math.floor(Date.now() / 1000);
  const jwt = await signJwt(sa, {
    iss: sa.client_email, aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600,
    scope: 'https://www.googleapis.com/auth/cloud-platform'
  });
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=' + jwt
  });
  const d = await r.json().catch(() => ({}));
  if (!d.access_token) throw fail('google_auth_failed', 500);
  return d.access_token;
}
async function signJwt(sa, payload) {
  const enc = obj => b64url(new TextEncoder().encode(JSON.stringify(obj)));
  const data = enc({ alg: 'RS256', typ: 'JWT' }) + '.' + enc(payload);
  const key = await crypto.subtle.importKey('pkcs8', pemToDer(sa.private_key), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(data));
  return data + '.' + b64url(new Uint8Array(sig));
}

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
