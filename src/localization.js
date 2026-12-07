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
  const description = String(row?.description || "");
  const instructions = String(row?.instructions || "");
  const translatedDescription = String(translations.description || "");
  const translatedInstructions = String(translations.instructions || "");
  const pendingFields = [
    ["title", title], ["description", description], ["instructions", instructions], ["category", row?.category || ""]
  ].some(([key, value]) => needsSimplifiedChinese(value) && !translations[key]);
  const pendingTags = rawTags.slice(0, 8).some((tag, index) =>
    needsSimplifiedChinese(tag) && (!Array.isArray(translations.tags) || !translations.tags[index] || translations.tags[index] === tag));
  const pending = pendingFields || pendingTags;
  const result = {
    ...row,
    title: translations.title || title,
    title_original: translations.original_title || (hasTranslatedTitle ? title : ""),
    description: translatedDescription || description,
    description_original: translations.original_description || (translatedDescription ? description : ""),
    instructions: translatedInstructions || instructions,
    instructions_original: translations.original_instructions || (translatedInstructions ? instructions : ""),
    category: translations.category || row?.category || "",
    translation_status: pending ? "pending" : "complete",
    tags
  };
  delete result.localized_json;
  return result;
}
