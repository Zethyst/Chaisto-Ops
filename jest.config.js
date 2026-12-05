module.exports = {
  preset: 'react-native',
  transformIgnorePatterns: [
    // Most of the react-native ecosystem publishes untranspiled ESM, so
    // transform anything whose path names one of these families rather than
    // listing packages one at a time — the list was never complete, and a
    // package missing from it makes the whole suite fail to load, silently,
    // since a suite that cannot parse reports no tests at all.
    'node_modules/(?!.*(react-native|@react-navigation|immer|react-redux))',
  ],
  moduleNameMapper: {
    '\\.(png|jpg|jpeg|gif|webp|svg)$': '<rootDir>/__mocks__/fileMock.js',
    '^@react-native-async-storage/async-storage$':
      '@react-native-async-storage/async-storage/jest/async-storage-mock',
    '^react-native-device-info$':
      'react-native-device-info/jest/react-native-device-info-mock',
    // It reaches for its native module as soon as it is imported; see the mock.
    '^react-native-share$': '<rootDir>/__mocks__/react-native-share.js',
  },
};
