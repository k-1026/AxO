/* 이미지 바이트 읽기·쓰기 (서버 전용, 순수 JS: pngjs · jpeg-js).
   PNG는 청크 구조와 CRC를 먼저 확인한 뒤에만 풀어요. 색 공간 변환·보정은 하지 않아요 (픽셀 값을 그대로 다뤄요). */
import { createHash } from "node:crypto";
import { PNG } from "pngjs";
import jpeg from "jpeg-js";

export class ImageFormatError extends Error {
  constructor(message) { super(message); this.name = "ImageFormatError"; }
}

export const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");

const PNG_SIG = [137, 80, 78, 71, 13, 10, 26, 10];
const isPng = b => b.length > 8 && PNG_SIG.every((n, i) => b[i] === n);
const isJpeg = b => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
export const imageKind = bytes => (isPng(bytes) ? "png" : isJpeg(bytes) ? "jpeg" : null);

/* 청크 경계·IHDR 하나·IDAT·IEND 확인 (pngjs가 허용하는 이상한 파일을 미리 걸러요) */
function checkPngChunks(b, maxPixels) {
  if (!isPng(b) || b.toString("ascii", 12, 16) !== "IHDR") throw new ImageFormatError("PNG 파일이 아니에요.");
  let o = 8, headers = 0, data = false, end = false;
  while (o < b.length) {
    if (o + 12 > b.length) throw new ImageFormatError("PNG 청크가 잘렸어요.");
    const len = b.readUInt32BE(o), type = b.toString("ascii", o + 4, o + 8), next = o + len + 12;
    if (next > b.length) throw new ImageFormatError("PNG 청크 길이가 잘못됐어요.");
    if (type === "IHDR" && (++headers !== 1 || o !== 8 || len !== 13)) throw new ImageFormatError("PNG 헤더가 잘못됐어요.");
    if (type === "IDAT") data = true;
    if (type === "IEND") { if (len !== 0 || next !== b.length) throw new ImageFormatError("PNG 끝부분이 잘못됐어요."); end = true; }
    o = next;
  }
  if (!data || !end) throw new ImageFormatError("PNG 데이터가 없어요.");
  const w = b.readUInt32BE(16), h = b.readUInt32BE(20);
  if (!w || !h || w * h > maxPixels) throw new ImageFormatError("PNG 크기가 허용 범위를 넘어요.");
  return { width: w, height: h, bitDepth: b[24], colorType: b[25], interlace: b[28] };
}

/** PNG → {width, height, data: RGBA Uint8Array}. CRC까지 확인해요. */
export function decodePng(input, { maxPixels = 4096 * 4096 } = {}) {
  const b = Buffer.from(input);
  const head = checkPngChunks(b, maxPixels);
  let png;
  try { png = PNG.sync.read(b, { checkCRC: true }); }
  catch { throw new ImageFormatError("PNG 파일이 손상됐어요."); }
  return { width: png.width, height: png.height, data: new Uint8Array(png.data.buffer, png.data.byteOffset, png.data.length), head };
}

/** JPEG·PNG 어느 쪽이든 RGBA로 풀어요. 둘 다 아니면 ImageFormatError */
export function decodeImage(input, { maxPixels = 4096 * 4096 } = {}) {
  const b = Buffer.from(input);
  const kind = imageKind(b);
  if (kind === "png") return { ...decodePng(b, { maxPixels }), kind };
  if (kind === "jpeg") {
    let img;
    try { img = jpeg.decode(b, { useTArray: true, formatAsRGBA: true, maxResolutionInMP: Math.ceil(maxPixels / 1e6), maxMemoryUsageInMB: 512 }); }
    catch { throw new ImageFormatError("JPEG 파일이 손상됐어요."); }
    if (!img?.width || !img?.height || img.data.length !== img.width * img.height * 4) throw new ImageFormatError("JPEG 크기를 읽지 못했어요.");
    return { width: img.width, height: img.height, data: img.data, kind };
  }
  throw new ImageFormatError("이미지 형식(PNG·JPEG)이 아니에요.");
}

/** RGBA → PNG 바이트 (무손실) */
export function encodePng({ width, height, data }) {
  const png = new PNG({ width, height, colorType: 6, inputColorType: 6, inputHasAlpha: true });
  Buffer.from(data.buffer, data.byteOffset, data.length).copy(png.data);
  return new Uint8Array(PNG.sync.write(png, { colorType: 6 }));
}

/** RGBA → JPEG 바이트 (거리 참고 사진을 작게 줄여 보낼 때만 써요. 제품에는 쓰지 않아요) */
export function encodeJpeg({ width, height, data }, quality = 90) {
  return new Uint8Array(jpeg.encode({ width, height, data: Buffer.from(data) }, quality).data);
}
