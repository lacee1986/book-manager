const ISO_639_2_TO_1: Record<string, string> = {
  eng: 'en',
  hun: 'hu',
  deu: 'de',
  ger: 'de',
  fra: 'fr',
  fre: 'fr',
  spa: 'es',
  ita: 'it',
  ron: 'ro',
  rum: 'ro',
  slk: 'sk',
  slo: 'sk',
  pol: 'pl',
  jpn: 'ja',
  rus: 'ru',
  por: 'pt',
  nld: 'nl',
  dut: 'nl',
  swe: 'sv',
  nor: 'no',
  dan: 'da',
  fin: 'fi',
  ces: 'cs',
  cze: 'cs',
  ukr: 'uk',
  zho: 'zh',
  chi: 'zh',
  kor: 'ko',
  ara: 'ar',
  tur: 'tr',
  ell: 'el',
  gre: 'el',
  heb: 'he',
  lat: 'la',
};

/**
 * Normalizes provider language values (ISO 639-1, ISO 639-2, Open Library `/languages/...`
 * paths, or BCP-47 tags like `en-US`) to lowercase ISO 639-1 codes where known.
 */
export function normalizeLanguageCode(raw: unknown): string | null {
  if (typeof raw !== 'string') {
    return null;
  }

  let code = raw.trim().toLowerCase();
  if (!code) {
    return null;
  }

  if (code.startsWith('/languages/')) {
    code = code.slice('/languages/'.length);
  }

  const primary = code.split(/[-_]/)[0];
  if (!primary) {
    return null;
  }

  return ISO_639_2_TO_1[primary] ?? primary;
}

/**
 * Extracts trimmed, non-empty, case-insensitively deduplicated strings from unknown provider arrays.
 */
export function extractUniqueStrings(raw: unknown, limit?: number): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const seen = new Set<string>();
  const result: string[] = [];

  for (const item of raw) {
    if (typeof item !== 'string') {
      continue;
    }
    const trimmed = item.trim();
    if (!trimmed) {
      continue;
    }
    const key = trimmed.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(trimmed);
    if (limit !== undefined && result.length >= limit) {
      break;
    }
  }

  return result;
}

/**
 * Formats a provider error reason into a safe warning string with any API key parameters redacted.
 */
export function formatProviderErrorMessage(reason: unknown): string {
  const raw = reason instanceof Error && reason.message ? reason.message : 'Request failed';
  return raw.replace(/([?&]key=)[^&\s"']+/gi, '$1[REDACTED]');
}
