// 메인 홈페이지 달력: 일정 보기 (공개 범위에 따라) · 선생님·관리자는 등록·수정·삭제
// 일정 저장: events/{id} { title, start:'YYYY-MM-DD', end:'YYYY-MM-DD', time, memo, color, vis:'public'|'member'|'staff', by, byName }
import { db, watchMember, listMembers } from './fb.js?v=11';
import { askBox } from './ask.js?v=1';
import { holidays, holidaysOn, isSunday } from './holiday.js?v=1';
import { roleOf, esc } from './board.js?v=21';
import { collection, query, where, onSnapshot, getDocs, addDoc, updateDoc, deleteDoc, doc, serverTimestamp } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js';

const COLORS = { pink:'#F2606A', orange:'#F08A24', green:'#2FA36B', blue:'#2F8FCB', purple:'#8A55C9' };
const VIS = { public:'모두 공개', member:'회원만', staff:'선생님만' };
const VIS_ICON = { public:'', member:'👪', staff:'🔒' };

const css = `
.cal .d{cursor:pointer;padding:5px 0 9px}
.cal .d:hover{background:var(--lavender)}
.cal .d.cv-pick{outline:2px solid var(--pink);outline-offset:-2px}
.cal .d .dots{position:absolute;left:0;right:0;top:auto;bottom:3px;height:5px;line-height:0;display:flex;justify-content:center;align-items:center;gap:2px}
.cal .d .dots i{width:5px;height:5px;border-radius:50%}
.cal .d.hol{color:#D9414E!important}
.cal .d.today.hol{color:#fff!important}
.cal .d .off{display:block;font-style:normal;font-weight:700;font-size:10px;line-height:12px}
.cal-ev li.hd{cursor:default;color:#D9414E}
.cal-ev li.hd:hover{background:none!important}
.cal-ev li.hd small{color:#D9414E;font-weight:700}
.cal .today .dots i{box-shadow:0 0 0 1px #fff}
.cal .ev{background:none;font-weight:700}
.cal .ev::after{display:none}
.cal .today{background:var(--pink)}
.cal-ev{list-style:none;margin-top:10px;max-height:220px;overflow-y:auto}
.cal-ev .cv-day{font-size:12.5px;font-weight:800;color:var(--purple);padding:2px 2px 4px}
.cal-ev li.it{display:flex;align-items:center;gap:7px;padding:6px 8px;border-radius:9px;cursor:pointer;font-size:13.5px;color:var(--ink)}
.cal-ev li.it:hover{background:var(--lavender)}
.cal-ev li.it i{flex:none;width:8px;height:8px;border-radius:50%}
.cal-ev li.it b{flex:none;color:var(--muted);font-weight:700;font-size:12.5px;margin:0;min-width:40px}
.cal-ev li.it span{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cal-ev li.it small{flex:none;color:var(--muted);font-size:12px}
.cal-ev li.none{color:var(--muted);font-size:13px;padding:6px 4px}
.cv-add{display:block;width:100%;margin-top:10px;border:1.5px dashed var(--pink);background:#fff;color:var(--pink);font-weight:800;font-size:14px;border-radius:12px;padding:9px}
.cv-add:hover{background:var(--rose)}
.cv-m{position:fixed;inset:0;z-index:210;display:none;place-items:center;background:rgba(46,36,64,.55);padding:20px}
.cv-m.on{display:grid}
.cv-box{background:#fff;width:100%;max-width:440px;border-radius:22px;padding:24px 24px 20px;box-shadow:0 30px 80px rgba(0,0,0,.25);max-height:calc(100vh - 40px);overflow-y:auto;position:relative}
.cv-box h3{font-size:20px;color:var(--purple);margin:0 26px 14px 0;line-height:1.35}
.cv-x{position:absolute;top:12px;right:14px;background:none;border:0;font-size:26px;color:var(--muted);line-height:1}
.cv-f{margin-bottom:12px}
.cv-f>label,.cv-f>.lb{display:block;font-size:13px;font-weight:700;color:var(--purple);margin-bottom:5px}
.cv-f input[type=text],.cv-f input[type=date],.cv-f input[type=time],.cv-f textarea{width:100%;border:1.5px solid var(--line);border-radius:10px;padding:9px 11px;font:inherit;font-size:15px;color:var(--ink);background:#fff}
.cv-f input:is([type=text],[type=date],[type=time]){box-sizing:border-box;height:46px;padding-top:0;padding-bottom:0}
.cv-f input:focus,.cv-f textarea:focus{outline:2px solid var(--pink);outline-offset:-1px;border-color:transparent}
.cv-f textarea{min-height:70px;resize:vertical}
.cv-box form{padding:0}   /* 홈 화면 로그인 창의 여백이 섞이지 않게 */
.cv-row{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:0 10px}
.cv-sw{display:flex;gap:8px}
.cv-sw label{width:30px;height:30px;border-radius:50%;cursor:pointer;position:relative;display:grid;place-items:center}
.cv-sw input{position:absolute;opacity:0;pointer-events:none}
.cv-sw label:has(input:checked)::after{content:"✓";color:#fff;font-weight:900;font-size:14px}
.cv-sw label:has(input:focus-visible){outline:3px solid var(--purple);outline-offset:2px}
.cv-vis{display:flex;gap:6px;flex-wrap:wrap}
.cv-vis label{border:1.5px solid var(--line);border-radius:999px;padding:6px 13px;font-size:14px;font-weight:700;cursor:pointer;color:var(--muted)}
.cv-vis input{position:absolute;opacity:0;pointer-events:none}
.cv-vis label:has(input:checked){border-color:var(--pink);background:var(--rose);color:var(--pink)}
.cv-vis label:has(input:focus-visible){outline:2px solid var(--pink);outline-offset:2px}
.cv-help{font-size:12.5px;color:var(--muted);margin-top:5px}
.cv-act{display:flex;gap:8px;margin-top:16px}
.cv-act button{box-sizing:border-box;height:46px;border:0;border-radius:12px;padding:0 16px;font-weight:800;font-size:15px}
.cv-act .ok{flex:1;background:var(--pink);color:#fff}
.cv-act .ok:disabled{opacity:.6}
.cv-act .del{background:#fff;color:#C62842;border:1.5px solid #F4C9CF}
.cv-act .sub{background:var(--lavender);color:var(--purple)}
.cv-info{background:var(--bg);border-radius:12px;padding:12px 14px;font-size:14.5px;margin-bottom:12px}
.cv-info div{display:flex;gap:10px;padding:3px 0}
.cv-info span{flex:none;color:var(--muted);width:62px}
.cv-memo{white-space:pre-wrap;font-size:15px;line-height:1.7;margin-bottom:6px}
.cv-err{color:#C62842;font-size:13px;min-height:18px;margin-top:6px}
`;
{ const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st) }

