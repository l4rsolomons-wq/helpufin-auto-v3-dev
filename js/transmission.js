const clean = value => String(value ?? "").trim();
const SEPARATOR = "\u2014";

export function classifyTransmission(value){
  const raw = clean(value);
  if(!raw) return { category: "", detail: "", raw, resolved: false };
  if(/^automatic$/i.test(raw)) return { category: "Automatic", detail: "", raw, resolved: true };
  if(/^manual$/i.test(raw)) return { category: "Manual", detail: "", raw, resolved: true };
  const automaticSignal = /(?:^|[^a-z])(?:\d+)?(?:dht|dct)\b/i.test(raw) || /\b(?:cvt|amt|dsg|auto(?:matic)?)\b/i.test(raw) || /\bsingle[ -]speed\s+(?:electric|electrical)(?:\s+(?:drive|transmission|gearbox))?\b/i.test(raw);
  if(/\bmanual\b/i.test(raw) && automaticSignal) return { category: "", detail: raw, raw, resolved: false };
  if(/\bmanual\b/i.test(raw)) return { category: "Manual", detail: raw, raw, resolved: true };
  if(automaticSignal){
    const detail = raw.replace(/^automatic\s*(?:[\u2014\u2013-]|:)?\s*/i, "").trim();
    return { category: "Automatic", detail: /^automatic$/i.test(raw) ? "" : detail, raw, resolved: true };
  }
  return { category: "", detail: raw, raw, resolved: false };
}

export function parseStoredTransmission(value){
  const raw = clean(value);
  if(!raw) return { category: "", detail: "", raw, resolved: false, combined: false };
  const match = raw.match(new RegExp(`^(Automatic|Manual)\\s+${SEPARATOR}\\s+(.+)$`, "i"));
  if(match) return { category: /^automatic$/i.test(match[1]) ? "Automatic" : "Manual", detail: match[2].trim(), raw, resolved: true, combined: true };
  const parsed = classifyTransmission(raw);
  return { ...parsed, combined: false };
}

export function formatTransmission(category, detail){
  const broad = /^automatic$/i.test(clean(category)) ? "Automatic" : /^manual$/i.test(clean(category)) ? "Manual" : "";
  const exact = clean(detail);
  if(!broad) return "";
  if(!exact || new RegExp(`^${broad}$`, "i").test(exact)) return broad;
  return `${broad} ${SEPARATOR} ${exact}`;
}

export function transmissionMatchesCategory(value, category){
  const broad = /^automatic$/i.test(clean(category)) ? "Automatic" : /^manual$/i.test(clean(category)) ? "Manual" : "";
  if(!broad) return clean(value).toLocaleLowerCase().includes(clean(category).toLocaleLowerCase());
  return parseStoredTransmission(value).category === broad;
}

export function transmissionSearchText(value){
  return clean(value).toLocaleLowerCase();
}
