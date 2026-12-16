// 새 버전 확인과 업데이트 알림 (설치한 앱, 휴대폰 포함)
/// <reference types="vite-plugin-pwa/client" />
import { registerSW } from 'virtual:pwa-register';

declare const __APP_VERSION__: string;
export const APP_VERSION = __APP_VERSION__;

const FLAG = 'angelcad.updatedFrom';
let checkNow: () => void = () => undefined;

/** 서버에 새 버전이 있는지 지금 확인 */
export const checkForUpdate = () => checkNow();

/**
 * 서비스 워커 등록. 새 버전이 받아지면 할 일이 없을 때(busy 아님)는 바로 적용해 다시 열고,
 * 그리는 중이면 아래쪽에 '업데이트' 버튼을 띄움. 앱으로 돌아올 때와 30분마다 확인
 */
export function setupUpdates(isBusy: () => boolean, toast: (m: string) => void) {
  const from = sessionStorage.getItem(FLAG);
  if (from) {
    sessionStorage.removeItem(FLAG);
    if (from !== APP_VERSION) toast(`새 버전으로 업데이트했어요 (${APP_VERSION})`);
  }
  if (!('serviceWorker' in navigator)) return;
  const update = registerSW({
    immediate: true,
    onNeedRefresh() {
      const apply = () => {
        sessionStorage.setItem(FLAG, APP_VERSION);
        void update(true);
      };
      if (!isBusy()) return apply();
      showBar(apply);
    },
    onRegisteredSW(_url, r) {
      if (!r) return;
      checkNow = () => {
        if (navigator.onLine) void r.update().catch(() => undefined);
      };
      setInterval(checkNow, 30 * 60 * 1000);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') checkNow();
      });
    },
  });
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
