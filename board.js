// 원미지역아동센터 – 게시판 공통 기능 (공지사항 · 소식지 · 월간 일정 · 앨범 · 선생님 자료실 · 후원금 보고)
// 사진·파일은 Firebase 데이터베이스(Firestore)에 원래 파일 형태(바이트)로 잘게 나눠 저장해요. (카드 등록 없는 무료 요금제용)
// 누가 무엇을 볼 수 있는지는 보안 규칙(firestore.rules)이 지켜요.

import { auth, db } from './fb.js?v=11';
import {
  collection, doc, getDoc, getDocs, setDoc, addDoc, updateDoc, deleteDoc,
  query, orderBy, limit, startAfter, serverTimestamp, Bytes, getCountFromServer, increment, writeBatch
} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js';

export const BOARDS = {
  notice:  { col: 'notices', name: '공지사항',     icon: '📢', who: '누구나 볼 수 있어요', public: true },
  newsletter:{ col: 'newsletters', name: '소식지', icon: '📰', who: '누구나 볼 수 있어요 · 센터 소식지를 사진이나 PDF로 올려요', public: true, mixed: true },
  schedule:{ col: 'schedules', name: '월간 일정',   icon: '📅', who: '누구나 볼 수 있어요 · 달마다 일정표를 올려요', public: true, mixed: true },
  gallery: { col: 'gallery', name: '앨범',  icon: '📷', who: '승인된 회원만 볼 수 있어요' },
  files:   { col: 'files',   name: '선생님 자료실', icon: '📁', who: '선생님·관리자만 볼 수 있어요' },
  donation:{ col: 'donations', name: '후원금 보고', icon: '💝', who: '누구나 볼 수 있어요 · 후원금 수입과 사용 내역을 투명하게 알려 드려요', public: true }
};
// mixed 게시판: 사진은 글 안에 바로 보이고, 그 밖의 파일(PDF 등)은 첨부 파일로 받아요
export const MAX_FILE = 10 * 1024 * 1024;   // 파일 하나 최대 10MB
export const MAX_FILES = 5;                 // 글 하나에 파일 5개까지
export const MAX_IMAGES = 20;               // 갤러리 글 하나에 사진 20장까지
const CHUNK = 900 * 1000;                   // 한 조각 900KB (문서 1MB 제한 안쪽)
export const QUOTA = 1024 * 1024 * 1024;    // 무료 저장 공간 1GB

/* 회원 권한: 승인된 회원 / 선생님·관리자 */
export function roleOf(profile, admin){
  const approved = !!profile && profile.status === 'approved';
  return {
    approved: approved || !!admin,
    staff: !!admin || (approved && profile.type === '선생님'),
    admin: !!admin
  };
}

