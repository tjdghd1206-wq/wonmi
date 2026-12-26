// 원미지역아동센터 – Firebase 공통 연결 파일
// 홈페이지(index.html), 관리자(admin.html), 달란트(talent.html)가 함께 써요.
// 아래 설정값은 공개돼도 괜찮은 값이에요. 실제 보안은 Firebase의 보안 규칙(firestore.rules)이 지켜요.

import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js';
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  signOut, sendPasswordResetEmail, sendEmailVerification, updateProfile, signInWithCustomToken, deleteUser
} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js';
import {
  getFirestore, doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs, query, orderBy, serverTimestamp, writeBatch
} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js';

const firebaseConfig = {
  apiKey: 'AIzaSyBpBkHUbL16yrIX4UQibIavhLmZlLU7nqI',
  authDomain: 'wonmi-center.firebaseapp.com',
  projectId: 'wonmi-center',
  storageBucket: 'wonmi-center.firebasestorage.app',
  messagingSenderId: '379374323253',
  appId: '1:379374323253:web:5dc8a6be0298ff5eb8d37c'
};

export const app  = initializeApp(firebaseConfig);
export const auth = getAuth(app);
auth.languageCode = 'ko';
export const db   = getFirestore(app);

export const TYPES = ['센터장', '선생님', '학부모', '자원봉사자', '후원자', '지역주민'];
// 홈페이지 관리 권한은 회원 구분과 따로, 센터장·선생님 중 관리자가 골라서 줘요 (users 문서의 admin: true)
export const ADMIN_TYPES = ['센터장', '선생님'];
export const NEEDS_APPROVAL = TYPES;               // 모든 회원은 관리자 승인 후 이용 (구분도 관리자가 정해요)
export const STATUS_LABEL = { pending: '승인 대기', approved: '승인됨', rejected: '거절됨' };
export const GRADES = ['초1','초2','초3','초4','초5','초6','중1','중2','중3','고1','고2','고3'];   // 아동 학년 (달란트·아동 명단 공통)

/* 로그인 상태가 바뀔 때마다 (user, profile, isAdmin) 를 알려 줘요 */
export function watchMember(cb){
  return onAuthStateChanged(auth, async user => {
    if(!user) return cb(null, null, false);
    // 회원 정보와 관리자 확인을 동시에 (차례로 하면 그만큼 늦어져요)
    const [profile, admin] = await Promise.all([
      getDoc(doc(db, 'users', user.uid)).then(s => s.exists() ? s.data() : null).catch(e => { console.warn(e); return null }),
      isAdmin()
    ]);
    cb(user, profile, admin);
  });
}

/* 가입 직후처럼 회원 문서가 늦게 생겼을 때 다시 읽기 */
export async function refreshMember(){
  const user = auth.currentUser; if(!user) return { user:null, profile:null, admin:false };
  let profile = null;
  try{ const s = await getDoc(doc(db, 'users', user.uid)); profile = s.exists() ? s.data() : null }catch(e){}
  return { user, profile, admin: await isAdmin() };
}

/* 관리자인지: config/admins 문서를 읽을 수 있으면 관리자 (규칙에서 관리자만 읽게 함) */
export async function isAdmin(){
  if(!auth.currentUser) return false;
  try{ await getDoc(doc(db, 'config', 'admins')); return true }catch(e){ return false }
}

/* ---------- 가입 ---------- */
// 아이디로 가입한 계정은 Firebase 안에서 '아이디@ID_DOMAIN' 주소로 로그인해요 (실제 메일은 가지 않아요)
export const ID_DOMAIN = 'id.wonmi-center.firebaseapp.com';
export const ID_RE = /^[a-z0-9][a-z0-9._-]{3,19}$/;                 // 영어 소문자·숫자로 4~20자
export const loginEmail = s => { s = String(s || '').trim().toLowerCase(); return s.includes('@') ? s : s + '@' + ID_DOMAIN };
export const loginIdOf = email => { email = email || ''; return email.endsWith('@' + ID_DOMAIN) ? email.slice(0, -ID_DOMAIN.length - 1) : email };
export const normPhone = s => String(s || '').replace(/\D/g, '');
export const PHONE_RE = /^01[0-9]{8,9}$/;
export const fmtPhone = p => { p = normPhone(p); return p.length === 11 ? `${p.slice(0,3)}-${p.slice(3,7)}-${p.slice(7)}` : p.length === 10 ? `${p.slice(0,3)}-${p.slice(3,6)}-${p.slice(6)}` : p };

