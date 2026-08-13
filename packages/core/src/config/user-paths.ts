import { homedir } from 'node:os';
import { join } from 'node:path';

/** Default vault location when none is specified (`~/.mossbase-vault`). */
export function getDefaultVaultPath(): string {
  return join(homedir(), '.mossbase-vault');
}

/** User-level shared Mossbase config directory (`~/.mossbase`). */
export function getUserConfigDir(): string {
  return join(homedir(), '.mossbase');
}

/** User-level shared config file (`~/.mossbase/config.yaml`). */
export function getUserConfigPath(): string {
  return join(getUserConfigDir(), 'config.yaml');
}

/** User-level vault registry file (`~/.mossbase/vaults.yaml`). */
export function getVaultRegistryPath(): string {
  return join(getUserConfigDir(), 'vaults.yaml');
}

/** User-level Mossbase skills (`~/.mossbase/skills/`). */
export function getUserMossbaseSkillsDir(): string {
  return join(getUserConfigDir(), 'skills');
}

/** User-level canonical agent skills (`~/.agents/skills/`). */
export function getUserAgentsSkillsDir(): string {
  return join(homedir(), '.agents', 'skills');
}
