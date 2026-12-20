import './style.css';
import { fetchAudio, fetchAyahs } from './api';
import { loadFonts } from './render/draw';
import { exportSupport, type ExportSupport } from './render/export';
import { buildTimeline } from './render/timeline';
import { $ } from './ui/dom';
import { downloadVideo } from './ui/download';
import { clampRange, currentChoices, currentFormat, currentResolution, currentTextScale, form, limitResolutions, loadSurahs, lockFields, onFormatChange, onTextScaleChange } from './ui/form';
import { applyFormat, currentScene, disposeScene, openScene, setTextScale, stopPreview, swapBackgrounds } from './ui/preview';
import { setProgress, showError } from './ui/status';

const createBtn = $<HTMLButtonElement>('createBtn');
const shuffleBtn = $<HTMLButtonElement>('shuffleBtn');
const playBtn = $<HTMLButtonElement>('playBtn');
const exportBtn = $<HTMLButtonElement>('exportBtn');
const supportBox = $<HTMLParagraphElement>('support');

let support: ExportSupport | null = null;
let busy = false;

/** While something is being prepared, no choice can change under it. */
function setLocked(locked: boolean) {
  busy = locked;
  const scene = currentScene();
  lockFields(locked);
  createBtn.disabled = locked;
  playBtn.disabled = shuffleBtn.disabled = locked || !scene;
  exportBtn.disabled = locked || !scene || !support;
}

async function init() {
  try {
    await loadSurahs();
  } catch (e) {
    showError((e as Error).message + '. اتأكد من الإنترنت وحدّث الصفحة.');
  }
  support = await exportSupport();
  if (support) {
    const { video } = support;
    limitResolutions((r) => !!video[r]);
  } else {
    supportBox.hidden = false;
    supportBox.textContent = 'المتصفح ده مش بيدعم تصدير الفيديو. المعاينة شغالة، بس للتنزيل استخدم Chrome أو Edge على الكمبيوتر أو أندرويد، أو Safari 16.4 وأحدث.';
  }
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (busy) return;
  clampRange();
  showError(null);
  setLocked(true);
  disposeScene();
  try {
    const { surah, from, to, reciter, translation, translationRtl } = currentChoices();
    setProgress('جاري تحميل الآيات…', 0.05);
    const [ayahs] = await Promise.all([fetchAyahs(surah, from, to, translation), loadFonts()]);
    const buffers = await fetchAudio(reciter, ayahs, (d) => setProgress(`جاري تحميل التلاوة… ${d}/${ayahs.length}`, 0.05 + 0.7 * (d / ayahs.length)));
    const tl = buildTimeline(ayahs, buffers);
    setProgress('جاري تجهيز الخلفيات…', 0.85);
    await openScene({ tl, translationRtl, format: currentFormat(), textScale: currentTextScale() });
    setProgress(null);
  } catch (err) {
    setProgress(null);
    showError((err as Error).message);
  } finally {
    setLocked(false);
  }
});

async function changeBackgrounds() {
  if (!currentScene() || busy) return;
  showError(null);
  stopPreview();
  setLocked(true);
  try {
    await swapBackgrounds(currentFormat());
  } catch (err) {
    showError((err as Error).message);
  } finally {
    setLocked(false);
  }
}

shuffleBtn.addEventListener('click', changeBackgrounds);
onFormatChange(() => {
  // Landscape and portrait use different clips, so a ready preview gets a new set.
  if (currentScene()) changeBackgrounds();
  else applyFormat(currentFormat());
});
onTextScaleChange(() => setTextScale(currentTextScale()));

exportBtn.addEventListener('click', async () => {
  const scene = currentScene();
  if (!scene || !support || busy) return;
  showError(null);
  stopPreview();
  setLocked(true);
  try {
    const { surah, from, to } = currentChoices();
    const resolution = currentResolution();
    await downloadVideo(scene, support, resolution, `surah-${surah}-${from}-${to}-${scene.format}-${resolution}p.mp4`);
  } catch (err) {
    setProgress(null);
    showError('حصلت مشكلة وإحنا بنعمل الفيديو: ' + (err as Error).message);
  } finally {
    setLocked(false);
  }
});

applyFormat(currentFormat());
init();
