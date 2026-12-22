// Metro bundles the app together with the plain-JS modules the website and the laptop already share (song titles, the plan model,
// the Holy Mass slots, the Praise & Worship lineup). They are imported in place, never copied, so the app builds plan items exactly the
// way the web planner does and the server accepts them. Packages they need (Babel helpers) are resolved from mobile/node_modules, so the
// desktop app's own node_modules at the repository root is never picked up.
const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const projectRoot = __dirname;
const repoRoot = path.resolve(projectRoot, '..');

const config = getDefaultConfig(projectRoot);

const sharedDir = path.join(repoRoot, 'shared');
const webDir = path.join(repoRoot, 'web', 'js');

config.watchFolders = [sharedDir, webDir];
config.resolver.nodeModulesPaths = [path.join(projectRoot, 'node_modules')];

// `@apccmma/shared/song-title.js` → ../shared/song-title.js, `@apccmma/web/plan-model.js` → ../web/js/plan-model.js. Jest maps the same
// names (jest.config.js) and types/apccmma-shared.d.ts types them.
const ALIASES = { '@apccmma/shared/': sharedDir, '@apccmma/web/': webDir };
const upstream = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  for (const [prefix, dir] of Object.entries(ALIASES)) {
    if (moduleName.startsWith(prefix)) {
      return { type: 'sourceFile', filePath: path.join(dir, moduleName.slice(prefix.length)) };
    }
  }
  // A package (a Babel helper, say) imported from a shared or web file is looked up as if this app imported it, so the desktop app's
  // node_modules at the repository root is never searched. Nested packages inside mobile/node_modules still resolve normally.
  const fromShared = [sharedDir, webDir].some((dir) => context.originModulePath.startsWith(dir + path.sep));
  const bare = !moduleName.startsWith('.') && !path.isAbsolute(moduleName);
  const ctx = fromShared && bare ? { ...context, originModulePath: path.join(projectRoot, 'package.json') } : context;
  return upstream ? upstream(ctx, moduleName, platform) : ctx.resolveRequest(ctx, moduleName, platform);
};

module.exports = config;
