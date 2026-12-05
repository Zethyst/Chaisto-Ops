/**
 * `react-native-share` calls `TurboModuleRegistry.getEnforcing` the moment it
 * is imported, which throws under Jest — there is no native binary to find it
 * in. Anything that imports the invoice service pulls it in, so without this
 * those suites fail to load rather than fail a test.
 */
const Social = {
  Whatsapp: 'whatsapp',
  Whatsappbusiness: 'whatsappbusiness',
  Email: 'email',
  Sms: 'sms',
  Telegram: 'telegram',
};

module.exports = {
  __esModule: true,
  Social,
  default: {
    Social,
    open: jest.fn().mockResolvedValue({ success: true }),
    shareSingle: jest.fn().mockResolvedValue({ success: true }),
    isPackageInstalled: jest.fn().mockResolvedValue({ isInstalled: false }),
  },
};
