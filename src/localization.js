export function containsCyrillic(value) {
  return /[\u0400-\u04FF]/u.test(String(value ?? ""));
}

export function needsSimplifiedChinese(value) {
  const text = String(value ?? "").trim();
  if (!text || /[\u3400-\u9FFF]/u.test(text)) return false;
  return /[A-Za-z\u0400-\u04FF]/u.test(text);
}

export function parseGameTranslations(raw) {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) return { ...raw };
  try {
    const value = JSON.parse(String(raw || "{}"));
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

export function localizeGameRow(row, rawTags = []) {
  const translations = parseGameTranslations(row?.localized_json);
  const title = String(row?.title || "");
  const hasTranslatedTitle = Boolean(translations.title && translations.title !== title);
  const tags = Array.isArray(translations.tags) && translations.tags.length
    ? translations.tags
    : rawTags;
  const result = {
    ...row,
    title: translations.title || title,
    title_original: translations.original_title || (hasTranslatedTitle ? title : ""),
    description: translations.description || row?.description || "",
    instructions: translations.instructions || row?.instructions || "",
    category: translations.category || row?.category || "",
    tags
  };
  delete result.localized_json;
  return result;
}
