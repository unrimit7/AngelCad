// DWG 를 DXF 로 바꾸기: LibreDWG(GPL-3.0) WebAssembly 를 DWG 를 열 때만 불러와서 변환
import { createModule, LibreDwg } from '@mlightcad/libredwg-web';

const wasmUrl = new URL('../node_modules/@mlightcad/libredwg-web/wasm/libredwg-web.wasm', import.meta.url).href;
let lib: Promise<LibreDwg> | null = null;

/** DWG 파일 바이트 → DXF 파일 바이트 */
export async function dwgToDxf(buf: ArrayBuffer): Promise<ArrayBuffer> {
  lib ??= createModule({ locateFile: () => wasmUrl }).then((m) => LibreDwg.createByWasmInstance(m));
  const out = (await lib).dwg_write_dxf(buf);
  if (!out) throw new Error('DWG 를 읽지 못했어요 (지원하지 않는 버전이거나 손상된 파일일 수 있어요)');
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer;
}
