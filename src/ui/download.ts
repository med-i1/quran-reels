import { exportMp4, type ExportSupport } from '../render/export';
import { canvas, drawStill, type Scene } from './preview';
import { setProgress } from './status';

/** Makes the MP4 and hands it to the browser as a download. */
export async function downloadVideo(scene: Scene, support: ExportSupport, filename: string) {
  const label = 'جاري عمل الفيديو';
  setProgress(`${label}…`, 0);
  const blob = await exportMp4(scene, scene.player.shots, canvas, support, (f) => setProgress(`${label}… ${Math.round(f * 100)}%`, f));
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  setProgress('الفيديو اتنزّل.', 1);
  // The canvas was used for the export: show the opening picture again.
  scene.player.rewind();
  await scene.player.ready().then(drawStill, () => {});
}
