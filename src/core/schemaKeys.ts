// The browser-storage keys of the learned schema, shared by gql.ts and the early starter (src/early.ts, which must not import gql.ts).
// No imports: early.js is built on its own and carries only this file and two query texts.

/** Prefix of the kept schema: <prefix><server address>|<version>|<build hash>. A new version or hash is a new key, so an upgrade never reads an old schema. */
export const SCHEMA_KEY_PREFIX = "toasty.schema.v1|";
/** The last version and build hash seen at a server address (JSON {v, h}); lets the next page load use the kept schema at once while Version is checked. */
export const SERVER_KEY_PREFIX = "toasty.server.v1|";

export function schemaKeyOf(baseUrl: string, version: string, hash: string | null): string {
  return SCHEMA_KEY_PREFIX + baseUrl + "|" + version + "|" + (hash ?? "");
}

export function serverKeyOf(baseUrl: string): string {
  return SERVER_KEY_PREFIX + baseUrl;
}

export function parseRemembered(text: string | null): { version: string; hash: string | null } | null {
  if (!text) return null;
  try {
    const j = JSON.parse(text) as { v?: unknown; h?: unknown };
    if (typeof j.v !== "string" || j.v === "") return null;
    return { version: j.v, hash: typeof j.h === "string" ? j.h : null };
  } catch {
    return null;
  }
}

export function rememberedText(version: string, hash: string | null): string {
  return JSON.stringify({ v: version, h: hash });
}
