// Which of the app's three languages a day's saved readings are written in, so the Lectionary can say when the Bible selected there is in
// another one. Nothing records a reading's language, so it is told from common words that only one of the three uses. Pure.
// Run with: node --test shared/reading-language.test.js

// Words two of the languages share ("sa", "ang", "inyong", "siya") are left out.
const MARKERS = {
  en: new Set('the and of to you he she his is was that for with they them lord shall will your who from have said'.split(' ')),
  tl: new Set('ng ay hindi niya kanyang kanilang iyong ninyo panginoon sapagkat upang ito nito rin din kayo namin natin'.split(' ')),
  ceb: new Set('ug nga dili kaniya kanila kaninyo kanako kanimo iyang ilang imong ginoo kay usab aron niini kamo'.split(' ')),
};

/** Fewer marker words than this is too little text to tell. */
const MIN_HITS = 4;

/** 'en', 'tl' or 'ceb', or null when the texts are too short or too mixed to tell. */
export function readingLanguage(texts) {
  const hits = { en: 0, tl: 0, ceb: 0 };
  for (const word of [texts].flat().join(' ').toLowerCase().match(/\p{L}+/gu) ?? []) {
    for (const lang of Object.keys(hits)) if (MARKERS[lang].has(word)) hits[lang] += 1;
  }
  const [[best, top], [, second]] = Object.entries(hits).sort((a, b) => b[1] - a[1]);
  return top >= MIN_HITS && top >= second * 1.5 ? best : null;
}
