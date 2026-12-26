// 다른 페이지 맨 위 분홍 띠의 "이름 님 ▾" 계정 메뉴 (메인 홈페이지의 프로필 메뉴와 같은 모양)
// 쓰는 법: 넣을 자리에 <div data-profile></div>, 페이지 끝에 <script type="module" src="profile.js?v=2"></script>
import { watchMember, logOut, STATUS_LABEL, loginIdOf, naverIdOf } from './fb.js?v=11';
import { roleOf } from './board.js?v=21';

const css = `
.pf{position:relative;display:inline-block}
.pf-btn{width:40px;height:40px;border-radius:50%;border:0;background:linear-gradient(135deg,#FF8A80,#EC5F9C);color:#fff;font-family:inherit;font-weight:700;font-size:16px;line-height:1;display:flex;align-items:center;justify-content:center;cursor:pointer;padding:0}
.pf-btn:hover,.pf.on .pf-btn{box-shadow:0 0 0 4px #FFD9D2}
.pf-btn:focus-visible{outline:3px solid #EC5F9C;outline-offset:2px}
.pf-menu{position:absolute;top:calc(100% + 10px);right:0;min-width:210px;background:#fff;border:1px solid #F3E6E3;border-radius:14px;padding:8px;box-shadow:0 16px 36px rgba(190,90,90,.16);opacity:0;visibility:hidden;transform:translateY(-6px);transition:.15s;z-index:200;text-align:left}
.pf.on .pf-menu{opacity:1;visibility:visible;transform:none}
.pf-menu a,.pf-menu button{display:flex;align-items:center;gap:8px;width:100%;background:none;border:0;padding:10px 12px;border-radius:9px;font:inherit;font-size:15px;white-space:nowrap;color:#3A3236;text-decoration:none;cursor:pointer;text-align:left}
.pf-menu a:hover,.pf-menu button:hover,.pf-menu a[aria-current]{background:#FFEDEA;color:#F2606A}
.pf-menu .out{color:#C62842}
.pf-h{padding:8px 12px 10px;border-bottom:1px solid #F3E6E3;margin-bottom:6px}
.pf-h b{display:block;font-size:15px;color:#3A3236}
.pf-h small{display:block;margin-top:2px;color:#8A7AA0;font-size:12.5px}
.pf-l{padding:6px 12px 2px;font-size:12px;font-weight:800;color:#B07A86}
.pf-sep{height:1px;background:#F3E6E3;margin:6px 4px}
.pf-login{display:inline-flex;align-items:center;border:1px solid #F3E6E3;background:#fff;color:#3A3236;border-radius:12px;padding:8px 16px;font-weight:700;font-size:14.5px;text-decoration:none;white-space:nowrap}
.pf-login:hover{border-color:#F2606A;color:#F2606A}
`;
{ const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st) }

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const here = location.pathname.split('/').pop() + location.hash;
const item = (href, label) => `<a href="${href}"${here === href ? ' aria-current="page"' : ''}>${label}</a>`;

function draw(user, profile, admin){
  const slots = document.querySelectorAll('[data-profile]');
  // 자료실 같은 선생님·관리자 전용 메뉴
  const staffNow = !!user && roleOf(profile, admin).staff;
  document.querySelectorAll('[data-role="teacher"]').forEach(el => el.classList.toggle('hide', !staffNow));
  if(!user){
    slots.forEach(el => el.innerHTML = el.closest('.ubar') ? `<a href="index.html?login=1">로그인</a>` : `<a class="pf-login" href="index.html?login=1">로그인</a>`);
    return;
  }
  const { staff } = roleOf(profile, admin);
  const nm = profile?.name || loginIdOf(user.email) || naverIdOf(profile) || '네이버 회원';
  const role = [profile?.type || '', admin ? '관리자' : '', profile && profile.status !== 'approved' ? STATUS_LABEL[profile.status] : ''].filter(Boolean);
  const html = `
    <div class="pf">
      <button class="pf-btn" type="button" aria-haspopup="true" aria-expanded="false" aria-label="내 계정 메뉴">${esc((profile?.name || nm) + ' 님')}<span class="car" aria-hidden="true">▾</span></button>
      <div class="pf-menu">
        <div class="pf-h"><b>${esc(profile ? profile.name + '님' : nm)}</b><small>${esc([...new Set(role)].join(' · ') || '회원 정보 없음')}</small></div>
        ${staff ? `<a href="admin.html#talent">관리 페이지</a><a href="board.html#files">자료실</a><a href="https://accounts.google.com/AccountChooser?Email=wonmii8439%40gmail.com&amp;continue=https%3A%2F%2Fmail.google.com%2Fmail%2F" target="_blank" rel="noopener">메일함</a><div class="pf-sep"></div>` : ''}
        <a href="index.html">홈페이지</a>
        <a href="me.html">내 정보</a>
        <button class="out" type="button" data-out>로그아웃</button>
      </div>
    </div>`;
  slots.forEach(el => el.innerHTML = html);
  // 관리 페이지 위쪽 탭: 회원·대문 사진은 관리자에게만
  document.querySelectorAll('[data-admin-only]').forEach(el => el.hidden = !admin);
}

const close = except => document.querySelectorAll('.pf.on').forEach(p => { if(p !== except){ p.classList.remove('on'); p.querySelector('.pf-btn').setAttribute('aria-expanded', 'false') } });
document.addEventListener('click', e => {
  const btn = e.target.closest('.pf-btn');
  if(btn){
    const p = btn.closest('.pf'); close(p);
    const on = p.classList.toggle('on'); btn.setAttribute('aria-expanded', on);
    return;
  }
  if(e.target.closest('[data-out]')){ close(); logOut(); return }
  if(e.target.closest('.pf-menu a')){ close(); return }   // 같은 페이지 안 이동(#kids 등)도 메뉴는 닫아요
  if(!e.target.closest('.pf')) close();
});
document.addEventListener('keydown', e => { if(e.key === 'Escape') close() });

watchMember((user, profile, admin) => draw(user, profile, admin));
