// 원미지역아동센터 – 메신저 알림 (홈페이지 모든 페이지 공통)
// 선생님·관리자에게만: 오른쪽 아래 💬 버튼(안 읽은 대화 수), 새 메시지가 오면 버튼 위에 알림 팝업 + 알림음.
// 버튼이나 팝업을 누르면 메신저가 작은 창으로 따로 떠요 (홈페이지를 보면서 대화할 수 있게).
import { db, watchMember } from './fb.js?v=11';
import { roleOf } from './board.js?v=21';
import { collection, query, where, onSnapshot, doc, setDoc, serverTimestamp } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js';

/* ---------- 알림음: 파일 없이 브라우저에서 바로 만드는 '딩동' ---------- */
let actx = null;
const unlock = () => { try{ actx = actx || new (window.AudioContext || window.webkitAudioContext)(); if(actx.state === 'suspended') actx.resume() }catch(e){} };
['pointerdown', 'keydown', 'touchstart'].forEach(ev => addEventListener(ev, unlock, { passive: true }));   // 브라우저는 한 번 누른 뒤에야 소리를 허락해요
export function chime(){
  if(localStorage.getItem('wonmi-chat-sound') === 'off') return;
  try{
    unlock(); if(!actx) return;
    const t = actx.currentTime, g = actx.createGain();
    g.connect(actx.destination);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
    [[880, 0], [1318.5, 0.16]].forEach(([f, d]) => {   // 라 → 미 (딩-동)
      const o = actx.createOscillator(); o.type = 'sine'; o.frequency.value = f;
      o.connect(g); o.start(t + d); o.stop(t + 0.9);
    });
  }catch(e){}
}
/* 같은 메시지로 여러 탭이 동시에 울리지 않게: 먼저 잡은 탭만 울려요 */
export function chimeOnce(key){
  const k = 'wonmi-chime:' + key, now = Date.now(), prev = +localStorage.getItem(k) || 0;
  if(now - prev < 5000) return;
  localStorage.setItem(k, now); chime();
  setTimeout(() => localStorage.removeItem(k), 10000);
}

/* 같은 메시지 알림은 여러 탭·창 중 한 곳에서만 (먼저 잡은 곳이 보여 줘요) */
export function claimOnce(key){
  const k = 'wonmi-noti:' + key, now = Date.now(), prev = +localStorage.getItem(k) || 0;
  if(now - prev < 5000) return false;
  localStorage.setItem(k, now); setTimeout(() => localStorage.removeItem(k), 10000);
  return true;
}
/* PC 알림(바탕화면 오른쪽 아래): 홈페이지가 다른 창 뒤에 있거나 다른 탭을 보고 있을 때 */
export function osNotify(key, title, body, onClick){
  if(!('Notification' in window) || Notification.permission !== 'granted' || !claimOnce(key)) return;
  try{
    const n = new Notification(title, { body, tag: key.split(':')[0], icon: 'logo-mark.png' });
    n.onclick = () => { window.focus(); n.close(); onClick && onClick() };
  }catch(e){}
}

/* 메신저 창 띄우기 (이미 떠 있으면 그 창으로) */
export function openChat(roomId){
  const url = 'messenger.html' + (roomId ? '?room=' + encodeURIComponent(roomId) : '');
  if(matchMedia('(max-width:700px)').matches){ location.href = url; return }   // 휴대폰은 그냥 이동
  const w = Math.min(460, screen.availWidth), h = Math.min(720, screen.availHeight - 40);
  const win = window.open(url, 'wonmiChat', `width=${w},height=${h},left=${screen.availWidth - w - 20},top=40`);
  if(win){ win.focus() } else location.href = url;   // 팝업이 막혔으면 그냥 이동
}

