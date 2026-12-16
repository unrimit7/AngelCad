// 테스트용 바이너리 DXF 만들기 (그룹 코드 목록 → 바이트)
export function binaryDXF(groups: [number, string | number][], wide: boolean): ArrayBuffer {
  const parts: number[] = [...'AutoCAD Binary DXF\r\n\x1a\0'].map((c) => c.charCodeAt(0));
  const enc = new TextEncoder();
  const push16 = (n: number) => parts.push(n & 255, (n >> 8) & 255);
  for (const [code, v] of groups) {
    if (wide) push16(code);
    else parts.push(code);
    if (code >= 10 && code <= 59) {
      const b = new Uint8Array(new Float64Array([Number(v)]).buffer);
      parts.push(...b);
    } else if (code >= 60 && code <= 79) push16(Number(v));
    else parts.push(...enc.encode(String(v)), 0);
  }
  return new Uint8Array(parts).buffer;
}
