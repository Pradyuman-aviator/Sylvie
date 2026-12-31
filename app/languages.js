const phrases = require("./phrases.json");

// The picker and the prompt use the same closed list. Never interpolate a raw
// setting as an instruction, or send an arbitrary locale to whisper-server.
const whisperCodes = new Set(
  `af am ar as az ba be bg bn bo br bs ca cs cy da de el en es et eu fa fi fr gl
   gu ha haw he hi hr ht hu hy id is it ja jw ka kk km kn ko la lb ln lo lt lv
   mg mi mk ml mn mr ms mt my ne nl nn no oc pa pl ps pt ro ru sa sd si sk sl
   sn so sq sr su sv sw ta te tg th tk tl tr tt uk ur uz vi yi yo zh fo`.split(
    /\s+/,
  ),
);

// These languages can be used with capable text and native audio models even
// when the bundled Whisper vocabulary has no corresponding language token.
const otherCodes = `ab ace ak ast awa az-Arab bal ban bem bho bm brx ckb co cv
 doi dyo dv dz ee eo ff fil fon fy ga gd gom gsw hil hmn ig ilo jv kab kam kg
 ki kok kr ks ku ky lg lu lua luo mai mni mos nd nds new nso ny om or os pcm
 raj rn rw sat sc scn se sg ss st syr ti tn ts ug ve wal wo xh yue za zgh zu
 zh-Hans zh-Hant pt-BR pt-PT sr-Latn pa-Arab nb`.split(/\s+/);

