/** True when stdin/stdout are TTYs suitable for Ink raw-mode input. */
export function isInteractiveTerminal(
  stdin: NodeJS.ReadStream = process.stdin,
  stdout: NodeJS.WriteStream = process.stdout,
): boolean {
  return Boolean(stdin.isTTY && stdout.isTTY);
}

/** Node major versions tested in CI (22 LTS, 24 LTS). pi requires >= 22.19. */
export const SUPPORTED_NODE_MAJORS = [22, 24] as const;

const MIN_NODE_22_PATCH = 22 * 100 + 19;

export function isSupportedNodeVersion(
  version = process.versions.node,
): boolean {
  const [majorStr, minorStr] = version.split('.');
  const major = Number.parseInt(majorStr ?? '', 10);
  if (
    !Number.isFinite(major) ||
    !(SUPPORTED_NODE_MAJORS as readonly number[]).includes(major)
  ) {
    return false;
  }
  if (major === 22) {
    const minor = Number.parseInt(minorStr ?? '', 10);
    return Number.isFinite(minor) && major * 100 + minor >= MIN_NODE_22_PATCH;
  }
  return true;
}
