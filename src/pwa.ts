// 새 버전 확인과 업데이트 알림, 앱 설치 버튼 (설치한 앱과 브라우저 탭, 휴대폰 포함)

declare const __APP_VERSION__: string;
export const APP_VERSION = __APP_VERSION__;

const FLAG = 'angelcad.updatedFrom';
let checkNow: () => void = () => undefined;

/** 서버에 새 버전이 있는지 지금 확인 */
export const checkForUpdate = () => checkNow();

/**
 * 서비스 워커 등록. 새 서비스 워커는 기다리지 않고 바로 자리를 잡음(skipWaiting), 그래서 어느 옛 버전 탭이든 다음 새로고침이면 새 버전.
 * 자리를 잡으면 할 일이 없을 때(busy 아님)는 바로 다시 열고, 그리는 중이면 '지금 업데이트' 버튼.
 * 앱으로 돌아올 때와 30분마다 확인
 */
export function setupUpdates(isBusy: () => boolean, toast: (m: string) => void) {
  const from = sessionStorage.getItem(FLAG);
  if (from) {
    sessionStorage.removeItem(FLAG);
    if (from !== APP_VERSION) toast(`새 버전으로 업데이트했어요 (${APP_VERSION})`);
  }
  if (!('serviceWorker' in navigator)) return;
  const sw = navigator.serviceWorker;
  const hadController = !!sw.controller; // 처음 설치될 때는 다시 열 필요 없음
  sw.addEventListener('controllerchange', () => {
    if (!hadController) return;
    const apply = () => {
      sessionStorage.setItem(FLAG, APP_VERSION);
      location.reload();
    };
    if (!isBusy()) apply();
    else showBar(apply);
  });
  sw.register('./sw.js', { scope: './' })
    .then((r) => {
      checkNow = () => {
        if (navigator.onLine) void r.update().catch(() => undefined);
      };
      setInterval(checkNow, 30 * 60 * 1000);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') checkNow();
      });
    })
    .catch(() => undefined);
}

function showBar(apply: () => void) {
  if (document.getElementById('updateBar')) return;
  const bar = document.createElement('div');
  bar.id = 'updateBar';
  bar.innerHTML = '새 버전이 있어요 <button class="primary">지금 업데이트</button><button>나중에</button>';
  const [ok, later] = bar.querySelectorAll('button');
  ok.onclick = apply;
  later.onclick = () => bar.remove();
  document.body.appendChild(bar);
}

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

/**
 * '앱 설치' 버튼: 크롬/삼성 인터넷은 설치 창을 띄우고, 아이폰은 방법을 알려 줌. 이미 앱으로 열었으면 숨김
 */
export function setupInstall(btn: HTMLElement, toast: (m: string) => void) {
  const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone;
  const ios = /iPhone|iPad|iPod/i.test(navigator.userAgent);
  let ev: InstallEvent | null = null;
  btn.hidden = !!standalone || !ios;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    ev = e as InstallEvent;
    btn.hidden = false;
  });
  window.addEventListener('appinstalled', () => {
    btn.hidden = true;
    toast('설치했어요. 홈 화면의 AngelCAD 아이콘으로 열 수 있어요');
  });
  btn.addEventListener('click', async () => {
    if (ev) {
      await ev.prompt();
      ev = null;
    } else if (ios) toast('Safari 아래쪽 공유 버튼(□↑) → "홈 화면에 추가"를 누르세요');
    else if (/SamsungBrowser/i.test(navigator.userAgent)) toast('아래쪽 메뉴(≡) → "현재 페이지 추가" → "홈 화면"을 누르세요');
    else toast('브라우저 메뉴(⋮) → "앱 설치" 또는 "홈 화면에 추가"를 누르세요');
  });
}
