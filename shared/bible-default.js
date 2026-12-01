// Which installed Bible the Lectionary reads from until the operator picks one: the app language's.
const ID_FOR_LANG = { en: 'WEB', tl: 'TGL', ceb: 'CEB' };

/**
 * The translation id for UI language `lang` among the `installed` ones (`{ id, language }`): the language's own, else any in that language,
 * else WEB, else the first installed. Before the list is read (empty), the language's own.
 */
export function translationForLang(lang, installed = []) {
  const own = ID_FOR_LANG[lang] ?? 'WEB';
  const has = (id) => installed.some((tr) => tr.id === id);
  if (installed.length === 0 || has(own)) return own;
  return installed.find((tr) => tr.language === lang)?.id ?? (has('WEB') ? 'WEB' : installed[0].id);
}
