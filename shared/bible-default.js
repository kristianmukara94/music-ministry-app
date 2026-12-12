// Which installed Bible the Lectionary reads from until the operator picks one: the app language's.
const ID_FOR_LANG = { en: 'WEB', tl: 'TGL', ceb: 'CEB' };

// Complete English Bibles, best first. An English reader falls back to one of these before any edition that merely says "English":
// a partial edition (a New Testament only one, say) must never be the default.
const STANDARD_ENGLISH = ['WEB', 'KJV', 'ASV'];

/**
 * The translation id for UI language `lang` among the `installed` ones (`{ id, language }`): the language's own, else any in that language,
 * else WEB, else the first installed. Before the list is read (empty), the language's own.
 */
export function translationForLang(lang, installed = []) {
  const own = ID_FOR_LANG[lang] ?? 'WEB';
  const has = (id) => installed.some((tr) => tr.id === id);
  if (installed.length === 0 || has(own)) return own;
  const standard = lang === 'en' || !ID_FOR_LANG[lang] ? STANDARD_ENGLISH.find(has) : null;
  if (standard) return standard;
  // Bundled editions are whole Bibles; API.Bible ones can be partial, so they only come after.
  const inLang = installed.filter((tr) => tr.language === lang);
  return (inLang.find((tr) => tr.source !== 'api-bible') ?? inLang[0])?.id ?? (has('WEB') ? 'WEB' : installed[0].id);
}
