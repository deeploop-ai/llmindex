/**
 * citty treats `--no-<name>` as negating a boolean arg named `<name>`: for an
 * arg declared as `noCache`, passing `--no-cache` sets `cache: false` and
 * leaves `noCache` at its default, so the flag can never be enabled. Accept
 * both the declared arg and citty's negated form.
 */
export function negativeFlag(
  args: object,
  noName: string,
  name: string,
): boolean {
  const record = args as Record<string, unknown>;
  return record[noName] === true || record[name] === false;
}
