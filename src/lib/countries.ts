export type CountryCode = "RU" | "US" | "GB" | "DE" | "FR" | "JP" | "KR" | "KZ" | "UA" | "GLOBAL";

export interface CountryOption {
  code: CountryCode;
  label: string;
  shortLabel: string;
  itunesStore: string; // код для iTunes RSS / Search
  seedArtists: string[];
}

export const COUNTRIES: CountryOption[] = [
  {
    code: "RU",
    label: "Россия",
    shortLabel: "RU",
    itunesStore: "ru",
    seedArtists: ["madk1d", "Miyagi & Andy Panda", "Скриптонит", "Big Baby Tape", "Markul", "Zivert"],
  },
  {
    code: "US",
    label: "США",
    shortLabel: "US",
    itunesStore: "us",
    seedArtists: ["Kendrick Lamar", "Frank Ocean", "The Weeknd", "Travis Scott", "Billie Eilish", "Tame Impala"],
  },
  {
    code: "GB",
    label: "Великобритания",
    shortLabel: "GB",
    itunesStore: "gb",
    seedArtists: ["Radiohead", "Arctic Monkeys", "Fred again..", "Gorillaz", "Dua Lipa", "Central Cee"],
  },
  {
    code: "DE",
    label: "Германия",
    shortLabel: "DE",
    itunesStore: "de",
    seedArtists: ["Rammstein", "Kraftwerk", "Paul Kalkbrenner", "Cro", "Nina Chuba", "Robin Schulz"],
  },
  {
    code: "FR",
    label: "Франция",
    shortLabel: "FR",
    itunesStore: "fr",
    seedArtists: ["Daft Punk", "Stromae", "Justice", "Indila", "Angèle", "M83"],
  },
  {
    code: "JP",
    label: "Япония",
    shortLabel: "JP",
    itunesStore: "jp",
    seedArtists: ["YOASOBI", "Kenshi Yonezu", "Fujii Kaze", "Nujabes", "Lamp", "Radwimps"],
  },
  {
    code: "KR",
    label: "Корея",
    shortLabel: "KR",
    itunesStore: "kr",
    seedArtists: ["NewJeans", "BTS", "IU", "BLACKPINK", "DEAN", "Stray Kids"],
  },
  {
    code: "KZ",
    label: "Казахстан",
    shortLabel: "KZ",
    itunesStore: "kz",
    seedArtists: ["Скриптонит", "Jah Khalib", "M'Dee", "Ирина Кайратовна", "Kazybek Kuraiysh", "Moldanazar"],
  },
  {
    code: "UA",
    label: "Украина",
    shortLabel: "UA",
    itunesStore: "ua",
    seedArtists: ["Океан Ельзи", "MONATIK", "KOLA", "DOROFEEVA", "Бумбокс", "The Hardkiss"],
  },
  {
    code: "GLOBAL",
    label: "Весь мир",
    shortLabel: "ALL",
    itunesStore: "us",
    seedArtists: ["Daft Punk", "The Weeknd", "Radiohead", "Miyagi", "Kendrick Lamar", "YOASOBI"],
  },
];

export const DEFAULT_COUNTRY: CountryCode = "RU";

export function getCountryOption(code?: string | null): CountryOption {
  const upper = (code || "").toUpperCase();
  return COUNTRIES.find((c) => c.code === upper) || COUNTRIES[0];
}

export interface GenreItem {
  id: string;
  label: string;
  query: string;
  accent: string;
}

export const GENRES: GenreItem[] = [
  { id: "hardtekk", label: "Hardtekk / Bass", query: "hardtekk", accent: "#9E3524" },
  { id: "jumpstyle", label: "Jumpstyle", query: "jumpstyle", accent: "#5E547A" },
  { id: "hiphop", label: "Хип-хоп", query: "hip hop rap", accent: "#C4622D" },
  { id: "pop", label: "Поп", query: "pop hits", accent: "#8C6B53" },
  { id: "electronic", label: "Электроника", query: "electronic house", accent: "#4E6E62" },
  { id: "rock", label: "Рок", query: "rock alternative", accent: "#7A4B47" },
  { id: "indie", label: "Инди", query: "indie rock dream pop", accent: "#5A6577" },
  { id: "jazz", label: "Джаз", query: "jazz instrumental", accent: "#8A7444" },
  { id: "lofi", label: "Лоу-фай", query: "lofi beats instrumental", accent: "#586058" },
  { id: "classical", label: "Классика", query: "classical piano", accent: "#6C605C" },
];

export const HARDTEKK_CHIPS: Array<{ label: string; query: string }> = [
  { label: "COPS ATTACK — Грибы", query: "Грибы COPS ATTACK" },
  { label: "Sorry Jack Hardtekk", query: "sorry jack hardtekk" },
  { label: "COPS ATTACK — H2HELL", query: "H2HELL COPS ATTACK" },
  { label: "O my god (Hardtekk)", query: "Shluzov O my god hardtekk" },
  { label: "BASSTEKK", query: "BASSTEKK hardtekk" },
  { label: "STARSHIPS HARDTEKK", query: "STARSHIPS HARDTEKK" },
  { label: "HEAVENLY JUMPSTYLE", query: "HEAVENLY JUMPSTYLE" },
  { label: "HARDTEKK MASSACRE", query: "HARDTEKK MASSACRE" },
];

export const QUICK_SEARCH_TAGS: string[] = [
  "Hardtekk",
  "COPS ATTACK",
  "Sorry Jack",
  "O my god hardtekk",
  "её ноги",
  "порезы на руках",
  "say no mo",
  "jumpstyle",
];