const $ = id => document.getElementById(id);
const pad = n => String(n).padStart(2, '0');
const key = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;
const today = new Date(), todayKey = key(today.getFullYear(), today.getMonth(), today.getDate());
let cy = today.getFullYear(), cm = today.getMonth(), pick = null;
let role = { approved:false, staff:false, admin:false }, me = null;
const byVis = { public:[], member:[], staff:[] };
let events = [];

/* 생일: 아동 명단의 재원 아동 + 승인된 회원. 회원은 관리자에게 모두, 선생님에게는 선생님·센터장만 보여요 (보안 규칙과 같아요). 이름과 월·일만 쓰고, 저장하지는 않아요 */
let bdays = [], bdayFor = '';
const STAFF = ['센터장', '관리자', '선생님'];
const leap = y => new Date(y, 1, 29).getMonth() === 1;
const bdayEvents = y => bdays.filter(b => b.year <= y).map(b => { const k = `${y}-${b.md === '02-29' && !leap(y) ? '02-28' : b.md}`; return { id: `bday-${b.id}`, title: `🎂 ${b.name} 생일`, start: k, end: k, color: b.kid ? 'green' : 'orange', vis: 'staff', bday: true, kid: b.kid, staff: b.staff } });
const shown = () => events.concat(bdayEvents(cy));
async function loadBdays(){
  const who = !me || !role.staff ? '' : me.uid + (role.admin ? ':admin' : ':staff');
  if(who === bdayFor) return;
  bdayFor = who; bdays = [];
  if(!who) return;
  const pick = (list, kid) => list.filter(m => m.name && /^\d{4}-\d{2}-\d{2}$/.test(m.birth || '')).map(m => ({ id: (kid ? 'k-' : 'm-') + m.uid, name: m.name, year: +m.birth.slice(0, 4), md: m.birth.slice(5), kid, staff: !kid && STAFF.includes(m.type) }));
  const res = await Promise.allSettled([
    getDocs(query(collection(db, 'children'), where('status', '==', '재원'))).then(s => pick(s.docs.map(d => ({ uid: d.id, ...d.data() })), true)),
    (role.admin ? listMembers()
      : getDocs(query(collection(db, 'users'), where('status', '==', 'approved'), where('type', 'in', STAFF))).then(s => s.docs.map(d => ({ uid: d.id, ...d.data() })))
    ).then(l => pick(l.filter(m => m.status === 'approved'), false))
  ]);
  if(who !== bdayFor) return;   // 그사이 로그아웃했으면 버려요
  res.forEach(r => r.reason && console.warn('생일을 불러오지 못했어요', r.reason));
  bdays = res.flatMap(r => r.value || []);
  render();
}

