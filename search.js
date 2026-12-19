// 원미지역아동센터 – 홈페이지 검색 (홈페이지·게시판 공통)
// 🔍 버튼(또는 Ctrl+K, /)으로 열어요. 찾는 곳:
//   1) 홈페이지 안내 내용 (센터 소개, 프로그램, 이용 안내, 후원, 오시는 길 …)
//   2) 게시판 글의 제목·본문·첨부 파일 이름
// 게시판은 '지금 로그인한 사람이 볼 수 있는 곳'만 찾아요. 볼 수 없는 게시판은 보안 규칙이 막아서 아예 불러오지 못해요.
// 띄어쓰기는 무시하고, 여러 낱말을 쓰면 모두 들어 있는 것만 보여 줘요.
import { auth, db } from './fb.js?v=7';
import { BOARDS } from './board.js?v=15';
import { collection, getDocs, query, orderBy, limit } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js';

const PER_BOARD = 300;   // 게시판마다 최근 글 300개까지
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
const ms = t => t ? (t.toMillis ? t.toMillis() : +t) : 0;
const onCenter = () => /(^|\/)center\.html$/.test(location.pathname);

/* ---------- 찾을 자료 모으기 ---------- */
let pages = null, posts = null, loading = null;
auth.onAuthStateChanged(() => { posts = null; loading = null });   // 로그인이 바뀌면 볼 수 있는 게시판도 바뀌어요

// 글자만 뽑기: 칸마다 띄어 써요 (붙은 제목·본문이 '후원함께해'처럼 붙지 않게)
const textOf = el => { const w = el.ownerDocument.createTreeWalker(el, 4), out = []; while(w.nextNode()) out.push(w.currentNode.nodeValue); return out.join(' ').replace(/\s+/g, ' ').trim() };
// 홈페이지 안내: <section id> 마다 제목(h2)과 본문 글자
// (홈페이지에서는 '#센터소개'처럼 같은 페이지 안으로 가야 새로 불러오지 않아요)
function readSections(docu, pre){
  const out = [];
  docu.querySelectorAll('section[id]').forEach(s => {
    const c = s.cloneNode(true);
    c.querySelectorAll('script,style,iframe,button,.feed,[aria-hidden="true"]').forEach(x => x.remove());
    const title = (c.querySelector('h2')?.textContent || '').trim();
    const text = textOf(c);
    if(title && text) out.push({ kind: 'page', title, text, href: pre + '#' + s.id });
  });
  const f = docu.querySelector('footer');
  if(f) out.push({ kind: 'page', title: '센터 연락처·정보', text: textOf(f), href: pre + '#location' });
  return out;
}
async function loadPages(){
  if(pages) return pages;
  // 센터 안내(소개·프로그램·이용 안내·후원·오시는 길·영상)는 center.html에 있어요
  if(onCenter()) return pages = readSections(document, '');
  const html = await fetch('center.html', { cache: 'no-cache' }).then(r => r.text());
  return pages = readSections(new DOMParser().parseFromString(html, 'text/html'), 'center.html');
}
// 게시판 글: 볼 수 있는 게시판만 (막히면 건너뛰어요)
async function loadPosts(){
  if(posts) return posts;
  if(!loading) loading = (async () => {
    await auth.authStateReady();
    const all = [];
    await Promise.all(Object.entries(BOARDS).map(async ([b, B]) => {
      try{
        const s = await getDocs(query(collection(db, B.col), orderBy('createdAt', 'desc'), limit(PER_BOARD)));
        s.docs.forEach(d => {
          const p = d.data();
          const files = (p.files || []).map(f => f.name).filter(Boolean).join(' ');
          all.push({ kind: 'post', board: b, title: p.title || '(제목 없음)', text: [p.body || '', files].join(' ').replace(/\s+/g, ' ').trim(),
                     at: ms(p.createdAt), pinned: !!p.pinned, href: `board.html#${b}/${d.id}` });
        });
      }catch(e){ /* 볼 수 없는 게시판 (permission-denied) */ }
    }));
    return posts = all;
  })();
  return loading;
}

