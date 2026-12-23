/* Shared value encoders and validators for vehicles table payloads. */

export function parseVehicleFeatures(value){
  let items = [];
  if(Array.isArray(value)){
    items = value;
  }else if(typeof value === "string" && value.trim()){
    const trimmed = value.trim();
    try{
      const parsed = JSON.parse(trimmed);
      items = Array.isArray(parsed) ? parsed : trimmed.split(/[,;\n]/);
    }catch(error){
      items = trimmed.split(/[,;\n]/);
    }
  }

  const seen = new Set();
  return items
    .map(item=>String(item ?? "").trim())
    .filter(item=>{
      const key = item.toLocaleLowerCase();
      if(!item || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

export function serializeVehicleFeatures(value){
  return JSON.stringify(parseVehicleFeatures(value));
}

export function parseNullableVehicleInteger(value){
  if(value === null || value === undefined || String(value).trim() === ""){
    return { valid: true, value: null };
  }
  const parsed = Number(value);
  if(!Number.isSafeInteger(parsed) || parsed < 0){
    return { valid: false, value: null };
  }
  return { valid: true, value: parsed };
}

export function validateVehicleIntegerFields(fields){
  for(const field of fields){
    const parsed = parseNullableVehicleInteger(field.value);
    if(!parsed.valid){
      return { valid: false, field, value: parsed.value };
    }
  }
  return { valid: true, field: null, value: null };
}
