'use strict';
/*
 * Haftarot according to the Yemenite custom (Baladi), keyed by Sefaria's English parasha name.
 * Source: the haftarah table in the Hebrew Wikipedia article "הפטרה" (column ת), checked
 * against Sefaria's calendar. `ashk` is only needed where the regular Ashkenazi haftarah is
 * also a special-Shabbat haftarah, so the two can be told apart.
 */
const YEMENITE_HAFTAROT = {
  'Bereshit': { yem: ['Isaiah 42:1-16'] },
  'Noach': { yem: ['Isaiah 54:1-55:3'] },
  'Lech-Lecha': { yem: ['Isaiah 40:25-41:17'] },
  'Vayera': { yem: ['II Kings 4:1-37'] },
  'Chayei Sara': { yem: ['I Kings 1:1-31'] },
  'Toldot': { yem: ['Malachi 1:1-3:4'] },
  'Vayetzei': { yem: ['Hosea 11:7-12:14'] },
  'Vayishlach': { yem: ['Obadiah 1:1-21'] },
  'Vayeshev': { yem: ['Amos 2:6-3:8'] },
  'Miketz': { yem: ['I Kings 3:15-4:1'] },
  'Vayigash': { yem: ['Ezekiel 37:15-28'] },
  'Vayechi': { yem: ['I Kings 2:1-12'] },
  'Shemot': { yem: ['Ezekiel 16:1-14'] },
  'Vaera': { yem: ['Ezekiel 28:24-29:21'] },
  'Bo': { yem: ['Isaiah 19:1-25'] },
  'Beshalach': { yem: ['Judges 4:23-5:31'] },
  'Yitro': { yem: ['Isaiah 6:1-13', 'Isaiah 9:5-6'] },
  'Mishpatim': { yem: ['Jeremiah 34:8-35:19'] },
  'Terumah': { yem: ['I Kings 5:26-6:13'] },
  'Tetzaveh': { yem: ['Ezekiel 43:10-27'] },
  'Ki Tisa': { yem: ['I Kings 18:1-45'] },
  'Vayakhel': { yem: ['I Kings 7:13-22'], ashk: 'I Kings 7:40-50' },
  'Pekudei': { yem: ['I Kings 7:40-50'] },
  'Vayikra': { yem: ['Isaiah 43:21-44:6'] },
  'Tzav': { yem: ['Jeremiah 7:21-28', 'Jeremiah 9:22-23'] },
  'Shmini': { yem: ['II Samuel 6:1-7:3'] },
  'Tazria': { yem: ['II Kings 4:42-5:19'] },
  'Metzora': { yem: ['II Kings 7:1-20', 'II Kings 13:23'] },
  'Achrei Mot': { yem: ['Ezekiel 22:1-16'] },
  'Kedoshim': { yem: ['Ezekiel 20:1-15'] },
  'Emor': { yem: ['Ezekiel 44:15-31'] },
  'Behar': { yem: ['Jeremiah 16:19-17:14'] },
  'Bechukotai': { yem: ['Ezekiel 34:1-27'] },
  'Bamidbar': { yem: ['Hosea 2:1-22'] },
  'Nasso': { yem: ['Judges 13:2-24'] },
  "Beha'alotcha": { yem: ['Zechariah 2:14-4:9'], ashk: 'Zechariah 2:14-4:7' },
  "Sh'lach": { yem: ['Joshua 2:1-24'] },
  'Korach': { yem: ['I Samuel 11:14-12:22'] },
  'Chukat': { yem: ['Judges 11:1-40'] },
  'Balak': { yem: ['Micah 5:6-6:8'] },
  'Pinchas': { yem: ['I Kings 18:46-19:21'] },
  'Matot': { yem: ['Jeremiah 1:1-19'], ashk: 'Jeremiah 1:1-2:3' },
  'Masei': { yem: ['Isaiah 1:1-20'], ashk: 'Jeremiah 2:4-28' },
  'Devarim': { yem: ['Isaiah 1:21-31'], ashk: 'Isaiah 1:1-27' },
  'Vaetchanan': { yem: ['Isaiah 40:1-27', 'Isaiah 41:17'] },
  'Eikev': { yem: ['Isaiah 49:14-51:3'] },
  "Re'eh": { yem: ['Isaiah 54:11-55:5'] },
  'Shoftim': { yem: ['Isaiah 51:12-52:12'] },
  'Ki Teitzei': { yem: ['Isaiah 54:1-10'] },
  'Ki Tavo': { yem: ['Isaiah 60:1-22'] },
  'Nitzavim': { yem: ['Isaiah 61:9-63:9'] },
  'Vayeilech': { yem: ['Hosea 14:2-10'], ashk: 'Hosea 14:2-10' },
  "Ha'Azinu": { yem: ['Ezekiel 17:22-18:32'] },
  "V'Zot HaBerachah": { yem: ['Joshua 1:1-9', 'Joshua 6:27'] },
};

/** When two parashot are read together, whose haftarah is read. */
const COMBINED_HAFTARAH_FROM = { 'Nitzavim-Vayeilech': 'Nitzavim' };

/** Special-Shabbat haftarot as Sefaria gives them (Ashkenazi), by their first segment. */
const SPECIAL_HAFTAROT = new Set([
  'Isaiah 66:1-24',        // Shabbat Rosh Chodesh
  'I Samuel 20:18-42',     // Machar Chodesh
  'Zechariah 2:14-4:7',    // Shabbat Chanukah
  'I Kings 7:40-50',       // second Shabbat Chanukah
  'II Kings 12:1-17',      // Shekalim
  'I Samuel 15:2-34',      // Zachor
  'Ezekiel 36:16-38',      // Parah
  'Ezekiel 45:16-46:18',   // HaChodesh
  'Malachi 3:4-24',        // Shabbat HaGadol
  'Jeremiah 1:1-2:3',      // the three weeks
  'Jeremiah 2:4-28',
  'Isaiah 1:1-27',
  'Hosea 14:2-10',         // Shabbat Shuva
]);

/** Special haftarot whose Yemenite reading differs from Sefaria's. */
const YEMENITE_SPECIAL = {
  'Jeremiah 1:1-2:3': ['Jeremiah 1:1-19'],
  'Jeremiah 2:4-28': ['Isaiah 1:1-20'],
  'Isaiah 1:1-27': ['Isaiah 1:21-31'],
  'Hosea 14:2-10': ['Hosea 14:2-10'],
};

/**
 * Pick the haftarah refs to show.
 * @param {string} parashaEn Sefaria's English parasha name (may be "A-B" for combined).
 * @param {string[]} sefariaRefs the haftarah refs Sefaria lists for that Shabbat.
 * @returns {{refs: string[], special: boolean}}
 */
function chooseHaftarah(parashaEn, sefariaRefs) {
  const own = YEMENITE_HAFTAROT[parashaEn]
    || YEMENITE_HAFTAROT[COMBINED_HAFTARAH_FROM[parashaEn]]
    || YEMENITE_HAFTAROT[parashaEn.split('-').pop()];
  const first = sefariaRefs[0];
  const isSpecial = first && SPECIAL_HAFTAROT.has(first) && !(own && own.ashk === first);
  if (own && !isSpecial) return { refs: own.yem, special: false };
  if (first && YEMENITE_SPECIAL[first]) return { refs: YEMENITE_SPECIAL[first], special: true };
  return { refs: sefariaRefs, special: !!first };
}