/* 회원 정보 저장: 전화번호 하나에 계정 하나 (phones/전화번호 문서를 함께 만들어서, 이미 있으면 거절돼요) */
async function saveProfile({ name, email, via, phone, gender, wish, childName, loginId }){
  const u = auth.currentUser, p = normPhone(phone), b = writeBatch(db);
  b.set(doc(db, 'phones', p), { uid: u.uid });
  const data = { name, email: (email || '').toLowerCase(), type: '', status: 'pending', via, phone: p, gender: gender || '', wish: wish || '', childName: (childName || '').slice(0, 40), createdAt: serverTimestamp() };
  if(loginId) data.loginId = loginId;
  b.set(doc(db, 'users', u.uid), data);
  try{ await b.commit() }
  catch(e){ if(e.code === 'permission-denied'){ const x = new Error('phone-taken'); x.code = 'phone-taken'; throw x } throw e }
}

/* 아이디 가입: 계정 만들기 → 회원 정보 저장. 저장이 안 되면 만든 계정을 바로 지워서 '반쪽 계정'이 남지 않게 해요 */
export async function signUp({ name, loginId, email, password, phone, gender, wish, childName }){
  const cred = await createUserWithEmailAndPassword(auth, loginId + '@' + ID_DOMAIN, password);
  try{
    await updateProfile(cred.user, { displayName: name });
    await saveProfile({ name, email, via: 'id', loginId, phone, gender, wish, childName });
  }catch(e){ try{ await deleteUser(cred.user) }catch(_){} throw e }
  return 'pending';
}
/* 예전 방식(이메일)으로 가입했는데 회원 정보가 없는 계정: 로그인했을 때 마무리 */
export async function finishEmailJoin(info){
  await saveProfile({ ...info, email: auth.currentUser.email, via: 'email' });
  return 'pending';
}
/* ---------- 네이버 로그인 ---------- */
export const NAVER_CLIENT_ID  = '8vnbPe4VqrHnyN6fo2Yn';   // 공개돼도 되는 값
// Cloudflare Worker 주소 (배포 후 여기에 넣어요. 비어 있으면 네이버 버튼이 숨겨져요)
export const NAVER_WORKER_URL = 'https://wonmi-naver.tjdghd1206.workers.dev/';
export const naverReady = () => !!NAVER_WORKER_URL;

/* 로그인 요청 번호: 네이버에서 다른 탭으로 돌아와도 맞춰 볼 수 있게 이 브라우저에 10분 동안만 적어 둬요 (한 번 쓰면 지워요) */
const ST_KEY = 'wm_naver_states', ST_MS = 10 * 60000;
function readStates(){
  try{ return JSON.parse(localStorage.getItem(ST_KEY) || '[]').filter(x => x && typeof x.s === 'string' && Date.now() - x.t < ST_MS && x.t <= Date.now()) }catch(e){ return [] }
}
function saveStates(a){ try{ a.length ? localStorage.setItem(ST_KEY, JSON.stringify(a.slice(-5))) : localStorage.removeItem(ST_KEY) }catch(e){} }
function useState(s){
  const a = readStates(), ok = !!s && a.some(x => x.s === s);
  saveStates(a.filter(x => x.s !== s));
  return ok;
}

/* 네이버 로그인 화면으로 이동 */
export function naverStart(){
  const state = crypto.getRandomValues(new Uint32Array(4)).join('-');
  saveStates([...readStates(), { s: state, t: Date.now() }]);
  // 새 도메인에서는 네이버에 이미 등록된 기존 주소로 받아요. GitHub가 교환권(code·state)을 붙인 채 새 도메인으로 자동 이동시켜요.
  // (네이버 개발자센터 Callback URL에 https://www.wonmionnuri.org/index.html 을 등록하면 이 예외는 지워도 돼요)
  const cb = /(^|\.)wonmionnuri\.org$/.test(location.hostname)
    ? 'https://tjdghd1206-wq.github.io/wonmi/index.html'
    : location.origin + location.pathname.replace(/\/[^/]*$/, '/index.html');
  // 교환권(code) 방식: 네이버가 한 번용 교환권만 주고, 연결 서버가 우리 Client Secret으로 바꿔요 (토큰이 주소창에 남지 않아요)
  location.href = 'https://nid.naver.com/oauth2.0/authorize?response_type=code'
    + '&client_id=' + encodeURIComponent(NAVER_CLIENT_ID)
    + '&redirect_uri=' + encodeURIComponent(cb)
    + '&state=' + encodeURIComponent(state);
}

