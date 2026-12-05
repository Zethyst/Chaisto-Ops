const { shopResponse, SHOP_FIELDS } = require('../shops');

/**
 * The shop a client is told about.
 *
 * `phone` and `gstin` were saved correctly and never reported: the list query
 * did not select them and none of the three responses included them. The edit
 * screen filled its fields from the reply, so a saved number came back blank
 * and the save looked like it had failed. These pin the shape down.
 */
const shop = {
  _id: 'abc123',
  name: 'Shri Ram Hardware',
  location: { latitude: 25.4358, longitude: 81.8463, address: 'Prayagraj' },
  phone: '93898 73798',
  gstin: '09AHWPJ3260C2Z7',
  signatureUrl: 'https://res.cloudinary.com/chaisto/image/upload/sig.png',
};

describe('shopResponse', () => {
  it('reports the phone number', () => {
    expect(shopResponse(shop).phone).toBe('93898 73798');
  });

  it('reports the signature the invoice prints', () => {
    expect(shopResponse(shop).signatureUrl)
      .toBe('https://res.cloudinary.com/chaisto/image/upload/sig.png');
  });

  it('reports the GSTIN', () => {
    expect(shopResponse(shop).gstin).toBe('09AHWPJ3260C2Z7');
  });

  it('reports every field the edit screen fills itself from', () => {
    // the screen reads all of these back after a save
    expect(Object.keys(shopResponse(shop)).sort()).toEqual(
      ['address', 'gstin', 'id', 'latitude', 'longitude', 'name', 'phone', 'signatureUrl'],
    );
  });

  it('flattens the location, which is nested in the database', () => {
    const out = shopResponse(shop);
    expect(out.latitude).toBe(25.4358);
    expect(out.address).toBe('Prayagraj');
  });

  it('gives empty strings, not undefined, for a shop that has neither', () => {
    // undefined would drop out of the JSON entirely and read as "not sent"
    const bare = shopResponse({ _id: 'x', name: 'New Shop', location: {} });
    expect(bare.phone).toBe('');
    expect(bare.gstin).toBe('');
    expect(bare.signatureUrl).toBe('');
  });

  it('survives a shop with no location at all', () => {
    expect(() => shopResponse({ _id: 'x', name: 'No location' })).not.toThrow();
  });

  it('selects from the database every field it goes on to report', () => {
    // the original bug was half this: the mapping could not report what the
    // query had not fetched
    const selected = SHOP_FIELDS.split(' ');
    expect(selected).toContain('phone');
    expect(selected).toContain('gstin');
    expect(selected).toContain('name');
    expect(selected).toContain('location');
    expect(selected).toContain('signatureUrl');
  });
});