/* 그날 걸친 일정 (여러 날 일정 포함), 시간순 */
const onDay = k => shown().filter(e => e.start <= k && (e.end || e.start) >= k).sort((a, b) => (a.time || '').localeCompare(b.time || '') || a.title.localeCompare(b.title, 'ko'));
const md = k => `${+k.slice(5, 7)}/${+k.slice(8, 10)}`;
const range = e => e.end && e.end !== e.start ? `${md(e.start)}~${md(e.end)}` : md(e.start);
const item = (e, label, noTime) => `<li class="it" data-ev="${esc(e.id)}" tabindex="0" role="button"><i style="background:${COLORS[e.color] || COLORS.pink}"></i><b>${esc(label)}</b><span>${esc(e.title)}</span>${e.time && !noTime ? `<small>${esc(e.time)}</small>` : ''}${VIS_ICON[e.vis] ? `<small title="${VIS[e.vis]}">${VIS_ICON[e.vis]}</small>` : ''}</li>`;

/* 쉬는 날: 공휴일은 자동, 임시공휴일·센터 휴무는 제목에 '휴무'나 '임시공휴일'을 넣어 일정을 등록하면 돼요. 일요일은 늘 쉬니 '휴무'라고 따로 적지 않아요 */
const OFF = /휴무|휴원|임시공휴일/;
const holItem = (h, label, off) => `<li class="it hd"><i style="background:#D9414E"></i><b>${esc(label)}</b><span>${esc(h.name)}</span>${off ? '<small>휴무</small>' : ''}</li>`;
const openDay = h => { for(const d = new Date(h.start + 'T00:00:00Z'); d.toISOString().slice(0, 10) <= h.end; d.setUTCDate(d.getUTCDate() + 1)) if(d.getUTCDay()) return true; return false };   // 일요일 말고 쉬는 날이 있는지

function render(){
  $('calTitle').textContent = `${cy}년 ${cm + 1}월`;
  const first = new Date(cy, cm, 1).getDay(), last = new Date(cy, cm + 1, 0).getDate();
  let h = ['일','월','화','수','목','금','토'].map(w => `<div class="w">${w}</div>`).join('');
  for(let i = 0; i < first; i++) h += '<div></div>';
  for(let d = 1; d <= last; d++){
    const k = key(cy, cm, d), dow = (first + d - 1) % 7, list = onDay(k), hol = holidaysOn(k), red = hol.length > 0 || list.some(e => OFF.test(e.title)), off = red && dow !== 0;
    let c = 'd' + (red ? ' hol' : '') + (dow === 0 ? ' sun' : dow === 6 ? ' sat' : '') + (list.length ? ' ev' : '') + (k === todayKey ? ' today' : '') + (k === pick ? ' cv-pick' : '');
    const dots = list.slice(0, 3).map(e => `<i style="background:${COLORS[e.color] || COLORS.pink}"></i>`).join('');
    h += `<div class="${c}" data-day="${k}" role="button" tabindex="0" aria-label="${cm + 1}월 ${d}일${hol.map(h => ' ' + esc(h.name)).join('')}${off ? ' 휴무' : ''}${list.length ? ` 일정 ${list.length}개` : ''}" title="${esc([...hol.map(h => h.name), ...list.map(e => e.title)].join(', '))}">${d}${off ? '<em class="off">휴무</em>' : ''}${dots ? `<span class="dots">${dots}</span>` : ''}</div>`;
  }
  $('cal').innerHTML = h;

  // 아래 목록: 날짜를 골랐으면 그날, 아니면 이번 달 일정
  let li;
  if(pick){
    const list = onDay(pick);
    li = `<li class="cv-day">${md(pick)} 일정</li>` + (holidaysOn(pick).map(h => holItem(h, '공휴일', !isSunday(pick))).join('') + list.map(e => item(e, e.time || '종일', true)).join('') || '<li class="none">일정이 없어요</li>');
  } else {
    const ms = key(cy, cm, 1), me2 = key(cy, cm, last);
    const list = shown().filter(e => e.start <= me2 && (e.end || e.start) >= ms).sort((a, b) => a.start.localeCompare(b.start) || (a.time || '').localeCompare(b.time || ''));
    const hs = holidays(cy).filter(h => h.start <= me2 && h.end >= ms && openDay(h)).map(h => ({ ...h, hol:true }));
    li = [...hs, ...list].sort((a, b) => a.start.localeCompare(b.start)).map(e => e.hol ? holItem(e, range(e), true) : item(e, range(e))).join('');
  }
  $('calEv').innerHTML = li;
  const add = $('cvAdd');
  if(add){ add.classList.toggle('hide', !role.staff); add.textContent = pick ? `+ ${md(pick)} 일정 등록` : '+ 일정 등록' }
}
window.moveCal = n => { cm += n; if(cm < 0){ cm = 11; cy-- } if(cm > 11){ cm = 0; cy++ } pick = null; render() };

