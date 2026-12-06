export function apiBase(): string | undefined {
  const value = process.env.EXPO_PUBLIC_MINIA_API_URL?.trim();

  if (!value) return undefined;

  try {
    const url = new URL(value);

    if (url.username || url.password || url.search || url.hash) {
      return undefined;
    }

    if (
      url.protocol === 'https:' ||
      (__DEV__ && url.protocol === 'http:')
    ) {
      return value.replace(/\/+$/, '');
    }
  } catch {
    return undefined;
  }

  return undefined;
}
