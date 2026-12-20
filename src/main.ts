import './style.css';
import { fetchAudio, fetchAyahs, fetchSurahs, type SurahInfo } from './api';
import { RECITERS, TRANSLATIONS } from './data/reciters';
import { planShots, ShotPlayer } from './render/backgrounds';
import { drawFrame, loadFonts, type TextScene } from './render/draw';
import { exportMp4, exportSupport } from './render/export';
import { buildTimeline, SIZES, type Format } from './render/timeline';

const MAX_AYAHS = 20;
/** A moment when the first ayah is fully visible, used for the paused preview. */
const STILL = 0.6;

interface Scene extends TextScene {
  player: ShotPlayer;
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const form = $<HTMLFormElement>('form');
const fields = $<HTMLFieldSetElement>('fields');
const surahSel = $<HTMLSelectElement>('surah');
const fromIn = $<HTMLInputElement>('from');
const toIn = $<HTMLInputElement>('to');
const reciterSel = $<HTMLSelectElement>('reciter');
const trSel = $<HTMLSelectElement>('translation');
const stage = $<HTMLElement>('stage');
const errorBox = $<HTMLParagraphElement>('error');
const createBtn = $<HTMLButtonElement>('createBtn');
const shuffleBtn = $<HTMLButtonElement>('shuffleBtn');
const playBtn = $<HTMLButtonElement>('playBtn');
const exportBtn = $<HTMLButtonElement>('exportBtn');
const canvas = $<HTMLCanvasElement>('canvas');
const placeholder = $<HTMLParagraphElement>('placeholder');
const progressBox = $<HTMLDivElement>('progressBox');
const progressBar = $<HTMLSpanElement>('progressBar');
const progressText = $<HTMLParagraphElement>('progressText');
const supportBox = $<HTMLParagraphElement>('support');
const ctx = canvas.getContext('2d')!;
const radio = (name: string) => (form.querySelector(`input[name="${name}"]:checked`) as HTMLInputElement).value;
const currentFormat = () => radio('format') as Format;

let surahs: SurahInfo[] = [];
let scene: Scene | null = null;
let support: Awaited<ReturnType<typeof exportSupport>> = null;
let audioCtx: AudioContext | null = null;
let playing: { src: AudioBufferSourceNode; startedAt: number } | null = null;
let busy = false;

RECITERS.forEach((r) => reciterSel.add(new Option(r.name, r.id)));
TRANSLATIONS.forEach((t) => trSel.add(new Option(t.name, t.id)));

function showError(msg: string | null) {
  errorBox.hidden = !msg;
  errorBox.textContent = msg ?? '';
}

function setProgress(text: string | null, fraction = 0) {
  progressBox.hidden = text === null;
  progressText.textContent = text ?? '';
  progressBar.style.width = `${Math.round(fraction * 100)}%`;
}

function currentSurah() {
  return surahs.find((s) => s.number === +surahSel.value);
}

function clampRange() {
  const s = currentSurah();
  if (!s) return;
  fromIn.max = toIn.max = String(s.numberOfAyahs);
  const from = Math.min(Math.max(1, +fromIn.value || 1), s.numberOfAyahs);
  let to = Math.min(Math.max(from, +toIn.value || from), s.numberOfAyahs);
  if (to - from + 1 > MAX_AYAHS) to = from + MAX_AYAHS - 1;
  fromIn.value = String(from);
  toIn.value = String(to);
}

async function init() {
  try {
    surahs = await fetchSurahs();
    surahSel.innerHTML = '';
    surahs.forEach((s) => surahSel.add(new Option(`${s.number}. ${s.name.replace('سُورَةُ ', '')} (${s.numberOfAyahs} آية)`, String(s.number))));
    // Defaults to the sample the site was modelled on: Al-Mu'minun 36-44.
    surahSel.value = '23';
    fromIn.value = '36';
    toIn.value = '44';
    clampRange();
  } catch (e) {
    showError((e as Error).message + '. اتأكد من الإنترنت وحدّث الصفحة.');
  }
  support = await exportSupport();
  if (!support) {
    supportBox.hidden = false;
    supportBox.textContent = 'المتصفح ده مش بيدعم تصدير الفيديو. المعاينة شغالة، بس للتنزيل استخدم Chrome أو Edge على الكمبيوتر أو أندرويد، أو Safari 16.4 وأحدث.';
  }
}

surahSel.addEventListener('change', () => { fromIn.value = '1'; toIn.value = '5'; clampRange(); });
fromIn.addEventListener('change', clampRange);
toIn.addEventListener('change', clampRange);

/** While something is being prepared, no choice can change under it. */
function setLocked(locked: boolean) {
  busy = locked;
  fields.disabled = createBtn.disabled = locked;
  playBtn.disabled = shuffleBtn.disabled = locked || !scene;
  exportBtn.disabled = locked || !scene || !support;
}

function stopPreview() {
  if (playing) {
    playing.src.onended = null;
    playing.src.stop();
    playing = null;
  }
  scene?.player.pause();
  playBtn.textContent = 'تشغيل';
}

function disposeScene() {
  stopPreview();
  scene?.player.dispose();
  scene = null;
}

function drawStill() {
  if (scene) drawFrame(ctx, scene, STILL, scene.player.still());
}

async function newBackgrounds(tl: TextScene['tl']) {
  const player = new ShotPlayer(planShots(tl.segments, currentFormat()));
  try {
    await player.ready();
  } catch (e) {
    player.dispose();
    throw e;
  }
  return player;
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (busy) return;
  clampRange();
  showError(null);
  setLocked(true);
  disposeScene();
  try {
    const surah = +surahSel.value;
    const from = +fromIn.value;
    const to = +toIn.value;
    setProgress('جاري تحميل الآيات…', 0.05);
    const [ayahs] = await Promise.all([fetchAyahs(surah, from, to, trSel.value), loadFonts()]);
    const buffers = await fetchAudio(reciterSel.value, ayahs, (d) => setProgress(`جاري تحميل التلاوة… ${d}/${ayahs.length}`, 0.05 + 0.7 * (d / ayahs.length)));
    const tl = buildTimeline(ayahs, buffers);
    setProgress('جاري تجهيز الخلفيات…', 0.85);
    const player = await newBackgrounds(tl);
    const tr = TRANSLATIONS.find((t) => t.id === trSel.value);
    scene = { tl, player, translationRtl: tr?.dir === 'rtl', format: currentFormat(), textScale: +radio('size') };
    placeholder.hidden = true;
    applyFormat();
    drawStill();
    setProgress(null);
  } catch (err) {
    setProgress(null);
    showError((err as Error).message);
  } finally {
    setLocked(false);
  }
});