/* 날짜·일정 누르기 */
const calBox = $('cal').closest('.box');
calBox.insertAdjacentHTML('beforeend', '<button type="button" class="cv-add hide" id="cvAdd">+ 일정 등록</button>');
$('cvAdd').onclick = () => openForm(null, pick || todayKey);
const onPick = t => {
  const ev = t.closest('[data-ev]'); if(ev) return openView(shown().find(e => e.id === ev.dataset.ev));
  const d = t.closest('[data-day]'); if(d){ pick = pick === d.dataset.day ? null : d.dataset.day; render() }
};
calBox.addEventListener('click', e => onPick(e.target));
calBox.addEventListener('keydown', e => { if((e.key === 'Enter' || e.key === ' ') && e.target.closest('[data-day],[data-ev]')){ e.preventDefault(); onPick(e.target) } });

/* ---------- 창 ---------- */
document.body.insertAdjacentHTML('beforeend', `<div class="cv-m" id="cvM" role="dialog" aria-modal="true" aria-labelledby="cvT"><div class="cv-box"><button type="button" class="cv-x" aria-label="닫기">×</button><div id="cvBody"></div></div></div>`);
const M = $('cvM');
const close = () => M.classList.remove('on');
M.addEventListener('click', e => { if(e.target === M || e.target.closest('.cv-x')) close() });
addEventListener('keydown', e => { if(e.key === 'Escape' && M.classList.contains('on')) close() });
const open = html => { $('cvBody').innerHTML = html; M.classList.add('on') };

function openView(e){
  if(!e) return;
  if(e.bday) return open(`<h3 id="cvT">${esc(e.title)}</h3><div class="cv-info"><div><span>날짜</span>${esc(md(e.start))}</div></div><p class="cv-help">${e.kid || e.staff ? '로그인한 선생님과 관리자' : '관리자'}에게만 보여요. 날짜는 관리 페이지 → ${e.kid ? '아동 → 명단' : '회원'}에서 고쳐요.</p>`);
  const when = e.end && e.end !== e.start ? `${e.start} ~ ${e.end}` : e.start;
  open(`<h3 id="cvT"><i style="display:inline-block;width:11px;height:11px;border-radius:50%;background:${COLORS[e.color] || COLORS.pink};margin-right:7px;vertical-align:2px"></i>${esc(e.title)}</h3>
    <div class="cv-info"><div><span>날짜</span>${esc(when)}</div><div><span>시간</span>${esc(e.time || '종일')}</div>${role.staff ? `<div><span>공개</span>${VIS_ICON[e.vis] || '🌐'} ${VIS[e.vis]}</div><div><span>등록</span>${esc(e.byName || '')}</div>` : ''}</div>
    ${e.memo ? `<p class="cv-memo">${esc(e.memo)}</p>` : ''}
    ${role.staff ? `<div class="cv-act"><button type="button" class="ok" id="cvEdit">수정</button><button type="button" class="del" id="cvDel">삭제</button></div>` : ''}`);
  if(role.staff){
    $('cvEdit').onclick = () => openForm(e);
    $('cvDel').onclick = async () => {
      if(!await askBox({ kind:'del', t:`'${e.title}' 일정을 삭제할까요?`, ok:'삭제' })) return;
      try{ await deleteDoc(doc(db, 'events', e.id)); close() }catch(err){ askBox({ kind:'info', t:'삭제하지 못했어요', m:err.code || err.message }) }
    };
  }
}

