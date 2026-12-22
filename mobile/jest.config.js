// Two projects:
//   app       jest-expo (React Native environment): the app's own logic, its use of the shared modules, and components.
//   contract  plain Node: payloads the app builds are run through the server's real validators (server/lib/plan-sync.js checkItems), so a
//             field the server would refuse ("Nothing was saved") fails here first. Read-only use of server/; nothing there is changed.
const path = require('node:path');

const repoRoot = path.resolve(__dirname, '..');
const moduleNameMapper = {
  '^@apccmma/shared/(.*)$': `${repoRoot.replace(/\\/g, '/')}/shared/$1`,
  '^@apccmma/web/(.*)$': `${repoRoot.replace(/\\/g, '/')}/web/js/$1`,
  '^@/(.*)$': '<rootDir>/src/$1',
};

module.exports = {
  projects: [
    {
      displayName: 'app',
      preset: 'jest-expo',
      testMatch: ['<rootDir>/__tests__/**/*.test.ts?(x)'],
      testPathIgnorePatterns: ['/node_modules/', '<rootDir>/__tests__/contract/'],
      moduleNameMapper,
      // Files imported from ../web/js and ../shared resolve their Babel helpers from this app's node_modules, as Metro does.
      modulePaths: ['<rootDir>/node_modules'],
      setupFiles: ['<rootDir>/jest.setup.js'],
      transformIgnorePatterns: [
        'node_modules/(?!((jest-)?react-native|@react-native(-community)?|expo(nent)?|@expo(nent)?/.*|@expo-google-fonts/.*|react-navigation|@react-navigation/.*|lucide-react-native|react-native-svg))',
      ],
    },
    {
      displayName: 'contract',
      testEnvironment: 'node',
      testMatch: ['<rootDir>/__tests__/contract/**/*.test.ts'],
      moduleNameMapper,
      // Files imported from ../web/js and ../shared resolve their Babel helpers from this app's node_modules, as Metro does.
      modulePaths: ['<rootDir>/node_modules'],
      transform: { '^.+\\.[jt]sx?$': ['babel-jest', { configFile: path.join(__dirname, 'babel.config.js') }] },
    },
  ],
};
