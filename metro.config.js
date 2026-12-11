const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// Expo's file watcher matches paths relative to the project root.
config.resolver.blockList.push(
  /^(?:\.test-build|dist|artifacts|agent[\\/]test_json|ios[\\/](?:build|Pods))(?:[\\/]|$)/,
);

module.exports = config;
