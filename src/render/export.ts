import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import { fixAvccColour } from './avcc';
import type { Shot } from './plan';
import { drawFrame, type TextScene } from './draw';
import { FrameReader } from './frames';
import { BASE, FPS, frameSize, SAMPLE_RATE, type Resolution } from './timeline';

const BITRATE: Record<Resolution, number> = { 720: 4_000_000, 1080: 8_000_000 };

const VIDEO_CODECS = ['avc1.640028', 'avc1.4d0028', 'avc1.42001f'];

/** The codecs this browser can export with. */
export interface ExportSupport {
  /** H.264 profile for each resolution that can be encoded; 720p is always there. */
  video: Partial<Record<Resolution, string>>;
  audio: 'aac' | 'opus';
}

async function videoCodec(resolution: Resolution): Promise<string | undefined> {
  for (const codec of VIDEO_CODECS) {
    const checks = await Promise.all((['portrait', 'landscape'] as const).map((format) => {
      const { w, h } = frameSize(format, resolution);
      return VideoEncoder.isConfigSupported({ codec, width: w, height: h, bitrate: BITRATE[resolution], framerate: FPS });
    }));
    if (checks.every((r) => r.supported)) return codec;
  }
  return undefined;
}

export async function exportSupport(): Promise<ExportSupport | null> {
  if (typeof VideoEncoder === 'undefined' || typeof AudioEncoder === 'undefined') return null;
  const video = { 720: await videoCodec(720), 1080: await videoCodec(1080) };
  if (!video[BASE]) return null;
  for (const [audio, codec] of [['aac', 'mp4a.40.2'], ['opus', 'opus']] as const) {
    const r = await AudioEncoder.isConfigSupported({ codec, sampleRate: SAMPLE_RATE, numberOfChannels: 2, bitrate: 128_000 });
    if (r.supported) return { video, audio };
  }
  return null;
}

function encodeAudio(muxer: Muxer<ArrayBufferTarget>, buf: AudioBuffer, codec: 'aac' | 'opus'): Promise<void> {
  const enc = new AudioEncoder({
    output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
    error: (e) => { throw e; },
  });
  enc.configure({ codec: codec === 'aac' ? 'mp4a.40.2' : 'opus', sampleRate: SAMPLE_RATE, numberOfChannels: 2, bitrate: 128_000 });
  const L = buf.getChannelData(0);
  const R = buf.getChannelData(1);
  const CHUNK = 4096;
  for (let i = 0; i < buf.length; i += CHUNK) {
    const n = Math.min(CHUNK, buf.length - i);
    const data = new Float32Array(n * 2);
    data.set(L.subarray(i, i + n), 0);
    data.set(R.subarray(i, i + n), n);
    const ad = new AudioData({
      format: 'f32-planar', sampleRate: SAMPLE_RATE, numberOfFrames: n, numberOfChannels: 2,
      timestamp: Math.round((i / SAMPLE_RATE) * 1e6), data,
    });
    enc.encode(ad);
    ad.close();
  }
  return enc.flush().then(() => enc.close());
}

/**
 * Renders frame by frame: each background picture is decoded for its exact timestamp, so a slow connection or a
 * hidden tab makes the export take longer but never shows up in the file.
 */
export async function exportMp4(
  scene: TextScene,
  shots: Shot[],
  canvas: HTMLCanvasElement,
  support: ExportSupport,
  resolution: Resolution,
  onProgress: (fraction: number) => void,
): Promise<Blob> {
  const codec = support.video[resolution];
  if (!codec) throw new Error('المتصفح ده مش بيدعم الدقة دي');
  const ctx = canvas.getContext('2d')!;
  const width = canvas.width;
  const height = canvas.height;
  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: 'avc', width, height, frameRate: FPS },
    audio: { codec: support.audio, numberOfChannels: 2, sampleRate: SAMPLE_RATE },
    fastStart: 'in-memory',
    firstTimestampBehavior: 'offset',
  });

  let failure: unknown = null;
  const venc = new VideoEncoder({
    output: (chunk, meta) => {
      // Canvas frames report an sRGB transfer that mp4-muxer cannot map, which leaves "reserved" in the colr box
      // and makes some players and ffmpeg refuse the file. Declare standard HD video colour instead.
      if (meta?.decoderConfig) {
        meta = { ...meta, decoderConfig: { ...meta.decoderConfig, description: meta.decoderConfig.description ? fixAvccColour(meta.decoderConfig.description) : undefined, colorSpace: { primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', fullRange: false } } };
      }
      muxer.addVideoChunk(chunk, meta);
    },
    error: (e) => { failure = e; },
  });
  venc.configure({ codec, width, height, bitrate: BITRATE[resolution], framerate: FPS });

  const audioDone = encodeAudio(muxer, scene.tl.audio, support.audio);

  const frameCount = Math.ceil(scene.tl.duration * FPS);
  const reader = new FrameReader(shots, frameCount, resolution);
  try {
    for (let frame = 0; frame < frameCount; frame++) {
      if (failure) throw failure;
      const layers = await reader.layers(frame);
      drawFrame(ctx, scene, Math.min(frame / FPS, scene.tl.duration - 0.001), layers);
      const vf = new VideoFrame(canvas, { timestamp: Math.round((frame / FPS) * 1e6), duration: Math.round(1e6 / FPS) });
      venc.encode(vf, { keyFrame: frame % (FPS * 2) === 0 });
      vf.close();
      // Wait for the encoder instead of dropping frames.
      while (venc.encodeQueueSize > 8 && !failure) {
        await new Promise((r) => venc.addEventListener('dequeue', r, { once: true }));
      }
      if (frame % 10 === 0) onProgress(frame / frameCount);
    }
  } catch (e) {
    if (venc.state !== 'closed') venc.close();
    throw e;
  } finally {
    await reader.close();
  }

  await venc.flush();
  venc.close();
  await audioDone;
  muxer.finalize();
  return new Blob([muxer.target.buffer], { type: 'video/mp4' });
}
