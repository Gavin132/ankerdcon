export const MAX_ALIASES = 10;

/** The list with what is still in the text field: a name typed but not yet added with "+" counts when saving. */
export function withTypedAlias(aliases: string[], typed: string): string[] {
  const name = typed.trim();
  const known = aliases.some((a) => a.toLowerCase() === name.toLowerCase());
  return name && !known && aliases.length < MAX_ALIASES ? [...aliases, name] : aliases;
}
