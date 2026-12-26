// 우리나라 공휴일: 해마다 날짜를 자동으로 계산해요 (관공서의 공휴일에 관한 규정 기준, 2026년부터)
// 음력 명절은 해마다 달라서 표로 적어 뒀어요: 연도: [설날, 부처님오신날, 추석]. 2035년이 지나기 전에 다음 해를 이어 적어 주세요
const LUNAR = {
  2026:['02-17','05-24','09-25'], 2027:['02-07','05-13','09-15'], 2028:['01-27','05-02','10-03'], 2029:['02-13','05-20','09-22'], 2030:['02-03','05-09','09-12'],
  2031:['01-23','05-28','10-01'], 2032:['02-11','05-16','09-19'], 2033:['01-31','05-06','09-08'], 2034:['02-19','05-25','09-27'], 2035:['02-08','05-15','09-16']
};
// 선거일처럼 그해에만 쉬는 날. 임시공휴일은 캘린더에 '임시공휴일'이라고 일정을 등록해도 휴무로 보여요
const ONCE = { '2026-06-03':'지방선거일', '2028-04-12':'국회의원 선거일' };
const iso = d => d.toISOString().slice(0, 10);
const add = (k, n) => { const d = new Date(k + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return iso(d) };
const dow = k => new Date(k + 'T00:00:00Z').getUTCDay();
const cache = {};
// 그해 공휴일: [{ start, end, name }] (연휴는 한 줄로)
export function holidays(y){
  if(cache[y]) return cache[y];
  const l = LUNAR[y];
  if(!l) return cache[y] = [];
  const one = (md, name, sub) => ({ start:`${y}-${md}`, end:`${y}-${md}`, name, sub });
  const three = (md, name) => ({ start:add(`${y}-${md}`, -1), end:add(`${y}-${md}`, 1), name:name + ' 연휴', base:name, sub:true, long:true });
  const list = [one('01-01', '새해 첫날'), three(l[0], '설날'), one('03-01', '삼일절', true), one('05-01', '노동절', true), one('05-05', '어린이날', true), one(l[1], '부처님오신날', true),
    one('06-06', '현충일'), one('07-17', '제헌절', true), one('08-15', '광복절', true), three(l[2], '추석'), one('10-03', '개천절', true), one('10-09', '한글날', true), one('12-25', '성탄절', true),
    ...Object.keys(ONCE).filter(k => k.startsWith(y + '-')).map(k => ({ start:k, end:k, name:ONCE[k] }))].sort((a, b) => a.start.localeCompare(b.start) || !!b.long - !!a.long);
  const days = h => { const r = []; for(let k = h.start; k <= h.end; k = add(k, 1)) r.push(k); return r };
  const taken = new Set(list.flatMap(days)), used = new Set(), subs = [];
  // 대체공휴일: 연휴는 일요일, 나머지는 토·일요일이나 다른 공휴일과 겹치면 그다음 쉬지 않는 날
  for(const h of list){
    const hit = days(h).some(k => dow(k) === 0 || (!h.long && dow(k) === 6) || used.has(k));
    days(h).forEach(k => used.add(k));
    if(!h.sub || !hit) continue;
    let k = add(h.end, 1);
    while(taken.has(k) || dow(k) === 0 || dow(k) === 6) k = add(k, 1);
    taken.add(k); subs.push({ start:k, end:k, name:`대체공휴일 (${h.base || h.name})` });
  }
  return cache[y] = [...list, ...subs].sort((a, b) => a.start.localeCompare(b.start));
}
export const holidaysOn = k => holidays(+k.slice(0, 4)).filter(h => h.start <= k && h.end >= k);
export const isSunday = k => dow(k) === 0;
