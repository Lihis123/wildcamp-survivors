import { registerDefaultContent } from './defaultContent';

let initialized = false;
if (!initialized) {
  initialized = true;
  registerDefaultContent();
}

export * from './registry';
export { DEFAULT_MAX_CAMP_UPGRADE_LEVEL, registerDefaultContent } from './defaultContent';
