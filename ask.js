// 홈페이지 공통 알림창: 브라우저 기본 창(confirm·alert·prompt) 대신 써요
// await askBox({ t:제목, m:설명, ok:실행 버튼, no:닫는 버튼, kind:'del'|'warn'|'ask'|'info'|'edit', input:{ value, label, hint, match }, must })
//  - 묻는 창은 true/false, 입력하는 창은 적은 글자(그만두면 null)를 돌려줘요
//  - del·warn은 닫는 버튼이 먼저 골라져 있어서 Enter를 잘못 눌러도 실행되지 않아요
//  - input.match: 그 글자를 똑같이 적어야 실행 버튼이 켜져요 / must: Esc로 닫을 수 없어요
const ICON = {
  del: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/>',
  warn: '<circle cx="12" cy="12" r="9"/><path d="M12 7v6M12 16.5v.01"/>',
  ask: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9.5a2.5 2.5 0 1 1 3.6 2.2c-.8.4-1.2.9-1.2 1.8M12 16.8v.01"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.01"/>',
  edit: '<path d="M4 20l4-1L19 8l-3-3L5 16z"/>'
};
const css = document.createElement('style');
css.textContent = `
dialog.askbox{position:fixed;inset:0;margin:auto;width:min(320px,calc(100vw - 32px));max-width:none;height:fit-content;max-height:calc(100dvh - 32px);overflow-y:auto;padding:18px 16px 16px;border:0;border-radius:12px;background:#fff;color:#3A3236;box-shadow:0 12px 32px rgba(90,40,50,.25);text-align:center;font-size:15px;line-height:1.5}
dialog.askbox::backdrop{background:rgba(46,36,64,.5)}
.askbox form{all:unset;display:block}
.askbox .i{width:44px;height:44px;margin:0 auto 8px;border-radius:50%;background:#FFF0EF;color:#D9414E;display:grid;place-items:center}
.askbox h3{margin:0;padding:0;border:0;font-size:18px;font-weight:700;line-height:1.4;color:#3A3236;word-break:keep-all;overflow-wrap:anywhere}
.askbox p{margin:3px 0 0;font-size:14.5px;color:#6F6469;white-space:pre-line;word-break:keep-all;overflow-wrap:anywhere}
.askbox input{box-sizing:border-box;width:100%;height:38px;margin:10px 0 0;padding:0 12px;border:1px solid #EFCFCD;border-radius:8px;background:#fff;color:#3A3236;font:inherit;font-size:16px}
.askbox .b{display:flex;gap:8px;margin-top:14px}
.askbox .b button{flex:1;height:38px;min-height:0;margin:0;padding:0 12px;border:1px solid #EFCFCD;border-radius:8px;background:#fff;color:#3A3236;font:inherit;font-size:15px;font-weight:700;cursor:pointer}
.askbox .b button:hover{background:#FFF8F7}
.askbox .b .go{background:#D9414E;border-color:#D9414E;color:#fff} .askbox .b .go:hover{background:#C53541} .askbox .b .go:disabled{opacity:.4;cursor:default}
.askbox :focus-visible{outline:2px solid #3A3236;outline-offset:1px}`;
document.head.append(css);
let open = false;
export function askBox({ t, m = '', ok = '확인', no = '취소', kind = 'ask', input = null, must = false }){
  const none = input ? null : false;
  if(open) return Promise.resolve(none);   // 창은 한 번에 하나만
  open = true;
  return new Promise(done => {
    const d = document.createElement('dialog'), f = document.createElement('form'), at = Date.now();
    d.className = 'askbox'; d.setAttribute('aria-labelledby', 'askboxT');
    f.innerHTML = `<div class="i" aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICON[kind] || ICON.ask}</svg></div><h3 id="askboxT"></h3><p></p><div class="b"><button class="go"></button></div>`;
    const go = f.querySelector('.go'), p = f.querySelector('p');
    f.querySelector('h3').textContent = t; go.textContent = ok;
    if(m) p.textContent = m; else p.remove();
    let inp = null, x = null, ended = false;
    // 브라우저의 close 신호는 늦게 올 수 있어서 기다리지 않고 바로 답해요
    const finish = v => { if(ended) return; ended = true; if(d.open) d.close(); d.remove(); open = false; window.askDim?.(false); done(v) };
    if(input){
      inp = document.createElement('input'); inp.type = 'text'; inp.autocomplete = 'off';
      inp.value = input.value || ''; inp.placeholder = input.hint || ''; inp.setAttribute('aria-label', input.label || t);
      if(input.max) inp.maxLength = input.max;
      f.querySelector('.b').before(inp);
      if(input.match){ const sync = () => go.disabled = inp.value.trim() !== input.match; inp.oninput = sync; sync() }
    }
    if(no && kind !== 'info'){ x = document.createElement('button'); x.type = 'button'; x.textContent = no; x.onclick = () => finish(none); go.after(x) }
    f.onsubmit = e => { e.preventDefault(); if(go.disabled || (x && Date.now() - at < 350)) return; finish(inp ? inp.value : true) };   // 두 번 빠르게 누른 것이 실행으로 넘어가지 않게
    d.addEventListener('keydown', e => e.stopPropagation());   // 뒤 화면의 단축키가 움직이지 않게
    d.addEventListener('cancel', e => { e.stopPropagation(); e.preventDefault(); if(!must) finish(none) });
    d.addEventListener('close', e => { e.stopPropagation(); if(!ended){ if(must) d.showModal(); else finish(none) } });
    d.append(f); document.body.append(d); window.askDim?.(true); d.showModal();
    if(inp){ inp.focus(); inp.select() } else (x && (kind === 'del' || kind === 'warn') ? x : go).focus();
  });
}
window.askBox = askBox;