const writingSystems = {
  "zh-Hans": "Simplified Chinese",
  "zh-Hant": "Traditional Chinese",
  "sr-Latn": "Serbian (Latin)",
  "pa-Arab": "Punjabi (Shahmukhi)",
  "az-Arab": "Azerbaijani (Arabic script)",
};
const aliases = { fil: "tl", jv: "jw", nb: "no" };
const supported = new Set([...whisperCodes, ...otherCodes]);
for (const code of ["tl", "jw", "no"]) supported.delete(code);
const english = new Intl.DisplayNames("en", {
  type: "language",
  fallback: "none",
});
const name = (code) => writingSystems[code] || english.of(code) || code;
function languageCode(value) {
  return supported.has(value) ? value : "auto";
}
function whisperLanguage(value) {
  const id = languageCode(value);
  if (id === "auto") return "auto";
  const base = id.split("-")[0];
  const token = aliases[base] || base;
  return whisperCodes.has(token) ? token : null;
}
function languageInstructions(value) {
  const id = languageCode(value);
  const rule =
    id === "auto"
      ? "Reply in the language of the latest spoken or typed request, regardless of the screen language."
      : "Expect spoken and typed requests in " +
        name(id) +
        " and reply in " +
        name(id) +
        ".";
  return (
    rule +
    " Honor explicit language requests. Preserve literal text, names and UI labels. Keep tool names, parameters, app IDs and shortcut keys unchanged."
  );
}
// Resolve UI wording only for scripts in the bundled phrasebook.
function phraseId(id) {
  if (Object.hasOwn(phrases, id)) return id;
  if (id === "zh-Hans") return "zh";
  if (id === "pt-PT") return "pt";
}
// Whisper uses zh for both scripts. Share only the exact shortcuts and
// keep the selected script for examples, status text and model replies.
function shortcutLanguage(id) {
  return id === "zh-Hant" ? "zh" : phraseId(id);
}
function withoutTrailingPunctuation(text) {
  return text.replace(/[。.!！?？؟۔।።]+$/u, "");
}
// Workflows also accept these prefixes but their values are case-sensitive.
// How Whisper writes the name. “Sylvia” and “Silvi” are the same sound to it.
const called = "s[iy]l+v(?:ie|y|ia|i|ey|ee|e)";
// Said alone it often reads “Selvi” or “Sovi”.
const heardAs = `(?:${called}|s(?:[eo]l?|u)v(?:ie?|y|ey|ee))`;
// Whisper can write the greeting as a sentence, such as “Hey Sylvie. Scroll down.”
const prefix = new RegExp(
  `^(?:hey,?\\s+)?${heardAs}(?:[,.!?]+\\s*|\\s+)(?=\\S)`,
  "i",
);
function withoutCommandPrefix(input) {
  return input
    .replace(prefix, "")
    .replace(/^(?:please,?\s+)?(?:can|could)\s+you\s+/i, "")
    .replace(/^please,?\s+/i, "");
}
// What followed “Hey Sylvie”, or undefined if it didn't start with that. Without
// the greeting it has to be the name alone, or a request right after it: people say
// “Sylvia called” about somebody else. Whisper often
// writes “Hey S” as “He's”. The near misses count only when nothing or a pause
// follows, not in “hey silly goose”.
const greeting = "(?:hey|hay|hei|hi|he|a|eh|ay|ok(?:ay)?)(?:['’]s)?";
const nameHeard = new RegExp(
  `^\\W*${greeting}\\W+(?:${called}(?![\\p{L}\\p{N}'’])|(?:silly|civvie|s[eo]lv(?:y|ie?))(?=\\s*(?:[,.!?]|$)))`,
  "iu",
);
const nameAlone = new RegExp(`^\\W*${heardAs}(?:\\W+${heardAs})*\\W*$`, "iu");
const nameThenRequest = new RegExp(
  `^\\W*${heardAs}\\W+(?=(?:any|are there|can you|could you|please|what(?:['’]?s)?|which|how many|open|launch|fetch|find|get|give|list|read|show|tell|check|search|look for|stop|next|skip|pursue|play|pause|close|click|scroll|type|press|copy|go to|help)(?![\\p{L}\\p{N}'’]))`,
  "iu",
);
function afterName(text) {
  if (nameAlone.test(text)) return "";
  const name = (text.match(nameHeard) ?? text.match(nameThenRequest))?.[0];
  if (name) return text.slice(name.length).replace(/^[\s\p{P}]+/u, "");
}
// Close enough for a second look, with the name as a hint: “He's so big”, “Hey,
// CV” or “Hacily”. The hint turns real names and phrases that sound alike into
// “Hey Sylvie” too, so those never get one. A label for a sound, such as “(water
// splashing)”, isn't close either.
const nearName = new RegExp(
  `^[^\\p{L}([]*(?:${greeting}(?:\\s+is)?\\W+(?:[sz]|c[iyeu]|cv|she?[l']|assem|over|a bee)|(?:ha?n?|h[eiy]|p?ai|pa|re|a|i)[sc]\\p{L}*[vlbuyo]|(?:and|pay)\\W+s[oiy]\\p{L}*[vb]|h\\W?s|h\\W?lv|a\\W?cb|hey\\W+she)`,
  "iu",
);
const soundsAlike = new RegExp(
  `^\\W*(?:${greeting}(?:\\s+is)?\\W+(?:so(?:ph|f| fee| the\\s+\\p{L})|s[iy][dr]|sylves|[cs]e[ae]?li|zo|st|s[ae]y|sa[vl]|sull|silly\\s+\\p{L}|sh[ae]l(?:l|by)(?: be)?,?\\s+\\p{L}|so be it|se[ae]?l(?:l|ed)?\\s+(?:the|my|a|it)\\b)|h\\W?subit|has saved)`,
  "iu",
);
const almostName = (text) => nearName.test(text) && !soundsAlike.test(text);
// The second look has to say the name itself.
const surelyNamed = new RegExp(
  `^\\W*${greeting}\\W+${called}(?![\\p{L}\\p{N}'’])`,
  "iu",
);
const afterHint = (text) =>
  surelyNamed.test(text) ? afterName(text) : undefined;
// It only says who is meant.
const calledOnly = new RegExp(
  `^\\W*(?:(?:hey|hi|ok(?:ay)?)\\W+)?${heardAs}\\W*$`,
  "i",
);
const onlyName = (text) => calledOnly.test(text);
function spoken(input) {
  const text = withoutTrailingPunctuation(input.trim().toLowerCase())
    .trim()
    .replace(/\s+/g, " ");
  return withoutCommandPrefix(text).replace(/,? please$/, "");
}
// Spanish puts a mark at both ends of an exclamation.
function sentence(text) {
  return withoutTrailingPunctuation(text.replace(/\s+/gu, " ").trimEnd())
    .replace(/^\s*¡/u, "")
    .trim();
}
function normalize(text) {
  return sentence(
    text
      .normalize("NFC")
      .toLowerCase()
      .replaceAll("’", "'")
      .replace(/[\u064B-\u0652\u0640]/gu, ""),
  );
}
// Match only the whole command, in any language, whichever one is selected. Keep
// every character inside the words. The phrasebook leaves out words that also
// mean “close it”, such as “বন্ধ করো”.
const stopText = (text) =>
  sentence(text.normalize("NFC").toLowerCase().replaceAll("’", "'"));
