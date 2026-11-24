// Metro configuration for Meu Chamado Mobile
// Configures module resolution and asset handling for Expo
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

const defaultResolveRequest = config.resolver ? config.resolver.resolveRequest : null;

config.resolver = config.resolver || {};
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName.startsWith('.') && moduleName.endsWith('.js')) {
    try {
      if (defaultResolveRequest) {
        return defaultResolveRequest(context, moduleName, platform);
      }
      return context.resolveRequest(context, moduleName, platform);
    } catch {
      const stripped = moduleName.slice(0, -3);
      if (defaultResolveRequest) {
        return defaultResolveRequest(context, stripped, platform);
      }
      return context.resolveRequest(context, stripped, platform);
    }
  }
  if (defaultResolveRequest) {
    return defaultResolveRequest(context, moduleName, platform);
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
