/* 사진 저장 막기 (가벼운 보호): 오른쪽 클릭 '이미지 저장', 휴대폰에서 꾹 눌러 저장, 끌어다 놓기를 막아요.
   화면 캡처나 다른 기기로 찍는 것까지는 막을 수 없어요. 글자 복사는 그대로 돼요.
   선생님·관리자·센터장은 막지 않아요 (chatdock.js가 로그인을 확인하고 <html data-staff>를 붙여요).
   글쓰기 칸(편집 중인 글) 안의 사진도 막지 않아요. */
(() => {
  const st = document.createElement('style');
  st.textContent = 'html:not([data-staff]) img:not([contenteditable] img){-webkit-user-drag:none;-webkit-touch-callout:none;-webkit-user-select:none;user-select:none}';
  document.head.appendChild(st);
  const photo = e => {
    if(document.documentElement.hasAttribute('data-staff')) return false;
    const t = e.target;
    return t instanceof Element && t.closest('img') && !t.closest('[contenteditable="true"]');
  };
  document.addEventListener('contextmenu', e => { if(photo(e)) e.preventDefault() }, true);
  document.addEventListener('dragstart', e => { if(photo(e)) e.preventDefault() }, true);
})();
