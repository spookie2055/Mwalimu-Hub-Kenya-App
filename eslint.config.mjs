import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: [
      'dist/**/*',
      'node_modules/**/*',
      '.data/**/*',
      'public/**/*',
      'src/**/*',
      'server/**/*',
      'server.ts',
      'tests/**/*',
      'scripts/**/*',
      '*.ts',
      '*.js',
    ],
  },
  firebaseRulesPlugin.configs['flat/recommended'],
];
