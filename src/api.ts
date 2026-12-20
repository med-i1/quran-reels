const API = 'https://api.alquran.cloud/v1';
const AUDIO = 'https://everyayah.com/data';

export interface SurahInfo {
  number: number;
  name: string;
  englishName: string;
  numberOfAyahs: number;
}

export interface Ayah {
  surah: number;
  number: number; // number inside the surah
  text: string;
  translation: string;
}

const BASMALA = /^بِسْمِ [^ ]+ [^ ]+ [^ ]+ /;

export async function fetchSurahs(): Promise<SurahInfo[]> {
  const res = await fetch(`${API}/surah`);
  if (!res.ok) throw new Error('تعذر تحميل قائمة السور');
  const json = await res.json();
  return json.data as SurahInfo[];
}

export async function fetchAyahs(surah: number, from: number, to: number, translation: string): Promise<Ayah[]> {
  const editions = translation === 'none' ? 'quran-uthmani' : `quran-uthmani,${translation}`;
  const res = await fetch(`${API}/surah/${surah}/editions/${editions}`);
  if (!res.ok) throw new Error('تعذر تحميل نص الآيات');
  const json = await res.json();
  const [ar, tr] = json.data as { ayahs: { numberInSurah: number; text: string }[] }[];
  const out: Ayah[] = [];
  for (let n = from; n <= to; n++) {
    let text = ar.ayahs[n - 1].text;
    // The API prefixes the first ayah of most surahs with the basmala; the audio file does not include it.
    if (n === 1 && surah !== 1 && surah !== 9) text = text.replace(BASMALA, '');
    // Drop the rub-el-hizb marker (۞) that opens some ayahs: it marks mushaf divisions, not recited text.
    text = text.replace(/^\u06DE\s*/, '');
    out.push({ surah, number: n, text: text.trim(), translation: tr ? tr.ayahs[n - 1].text : '' });
  }
  return out;
}

const pad = (n: number) => String(n).padStart(3, '0');

export function audioUrl(reciter: string, surah: number, ayah: number): string {
  return `${AUDIO}/${reciter}/${pad(surah)}${pad(ayah)}.mp3`;
}

/** Streams each ayah's recitation and decodes it in memory. Nothing is stored on disk. */
export async function fetchAudio(
  reciter: string,
  ayahs: Ayah[],
  onProgress: (done: number) => void,
): Promise<AudioBuffer[]> {
  const ctx = new OfflineAudioContext(2, 1, 44100);
  let done = 0;
  return Promise.all(
    ayahs.map(async (a) => {
      const res = await fetch(audioUrl(reciter, a.surah, a.number));
      if (!res.ok) throw new Error(`تعذر تحميل تلاوة الآية ${a.number}`);
      const buf = await ctx.decodeAudioData(await res.arrayBuffer());
      onProgress(++done);
      return buf;
    }),
  );
}
