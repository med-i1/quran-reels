/**
 * Chrome's H.264 encoder writes colour_primaries = 0 and transfer_characteristics = 0 ("reserved") into the SPS
 * for canvas frames. ffmpeg-based pipelines (TikTok, Instagram, editors) then refuse or mis-handle the video.
 * This rewrites those VUI fields in the avcC record to BT.709, then re-applies emulation prevention and rebuilds
 * the record (so its length may change by a byte). Any SPS this parser does not fully understand is left untouched.
 */

class BitReader {
  pos = 0;
  private b: Uint8Array;
  constructor(b: Uint8Array) { this.b = b; }
  u(n: number): number {
    let v = 0;
    for (let i = 0; i < n; i++) {
      const byte = this.b[this.pos >> 3];
      if (byte === undefined) throw new Error('eof');
      v = (v << 1) | ((byte >> (7 - (this.pos & 7))) & 1);
      this.pos++;
    }
    return v >>> 0;
  }
  ue(): number {
    let zeros = 0;
    while (this.u(1) === 0) if (++zeros > 31) throw new Error('bad ue');
    return (1 << zeros) - 1 + (zeros ? this.u(zeros) : 0);
  }
}

function unescape(nal: Uint8Array): Uint8Array {
  const out: number[] = [];
  let zeros = 0;
  for (const b of nal) {
    if (zeros >= 2 && b === 3) { zeros = 0; continue; }
    out.push(b);
    zeros = b === 0 ? zeros + 1 : 0;
  }
  return Uint8Array.from(out);
}

function escape(rbsp: Uint8Array): number[] {
  const out: number[] = [];
  let zeros = 0;
  for (const b of rbsp) {
    if (zeros >= 2 && b <= 3) { out.push(3); zeros = 0; }
    out.push(b);
    zeros = b === 0 ? zeros + 1 : 0;
  }
  return out;
}

/** Returns the bit offset (in the RBSP) of colour_primaries, or -1 if the SPS has no colour description. */
function findColourBits(rbsp: Uint8Array): number {
  const r = new BitReader(rbsp);
  r.u(8); // NAL header
  const profile = r.u(8);
  r.u(16); // constraint flags + level
  r.ue(); // sps id
  if ([100, 110, 122, 244, 44, 83, 86, 118, 128, 138, 139, 134, 135].includes(profile)) {
    if (r.ue() === 3) r.u(1);
    r.ue(); r.ue(); r.u(1);
    if (r.u(1)) return -1; // scaling matrices: not produced by browser encoders, so not handled
  }
  r.ue(); // log2_max_frame_num
  const poc = r.ue();
  if (poc === 0) r.ue();
  else if (poc === 1) return -1;
  r.ue(); r.u(1); r.ue(); r.ue();
  if (!r.u(1)) r.u(1);
  r.u(1);
  if (r.u(1)) { r.ue(); r.ue(); r.ue(); r.ue(); }
  if (!r.u(1)) return -1; // no VUI
  if (r.u(1) && r.u(8) === 255) r.u(32);
  if (r.u(1)) r.u(1);
  if (!r.u(1)) return -1; // no video_signal_type
  r.u(3); r.u(1);
  if (!r.u(1)) return -1; // no colour description
  return r.pos;
}

function setByte(rbsp: Uint8Array, bit: number, value: number) {
  for (let i = 0; i < 8; i++) {
    const b = bit + i;
    const mask = 1 << (7 - (b & 7));
    if ((value >> (7 - i)) & 1) rbsp[b >> 3] |= mask;
    else rbsp[b >> 3] &= ~mask;
  }
}

/** Returns a new avcC record whose SPS declares BT.709 colour. Falls back to the original on anything unexpected. */
export function fixAvccColour(description: AllowSharedBufferSource): Uint8Array {
  const src = description instanceof ArrayBuffer || (typeof SharedArrayBuffer !== 'undefined' && description instanceof SharedArrayBuffer)
    ? new Uint8Array(description)
    : new Uint8Array((description as ArrayBufferView).buffer, (description as ArrayBufferView).byteOffset, (description as ArrayBufferView).byteLength);
  try {
    const out: number[] = Array.from(src.subarray(0, 6));
    const numSps = src[5] & 0x1f;
    let p = 6;
    for (let s = 0; s < numSps; s++) {
      const len = (src[p] << 8) | src[p + 1];
      let nal: number[] = Array.from(src.subarray(p + 2, p + 2 + len));
      const rbsp = unescape(Uint8Array.from(nal));
      const bit = findColourBits(rbsp);
      if (bit >= 0) {
        setByte(rbsp, bit, 1); // colour_primaries = BT.709
        setByte(rbsp, bit + 8, 1); // transfer_characteristics = BT.709
        setByte(rbsp, bit + 16, 1); // matrix_coefficients = BT.709
        nal = escape(rbsp);
      }
      out.push((nal.length >> 8) & 0xff, nal.length & 0xff, ...nal);
      p += 2 + len;
    }
    out.push(...src.subarray(p)); // PPS count, PPS entries and any trailing profile data
    return Uint8Array.from(out);
  } catch {
    return src;
  }
}
