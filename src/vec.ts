// 2D 점/벡터 기본 연산 (다른 모듈이 서로 순환 참조하지 않도록 분리)
import type { Pt } from './model';

export const add = (a: Pt, b: Pt): Pt => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y });
export const mul = (a: Pt, k: number): Pt => ({ x: a.x * k, y: a.y * k });
export const dot = (a: Pt, b: Pt): number => a.x * b.x + a.y * b.y;
export const len = (a: Pt): number => Math.hypot(a.x, a.y);
export const dist = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.y - b.y);
export const mid = (a: Pt, b: Pt): Pt => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
export const perp = (a: Pt): Pt => ({ x: -a.y, y: a.x });
export const norm = (a: Pt): Pt => {
  const l = len(a);
  return l < 1e-12 ? { x: 1, y: 0 } : { x: a.x / l, y: a.y / l };
};
export const polar = (c: Pt, r: number, ang: number): Pt => ({ x: c.x + r * Math.cos(ang), y: c.y + r * Math.sin(ang) });