/* 네이버에서 돌아왔으면 Firebase로 로그인. 결과: null(해당 없음) | {error} | {uid, name, email, isNew} */
export async function naverFinish(){
  const h = new URLSearchParams(location.search);
  if(!h.has('code') && !h.has('error')) return null;
  history.replaceState(null, '', location.pathname + location.hash);   // 주소창의 교환권 지우기
  const okState = useState(h.get('state'));
  if(h.has('error')) return { error: h.get('error') === 'access_denied' ? '네이버 로그인을 취소했어요.' : '네이버 로그인에 실패했어요.' };
  if(!okState) return { error: '로그인을 시작한 지 오래됐거나 다른 브라우저에서 돌아왔어요. 다시 시도해 주세요.' };
  try{
    const r = await fetch(NAVER_WORKER_URL, { method:'POST', headers:{ 'Content-Type':'application/json' }, body: JSON.stringify({ code: h.get('code'), state: h.get('state') }) });
    const d = await r.json();
    if(!r.ok || !d.token) return { error: '네이버 회원 확인에 실패했어요. 잠시 후 다시 시도해 주세요.' };
    const cred = await signInWithCustomToken(auth, d.token);
    const s = await getDoc(doc(db, 'users', cred.user.uid));
    return { uid: cred.user.uid, name: d.name, email: d.email, isNew: !s.exists() };
  }catch(e){ return { error: '네이버 로그인 중 문제가 생겼어요. (' + (e.code || e.message) + ')' } }
}

/* 네이버 회원 첫 가입: 회원 문서 만들기 */
export async function naverJoin(info){
  await saveProfile({ ...info, via: 'naver' });
  return 'pending';
}
export const isNaverUser = () => !!auth.currentUser && auth.currentUser.uid.startsWith('naver_');
/* 네이버 아이디: 네이버 이메일(아이디@naver.com)에서 앞부분. 다른 이메일이면 그대로 */
export function naverIdOf(profile){
  const e = (profile && profile.email) || (auth.currentUser && (auth.currentUser.email || auth.currentUser.displayName)) || '';
  return /@naver\.com$/i.test(e) ? e.split('@')[0] : e;
}

export const signIn   = (idOrEmail, pw) => signInWithEmailAndPassword(auth, loginEmail(idOrEmail), pw);
/* 로그아웃: 메신저 사람 목록에서 바로 '오프라인'이 되게 먼저 남기고 나가요 (선생님·관리자만 기록돼요) */
export async function logOut(){
  const u = auth.currentUser;
  if(u){
    try{ localStorage.removeItem('wonmi-pres:' + u.uid) }catch(e){}
    try{ await Promise.race([setDoc(doc(db, 'presence', u.uid), { at: serverTimestamp(), on: false }), new Promise(r => setTimeout(r, 2500))]) }catch(e){}
  }
  return signOut(auth);
}
export const resetPw  = email => sendPasswordResetEmail(auth, email);
export const resendVerify = () => auth.currentUser && sendEmailVerification(auth.currentUser);
export const updateMyName = name => updateDoc(doc(db, 'users', auth.currentUser.uid), { name });

/* 관리자 기능 */
export async function listMembers(){
  const snap = await getDocs(query(collection(db, 'users'), orderBy('createdAt', 'desc')));
  return snap.docs.map(d => ({ uid: d.id, ...d.data() }));
}
export const setMember = (uid, data) => updateDoc(doc(db, 'users', uid), data);
export const removeMember = uid => deleteDoc(doc(db, 'users', uid));   // 회원 정보만 (로그인 계정까지는 deleteAccount)
export { serverTimestamp };

