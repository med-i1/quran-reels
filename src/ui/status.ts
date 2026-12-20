import { $ } from './dom';

const errorBox = $<HTMLParagraphElement>('error');
const progressBox = $<HTMLDivElement>('progressBox');
const progressBar = $<HTMLSpanElement>('progressBar');
const progressText = $<HTMLParagraphElement>('progressText');

export function showError(msg: string | null) {
  errorBox.hidden = !msg;
  errorBox.textContent = msg ?? '';
}

export function setProgress(text: string | null, fraction = 0) {
  progressBox.hidden = text === null;
  progressText.textContent = text ?? '';
  progressBar.style.width = `${Math.round(fraction * 100)}%`;
}