/* ---------- 글 ---------- */
export async function listPosts(board, n = 20, after = null){
  const c = collection(db, BOARDS[board].col);
  const q = after ? query(c, orderBy('createdAt', 'desc'), startAfter(after), limit(n))
                  : query(c, orderBy('createdAt', 'desc'), limit(n));
  const snap = await getDocs(q);
  return { posts: snap.docs.map(d => ({ id: d.id, ...d.data() })), last: snap.docs[snap.docs.length - 1] || null, more: snap.size === n };
}
// 게시판 글 수 (목록 번호 매기기용)
export async function countPosts(board){
  const s = await getCountFromServer(collection(db, BOARDS[board].col));
  return s.data().count;
}
// 조회수: 공개 게시판만, 같은 브라우저에서 하루 한 번만 1 올려요 (보안 규칙도 승인된 회원의 '1 올리기'만 허락해요)
export async function bumpView(board, id){
  if(!BOARDS[board].public) return false;
  const key = `wonmi:view:${board}:${id}`, today = new Date().toISOString().slice(0, 10);
  try{ if(localStorage.getItem(key) === today) return false }catch(e){}
  await updateDoc(doc(db, BOARDS[board].col, id), { views: increment(1) });
  try{ localStorage.setItem(key, today) }catch(e){}
  return true;
}
export async function getPost(board, id){
  const s = await getDoc(doc(db, BOARDS[board].col, id));
  return s.exists() ? { id: s.id, ...s.data() } : null;
}
export async function createPost(board, data){
  const u = auth.currentUser;
  const ref = await addDoc(collection(db, BOARDS[board].col), {
    ...data, authorUid: u.uid, createdAt: serverTimestamp()
  });
  return ref.id;
}
export const updatePost = (board, id, data) => updateDoc(doc(db, BOARDS[board].col, id), { ...data, updatedAt: serverTimestamp() });
/* 삭제: 글을 휴지통(trash)으로 옮겨요. 사진·파일 조각은 그대로 두고, 관리자가 되살리거나 완전히 지울 수 있어요 */
export const TRASH_DAYS = 30;
export async function deletePost(board, post, byName){
  const ref = doc(db, BOARDS[board].col, post.id), s = await getDoc(ref);
  if(!s.exists()) return;
  const b = writeBatch(db);
  b.set(doc(db, 'trash', post.id), { board, col: BOARDS[board].col, post: s.data(), by: auth.currentUser.uid, byName: String(byName || '').slice(0, 40), deletedAt: serverTimestamp() });
  b.delete(ref);
  await b.commit();
}
export async function listTrash(){
  const s = await getDocs(query(collection(db, 'trash'), orderBy('deletedAt', 'desc')));
  return s.docs.map(d => ({ id: d.id, ...d.data() }));
}
export async function restorePost(t){
  const b = writeBatch(db);
  b.set(doc(db, t.col, t.id), t.post);
  b.delete(doc(db, 'trash', t.id));
  await b.commit();
}
/* 완전 삭제: 사진·파일부터 지우고 마지막에 휴지통 기록을 지워요 (중간에 끊기면 기록이 남아서 다시 할 수 있어요) */
export async function purgePost(t){
  for(const m of [...(t.post.files || []), ...(t.post.images || [])]) await deleteBlob(m);
  await deleteDoc(doc(db, 'trash', t.id));
}
/* 30일 지난 글 비우기: 관리자가 관리 페이지를 열 때 */
export async function purgeOldTrash(){
  const old = (await listTrash()).filter(t => t.deletedAt && Date.now() - t.deletedAt.toMillis() > TRASH_DAYS * 86400000);
  for(const t of old) await purgePost(t);
  return old.length;
}

/* ---------- 파일 조각 저장 ---------- */
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
/* 파일을 올리고 {fileId, name, type, size, chunks} 를 돌려줘요. onBytes(올린 바이트) */
export async function uploadBlob(board, blob, name, type, onBytes){
  const fileId = newId();
  const n = Math.max(1, Math.ceil(blob.size / CHUNK));
  for(let i = 0; i < n; i++){
    const part = blob.slice(i * CHUNK, (i + 1) * CHUNK);
    const b = Bytes.fromUint8Array(new Uint8Array(await part.arrayBuffer()));   // 원래 파일 형태 그대로
    await setDoc(doc(db, 'blobs', `${fileId}_${i}`), { board, i, n, b, uid: auth.currentUser.uid });   // uid: 올린 사람 (지울 수 있는 사람)
    onBytes && onBytes(part.size);
  }
  return { fileId, name, type: type || 'application/octet-stream', size: blob.size, chunks: n };
}
export async function downloadBlob(meta, onPart){
  const parts = [];
  for(let i = 0; i < meta.chunks; i++){
    const s = await getDoc(doc(db, 'blobs', `${meta.fileId}_${i}`));
    if(!s.exists()) throw new Error('파일 조각을 찾을 수 없어요');
    const x = s.data();
    if(x.b) parts.push(x.b.toUint8Array());          // 새 방식: 바이트 그대로
    else {                                         // 예전 방식: 글자(base64)
      const bin = atob(x.d), arr = new Uint8Array(bin.length);
      for(let j = 0; j < bin.length; j++) arr[j] = bin.charCodeAt(j);
      parts.push(arr);
    }
    onPart && onPart(i + 1, meta.chunks);
  }
  return new Blob(parts, { type: meta.type || 'application/octet-stream' });
}
/* 예전에 올린 파일 조각에 '올린 사람'을 적어 줘요 (관리자 페이지를 열 때 한 번).
   게시글의 글쓴이와 메신저 파일 기록에서 누가 올렸는지 찾아요. */
