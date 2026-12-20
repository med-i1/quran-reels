import { fetchSurahs, type SurahInfo } from '../api';
import { RECITERS, TRANSLATIONS } from '../data/reciters';
import type { Format, Resolution } from '../render/timeline';
import { $ } from './dom';

const MAX_AYAHS = 20;

export const form = $<HTMLFormElement>('form');
const fields = $<HTMLFieldSetElement>('fields');
const surahSel = $<HTMLSelectElement>('surah');
const fromIn = $<HTMLInputElement>('from');
const toIn = $<HTMLInputElement>('to');
const reciterSel = $<HTMLSelectElement>('reciter');
const trSel = $<HTMLSelectElement>('translation');

let surahs: SurahInfo[] = [];

RECITERS.forEach((r) => reciterSel.add(new Option(r.name, r.id)));
TRANSLATIONS.forEach((t) => trSel.add(new Option(t.name, t.id)));

const radio = (name: string) => (form.querySelector(`input[name="${name}"]:checked`) as HTMLInputElement).value;
export const currentFormat = () => radio('format') as Format;
export const currentTextScale = () => +radio('size');
export const currentResolution = () => +radio('resolution') as Resolution;

/** Leaves only the resolutions this browser can export. */
export function limitResolutions(supported: (r: Resolution) => boolean) {
  form.querySelectorAll<HTMLInputElement>('input[name="resolution"]').forEach((el) => {
    el.disabled = !supported(+el.value as Resolution);
  });
}

/** Everything chosen in the form right now. */
export function currentChoices() {
  return {
    surah: +surahSel.value,
    from: +fromIn.value,
    to: +toIn.value,
    reciter: reciterSel.value,
    translation: trSel.value,
    translationRtl: TRANSLATIONS.find((t) => t.id === trSel.value)?.dir === 'rtl',
  };
}

/** Keeps the ayah range inside the surah and within the limit. */
export function clampRange() {
  const s = surahs.find((x) => x.number === +surahSel.value);
  if (!s) return;
  fromIn.max = toIn.max = String(s.numberOfAyahs);
  const from = Math.min(Math.max(1, +fromIn.value || 1), s.numberOfAyahs);
  let to = Math.min(Math.max(from, +toIn.value || from), s.numberOfAyahs);
  if (to - from + 1 > MAX_AYAHS) to = from + MAX_AYAHS - 1;
  fromIn.value = String(from);
  toIn.value = String(to);
}

export async function loadSurahs() {
  surahs = await fetchSurahs();
  surahSel.innerHTML = '';
  surahs.forEach((s) => surahSel.add(new Option(`${s.number}. ${s.name.replace('سُورَةُ ', '')} (${s.numberOfAyahs} آية)`, String(s.number))));
  // Opens on the first ayah of Al-Fatiha.
  surahSel.value = '1';
  fromIn.value = toIn.value = '1';
  clampRange();
}

export function lockFields(locked: boolean) {
  fields.disabled = locked;
}

function onRadioChange(name: string, handler: () => void) {
  form.querySelectorAll(`input[name="${name}"]`).forEach((el) => el.addEventListener('change', handler));
}
export const onFormatChange = (handler: () => void) => onRadioChange('format', handler);
export const onTextScaleChange = (handler: () => void) => onRadioChange('size', handler);

surahSel.addEventListener('change', () => { fromIn.value = '1'; toIn.value = '5'; clampRange(); });
fromIn.addEventListener('change', clampRange);
toIn.addEventListener('change', clampRange);
