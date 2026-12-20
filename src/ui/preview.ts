import { ShotPlayer } from '../render/backgrounds';
import { drawFrame, type TextScene } from '../render/draw';
import { planShots } from '../render/plan';
import { BASE, frameSize, type Format, type Resolution } from '../render/timeline';
import { $ } from './dom';

/** A moment when the first ayah is fully visible, used for the paused preview. */
const STILL = 0.6;

export interface Scene extends TextScene {
  player: ShotPlayer;
}

export const canvas = $<HTMLCanvasElement>('canvas');
const ctx = canvas.getContext('2d')!;
const stage = $<HTMLElement>('stage');
const placeholder = $<HTMLParagraphElement>('placeholder');
const playBtn = $<HTMLButtonElement>('playBtn');

let scene: Scene | null = null;
let audioCtx: AudioContext | null = null;
let playing: { src: AudioBufferSourceNode; startedAt: number } | null = null;

export const currentScene = () => scene;

export function applyFormat(format: Format, resolution: Resolution = BASE) {
  const { w, h } = frameSize(format, resolution);
  canvas.width = w;
  canvas.height = h;
  stage.classList.toggle('landscape', format === 'landscape');
}

export function drawStill() {
  if (scene) drawFrame(ctx, scene, STILL, scene.player.still());
}

async function newBackgrounds(tl: TextScene['tl'], format: Format) {
  const player = new ShotPlayer(planShots(tl.segments, format));
  try {
    await player.ready();
  } catch (e) {
    player.dispose();
    throw e;
  }
  return player;
}

export async function openScene(text: TextScene) {
  const player = await newBackgrounds(text.tl, text.format);
  scene = { ...text, player };
  placeholder.hidden = true;
  applyFormat(text.format);
  drawStill();
}

/** Gives the open scene a new set of clips, in the given format. */
export async function swapBackgrounds(format: Format) {
  if (!scene) return;
  const player = await newBackgrounds(scene.tl, format);
  scene.player.dispose();
  scene.player = player;
  scene.format = format;
  applyFormat(format);
  drawStill();
}

export function setTextScale(scale: number) {
  if (!scene) return;
  scene.textScale = scale;
  // While playing, the next frame picks it up.
  if (!playing) drawStill();
}

export function stopPreview() {
  if (playing) {
    playing.src.onended = null;
    playing.src.stop();
    playing = null;
  }
  scene?.player.pause();
  playBtn.textContent = 'تشغيل';
}

export function disposeScene() {
  stopPreview();
  scene?.player.dispose();
  scene = null;
}

playBtn.addEventListener('click', () => {
  if (!scene) return;
  if (playing) return stopPreview();
  audioCtx ??= new AudioContext();
  audioCtx.resume();
  const src = audioCtx.createBufferSource();
  src.buffer = scene.tl.audio;
  src.connect(audioCtx.destination);
  scene.player.rewind();
  const startedAt = audioCtx.currentTime + 0.1;
  src.start(startedAt);
  playing = { src, startedAt };
  src.onended = stopPreview;
  playBtn.textContent = 'إيقاف';
  const loop = () => {
    if (!playing || !scene || !audioCtx) return;
    const t = Math.max(0, audioCtx.currentTime - playing.startedAt);
    const layers = scene.player.play(t);
    if (layers.length) drawFrame(ctx, scene, Math.min(t, scene.tl.duration - 0.001), layers);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
});
