const {getDefaultConfig, mergeConfig} = require('@react-native/metro-config');

/**
 * Metro configuration
 * https://reactnative.dev/docs/metro
 *
 * @type {import('metro-config').MetroConfig}
 */
const config = {
  maxWorkers: 4,
  resolver: {nodeModulesPaths: [require('path').resolve(__dirname, 'node_modules')]},
  watchFolders: [require('path').resolve(__dirname, '../paperless/src')],
};

module.exports = mergeConfig(getDefaultConfig(__dirname), config);