/* ---------- 접속 상태: 온라인 / 자리비움 / 오프라인 ----------
   presence/{내 아이디} 하나에 사람 기준으로 남겨요 (PC·휴대폰 등 기기가 여러 개여도 하나):
   - at   : 홈페이지(메신저 포함)가 열려 있는 기기가 1분마다 남기는 시각 → 2분 30초 안이면 '온라인'
   - act  : 어느 기기에서든 마지막으로 마우스·키보드·터치가 있었던 시각 → 10분 넘게 없으면 '자리비움'
            (가만히 둔 PC가 휴대폰에서 쓰는 사람을 '자리비움'으로 덮어쓰지 않아요: 움직인 기기만 act를 써요)
   - manual, manualAt : 메신저 버튼으로 직접 켠 자리비움. 모든 기기에서 같이 보이고,
            다시 누르거나 로그아웃하면 풀리고, 날짜가 바뀌어도 풀려요.
   창을 닫으면 '오프라인'으로 바꾸고, 다른 탭·기기가 열려 있으면 그쪽이 곧 다시 '온라인'으로 바꿔요. */
export const ONLINE_MS = 150 * 1000;
export const AWAY_MS = 10 * 60 * 1000;
const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
export const isOnline = p => !!p && p.on !== false && Date.now() - ms(p.at) < ONLINE_MS;
export const manualAway = p => !!p && p.manual === true && sameDay(ms(p.manualAt), Date.now());
export const isAway = p => isOnline(p) && (manualAway(p)
  || (p.act ? Date.now() - ms(p.act) > AWAY_MS : p.away === true));   // away: 예전 방식 기록
let presUid = null, presTimer = null, presActive = null;
const presRef = () => doc(db, 'presence', presUid);
/* 메신저 버튼: 직접 자리비움 켜기·끄기 (끄면 지금 움직인 것으로 쳐서 바로 '온라인') */
export function setManualAway(on){
  if(!presUid) return Promise.resolve();
  const d = { at: serverTimestamp(), on: true, manual: !!on, manualAt: serverTimestamp() };
  if(!on){ d.act = serverTimestamp(); localStorage.setItem('wonmi-actw:' + presUid, Date.now()) }
  return setDoc(presRef(), d, { merge: true });
}
export function startPresence(uid){
  if(presUid === uid) return;
  stopPresence(); presUid = uid; if(!uid) return;
  const KEY = 'wonmi-pres:' + uid, ACT = 'wonmi-act:' + uid, ACTW = 'wonmi-actw:' + uid;
  const num = k => +localStorage.getItem(k) || 0;
  // 1분에 한 번 '여기 있어요' (탭이 여러 개여도 한 번). 그사이 움직였으면 act도 함께
  const beat = force => {
    const now = Date.now(), needAct = num(ACT) > num(ACTW) && now - num(ACTW) > 60 * 1000;
    if(!force && !needAct && now - num(KEY) < 55 * 1000) return;
    const d = { at: serverTimestamp(), on: true };
    if(force || needAct){ d.act = serverTimestamp(); localStorage.setItem(ACTW, now) }
    localStorage.setItem(KEY, now);
    setDoc(doc(db, 'presence', uid), d, { merge: true }).catch(() => {});
  };
  // 움직임 기록 (15초에 한 번만). 1분 넘게 act를 안 썼으면 바로 써요 (자리비움에서 곧바로 '온라인'으로)
  let lastMark = 0;
  presActive = () => {
    if(Date.now() - lastMark < 15 * 1000) return;
    lastMark = Date.now();
    localStorage.setItem(ACT, lastMark);
    beat(false);
  };
  localStorage.setItem(ACT, Date.now());   // 페이지를 연 것도 움직임이에요
  ACT_EVENTS.forEach(ev => addEventListener(ev, presActive, { passive: true, capture: true }));
  beat(true);
  presTimer = setInterval(() => beat(false), 20 * 1000);
  addEventListener('pagehide', presBye);
}
const ACT_EVENTS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'scroll'];
function presBye(){
  if(!presUid) return;
  localStorage.removeItem('wonmi-pres:' + presUid);   // 남은 탭이 곧바로 다시 써요
  // merge: 창을 닫아도 직접 켠 자리비움·마지막 움직임은 그대로 (로그아웃할 때만 지워요: fb.js logOut)
  setDoc(presRef(), { at: serverTimestamp(), on: false }, { merge: true }).catch(() => {});
}
function stopPresence(){
  clearInterval(presTimer); removeEventListener('pagehide', presBye);
  if(presActive) ACT_EVENTS.forEach(ev => removeEventListener(ev, presActive, { capture: true }));
  presUid = null; presActive = null;
}
watchMember((user, profile, admin) => {
  const staff = !!user && roleOf(profile, admin).staff;
  // 선생님·관리자·센터장 표시: 사진 저장 막기(noimgsave.js)에서 이분들은 빼요
  document.documentElement.toggleAttribute('data-staff', staff);
  startPresence(staff ? user.uid : null);
});

