const prefix = ['grk', '_'].join('');

/**
 * @param {string} text
 * @param {string | undefined} key
 */
export function containsSecret(text, key) {
  return text.includes(prefix) || Boolean(key && text.includes(key));
}

/**
 * @param {string} text
 * @param {string | undefined} key
 */
export function redact(text, key) {
  const withoutKey = key ? text.replaceAll(key, '[가림]') : text;
  return withoutKey
    .replace(/authorization\s*[:=]\s*[^\r\n]+/giu, '[가림]')
    .replace(new RegExp(prefix + '[^\\s]*', 'giu'), '[가림]');
}