const stops = new Set(
  Object.values(phrases).flatMap(({ stop }) => [stop].flat().map(stopText)),
);
// Somebody in a hurry says it more than once.
const once = (text) => text.replace(/^(\p{L}.*?)(?:[\s\p{P}]*\1)+$/u, "$1");
const spokenStop = (text) => stops.has(once(stopText(spoken(text))));
// “Stop” ends the work first. “Stop listening” always ends listening too.
const stopsListening = (text) =>
  spokenStop(text) && /listening|듣기|聆[听聽]/iu.test(text);
// Opens Sylvie's own settings, not the computer's. “Your settings” is what
// Whisper always hears.
const settingsWords = new RegExp(
  `^(?:hey )?(?:open |show )?${called}s? settings?$|^(?:open|show(?: me)?|change) your settings$|^(?:sylvie|실비) ?설정(?: ?열어(?: ?줘)?)?$|^(?:打开|打開|開啟)? ?sylvie ?的? ?(?:设置|設定)$`,
  "u",
);
const settingsCommand = (text) =>
  settingsWords.test(
    withoutTrailingPunctuation(
      text.normalize("NFKC").toLowerCase().replace(/[’',]/g, ""),
    ).trim(),
  );
// An AI that has nothing to add says “Done”, in any language, or names the step
// that people just watched, such as “Opened Chrome.” Anything else can be an
// answer, however short: “15”, “Yes” or “Clicked 6 times”.
const doneWords = new Set(
  [
    ...Object.values(phrases).map(({ done }) => done),
    ...["all done", "all set", "it's done", "that's done", "finished"],
    ...["completed", "ok", "okay", "hecho", "feito", "c'est fait", "fertig"],
    ...["gedaan", "zrobione", "сделано", "完了しました", "完了です"],
    ...["완료했습니다", "완료되었습니다", "已完成", "完成了"],
  ].map(normalize),
);
const didStep =
  /^(?:i(?:'ve| have)? )?(?:just )?(?:opened|closed|clicked|pressed|scrolled|typed|switched|moved|minimized|maximized|started|stopped)(?: [\p{L}\p{M}'-]+){0,4}$/u;
const nothingToAdd = (text) => {
  const words = normalize(text);
  return !/[?？؟]/.test(text) && (doneWords.has(words) || didStep.test(words));
};
// Never fuzzy-match a transcript or treat a fragment of a request as an action.
// Keep the phrasebook limited to scroll and opening two known applications.
const shortcuts = new Map();
for (const [code, row] of Object.entries(phrases)) {
  for (const command of ["up", "down", "calculator", "browser"]) {
    for (const text of [row[command]].flat()) {
      const key = normalize(text);
      const prior = shortcuts.get(key);
      if (prior && prior.command !== command)
        throw Error("Conflicting shortcut: " + text);
      if (!prior) shortcuts.set(key, { command, languages: new Set() });
      shortcuts.get(key).languages.add(shortcutLanguage(code));
    }
  }
}
function quickCommand(text, language) {
  const hit = shortcuts.get(normalize(text));
  if (!hit) return;
  const id = languageCode(language);
  if (
    id !== "auto" &&
    !hit.languages.has(shortcutLanguage(id)) &&
    !hit.languages.has("en")
  )
    return;
  if (hit.command === "up" || hit.command === "down")
    return { action: "scroll", dy: hit.command === "up" ? -600 : 600 };
  return { action: "open", text: hit.command };
}
let catalog;
function languageCatalog() {
  catalog ??= [...supported]
    .map((id) => {
      const label = name(id);
      const native = new Intl.DisplayNames(id, {
        type: "language",
        fallback: "none",
      }).of(id);
      const row = phrases[phraseId(id)];
      const examples =
        row &&
        [row.down, row.up, row.calculator, row.browser].map((s) =>
          Array.isArray(s) ? s[0] : s,
        );
      const status = row && {
        listening: row.listening,
        working: row.working,
        done: row.done,
      };
      return {
        id,
        label,
        native,
        whisper: !!whisperLanguage(id),
        examples,
        status,
      };
    })
    .sort((a, b) => a.label.localeCompare(b.label, "en"));
  return catalog;
}
module.exports = {
  languageCatalog,
  nothingToAdd,
  languageInstructions,
  languageCode,
  whisperLanguage,
  once,
  spoken,
  withoutCommandPrefix,
  withoutTrailingPunctuation,
  spokenStop,
  quickCommand,
  stopsListening,
  settingsCommand,
  afterName,
  afterHint,
  almostName,
  onlyName,
};