async function swapBackgrounds() {
  if (!scene || busy) return;
  showError(null);
  stopPreview();
  setLocked(true);
  try {
    const player = await newBackgrounds(scene.tl);
    scene.player.dispose();
    scene.player = player;
    scene.format = currentFormat();
    applyFormat();
    drawStill();
  } catch (err) {
    showError((err as Error).message);
  } finally {
    setLocked(false);
  }
}

shuffleBtn.addEventListener('click', swapBackgrounds);

function applyFormat() {
  const f = currentFormat();
  canvas.width = SIZES[f].w;
  canvas.height = SIZES[f].h;
  stage.classList.toggle('landscape', f === 'landscape');
}

form.querySelectorAll('input[name="format"]').forEach((el) =>
  el.addEventListener('change', () => {
    // Landscape and portrait use different clips, so a ready preview gets a new set.
    if (scene) swapBackgrounds();
    else applyFormat();
  }),
);
form.querySelectorAll('input[name="size"]').forEach((el) =>
  el.addEventListener('change', () => {
    if (!scene) return;
    scene.textScale = +radio('size');
    if (!playing && !busy) drawStill();
  }),
);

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

exportBtn.addEventListener('click', async () => {
  if (!scene || !support || busy) return;
  showError(null);
  stopPreview();
  setLocked(true);
  try {
    const label = 'جاري عمل الفيديو';
    setProgress(`${label}…`, 0);
    const blob = await exportMp4(scene, scene.player.shots, canvas, support, (f) => setProgress(`${label}… ${Math.round(f * 100)}%`, f));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `surah-${surahSel.value}-${fromIn.value}-${toIn.value}-${scene.format}.mp4`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
    setProgress('الفيديو اتنزّل.', 1);
    // The canvas was used for the export: show the opening picture again.
    scene.player.rewind();
    await scene.player.ready().then(drawStill, () => {});
  } catch (err) {
    setProgress(null);
    showError('حصلت مشكلة وإحنا بنعمل الفيديو: ' + (err as Error).message);
  } finally {
    setLocked(false);
  }
});

applyFormat();
init();
