import { exportMp4, type ExportSupport } from '../render/export';
import type { Resolution } from '../render/timeline';
import { applyFormat, canvas, drawStill, type Scene } from './preview';
import { setProgress } from './status';

/** Makes the MP4 and hands it to the browser as a download. */
export async function downloadVideo(scene: Scene, support: ExportSupport, resolution: Resolution, filename: string) {
  const label = 'جاري عمل الفيديو';
  setProgress(`${label}…`, 0);
  applyFormat(scene.format, resolution);
  let blob: Blob;
  try {
    blob = await exportMp4(scene, scene.player.shots, canvas, support, resolution, (f) => setProgress(`${label}… ${Math.round(f * 100)}%`, f));
  } finally {
    // The canvas was used for the export: show the opening picture again.
    applyFormat(scene.format);
    drawStill();
    scene.player.rewind();
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  setProgress('الفيديو اتنزّل.', 1);
  await scene.player.ready().then(drawStill, () => {});
}