export async function backfillBlobOwners(){
  const KEY = 'wonmi-blob-owner-v1';
  if(localStorage.getItem(KEY)) return -1;
  let n = 0, denied = 0;
  const tag = async (fileId, chunks, uid) => {
    if(!fileId || !uid) return;
    for(let i = 0; i < (chunks || 1); i++){
      try{ await updateDoc(doc(db, 'blobs', `${fileId}_${i}`), { uid }); n++ }
      catch(e){ if(e.code === 'permission-denied') denied++ /* not-found: 이미 지워진 조각 */ }
    }
  };
  for(const b of Object.values(BOARDS)){
    const s = await getDocs(collection(db, b.col));
    for(const d of s.docs){ const p = d.data(); for(const m of [...(p.files || []), ...(p.images || [])]) await tag(m.fileId, m.chunks, p.authorUid) }
  }
  const cf = await getDocs(collection(db, 'chatfiles'));
  for(const d of cf.docs) await tag(d.id, d.data().chunks, d.data().uid);
  if(!denied) localStorage.setItem(KEY, Date.now());   // 규칙이 아직 안 바뀌어 막혔으면 다음에 다시 해요
  return n;
}
export async function deleteBlob(meta){
  for(let i = 0; i < meta.chunks; i++) await deleteDoc(doc(db, 'blobs', `${meta.fileId}_${i}`));
}

/* ---------- 사진 줄이기 ---------- */
function loadImage(file){
  return new Promise((ok, no) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); ok(img) };
    img.onerror = () => { URL.revokeObjectURL(url); no(new Error(file.name + ' 사진을 열 수 없어요')) };
    img.src = url;
  });
}
function draw(img, max){
  const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
  return c;
}
/* 보기용 사진(최대 1280px)과 목록용 작은 사진(최대 400px) 만들기 */
export async function prepareImage(file){
  const img = await loadImage(file);
  const big = draw(img, 1280);
  const blob = await new Promise(ok => big.toBlob(ok, 'image/jpeg', 0.78));
  const thumb = draw(img, 640).toDataURL('image/jpeg', 0.75);
  return { blob, thumb, w: big.width, h: big.height };
}

/* ---------- 저장 공간 사용량 (관리자용) ---------- */
// 모든 글의 사진·파일 크기를 더해서 계산해요. (글 목록만 읽어서 가벼워요)
export async function storageUsage(){
  const r = { bytes: 0, photos: 0, files: 0, posts: 0, chat: 0 };
  for(const b of Object.keys(BOARDS)){
    let last = null;
    do{
      const page = await listPosts(b, 200, last);
      for(const p of page.posts){
        r.posts++;
        r.bytes += 1024 + (p.title || '').length * 3 + (p.body || '').length * 3 + (p.cover || '').length;
        for(const m of p.images || []){ r.photos++; r.bytes += m.size || 0 }
        for(const m of p.files || []){ r.files++; r.bytes += m.size || 0 }
      }
      last = page.more ? page.last : null;
    }while(last);
  }
  // 휴지통에 있는 글의 사진·파일도 자리를 차지해요
  try{
    for(const t of await listTrash()) for(const [k, a] of [['photos', t.post.images], ['files', t.post.files]]) for(const m of a || []){ r[k]++; r.bytes += m.size || 0 }
  }catch(e){}
  // 메신저로 보낸 사진·파일 (90일 보관)
  try{
    const s = await getDocs(collection(db, "chatfiles"));
    s.forEach(d => { r.chat++; r.bytes += d.data().size || 0 });
  }catch(e){}
  return r;
}

