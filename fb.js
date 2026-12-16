// 원미지역아동센터 – Firebase 공통 연결 파일
// 홈페이지(index.html), 관리자(admin.html), 달란트(talent.html)가 함께 써요.
// 아래 설정값은 공개돼도 괜찮은 값이에요. 실제 보안은 Firebase의 보안 규칙(firestore.rules)이 지켜요.

import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js';
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  signOut, sendPasswordResetEmail, sendEmailVerification, updateProfile, signInWithCustomToken
} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js';
import {
  getFirestore, doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs, query, orderBy, serverTimestamp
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

export const TYPES = ['센터장', '관리자', '선생님', '학부모', '자원봉사자', '후원자', '지역주민'];   // 센터장·관리자는 관리자 권한도 가져요
export const NEEDS_APPROVAL = TYPES;               // 모든 회원은 관리자 승인 후 이용 (구분도 관리자가 정해요)
export const STATUS_LABEL = { pending: '승인 대기', approved: '승인됨', rejected: '거절됨' };
export const GRADES = ['초1','초2','초3','초4','초5','초6','중1','중2','중3','고1','고2','고3'];   // 아동 학년 (달란트·아동 명단 공통)

/* 로그인 상태가 바뀔 때마다 (user, profile, isAdmin) 를 알려 줘요 */
export function watchMember(cb){
  return onAuthStateChanged(auth, async user => {
    if(!user) return cb(null, null, false);
    let profile = null, admin = false;
    try{ const s = await getDoc(doc(db, 'users', user.uid)); profile = s.exists() ? s.data() : null }catch(e){ console.warn(e) }
    admin = await isAdmin();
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

/* 가입: 계정 만들기 → 회원 문서 저장 → 이메일 인증 메일 보내기 */
export async function signUp({ name, email, password }){
  const cred = await createUserWithEmailAndPassword(auth, email, password);
  await updateProfile(cred.user, { displayName: name });
  const type = '', status = 'pending';            // 회원 구분은 관리자가 승인하면서 정해요
  await setDoc(doc(db, 'users', cred.user.uid), { name, email, type, status, via:'email', createdAt: serverTimestamp() });
  try{ await sendEmailVerification(cred.user) }catch(e){}
  return status;
}
/* ---------- 네이버 로그인 ---------- */
export const NAVER_CLIENT_ID  = '8vnbPe4VqrHnyN6fo2Yn';   // 공개돼도 되는 값
// Cloudflare Worker 주소 (배포 후 여기에 넣어요. 비어 있으면 네이버 버튼이 숨겨져요)
export const NAVER_WORKER_URL = 'https://wonmi-naver.tjdghd1206.workers.dev/';
export const naverReady = () => !!NAVER_WORKER_URL;

/* 네이버 로그인 화면으로 이동 */
export function naverStart(){
  const state = crypto.getRandomValues(new Uint32Array(4)).join('-');
  sessionStorage.setItem('wm_naver_state', state);
  const cb = location.origin + location.pathname.replace(/\/[^/]*$/, '/index.html');
  location.href = 'https://nid.naver.com/oauth2.0/authorize?response_type=token'
    + '&client_id=' + encodeURIComponent(NAVER_CLIENT_ID)
    + '&redirect_uri=' + encodeURIComponent(cb)
    + '&state=' + encodeURIComponent(state);
}

/* 네이버에서 돌아왔으면 Firebase로 로그인. 결과: null(해당 없음) | {error} | {uid, name, email, isNew} */
export async function naverFinish(){
  const h = new URLSearchParams(location.hash.slice(1));
  if(!h.has('access_token') && !h.has('error')) return null;
  history.replaceState(null, '', location.pathname + location.search);   // 주소창의 토큰 지우기
  const saved = sessionStorage.getItem('wm_naver_state'); sessionStorage.removeItem('wm_naver_state');
  if(h.has('error')) return { error: h.get('error') === 'access_denied' ? '네이버 로그인을 취소했어요.' : '네이버 로그인에 실패했어요.' };
  if(!saved || saved !== h.get('state')) return { error: '로그인 요청이 맞지 않아요. 다시 시도해 주세요.' };
  try{
    const r = await fetch(NAVER_WORKER_URL, { method:'POST', headers:{ 'Content-Type':'application/json' }, body: JSON.stringify({ accessToken: h.get('access_token') }) });
    const d = await r.json();
    if(!r.ok || !d.token) return { error: '네이버 회원 확인에 실패했어요. 잠시 후 다시 시도해 주세요.' };
    const cred = await signInWithCustomToken(auth, d.token);
    // 네이버 이메일(보통 아이디@naver.com)을 계정에 기억해 두고, 화면에 아이디로 보여 줘요
    const keep = d.email || d.name || '';
    if(keep && cred.user.displayName !== keep){ try{ await updateProfile(cred.user, { displayName: keep }) }catch(e){} }
    const s = await getDoc(doc(db, 'users', cred.user.uid));
    return { uid: cred.user.uid, name: d.name, email: d.email, isNew: !s.exists() };
  }catch(e){ return { error: '네이버 로그인 중 문제가 생겼어요. (' + (e.code || e.message) + ')' } }
}

/* 네이버 회원 첫 가입: 회원 문서 만들기 */
export async function naverJoin({ name, email }){
  const type = '', status = 'pending';            // 회원 구분은 관리자가 승인하면서 정해요
  await setDoc(doc(db, 'users', auth.currentUser.uid), { name, email: email || '', type, status, via:'naver', createdAt: serverTimestamp() });
  return status;
}
export const isNaverUser = () => !!auth.currentUser && auth.currentUser.uid.startsWith('naver_');
/* 네이버 아이디: 네이버 이메일(아이디@naver.com)에서 앞부분. 다른 이메일이면 그대로 */
export function naverIdOf(profile){
  const e = (profile && profile.email) || (auth.currentUser && auth.currentUser.displayName) || '';
  return /@naver\.com$/i.test(e) ? e.split('@')[0] : e;
}

export const signIn   = (email, pw) => signInWithEmailAndPassword(auth, email, pw);
export const logOut   = () => signOut(auth);
export const resetPw  = email => sendPasswordResetEmail(auth, email);
export const resendVerify = () => auth.currentUser && sendEmailVerification(auth.currentUser);
export const updateMyName = name => updateDoc(doc(db, 'users', auth.currentUser.uid), { name });

/* 관리자 기능 */
export async function listMembers(){
  const snap = await getDocs(query(collection(db, 'users'), orderBy('createdAt', 'desc')));
  return snap.docs.map(d => ({ uid: d.id, ...d.data() }));
}
export const setMember = (uid, data) => updateDoc(doc(db, 'users', uid), data);
export const removeMember = uid => deleteDoc(doc(db, 'users', uid));
export { serverTimestamp };

/* 사람이 읽을 수 있는 오류 메시지 */
export function errMsg(e){
  const c = (e && e.code) || '';
  const map = {
    'auth/email-already-in-use': '이미 가입된 이메일이에요. 로그인하거나 비밀번호 찾기를 이용해 주세요.',
    'auth/invalid-email': '이메일 주소를 다시 확인해 주세요.',
    'auth/weak-password': '비밀번호는 8자 이상으로 정해 주세요.',
    'auth/invalid-credential': '이메일 또는 비밀번호가 맞지 않아요.',
    'auth/wrong-password': '이메일 또는 비밀번호가 맞지 않아요.',
    'auth/user-not-found': '가입되지 않은 이메일이에요.',
    'auth/too-many-requests': '시도가 너무 많아요. 잠시 후 다시 해 주세요.',
    'auth/network-request-failed': '인터넷 연결을 확인해 주세요.',
    'auth/configuration-not-found': '로그인 설정이 아직 준비되지 않았어요. (관리자: Firebase Authentication을 켜 주세요)',
    'auth/operation-not-allowed': '이메일 로그인이 꺼져 있어요. (관리자: Firebase에서 이메일/비밀번호를 사용 설정해 주세요)',
    'permission-denied': '권한이 없어요.'
  };
  return map[c] || '문제가 생겼어요. 잠시 후 다시 시도해 주세요.' + (c ? ` (${c})` : '');
}

/* 이메일로 가입했는데 회원 정보 저장이 끝나지 않은 계정: 로그인했을 때 이름을 받아 가입 신청을 마무리해요 */
export async function finishEmailJoin({ name }){
  const u = auth.currentUser;
  await setDoc(doc(db, 'users', u.uid), { name, email: (u.email || '').toLowerCase(), type: '', status: 'pending', via: 'email', createdAt: serverTimestamp() });
  return 'pending';
}
