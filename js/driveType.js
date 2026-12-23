export const DRIVE_TYPE_VALUES = Object.freeze([
  "FWD", "RWD", "AWD", "4WD", "4x4", "2WD", "4x2", "6x2", "6x4", "6x6", "8x4"
]);

export function getDriveTypeSuggestions(query){
  const normalized = String(query ?? "").trim().toLowerCase();
  if(!normalized) return [];
  return DRIVE_TYPE_VALUES
    .filter(value => value.toLowerCase().includes(normalized))
    .map(value => ({ type: "drive", value, label: value }));
}

export function buildDriveSearchFilters(rawQuery, existingFilters = {}){
  const text = String(rawQuery ?? "").trim();
  const normalized = text.toLowerCase();
  const match = parseDriveSearchIntent(normalized);
  if(!match) return null;
  const residual = (normalized.slice(0, match.start) + " " + normalized.slice(match.end)).replace(/\s+/g, " ").trim();
  const drive = match.values.length === 1 ? match.values[0] : match.values;
  return { ...existingFilters, q: residual, drive };
}

export function resolveDriveSearchFilter(filters = {}){
  if(filters.drive) return filters.drive;
  return buildDriveSearchFilters(filters.q)?.drive || "";
}

export function mergeDriveTypeValues(...sources){
  const values = [];
  const seen = new Set();
  for(const source of sources){
    const items = Array.isArray(source) ? source : [source];
    for(const item of items){
      if(item === null || item === undefined) continue;
      const value = String(item);
      if(!value.trim()) continue;
      const key = value;
      if(seen.has(key)) continue;
      seen.add(key);
      values.push(value);
    }
  }
  return values;
}

export function populateDriveTypeSelect(select, lookupValues){
  if(!select) return [];
  select.innerHTML = '<option value="">Drive</option>';
  const values = mergeDriveTypeValues(lookupValues, DRIVE_TYPE_VALUES);
  const doc = select.ownerDocument || globalThis.document;
  for(const value of values){
    const option = doc.createElement("option");
    option.value = value;
    option.textContent = value;
    select.appendChild(option);
  }
  return values;
}

export function selectExactDriveType(select, value, labelSuffix = ""){
  if(!select || value === null || value === undefined || String(value).trim() === "") return false;
  const exactValue = String(value);
  let option = Array.from(select.options || []).find(item => String(item.value) === exactValue);
  if(!option){
    const doc = select.ownerDocument || globalThis.document;
    option = doc.createElement("option");
    option.value = exactValue;
    option.textContent = exactValue + labelSuffix;
    select.appendChild(option);
  }
  select.value = exactValue;
  return true;
}

export function driveTypeValues(value){
  const items = Array.isArray(value) ? value : String(value ?? "").split(",");
  return mergeDriveTypeValues(items.map(item => String(item ?? "").trim()).filter(Boolean));
}

export function matchesDriveType(actual, selected){
  if(actual === null || actual === undefined || String(actual).trim() === "") return false;
  const actualValue = String(actual);
  return driveTypeValues(selected).some(value => value === actualValue);
}

export function applyDriveTypeFilter(query, selected){
  const values = driveTypeValues(selected);
  if(values.length === 1) return query.eq("drive_type", values[0]);
  if(values.length > 1) return query.in("drive_type", values);
  return query;
}

const DRIVE_SEARCH_PATTERNS = [
  { values: ["4x4"], re: /\b(?:4x4|4\s+by\s+4)\b/i },
  { values: ["4WD"], re: /\b4\s*wd\b/i },
  { values: ["AWD"], re: /\b(?:awd|all[- ]wheel drive)\b/i },
  { values: ["FWD"], re: /\b(?:fwd|front[- ]wheel drive)\b/i },
  { values: ["RWD"], re: /\b(?:rwd|rear[- ]wheel drive)\b/i },
  { values: ["2WD"], re: /\b2\s*wd\b/i },
  { values: ["4x2"], re: /\b4\s*x\s*2\b/i },
  { values: ["6x2"], re: /\b6\s*x\s*2\b/i },
  { values: ["6x4"], re: /\b6\s*x\s*4\b/i },
  { values: ["6x6"], re: /\b6\s*x\s*6\b/i },
  { values: ["8x4"], re: /\b8\s*x\s*4\b/i },
  { values: ["4WD", "4x4"], re: /\bfour[- ]wheel drive\b/i }
];

export function parseDriveSearchIntent(value){
  const text = String(value ?? "");
  const matches = DRIVE_SEARCH_PATTERNS.flatMap(pattern => {
    const match = pattern.re.exec(text);
    return match ? [{ values: pattern.values, start: match.index, end: match.index + match[0].length }] : [];
  }).sort((a, b) => a.start - b.start || (b.end - b.start) - (a.end - a.start));
  return matches[0] || null;
}
