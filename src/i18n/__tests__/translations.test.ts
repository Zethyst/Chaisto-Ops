import { translations } from '../translations';

const en = Object.keys(translations.en) as (keyof typeof translations.en)[];
const hi = Object.keys(translations.hi) as (keyof typeof translations.hi)[];

describe('translations', () => {
  test('every English key has a Hindi one', () => {
    // Hindi coverage was ~13% because new screens hardcoded their text rather
    // than any key being absent. This guards the half that is checkable: that
    // a key added to en is not left untranslated.
    expect(hi.filter((k) => !en.includes(k))).toEqual([]);
    expect(en.filter((k) => !(hi as string[]).includes(k))).toEqual([]);
  });

  test('no key is defined twice', () => {
    expect(new Set(en).size).toBe(en.length);
    expect(new Set(hi).size).toBe(hi.length);
  });

  test('no Hindi value is left as the English string', () => {
    // Statutory and bill-face terms are deliberately identical: they are what
    // the printed GST invoice says and what a supplier says out loud.
    const sameOnPurpose = new Set(['upi', 'udhaar']);
    const untranslated = en.filter((k) => {
      const e = translations.en[k] as string;
      const h = translations.hi[k] as string;
      if (sameOnPurpose.has(k as string)) return false;
      // Anything holding a term we keep in English is allowed to match.
      if (/CGST|SGST|IGST|GSTIN|HSN|SKU|UPI|GST|P&L/.test(e)) return false;
      return e === h;
    });
    expect(untranslated).toEqual([]);
  });

  test('Hindi values are actually in Devanagari', () => {
    const devanagari = /[ऀ-ॿ]/;
    const latinOnly = en
      .filter((k) => !/CGST|SGST|IGST|GSTIN|HSN|SKU|UPI|GST|P&L/.test(translations.en[k] as string))
      .filter((k) => !devanagari.test(translations.hi[k] as string));
    expect(latinOnly).toEqual([]);
  });
});