if(!/messenger\.html$/.test(location.pathname)) start();

function start(){
  const css = `
  .cdock{position:fixed;right:24px;bottom:24px;z-index:90;display:flex;flex-direction:column;align-items:flex-end;gap:10px;font-family:'NanumSquareRound','Noto Sans KR',sans-serif}

  .cdock .cbtn,.float .cbtn{width:60px;height:60px;border-radius:50%;border:0;background:#D9414E;color:#fff;font-size:24px;box-shadow:0 6px 16px rgba(120,40,50,.22);cursor:pointer;position:relative;display:grid;place-items:center;transition:transform .15s}
  .cbtn:hover{background:#C1323F}
  .cbtn .cn{position:absolute;top:-4px;right:-4px;min-width:22px;height:22px;padding:0 6px;border-radius:11px;background:#3A3236;color:#fff;font-size:12px;font-weight:800;line-height:22px;text-align:center;box-shadow:0 2px 6px rgba(0,0,0,.15)}
  .cbtn .cn:empty{display:none}
  .cbtn.ring{animation:cring .9s}
  @keyframes cring{20%,60%{transform:rotate(-12deg)}40%,80%{transform:rotate(12deg)}}
  .cpop{position:fixed;right:24px;z-index:91;width:300px;max-width:calc(100vw - 32px);background:#fff;border-radius:8px;box-shadow:0 14px 36px rgba(80,40,50,.18);border:1px solid #EFE3E0;border-top:3px solid #D9414E;padding:14px 16px;cursor:pointer;display:flex;gap:12px;align-items:flex-start;animation:cin .25s ease-out}
  .cpop .av{flex:none;width:40px;height:40px;border-radius:50%;background:#D9414E;color:#fff;display:grid;place-items:center;font-weight:800}
  .cpop b{display:block;color:#3A3236;font-size:14.5px;margin-bottom:2px}
  .cpop p{margin:0;color:#7A6F74;font-size:13.5px;line-height:1.45;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;word-break:break-all}
  .cpop small{display:block;color:#D9414E;font-weight:800;font-size:12px;margin-top:6px}
  .cpop .x{position:absolute;top:6px;right:10px;border:0;background:none;color:#B9AEB2;font-size:18px;cursor:pointer}
  @keyframes cin{from{opacity:0;transform:translateY(12px)}}
  @media (prefers-reduced-motion:reduce){.cpop,.cbtn.ring{animation:none}}
  @media (max-width:700px){.cdock{right:14px;bottom:14px}.cpop{right:16px}}`;
  let me = null, unsub = null, first = true, seen = {}, btn = null, pops = [];
  const baseTitle = document.title.replace(/^\(\d+\+?\) /, '');

  watchMember((user, profile, admin) => {
    if(unsub){ unsub(); unsub = null }
    if(!user || !roleOf(profile, admin).staff){ btn?.remove(); btn = null; document.title = document.title.replace(/^\(\d+\+?\) /, ''); return }
    me = user.uid; first = true; seen = {};
    mount();
    unsub = onSnapshot(query(collection(db, 'rooms'), where('members', 'array-contains', me)), snap => {
      const rooms = snap.docs.map(d => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) }));
      let n = 0;
      for(const r of rooms){
        const at = ms(r.last?.at), read = ms(r.reads?.[me]);
        const unread = r.last && r.last.uid !== me && at > read;
        if(unread) n++;
        if(unread && !first && seen[r.id] !== at && !r.last.sys) alert(r, at);
        seen[r.id] = at;
      }
      first = false;
      btn.querySelector('.cn').textContent = n ? (n > 9 ? '9+' : n) : '';
      btn.title = n ? `안 읽은 대화 ${n}개 · 메신저 열기` : '메신저 열기';
      // 탭 제목에도 안 읽은 대화 수: 다른 탭을 보고 있어도 보여요
      const t = document.title.replace(/^\(\d+\+?\) /, '') || baseTitle;
      document.title = (n ? `(${n > 9 ? '9+' : n}) ` : '') + t;
    }, e => console.warn(e));
  });

  function mount(){
    if(btn) return;
    if(!document.getElementById('cdock-css')){ const s = document.createElement('style'); s.id = 'cdock-css'; s.textContent = css; document.head.appendChild(s) }
    btn = document.createElement('button');
    btn.className = 'cbtn'; btn.type = 'button'; btn.setAttribute('aria-label', '메신저 열기');
    btn.innerHTML = '<svg viewBox="0 0 32 32" width="30" height="30" aria-hidden="true"><path d="M16 4C8.8 4 3 8.9 3 15c0 3.4 1.8 6.4 4.6 8.4L6.5 28l5.3-2.9c1.3.4 2.7.6 4.2.6 7.2 0 13-4.9 13-11S23.2 4 16 4z" fill="#fff"/><circle cx="10.5" cy="15" r="2.1" fill="#EC5F9C"/><circle cx="16" cy="15" r="2.1" fill="#EC5F9C"/><circle cx="21.5" cy="15" r="2.1" fill="#EC5F9C"/></svg><span class="cn"></span>';
    btn.onclick = () => openChat();
    const float = document.querySelector('.float');   // 첫 화면: 이용 상담·맨 위로 버튼과 한 줄로
    if(float) float.prepend(btn);
    else { const d = document.createElement('div'); d.className = 'cdock'; d.appendChild(btn); document.body.appendChild(d) }
  }

  function alert(r, at){
    chimeOnce(r.id + ':' + at);
    const title0 = r.dm ? (r.names?.[r.last.uid] || r.last.name) : (r.name || '단체 대화');
    if(document.hidden || !document.hasFocus()) osNotify(r.id + ':' + at, title0, (r.dm ? '' : r.last.name + ': ') + (r.last.text || ''), () => openChat(r.id));
    btn.classList.remove('ring'); void btn.offsetWidth; btn.classList.add('ring');
    pops.filter(p => p.dataset.room === r.id).forEach(p => p.remove());   // 같은 방 알림은 하나만
    const title = r.dm ? (r.names?.[r.last.uid] || r.last.name) : (r.name || '단체 대화');
    const p = document.createElement('div');
    p.className = 'cpop'; p.dataset.room = r.id; p.setAttribute('role', 'status');
    p.innerHTML = `<span class="av"></span><div><b></b><p></p><small>눌러서 답장하기${'Notification' in window && Notification.permission === 'default' ? ' · <u class="pc">PC 알림 켜기</u>' : ''}</small></div><button class="x" aria-label="닫기">×</button>`;
    p.querySelector('.av').textContent = (r.last.name || '?').slice(0, 1);
    p.querySelector('b').textContent = title;
    p.querySelector('p').textContent = (r.dm ? '' : r.last.name + ': ') + (r.last.text || '');
    p.onclick = async e => {
      if(e.target.closest('.pc')){ e.stopPropagation(); await Notification.requestPermission(); e.target.closest('.pc').remove(); return }
      close(p); if(!e.target.closest('.x')) openChat(r.id);
    };
    document.body.appendChild(p); pops.push(p); place();
    p._t = setTimeout(() => close(p), 8000);
  }
  function close(p){ clearTimeout(p._t); p.remove(); pops = pops.filter(x => x !== p); place() }
  function place(){   // 버튼 위로 차곡차곡 (최근 3개까지)
    while(pops.length > 3) close(pops[0]);
    const b = btn.getBoundingClientRect(); let y = innerHeight - b.top + 12;
    [...pops].reverse().forEach(p => { p.style.bottom = y + 'px'; y += p.offsetHeight + 10 });
  }
}
function ms(t){ return t ? (t.toMillis ? t.toMillis() : +t) : 0 }
