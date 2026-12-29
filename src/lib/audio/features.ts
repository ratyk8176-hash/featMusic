import { clamp, round2, seededUnit } from "../utils";

export interface AudioFeatureGuess {
  energy: number;
  valence: number;
  instrumentalness: number;
  bpm: number;
}

const GENRE_PROFILES: Array<{
  keys: string[];
  energy: number;
  valence: number;
  instrumentalness: number;
  bpm: number;
}> = [
  { keys: ["ambient", "drone", "new age", "sleep", "meditation"], energy: 0.16, valence: 0.42, instrumentalness: 0.94, bpm: 68 },
  { keys: ["classical", "piano", "cello", "orchestral", "soundtrack", "score"], energy: 0.28, valence: 0.45, instrumentalness: 0.92, bpm: 80 },
  { keys: ["lo-fi", "lofi", "chillhop", "downtempo", "trip hop", "trip-hop", "dub"], energy: 0.32, valence: 0.44, instrumentalness: 0.72, bpm: 84 },
  { keys: ["jazz", "bossa", "smooth", "fusion", "noir"], energy: 0.38, valence: 0.56, instrumentalness: 0.68, bpm: 96 },
  { keys: ["folk", "acoustic", "singer/songwriter", "slowcore"], energy: 0.28, valence: 0.44, instrumentalness: 0.25, bpm: 86 },
  { keys: ["shoegaze", "dream pop", "dream-pop", "post-rock", "post rock"], energy: 0.54, valence: 0.4, instrumentalness: 0.58, bpm: 108 },
  { keys: ["r&b", "soul", "neo-soul", "rnb"], energy: 0.42, valence: 0.56, instrumentalness: 0.18, bpm: 92 },
  { keys: ["hip-hop", "hip hop", "rap", "trap"], energy: 0.66, valence: 0.46, instrumentalness: 0.15, bpm: 94 },
  { keys: ["indie", "alternative", "alt"], energy: 0.52, valence: 0.48, instrumentalness: 0.28, bpm: 112 },
  { keys: ["disco", "funk", "nu-disco", "city pop"], energy: 0.76, valence: 0.84, instrumentalness: 0.32, bpm: 118 },
  { keys: ["deep house", "minimal", "microhouse", "techno", "idm"], energy: 0.66, valence: 0.48, instrumentalness: 0.82, bpm: 124 },
  { keys: ["house", "electronic", "electronica", "synth", "dance", "electro"], energy: 0.72, valence: 0.64, instrumentalness: 0.62, bpm: 122 },
  { keys: ["drum & bass", "drum and bass", "dnb", "jungle", "breakbeat"], energy: 0.86, valence: 0.6, instrumentalness: 0.68, bpm: 168 },
  { keys: ["post-punk", "punk", "garage", "rock", "grunge"], energy: 0.8, valence: 0.4, instrumentalness: 0.22, bpm: 136 },
  { keys: ["metal", "industrial", "hardcore", "noise"], energy: 0.94, valence: 0.22, instrumentalness: 0.26, bpm: 144 },
  { keys: ["pop"], energy: 0.64, valence: 0.7, instrumentalness: 0.12, bpm: 116 },
];

/**
 * Оценивает energy, valence, instrumentalness и BPM по жанру, тегам, названию и настроению.
 * Даёт детерминированные и музыкально правдоподобные значения для любого каталога.
 */
export function inferAudioFeatures(input: {
  id: string;
  title: string;
  genre?: string;
  tags?: string[];
  mood?: string;
  explicitBpm?: number;
}): AudioFeatureGuess {
  const haystack = [input.genre || "", input.mood || "", input.title, ...(input.tags || [])]
    .join(" ")
    .toLowerCase();

  let energy = 0.5;
  let valence = 0.5;
  let instrumentalness = 0.4;
  let bpm = 108;

  let hits = 0;
  for (const profile of GENRE_PROFILES) {
    if (profile.keys.some((k) => haystack.includes(k))) {
      energy = hits === 0 ? profile.energy : (energy + profile.energy) / 2;
      valence = hits === 0 ? profile.valence : (valence + profile.valence) / 2;
      instrumentalness =
        hits === 0 ? profile.instrumentalness : (instrumentalness + profile.instrumentalness) / 2;
      bpm = hits === 0 ? profile.bpm : Math.round((bpm + profile.bpm) / 2);
      hits++;
    }
  }

  // Тонкие корректировки по ключевым словам настроения и названия
  if (/dark|sad|melanchol|blue|grief|lonely|rain|night|noir|shadow|груст|ноч|дожд|тен/.test(haystack)) {
    valence -= 0.16;
    energy -= 0.1;
  }
  if (/happy|sun|bright|summer|joy|warm|love|morning|light|smile|утр|солн|лет|свет/.test(haystack)) {
    valence += 0.18;
  }
  if (/instrumental|piano|beat|dub|ambient|symphony|prelude|nocturne|demo|mix|theme|ost/.test(haystack)) {
    instrumentalness += 0.28;
  }
  if (/vocal|feat\.?|ft\.?|song|ballad|acoustic vocal|rap|choir/.test(haystack)) {
    instrumentalness -= 0.2;
  }
  if (/slow|calm|sleep|soft|quiet|whisper|chill|тих|мягк/.test(haystack)) {
    energy -= 0.18;
    bpm -= 14;
  }
  if (/fast|drive|energy|rush|run|fire|power|wild|hard|hype|драйв|бег/.test(haystack)) {
    energy += 0.18;
    bpm += 16;
  }

  // Лёгкий детерминированный разброс, чтобы треки одного жанра отличались между собой
  const jE = (seededUnit(input.id + ":e") - 0.5) * 0.14;
  const jV = (seededUnit(input.id + ":v") - 0.5) * 0.14;
  const jI = (seededUnit(input.id + ":i") - 0.5) * 0.16;
  const jB = Math.round((seededUnit(input.id + ":b") - 0.5) * 14);

  const finalBpm =
    typeof input.explicitBpm === "number" && input.explicitBpm >= 55 && input.explicitBpm <= 210
      ? Math.round(input.explicitBpm)
      : Math.round(clamp(bpm + jB, 62, 180));

  return {
    energy: round2(energy + jE),
    valence: round2(valence + jV),
    instrumentalness: round2(instrumentalness + jI),
    bpm: finalBpm,
  };
}
