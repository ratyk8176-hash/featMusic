import { normalizeText } from "./utils";

/**
 * Расширенный словарь русско-латинских алиасов и частых опечаток,
 * чтобы поиск работал точно как в Spotify на RU/CIS и мировых треках.
 * ВАЖНО: в JS \b не работает с кириллицей, используем Unicode lookarounds.
 */
const ALIAS_RULES: Array<[string, string]> = [
  ["мэдкид|медкид|мадкид|мэд кид|мед кид|madkid", "madk1d"],
  ["урал гайсин|ural gaysin|ural gaisin|гайсин|ural", "урал гайсин"],
  ["вильям|вилиан|виллиан|виллиам|вилльян|вильян|вилян|villain", "villian"],
  ["фортуна 812|фортуна812|фортунка|фортуна", "fortuna 812"],
  ["капсайз|кап сайз", "cupsize"],
  ["кизару", "kizaru"],
  ["моргенштерн|морген", "morgenshtern"],
  ["френдли таг|френдлитаг|френдли", "friendly thug 52 ngg"],
  ["айсгергерт|эйсгергерт", "icegergert"],
  ["мияги", "miyagi"],
  ["энди панда", "andy panda"],
  ["скриптонит", "skryptonite"],
  ["биг бейби тейп|тейп", "big baby tape"],
  ["аарне|арне", "aarne"],
  ["фараон", "pharaoh"],
  ["салуки", "saluki"],
  ["обладаэт|обладает|облойс", "obladaet"],
  ["майот", "mayot"],
  ["сода лав|содалав", "soda luv"],
  ["бушидо жо|бушидо", "bushido zho"],
  ["херонвотер|херон вотер", "heronwater"],
  ["кей анджел|кай энджел|кайанджел", "kai angel"],
  ["найн майс|9 майс", "9mice"],
  ["тёмный принц|темный принц", "тёмный принц"],
  ["аквакей|аква кей", "aquakey"],
  ["бейби мело|бэби мело", "baby melo"],
  ["нкеей|нкей|никей", "nkeeei"],
  ["юник", "uniqe"],
  ["алблак|алблэк", "alblak 52"],
  ["ловим|платина", "платина"],
  ["ог буда|оджи буда", "og buda"],
  ["пошлая молли", "пошлая молли"],
  ["три дня дождя", "три дня дождя"],
  ["элджей", "элджей"],
  ["лсп", "лсп"],
  ["фейс", "face"],
  ["оксимирон|окси", "oxxxymiron"],
  ["нойз мс|нойз", "noize mc"],
  ["земфира", "земфира"],
  ["гуф", "guf"],
  ["баста", "баста"],
  ["макан", "macan"],
  ["инстасамка", "instasamka"],
  ["коста лакоста", "коста лакоста"],
  ["сигма бой", "сигма бой"],
  ["уикенд|викенд|укенд", "the weeknd"],
  ["кендрик ламар|кендрик", "kendrick lamar"],
  ["тревис скотт|травис скотт|тревис|травис", "travis scott"],
  ["канье вест|канье", "kanye west"],
  ["дрейк", "drake"],
  ["плейбой карти|карти", "playboi carti"],
  ["билли айлиш", "billie eilish"],
  ["радиохед|рейдиохед", "radiohead"],
  ["дафт панк", "daft punk"],
  ["тейм импала", "tame impala"],
  ["френк оушен|фрэнк оушен|френки", "frank ocean"],
  ["лил пип", "lil peep"],
  ["лил узи", "lil uzi vert"],
  ["эминем", "eminem"],
  ["нирвана", "nirvana"],
  ["линкин парк", "linkin park"],
  ["лана дель рей", "lana del rey"],
  ["арктик манкис", "arctic monkeys"],
  ["гориллаз", "gorillaz"],
  ["екстентейшен|икс тентейшен|экстентейшен", "xxxtentacion"],
  ["пост малон", "post malone"],
  ["дон толивер", "don toliver"],
  ["yeat|йит", "yeat"],
];

const ARTIST_ALIASES: Array<[RegExp, string]> = ALIAS_RULES.map(([alts, target]) => [
  new RegExp(`(?<![\\p{L}\\p{N}])(?:${alts})(?![\\p{L}\\p{N}])`, "giu"),
  target,
]);

export function expandSearchQueries(rawQuery: string): {
  primary: string;
  variants: string[];
  expandedTokens: string[];
} {
  const primary = rawQuery.trim();
  let aliasExpanded = primary;
  let changed = false;

  for (const [pattern, replacement] of ARTIST_ALIASES) {
    const next = aliasExpanded.replace(pattern, replacement);
    if (next !== aliasExpanded) {
      aliasExpanded = next;
      changed = true;
    }
  }

  const variants = changed ? [aliasExpanded, primary] : [primary];

  const words = normalizeText(aliasExpanded).split(" ").filter((w) => w.length >= 2);
  if (words.length >= 2) {
    const cyrillicWords = words.filter((w) => /[\u0400-\u04FF]/.test(w));
    if (cyrillicWords.length >= 1 && cyrillicWords.length < words.length) {
      const titleOnly = cyrillicWords.join(" ");
      if (!variants.includes(titleOnly)) variants.push(titleOnly);
    }
  }

  const expandedTokens = Array.from(
    new Set(
      [...normalizeText(primary).split(" "), ...normalizeText(aliasExpanded).split(" ")].filter(
        (t) => t.length >= 2
      )
    )
  );

  return {
    primary: changed ? aliasExpanded : primary,
    variants: Array.from(new Set(variants)).slice(0, 3),
    expandedTokens,
  };
}
