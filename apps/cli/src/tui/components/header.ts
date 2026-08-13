import { Container, Text } from '@earendil-works/pi-tui';
import type { VaultHeader } from '../types.js';
import { theme } from './theme.js';

/** Top-of-transcript vault header block (replaces the legacy header component). */
export class Header extends Container {
  constructor(header: VaultHeader, restoredTurns?: number) {
    super();
    this.addChild(new Text(theme.magenta(theme.bold('Mossbase Shell')), 1, 0));
    this.addChild(
      new Text(
        theme.dim(
          `Vault: ${header.name} · pages: ${header.pageCount} · health: ${header.healthScore}/100`,
        ),
        1,
        0,
      ),
    );
    if (restoredTurns && restoredTurns > 0) {
      this.addChild(
        new Text(theme.dim(`已恢复会话（${restoredTurns} 轮历史）`), 1, 0),
      );
    }
    this.addChild(
      new Text(
        theme.dim('自然语言驱动 — 导入 URL、提问、lint、批准 draft。输入 exit 退出。'),
        1,
        0,
      ),
    );
    this.addChild(new Text('', 0, 0));
  }
}
