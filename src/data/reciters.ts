// Folders on everyayah.com that hold the full Quran (checked 2026-12-16: 001001 .. 114006).
export interface Reciter {
  id: string;
  name: string;
}

export const RECITERS: Reciter[] = [
  { id: 'Alafasy_128kbps', name: 'مشاري راشد العفاسي' },
  { id: 'Abdul_Basit_Murattal_192kbps', name: 'عبد الباسط عبد الصمد (مرتل)' },
  { id: 'Abdul_Basit_Mujawwad_128kbps', name: 'عبد الباسط عبد الصمد (مجود)' },
  { id: 'Husary_128kbps', name: 'محمود خليل الحصري' },
  { id: 'Minshawy_Murattal_128kbps', name: 'محمد صديق المنشاوي (مرتل)' },
  { id: 'Minshawy_Mujawwad_192kbps', name: 'محمد صديق المنشاوي (مجود)' },
  { id: 'Abdurrahmaan_As-Sudais_192kbps', name: 'عبد الرحمن السديس' },
  { id: 'Saood_ash-Shuraym_128kbps', name: 'سعود الشريم' },
  { id: 'MaherAlMuaiqly128kbps', name: 'ماهر المعيقلي' },
  { id: 'Ghamadi_40kbps', name: 'سعد الغامدي' },
  { id: 'Yasser_Ad-Dussary_128kbps', name: 'ياسر الدوسري' },
  { id: 'Nasser_Alqatami_128kbps', name: 'ناصر القطامي' },
  { id: 'Hani_Rifai_192kbps', name: 'هاني الرفاعي' },
  { id: 'Abu_Bakr_Ash-Shaatree_128kbps', name: 'أبو بكر الشاطري' },
  { id: 'Ahmed_ibn_Ali_al-Ajamy_128kbps_ketaballah.net', name: 'أحمد بن علي العجمي' },
  { id: 'Muhammad_Ayyoub_128kbps', name: 'محمد أيوب' },
  { id: 'Mohammad_al_Tablaway_128kbps', name: 'محمد محمود الطبلاوي' },
  { id: 'Muhammad_Jibreel_128kbps', name: 'محمد جبريل' },
  { id: 'Fares_Abbad_64kbps', name: 'فارس عباد' },
  { id: 'Salah_Al_Budair_128kbps', name: 'صلاح البدير' },
  { id: 'Khaalid_Abdullaah_al-Qahtaanee_192kbps', name: 'خالد القحطاني' },
  { id: 'Ali_Jaber_64kbps', name: 'علي جابر' },
  { id: 'Abdullah_Basfar_192kbps', name: 'عبد الله بصفر' },
];

// The first one is the default.
export const TRANSLATIONS = [
  { id: 'none', name: 'من غير ترجمة', dir: 'rtl' as const },
  { id: 'en.sahih', name: 'English (Sahih International)', dir: 'ltr' as const },
  { id: 'fr.hamidullah', name: 'Français (Hamidullah)', dir: 'ltr' as const },
  { id: 'id.indonesian', name: 'Bahasa Indonesia', dir: 'ltr' as const },
  { id: 'tr.diyanet', name: 'Türkçe (Diyanet)', dir: 'ltr' as const },
  { id: 'ur.jalandhry', name: 'اردو (جالندھری)', dir: 'rtl' as const },
];
