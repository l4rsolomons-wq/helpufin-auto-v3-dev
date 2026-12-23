import { parseSearchIntent, getSmartSuggestions } from "./searchIntent.js";
import { getDriveTypeSuggestions } from "./driveType.js";

const SUGGESTION_LIMIT = 30;
const FILTER_TERMS = [
  ["body", ["SUV","Sedan","Hatchback","Bakkie","Coupe","Convertible","Wagon","MPV","Van","Crossover","Double Cab","Single Cab","Light Truck","Bus","Motorhome","Camper"]],
  ["fuel", ["Petrol","Diesel","Hybrid","Plug-In Hybrid","Electric"]],
  ["trans", ["Automatic","Manual","DHT","DCT","7DCT","CVT","E-CVT","5-speed","6-speed","8-speed"]],
  ["colour", ["White","Black","Silver","Grey","Blue","Red","Green","Brown","Beige","Orange","Yellow","Gold","Purple","Maroon","Navy"]],
  ["province", ["Gauteng","Western Cape","KwaZulu-Natal","Eastern Cape","Free State","Limpopo","Mpumalanga","North West","Northern Cape"]],
  ["condition", ["New","Pre-Owned"]],
  ["seller", ["Dealer","Private"]],
  ["cabConfiguration", ["Single Cab","Extended Cab","Double Cab","Crew Cab"]],
  ["vehicleType", ["Passenger Vehicle","Commercial Vehicle","Motorcycle","Quad Bike","ATV","Caravan","Trailer","Boat"]],
  ["year", Array.from({ length: 26 }, (_, index) => String(2025 - index))],
  ["seats", ["2","4","5","7","8","9+"]]
];

const normalize = value => String(value ?? "").trim().toLowerCase();

export async function getSearchSuggestions(input, options = {}){
  const raw = String(input ?? "").trim();
  const q = normalize(raw);
  const limit = Math.max(1, Number(options.limit) || SUGGESTION_LIMIT);
  const getCatalog = async () => import("./catalog.js");
  const getMakes = options.getMakes || (async (...args) => (await getCatalog()).getMakes(...args));
  const getModels = options.getModels || (async (...args) => (await getCatalog()).getModels(...args));
  const getVariants = options.getVariants || (async (...args) => (await getCatalog()).getVariants(...args));
  const results = [];
  const seen = new Set();
  const add = item => {
    const identity = `${item.type}:${normalize(item.value)}:${normalize(item.make)}:${normalize(item.model)}`;
    if(seen.has(identity)) return;
    seen.add(identity);
    results.push(item);
  };

  /* Drivetrain options are generated first and survive the global result
     cap, regardless of how many catalogue or smart matches are found. */
  if(q) getDriveTypeSuggestions(raw).forEach(add);
  if(/\bfour[- ]wheel drive\b/i.test(raw)){
    add({ type: "smart", value: raw, label: raw, sublabel: "Drive: 4WD or 4x4" });
  }

  let makes = [];
  try { makes = await getMakes(); } catch(e) { makes = []; }
  const smart = getSmartSuggestions(raw, { makes });
  smart.slice(0, 6).forEach(add);

  if(!q){
    return results.slice(0, Math.min(6, limit));
  }

  let additional = getFilterSuggestions(raw);
  if(options.getAdditionalSuggestions){
    try { additional = await options.getAdditionalSuggestions(raw, makes); } catch(e) { /* use the shared local vocabulary */ }
  }
  (additional || []).forEach(add);

  makes.forEach(make => {
    const normalizedMake = normalize(make);
    if(normalizedMake.startsWith(q)) add({ type: "make", value: make, label: make });
  });
  makes.forEach(make => {
    const normalizedMake = normalize(make);
    if(normalizedMake.includes(q) && !normalizedMake.startsWith(q)) add({ type: "make", value: make, label: make });
  });

  const intent = parseSearchIntent(raw);
  const makeCandidates = intent.make
    ? makes.filter(make => normalize(make) === normalize(intent.make))
    : makes;
  const modelCandidates = [];
  for(const make of makeCandidates){
    let models = [];
    try { models = await getModels(make); } catch(e) { continue; }
    for(const model of models){
      const fullName = normalize(`${make} ${model}`);
      const normalizedModel = normalize(model);
      if(normalizedModel.includes(q) || fullName.includes(q) || (intent.model && normalizedModel === normalize(intent.model))){
        const item = { type: "model", value: model, label: model, make };
        modelCandidates.push({ make, model, item });
        add(item);
      }
    }
  }

  if(intent.make && intent.model){
    let variants = [];
    try { variants = await getVariants(intent.make, intent.model); } catch(e) { variants = []; }
    for(const variant of variants){
      const fullName = normalize(`${intent.make} ${intent.model} ${variant}`);
      if(normalize(variant).includes(q) || fullName.includes(q)){
        add({ type: "variant", value: variant, label: variant, make: intent.make, model: intent.model });
      }
    }
  } else {
    for(const { make, model } of modelCandidates){
      let variants = [];
      try { variants = await getVariants(make, model); } catch(e) { continue; }
      for(const variant of variants){
        if(normalize(variant).includes(q)) add({ type: "variant", value: variant, label: variant, make, model });
      }
    }
  }

  smart.slice(6).forEach(add);

  /* Keep all high-priority drivetrain rows, then retain the shared
     homepage ordering for smart, keyword and catalogue suggestions. */
  return results.slice(0, Math.max(limit, getDriveTypeSuggestions(raw).length));
}

function getFilterSuggestions(raw){
  const q = normalize(raw);
  const suggestions = [];
  for(const [type, values] of FILTER_TERMS){
    for(const value of values){
      if(normalize(value).includes(q)) suggestions.push({ type, value, label: value });
    }
  }
  return suggestions;
}