/* ---------- 표시용 도구 ---------- */
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
/* 목록용 작은 사진: 진짜 사진 데이터일 때만 써요 (다른 글자가 섞여 있으면 빈 칸) */
export const safeCover = c => typeof c === 'string' && /^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(c) ? c : '';
export function fmtDate(ts, withTime){
  const d = ts && ts.toDate ? ts.toDate() : (ts ? new Date(ts) : new Date());
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())}` + (withTime ? ` ${p(d.getHours())}:${p(d.getMinutes())}` : '');
}
export const isNew = ts => ts && ts.toDate && (Date.now() - ts.toDate().getTime()) < 3 * 86400000;
export function fmtSize(b){
  b = Number(b) || 0;   // 저장된 값이 숫자가 아니어도 화면에 그대로 들어가지 않게
  return b >= 1048576 ? (b / 1048576).toFixed(1) + 'MB' : b >= 1024 ? Math.round(b / 1024) + 'KB' : b + 'B';
}
export function fileIcon(name){
  const e = (name.split('.').pop() || '').toLowerCase();
  return /^(jpe?g|png|gif|webp|heic|bmp)$/.test(e) ? '🖼️' : /^(pdf)$/.test(e) ? '📕' : /^(hwp|hwpx|docx?|txt|rtf)$/.test(e) ? '📝'
       : /^(xlsx?|csv|cell)$/.test(e) ? '📊' : /^(pptx?|show)$/.test(e) ? '📽️' : /^(zip|7z|rar|alz|egg)$/.test(e) ? '🗜️'
       : /^(mp4|mov|avi|mkv)$/.test(e) ? '🎬' : /^(mp3|wav|m4a)$/.test(e) ? '🎵' : '📎';
}
/* 글 본문: 줄바꿈 유지 + 주소는 링크로 */
export const richText = s => esc(s).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>').replace(/\n/g, '<br>');

/* ---------- 글 내용(HTML) 안전하게 거르기 ----------
   글쓰기 편집기에서 만든 내용 중 허용한 태그·스타일만 남겨요. (스크립트·외부 그림·이상한 링크는 모두 제거) */
const KEEP = new Set(['P','DIV','BR','B','STRONG','I','EM','U','S','STRIKE','SPAN','H2','H3','UL','OL','LI','BLOCKQUOTE','HR','A','IMG']);
const DROP = new Set(['SCRIPT','STYLE','IFRAME','OBJECT','EMBED','LINK','META','TEMPLATE','SVG','MATH','FORM','INPUT','BUTTON','TEXTAREA','SELECT','VIDEO','AUDIO','SOURCE','NOSCRIPT','TITLE','HEAD']);
const STYLE_OK = {
  'color': /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\))$/i,
  'background-color': /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|transparent)$/i,
  'font-size': /^(\d{1,2}(\.\d+)?px|small|medium|large|x-large|xx-large)$/i,
  'text-align': /^(left|center|right|justify|start|end)$/i,
  'font-weight': /^(bold|normal|[1-9]00)$/i,
  'font-style': /^(italic|normal)$/i,
  'text-decoration-line': /^(underline|line-through|none|underline line-through)$/i,
  'text-decoration': /^(underline|line-through|none)$/i,
};
function cleanStyle(el){
  const out = [];
  for(const prop of Object.keys(STYLE_OK)){
    const v = el.style.getPropertyValue(prop).trim();
    if(v && STYLE_OK[prop].test(v)) out.push(`${prop}:${v}`);
  }
  return out.join(';');
}
export function sanitizeHTML(html, { keepLocal = false } = {}){
  const doc = new DOMParser().parseFromString(`<body>${html || ''}</body>`, 'text/html');
  const walk = node => {
    for(const ch of [...node.childNodes]){
      if(ch.nodeType === 3) continue;                       // 글자
      if(ch.nodeType !== 1){ ch.remove(); continue }        // 주석 등
      const tag = ch.tagName;
      if(DROP.has(tag)){ ch.remove(); continue }
      walk(ch);
      if(tag === 'FONT'){                                   // 글자 크기 버튼이 만든 font → span
        const sp = doc.createElement('span'); const st = cleanStyle(ch); if(st) sp.setAttribute('style', st);
        sp.append(...ch.childNodes); ch.replaceWith(sp); continue;
      }
      if(!KEEP.has(tag)){ ch.replaceWith(...ch.childNodes); continue }   // 모르는 태그는 껍데기만 벗겨요
      const st = cleanStyle(ch);
      const keep = {};
      if(tag === 'A'){
        const h = ch.getAttribute('href') || '';
        if(/^(https?:|mailto:|tel:)/i.test(h)) keep.href = h; else { ch.replaceWith(...ch.childNodes); continue }
      }
      if(tag === 'IMG'){
        const fid = ch.getAttribute('data-fid'), loc = ch.getAttribute('data-local');
        if(fid && /^[\w-]{6,64}$/.test(fid)) keep['data-fid'] = fid;
        else if(keepLocal && loc) keep['data-local'] = loc;
        else { ch.remove(); continue }                        // 우리 저장소 사진이 아니면 버려요
        for(const k of ['data-w', 'data-h']){ const v = ch.getAttribute(k); if(/^\d{1,5}$/.test(v || '')) keep[k] = v }
        if(keepLocal && ch.getAttribute('src')?.startsWith('blob:')) keep.src = ch.getAttribute('src');
      }
      for(const a of [...ch.attributes]) ch.removeAttribute(a.name);
      if(st) ch.setAttribute('style', st);
      for(const [k, v] of Object.entries(keep)) ch.setAttribute(k, v);
      if(tag === 'A'){ ch.setAttribute('target', '_blank'); ch.setAttribute('rel', 'noopener noreferrer') }
    }
  };
  walk(doc.body);
  return doc.body.innerHTML;
}