/* 사람이 읽을 수 있는 오류 메시지 */
export function errMsg(e){
  const c = (e && e.code) || '';
  const map = {
    'auth/email-already-in-use': '이미 쓰고 있는 아이디(이메일)예요. 다른 것으로 정해 주세요.',
    'auth/invalid-email': '이메일 주소를 다시 확인해 주세요.',
    'auth/weak-password': '비밀번호는 8자 이상으로 정해 주세요.',
    'auth/invalid-credential': '아이디(이메일) 또는 비밀번호가 맞지 않아요.',
    'auth/wrong-password': '아이디(이메일) 또는 비밀번호가 맞지 않아요.',
    'auth/user-not-found': '가입되지 않은 아이디(이메일)예요.',
    'auth/password-does-not-meet-requirements': '비밀번호는 8자 이상으로 정해 주세요.',
    'auth/too-many-requests': '시도가 너무 많아요. 잠시 후 다시 해 주세요.',
    'auth/network-request-failed': '인터넷 연결을 확인해 주세요.',
    'auth/configuration-not-found': '로그인 설정이 아직 준비되지 않았어요. (관리자: Firebase Authentication을 켜 주세요)',
    'auth/operation-not-allowed': '이메일 로그인이 꺼져 있어요. (관리자: Firebase에서 이메일/비밀번호를 사용 설정해 주세요)',
    'permission-denied': '권한이 없어요.',
    'phone-taken': '이 전화번호로 이미 가입한 계정이 있어요. 아이디·비밀번호를 잊으셨다면 센터에 문의해 주세요.',
    'admin/not_admin': '관리자만 할 수 있어요.',
    'admin/login_required': '다시 로그인해 주세요.',
    'admin/not_configured': '연결 서버 설정이 필요해요.',
    'admin/cannot_delete_self': '내 계정은 여기서 지울 수 없어요.',
    'admin/owner_protected': '최고 관리자 계정은 본인만 바꿀 수 있어요.',
    'admin/EMAIL_EXISTS': '이미 다른 계정이 쓰는 아이디(이메일)예요.',
    'admin/bad_login_id': '아이디는 영어 소문자·숫자 4~20자로 정해 주세요.',
    'admin/bad_password': '비밀번호는 8자 이상이어야 해요.'
  };
  return map[c] || '문제가 생겼어요. 잠시 후 다시 시도해 주세요.' + (c ? ` (${c})` : '');
}


/* ---------- 관리자: 로그인 계정 다루기 (연결 서버를 거쳐요. 서버가 관리자인지 다시 확인해요) ---------- */
export async function adminCall(op, data = {}){
  const idToken = await auth.currentUser.getIdToken();
  const r = await fetch(NAVER_WORKER_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'admin', op, idToken, ...data }) });
  const d = await r.json().catch(() => ({}));
  if(!r.ok || d.error){ const e = new Error(d.error || 'server'); e.code = 'admin/' + (d.error || 'server'); throw e }
  return d;
}
/* 회원 완전히 삭제: 로그인 계정 + 회원 정보 + 전화번호 표시 */
export async function deleteMemberFully(uid, phone){
  try{ await adminCall('delete', { uid }) }
  catch(e){ if(!/USER_NOT_FOUND/.test(e.code)) throw e }   // 로그인 계정이 이미 없으면 그냥 넘어가요
  const b = writeBatch(db);
  b.delete(doc(db, 'users', uid));
  if(phone) b.delete(doc(db, 'phones', normPhone(phone)));
  b.delete(doc(db, 'presence', uid));   // 메신저 마지막 접속 기록도 함께
  await b.commit();
}
/* 관리자가 회원 정보 고치기 (전화번호가 바뀌면 전화번호 표시도 옮겨요) */
export async function editMember(uid, oldPhone, data){
  const b = writeBatch(db), np = normPhone(data.phone), op = normPhone(oldPhone);
  if(np !== op){
    if(op) b.delete(doc(db, 'phones', op));
    if(np){
      const s = await getDoc(doc(db, 'phones', np));
      if(s.exists() && s.data().uid !== uid){ const x = new Error('phone-taken'); x.code = 'phone-taken'; throw x }
      b.set(doc(db, 'phones', np), { uid });
    }
  }
  b.update(doc(db, 'users', uid), { ...data, phone: np });
  await b.commit();
}
