const sharedFields = ['summary', 'isBot', 'isAdmin', 'lang', 'description'];

export function profileMetadata(metadata: Record<string, unknown> | null) {
  if (!metadata) return null;
  return Object.fromEntries(sharedFields.filter(key => Object.hasOwn(metadata, key)).map(key => [key, metadata[key]]));
}
