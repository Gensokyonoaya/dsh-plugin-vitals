/**
 * 文本 → token 估算（按 Unicode 码点，不按 UTF-8 字节）。
 *
 * ASCII 按 bytesPerToken 折算；非 ASCII（中文/emoji）按 nonAsciiTokensPerChar 计。
 * 之前直接拿 JSON 字节 / 4.45，中文字符占 3 字节却只按 0.67 token 算，系统性低估。
 */
export function estimateTokens(text, config = {}) {
  const perToken = Number(config?.cost?.bytesPerToken ?? 4.45);
  const nonAscii = Number(config?.cost?.nonAsciiTokensPerChar ?? 1.25);
  let ascii = 0;
  let wide = 0;
  for (const ch of String(text ?? '')) {
    if (ch.codePointAt(0) < 128) ascii += 1;
    else wide += 1;
  }
  return ascii / perToken + wide * nonAscii;
}