function openForm(e, day){
  const v = e || { title:'', start:day, end:'', time:'', memo:'', color:'pink', vis:'public' };
  open(`<h3 id="cvT">${e ? '일정 수정' : '일정 등록'}</h3>
    <form id="cvF" novalidate>
      <div class="cv-f"><label for="cvTitle">제목</label><input type="text" id="cvTitle" maxlength="60" required value="${esc(v.title)}" placeholder="예: 겨울방학 시작, 학부모 상담"></div>
      <div class="cv-row">
        <div class="cv-f"><label for="cvStart">날짜</label><input type="date" max="9999-12-31" id="cvStart" required value="${esc(v.start)}"></div>
        <div class="cv-f"><label for="cvEnd">끝나는 날 <small style="font-weight:400;color:var(--muted)">(여러 날이면)</small></label><input type="date" max="9999-12-31" id="cvEnd" value="${esc(v.end && v.end !== v.start ? v.end : '')}"></div>
      </div>
      <div class="cv-f"><label for="cvTime">시간 <small style="font-weight:400;color:var(--muted)">(비우면 종일)</small></label><input type="time" id="cvTime" value="${esc(v.time)}"></div>
      <div class="cv-f"><span class="lb">색</span><div class="cv-sw">${Object.entries(COLORS).map(([k, c]) => `<label style="background:${c}" title="${k}"><input type="radio" name="cvColor" value="${k}" ${v.color === k ? 'checked' : ''} aria-label="${{pink:'분홍',orange:'주황',green:'초록',blue:'파랑',purple:'보라'}[k]}"></label>`).join('')}</div></div>
      <div class="cv-f"><span class="lb">누가 볼 수 있나요?</span><div class="cv-vis">${Object.entries(VIS).map(([k, l]) => `<label><input type="radio" name="cvVis" value="${k}" ${v.vis === k ? 'checked' : ''}>${VIS_ICON[k] || '🌐'} ${l}</label>`).join('')}</div>
        <p class="cv-help">모두 공개는 홈페이지에 오는 누구나 봐요. 아이 이름 같은 개인정보는 적지 마세요.</p></div>
      <div class="cv-f"><label for="cvMemo">메모 <small style="font-weight:400;color:var(--muted)">(선택)</small></label><textarea id="cvMemo" maxlength="500">${esc(v.memo)}</textarea></div>
      <p class="cv-err" id="cvErr" role="alert"></p>
      <div class="cv-act"><button class="ok" id="cvSave">${e ? '수정 저장' : '등록'}</button>${e ? '<button type="button" class="sub" id="cvBack">취소</button>' : ''}</div>
    </form>`);
  setTimeout(() => $('cvTitle').focus(), 30);
  if(e) $('cvBack').onclick = () => openView(e);
  $('cvF').onsubmit = async ev => {
    ev.preventDefault();
    const title = $('cvTitle').value.trim(), start = $('cvStart').value, endV = $('cvEnd').value;
    if(!title) return $('cvErr').textContent = '제목을 적어 주세요';
    if(!start) return $('cvErr').textContent = '날짜를 골라 주세요';
    if(endV && endV < start) return $('cvErr').textContent = '끝나는 날이 시작하는 날보다 빨라요';
    const data = { title, start, end: endV || start, time: $('cvTime').value, memo: $('cvMemo').value.trim(),
      color: document.querySelector('[name=cvColor]:checked')?.value || 'pink', vis: document.querySelector('[name=cvVis]:checked')?.value || 'public', updatedAt: serverTimestamp() };
    $('cvSave').disabled = true;
    try{
      if(e) await updateDoc(doc(db, 'events', e.id), data);
      else await addDoc(collection(db, 'events'), { ...data, by: me.uid, byName: me.name, createdAt: serverTimestamp() });
      const [y, m] = start.split('-').map(Number); cy = y; cm = m - 1; pick = start;
      close(); render();
    }catch(err){ $('cvErr').textContent = '저장하지 못했어요. 선생님·관리자 계정인지 확인해 주세요. (' + (err.code || err.message) + ')'; $('cvSave').disabled = false }
  };
}

/* ---------- 불러오기: 볼 수 있는 공개 범위만 따로 받아요 (보안 규칙과 맞춰서) ---------- */
const subs = {};
function listen(vis, on){
  if(on && !subs[vis]){
    subs[vis] = onSnapshot(query(collection(db, 'events'), where('vis', '==', vis)), snap => {
      byVis[vis] = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      events = [].concat(byVis.public, byVis.member, byVis.staff); render();
    }, err => console.warn('일정을 불러오지 못했어요', vis, err));
  } else if(!on && subs[vis]){ subs[vis](); delete subs[vis]; byVis[vis] = []; events = [].concat(byVis.public, byVis.member, byVis.staff) }
}
watchMember((user, profile, admin) => {
  role = roleOf(profile, admin);
  me = user ? { uid: user.uid, name: profile?.name || '' } : null;
  listen('public', true); listen('member', !!user && role.approved); listen('staff', !!user && role.staff);
  loadBdays();
  render();
});
render();