/* ---------- 찾기 ---------- */
// 띄어쓰기를 뺀 글자와, 그 글자가 원래 몇 번째였는지 (찾은 곳을 원래 글에서 표시하려고)
function squash(s){
  let t = '', map = [];
  for(let i = 0; i < s.length; i++){ const c = s[i]; if(!/\s/.test(c)){ t += c.toLowerCase(); map.push(i) } }
  return { t, map };
}
function terms(q){ return q.split(/\s+/).map(w => w.toLowerCase()).filter(Boolean) }
// 원래 글에서 낱말이 있는 [시작, 끝] 목록
function spans(src, ws){
  const { t, map } = squash(src), out = [];
  for(const w of ws){
    let i = t.indexOf(w);
    while(i >= 0){ out.push([map[i], map[i + w.length - 1] + 1]); i = t.indexOf(w, i + w.length) }
  }
  return out.sort((a, b) => a[0] - b[0]);
}
function mark(src, sp){
  let h = '', at = 0;
  for(const [a, b] of sp){ if(a < at) continue; h += esc(src.slice(at, a)) + '<mark>' + esc(src.slice(a, b)) + '</mark>'; at = b }
  return h + esc(src.slice(at));
}
function snippet(text, ws){
  const sp = spans(text, ws);
  if(!sp.length) return esc(text.slice(0, 90)) + (text.length > 90 ? '…' : '');
  const a = Math.max(0, sp[0][0] - 36), b = Math.min(text.length, a + 120);
  const part = text.slice(a, b);
  return (a ? '…' : '') + mark(part, spans(part, ws)) + (b < text.length ? '…' : '');
}
function hit(item, ws){
  const tt = squash(item.title).t, bt = squash(item.text).t;
  if(!ws.every(w => tt.includes(w) || bt.includes(w))) return 0;
  return ws.reduce((n, w) => n + (tt.includes(w) ? 3 : 1), 0);   // 제목에 있으면 더 위로
}

/* ---------- 화면 ---------- */
const css = `
.srch-btn{width:36px;height:36px;border-radius:50%;border:1.5px solid var(--line,#F3E6E3);background:#fff;display:inline-flex;align-items:center;justify-content:center;color:#8A7A86;cursor:pointer;flex:none;transition:.15s}
.srch-btn:hover{border-color:var(--pink,#F2606A);color:var(--pink,#F2606A)}
.srch-btn svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:2.4;stroke-linecap:round}
.srch-dim{position:fixed;inset:0;z-index:300;background:rgba(58,50,54,.45);display:none;align-items:flex-start;justify-content:center;padding:70px 16px 16px}
.srch-dim.on{display:flex}
.srch-box{width:min(680px,100%);max-height:calc(100vh - 100px);display:flex;flex-direction:column;background:#fff;border-radius:22px;box-shadow:0 30px 80px rgba(80,40,50,.3);overflow:hidden;font-family:'NanumSquareRound','Noto Sans KR',sans-serif}
.srch-top{display:flex;align-items:center;gap:10px;padding:14px 16px;border-bottom:1px solid var(--line,#F3E6E3)}
.srch-top svg{width:20px;height:20px;fill:none;stroke:var(--pink,#F2606A);stroke-width:2.4;stroke-linecap:round;flex:none}
.srch-top input{flex:1;min-width:0;border:0;outline:none;font:inherit;font-size:17px;color:var(--ink,#3A3236);background:none}
.srch-top button{border:0;background:var(--rose,#FFEDEA);color:var(--muted,#7A6F74);border-radius:10px;padding:6px 10px;font:inherit;font-size:13px;font-weight:700;cursor:pointer}
.srch-res{overflow-y:auto;padding:6px 0 10px}
.srch-res h4{margin:12px 18px 4px;font-size:12.5px;color:var(--muted,#7A6F74);font-weight:800}
.srch-res a{display:block;padding:10px 18px;color:var(--ink,#3A3236);text-decoration:none;border-left:4px solid transparent}
.srch-res a:hover,.srch-res a.sel{background:var(--rose,#FFEDEA);border-left-color:var(--pink,#F2606A)}
.srch-res a b{display:block;font-size:15px;font-weight:800}
.srch-res a small{display:block;margin-top:2px;font-size:13px;color:var(--muted,#7A6F74);line-height:1.5;word-break:break-all}
.srch-res a time{float:right;font-size:12px;color:var(--muted,#7A6F74);font-weight:600;margin-left:8px}
.srch-res mark{background:#FFE58A;color:inherit;border-radius:3px;padding:0 1px}
.srch-msg{padding:28px 18px;text-align:center;color:var(--muted,#7A6F74);font-size:14px;line-height:1.7}
@media (max-width:640px){ .srch-dim{padding:12px 8px} .srch-box{max-height:calc(100vh - 24px)} }`;
const ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4.2-4.2"/></svg>';

