import { registerDefaultContent } from './defaultContent';
import { registerPack as registerExpansionPack } from './packs/expansionPack';

interface ContentPackModule {
  registerPack?: () => void;
  default?: () => void;
}

const loadedPackNames: string[] = [];

let initialized = false;
if (!initialized) {
  initialized = true;
  registerDefaultContent();

  // Auto-discover content packs under ./packs/*.ts in Vite/Vitest; fall back to explicit
  // registration in non-Vite runtimes such as Cloudflare Workers/esbuild.
  try {
    const packModules = import.meta.glob<ContentPackModule>('./packs/*.ts', { eager: true });
    const sortedPaths = Object.keys(packModules).sort();
    for (const path of sortedPaths) {
      const mod = packModules[path];
      if (typeof mod.registerPack === 'function') {
        mod.registerPack();
        loadedPackNames.push(path);
      } else if (typeof mod.default === 'function') {
        mod.default();
        loadedPackNames.push(path);
      }
    }
  } catch {
    registerExpansionPack();
    loadedPackNames.push('./packs/expansionPack.ts');
  }
}

export function getLoadedPackNames(): readonly string[] {
  return loadedPackNames;
}

export * from './registry';
export { DEFAULT_MAX_CAMP_UPGRADE_LEVEL, registerDefaultContent } from './defaultContent';
