import { registerDefaultContent } from './defaultContent';

interface ContentPackModule {
  registerPack?: () => void;
  default?: () => void;
}

const loadedPackNames: string[] = [];

let initialized = false;
if (!initialized) {
  initialized = true;
  registerDefaultContent();

  // Auto-discover and register all content packs under ./packs/*.ts in deterministic order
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
}

export function getLoadedPackNames(): readonly string[] {
  return loadedPackNames;
}

export * from './registry';
export { DEFAULT_MAX_CAMP_UPGRADE_LEVEL, registerDefaultContent } from './defaultContent';
