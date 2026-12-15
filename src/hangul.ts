// 한글 입력 상태로 친 명령어(예: ㅣ, 쳐)를 영문 자판 글자(l, co)로 바꿔 주는 변환기
const JAMO = 'ㄱㄲㄳㄴㄵㄶㄷㄸㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅃㅄㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ';
const JAMO_KEYS = 'r R rt s sw sg e E f fr fa fq ft fx fv fg a q Q qt t T d w W c z x v g k o i O j p u P h hk ho hl y n nj np nl b m ml l'.split(' ');
const INIT = 'r R s e E f a q Q t T d w W c z x v g'.split(' ');
const MED = 'k o i O j p u P h hk ho hl y n nj np nl b m ml l'.split(' ');
const FIN = ', r, R, rt, s, sw, sg, e, f, fr, fa, fq, ft, fx, fv, fg, a, q, qt, t, T, d, w, c, z, x, v, g'.split(', ');

/** 한글이 섞여 있으면 두벌식 자판 위치의 영문 소문자로 바꿈. 한글이 없으면 그대로 */
export function hangulToKeys(s: string): string {
  if (!/[ㄱ-ㅣ가-힣]/.test(s)) return s;
  let out = '';
  for (const ch of s) {
    const c = ch.charCodeAt(0);
    if (c >= 0xac00 && c <= 0xd7a3) {
      const k = c - 0xac00;
      out += INIT[Math.floor(k / 588)] + MED[Math.floor((k % 588) / 28)] + FIN[k % 28];
    } else {
      const j = JAMO.indexOf(ch);
      out += j >= 0 ? JAMO_KEYS[j] : ch;
    }
  }
  return out.toLowerCase();
}