let dim, inp, res, sel = 0, links = [], timer = null;
// 모양은 페이지를 열 때 바로 넣어요 (🔍 버튼이 처음부터 보이게)
{ const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st) }
function build(){
  dim = document.createElement('div'); dim.className = 'srch-dim';
  dim.innerHTML = `<div class="srch-box" role="dialog" aria-label="홈페이지 검색">
    <div class="srch-top">${ICON}<input type="search" placeholder="무엇을 찾으세요? (예: 이용 시간, 후원, 소식지)" aria-label="검색어" autocomplete="off" enterkeyhint="search"><button type="button">닫기</button></div>
    <div class="srch-res"></div></div>`;
  document.body.appendChild(dim);
  inp = dim.querySelector('input'); res = dim.querySelector('.srch-res');
  dim.addEventListener('click', e => { if(e.target === dim) close() });
  dim.querySelector('.srch-top button').onclick = close;
  inp.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(run, 150) });
  inp.addEventListener('keydown', e => {
    if(e.key === 'ArrowDown' || e.key === 'ArrowUp'){ e.preventDefault(); select(sel + (e.key === 'ArrowDown' ? 1 : -1)) }
    else if(e.key === 'Enter' && links[sel]){ e.preventDefault(); links[sel].click() }
  });
  res.addEventListener('click', e => {
    const a = e.target.closest('a'); if(!a) return;
    close();
    // 같은 페이지 안의 칸으로 갈 때: 부드러운 스크롤이 멈춰 있는 환경도 있어서, 안 움직였으면 바로 옮겨요
    const h = a.getAttribute('href');
    if(h.startsWith('#')) setTimeout(() => { const el = document.querySelector(h); if(el && Math.abs(el.getBoundingClientRect().top) > 150) el.scrollIntoView({ behavior: 'instant' }) }, 450);
  });
  hint();
}
function hint(){ res.innerHTML = '<div class="srch-msg">홈페이지 안내와 게시판 글을 한 번에 찾아요.<br><small>띄어쓰기는 상관없어요 · 사진·첨부 파일 속 글자는 찾지 못해요</small></div>' }
function select(i){
  if(!links.length) return;
  sel = (i + links.length) % links.length;
  links.forEach((a, k) => a.classList.toggle('sel', k === sel));
  links[sel].scrollIntoView({ block: 'nearest' });
}
export function open(){
  if(!dim) build();
  dim.classList.add('on'); inp.focus(); inp.select();
  loadPages().catch(() => {}); loadPosts().catch(() => {});   // 미리 불러 두기
}
function close(){ dim && dim.classList.remove('on') }

async function run(){
  const q = inp.value.trim(), ws = terms(q);
  if(!ws.length){ hint(); links = []; return }
  res.innerHTML = '<div class="srch-msg">찾는 중…</div>';
  let pg = [], ps = [];
  try{ pg = await loadPages() }catch(e){}
  try{ ps = await loadPosts() }catch(e){}
  if(inp.value.trim() !== q) return;   // 그사이 검색어가 바뀌었으면 버려요
  const pageHits = pg.map(x => [x, hit(x, ws)]).filter(x => x[1]).sort((a, b) => b[1] - a[1]).map(x => x[0]);
  const postHits = ps.map(x => [x, hit(x, ws)]).filter(x => x[1]).sort((a, b) => b[1] - a[1] || b[0].at - a[0].at).map(x => x[0]);
  if(!pageHits.length && !postHits.length){
    res.innerHTML = `<div class="srch-msg">「${esc(q)}」에 맞는 내용을 찾지 못했어요.${auth.currentUser ? '' : '<br><small>활동 갤러리 같은 회원 전용 게시판은 로그인하면 함께 찾아요.</small>'}</div>`;
    links = []; return;
  }
  const row = x => `<a href="${x.href}">${x.at ? `<time>${new Date(x.at).toLocaleDateString('ko-KR')}</time>` : ''}<b>${mark(x.title, spans(x.title, ws))}</b><small>${snippet(x.text, ws)}</small></a>`;
  let h = '';
  if(pageHits.length) h += `<h4>🏠 홈페이지 안내</h4>${pageHits.map(row).join('')}`;
  for(const [b, B] of Object.entries(BOARDS)){
    const list = postHits.filter(x => x.board === b);
    if(list.length) h += `<h4>${B.icon} ${B.name} ${list.length}</h4>${list.slice(0, 20).map(row).join('')}${list.length > 20 ? `<div class="srch-msg" style="padding:6px 18px">… 더 있어요. 낱말을 더 넣어 좁혀 보세요.</div>` : ''}`;
  }
  res.innerHTML = h;
  links = [...res.querySelectorAll('a')]; select(0);
}

/* ---------- 🔍 버튼 달기 ---------- */
function addButton(where, before){
  if(!where) return;
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'srch-btn'; b.title = '검색 (Ctrl+K)'; b.setAttribute('aria-label', '검색'); b.innerHTML = ICON;
  b.onclick = open;
  where.insertBefore(b, before || where.firstChild);
}
// 홈페이지: PC는 오른쪽 위 아이콘 줄 맨 앞, 휴대폰은 ☰ 버튼 옆
addButton(document.querySelector('.hdr-r'));
const burger = document.querySelector('.nav .burger');
if(burger){ addButton(burger.parentNode, burger); document.querySelectorAll('.nav > .srch-btn')[0]?.classList.add('srch-m') }
// 게시판: 오른쪽 위
addButton(document.querySelector('.hd .right'));
{ const st = document.createElement('style');
  st.textContent = '.nav > .srch-btn.srch-m{display:none;margin-left:auto;margin-right:8px} @media (max-width:1023px){ .nav > .srch-btn.srch-m{display:inline-flex} }';
  document.head.appendChild(st); }

addEventListener('keydown', e => {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable;
  if((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k'){ e.preventDefault(); open() }
  else if(e.key === '/' && !typing){ e.preventDefault(); open() }
  else if(e.key === 'Escape' && dim?.classList.contains('on')) close();
});
