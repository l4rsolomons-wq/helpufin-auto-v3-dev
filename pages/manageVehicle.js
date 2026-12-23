import { asset } from "../js/basePath.js";

const PLACEHOLDER = asset("/placeholder.png");
const MAX_MANAGE_VEHICLE_IMAGES = 5;

import {
supabase,
getAuthUser
} from "../js/api.js";

import {
navigate
} from "../js/router.js";

import {
validateImageFile,
optimizeVehicleImage
} from "../js/fileValidation.js";

/* Shared Dashboard shell — provides the same mobile topbar
   (Dashboard burger -> toggleDashboardSidebar), sidebar and
   overlay used by every other Dashboard page. */
import {
renderDashboardShell,
renderDashboardPageHeading
} from "./dashboard.js";


import {
getMakes,
getModels,
getVariants,
getHufaCatalogYears,
getHufaCatalogVariants,
getVariantCategoryById,
resolveHufaVehicleCategory,
getBodyTypes,
getFuelTypes,
getTransmissionTypes,
getDriveTypes,
getColours,
getConditions,
getCommercialCategories,
getFeatures,
getProvinces,
getCities,
getBatteryCapacities,
getEvRanges,
getChargingTimes,
} from "../js/catalog.js";

/* PHASE 5 — temporary EDIT draft persistence for Manage Vehicle.
Uses the SAME shared draft store as Upload Vehicle and Messages
(read-only import: js/draftStore.js is NOT modified), but with its
own workflow + user+vehicle key, so create drafts, signup drafts
and message drafts can never collide with an edit draft. */
import {
saveDraft as saveManageVehicleEditDraftRecord,
loadDraft as loadManageVehicleEditDraftRecord,
clearDraft as clearManageVehicleEditDraftRecord
} from "../js/draftStore.js";
import {
  parseVehicleFeatures,
  serializeVehicleFeatures,
  parseNullableVehicleInteger,
  validateVehicleIntegerFields
} from "../js/vehiclePayloadValues.js";
import { parseStoredTransmission, formatTransmission, classifyTransmission } from "../js/transmission.js";
import { DRIVE_TYPE_VALUES, mergeDriveTypeValues } from "../js/driveType.js";

/* =========================================================
PHASE 5 — MANAGE VEHICLE / EDIT VEHICLE TEMPORARY DRAFT
=========================================================
A Manage Vehicle (Edit Vehicle) workspace edits an EXISTING,
already published vehicle row. Two things stay strictly separate:

1. the PUBLISHED vehicle row (Supabase) — only ever written by the
   existing saveVehicleChanges() / image actions;
2. the TEMPORARY edit draft (sessionStorage) — unfinished form
   values only, never written to Supabase until the user presses
   the existing "Save Changes" action.

Storage: js/draftStore.js
  key  hufa:draft:manageVehicleEdit:u_<userId>_v_<vehicleId>
Scoping: authenticated user AND vehicle, so two different vehicles
(or two different users) never share an edit draft.
Lifecycle:
  • values are collected from the live workspace form, debounced,
    and written after typing stops;
  • a pending write is flushed synchronously on pagehide (refresh /
    tab close) and on in-app navigation clicks (SPA pushState does
    not fire pagehide);
  • the draft is re-applied after the workspace has been fully
    initialized (all cascade option lists present) on every mount,
    so refresh / route change / remount restores unfinished values;
  • the draft is cleared ONLY after a successful Save Changes.
No image state is stored here: Manage Vehicle image actions
(upload / reorder / cover / replace / delete) already persist
immediately through their existing functions.
========================================================= */

const MANAGE_VEHICLE_EDIT_DRAFT_WORKFLOW = "manageVehicleEdit";

/* Same debounce feel as the other draft-enabled workflows. */
const MANAGE_VEHICLE_EDIT_DRAFT_SAVE_DELAY_MS = 500;

/* Every editable control that belongs to the Manage Vehicle /
Edit Vehicle workspace form. Used for BOTH collection and the
restore allowlist, so no field is silently omitted. */
const MANAGE_VEHICLE_EDIT_DRAFT_FIELD_IDS = [
  "vehicle_title",
  "vehicle_price",
  "vehicle_year",
  "vehicle_mileage",
  "vehicle_finance_available",
  "vehicle_price_negotiable",
  "vehicle_vat_included",
  "vehicle_status",
  "vehicle_accident_free",
  "vehicle_service_history",
  "vehicle_roadworthy_certificate",
  "vehicle_ownership_verified",
  "vehicle_certified_pre_owned",
  "vehicle_warranty_included",
  "vehicle_warranty_expiry_date",
  "vehicle_service_plan_included",
  "vehicle_service_plan_expiry_date",
  "vehicle_maintenance_plan_included",
  "vehicle_maintenance_plan_expiry_date",
  "vehicle_province",
  "vehicle_city",
  "vehicle_category",
  "vehicle_commercial_category",
  "vehicle_cab_configuration",
  "vehicle_payload_capacity",
  "vehicle_towing_capacity",
  "vehicle_motorcycle_type",
  "vehicle_make",
  "vehicle_model",
  "vehicle_variant",
  "manageHufaCatalogYear",
  "manageHufaCatalogVariant",
  "manageHufaCatalogId",
  "manageHufaCatalogCode",
  "vehicle_owners",
  "vehicle_description",
  "vehicle_note_input",
  "spec_fuel_type",
  "spec_transmission",
  "spec_transmission_detail",
  "spec_drive_type",
  "spec_body_type",
  "spec_color",
  "spec_engine_capacity_cc",
  "spec_power_kw",
  "spec_engine_size_l",
  "spec_torque_nm",
  "spec_cylinders",
  "spec_turbocharged",
  "spec_fuel_consumption_l100",
  "spec_co2_emissions_gkm",
  "spec_fast_charge",
  "spec_is_electric",
  "spec_is_hybrid",
  "spec_is_plugin_hybrid",
  "spec_seats",
  "spec_doors",
  "spec_condition",
  "ev_battery_capacity",
  "ev_range",
  "ev_charging_time"
];

const MANAGE_VEHICLE_EDIT_DRAFT_FIELD_ID_SET =
new Set(MANAGE_VEHICLE_EDIT_DRAFT_FIELD_IDS);

/* Fields whose value depends on another control's option list:
they are applied AFTER the plain fields, in cascade order
(category → commercial cascade, fuel type → EV fields,
make → model → variant, province → city). */
const MANAGE_VEHICLE_EDIT_DRAFT_CASCADE_IDS = new Set([
  "vehicle_make",
  "vehicle_model",
  "vehicle_variant",
  "vehicle_province",
  "vehicle_city",
  "vehicle_category",
  "vehicle_commercial_category",
  "vehicle_cab_configuration",
  "vehicle_payload_capacity",
  "vehicle_towing_capacity",
  "vehicle_motorcycle_type",
  "spec_fuel_type",
  "manageHufaCatalogYear",
  "manageHufaCatalogVariant",
  "ev_battery_capacity",
  "ev_range",
  "ev_charging_time"
]);

const MANAGE_VEHICLE_EDIT_DRAFT_PLAIN_IDS =
MANAGE_VEHICLE_EDIT_DRAFT_FIELD_IDS.filter(
  id => !MANAGE_VEHICLE_EDIT_DRAFT_CASCADE_IDS.has(id)
);

/* ---------- module state (one Manage Vehicle session) ---------- */

let manageVehicleBootSeq = 0;

let manageVehicleDraftVehicleId = "";
let manageVehicleDraftUserIdCache = "";
let manageVehicleDraftSaveTimer = null;
let manageVehicleDraftPendingVehicleId = "";
let manageVehicleDraftRestoring = false;
let manageVehicleSaveInProgress = false;
let manageVehicleImageUploadInProgress = false;
let manageVehicleImageOperationBoot = null;
let manageSelectedHufaCatalog = null;
let manageCatalogRequestSeq = 0;
let manageCatalogApplying = false;
const manageCatalogManualFields = new Set();
const manageCatalogWrittenFields = new Map();


/* Same sanitization contract as draftStore's internal
sanitizeKeyPart (identity parts used inside one key). */
function sanitizeManageVehicleDraftKeyPart(value){
  const raw = String(value || "").trim();
  if(!raw){ return ""; }
  const cleaned = raw.replace(/[^A-Za-z0-9-_]/g, "_").slice(0, 80);
  return cleaned.replace(/^_+|_+$/g, "") || "";
}

/* Stable draft identity: authenticated user + vehicle being
edited. Returns null when either part is unknown, so a draft can
never be written under a shared/anonymous key. */
function manageVehicleDraftKeyParts(vehicleId){
  const userKey =
  sanitizeManageVehicleDraftKeyPart(manageVehicleDraftUserIdCache);
  const vehicleKey =
  sanitizeManageVehicleDraftKeyPart(
    vehicleId || manageVehicleDraftVehicleId
  );
  if(!userKey || !vehicleKey){ return null; }
  return {
    workflow: MANAGE_VEHICLE_EDIT_DRAFT_WORKFLOW,
    userKey: `u_${userKey}_v_${vehicleKey}`
  };
}

/* The draft may only be written while the workspace of the SAME
vehicle is actually mounted (never from another route). */
function manageVehicleDraftDomIsLive(vehicleId){
  if(!vehicleId || vehicleId !== manageVehicleDraftVehicleId){
    return false;
  }
  const root = document.getElementById("manageVehicleRoot");
  if(!root){ return false; }
  return !!(document.getElementById("vehicle_title") ||
    document.getElementById("vehicle_description"));
}

/* ---------- collect / validate ---------- */

function collectManageVehicleEditDraftFeatures(){
  const container =
  document.getElementById("vehicle_features_container");
  if(!container){ return []; }
  return [
    ...new Set(
      Array.from(
        container.querySelectorAll("input[type='checkbox']:checked")
      )
      .map(item=>String(item.value).trim())
      .filter(Boolean)
    )
  ];
}

function collectManageVehicleEditDraft(){
  const fields = {};
  for(const id of MANAGE_VEHICLE_EDIT_DRAFT_FIELD_IDS){
    const el = document.getElementById(id);
    /* A field that is not in the DOM is SKIPPED (never recorded as
       ""), so restore can never blank a published value it could
       not read. */
    if(!el || typeof el.value !== "string"){ continue; }
    fields[id] = el.value;
  }
  return {
    fields,
    features: collectManageVehicleEditDraftFeatures()
  };
}

/* Allowlist guard: only known field ids with string values and a
string feature list may be applied to the form. Anything else is
rejected outright so no unsafe data can reach the DOM. */
function isSafeManageVehicleEditDraft(value){
  if(!value || typeof value !== "object" || Array.isArray(value)){
    return false;
  }
  const fields = value.fields;
  if(!fields || typeof fields !== "object" || Array.isArray(fields)){
    return false;
  }
  for(const key of Object.keys(fields)){
    if(!MANAGE_VEHICLE_EDIT_DRAFT_FIELD_ID_SET.has(key)){
      return false;
    }
    if(typeof fields[key] !== "string"){ return false; }
  }
  if(!Array.isArray(value.features)){ return false; }
  for(const feature of value.features){
    if(typeof feature !== "string"){ return false; }
  }
  return true;
}


/* ---------- write (debounced + flushable) ---------- */

function writeManageVehicleEditDraftNow(vehicleId){
  const target = vehicleId || manageVehicleDraftPendingVehicleId;
  if(!target){ return false; }
  if(!manageVehicleDraftDomIsLive(target)){ return false; }
  const parts = manageVehicleDraftKeyParts(target);
  if(!parts){ return false; }
  return saveManageVehicleEditDraftRecord(
    parts.workflow,
    parts.userKey,
    collectManageVehicleEditDraft()
  );
}

async function resolveManageVehicleDraftUserId(){
  if(manageVehicleDraftUserIdCache){
    return manageVehicleDraftUserIdCache;
  }
  try{
    const user = await getAuthUser();
    const id = user?.id;
    if(typeof id === "string" && id){
      manageVehicleDraftUserIdCache = id;
      return id;
    }
  }catch(e){}
  return "";
}

async function saveManageVehicleEditDraftNow(){
  if(manageVehicleDraftRestoring){ return; }
  const vehicleId =
  manageVehicleDraftPendingVehicleId || manageVehicleDraftVehicleId;
  if(!vehicleId){ return; }
  /* Synchronous when the user id is already known (the normal
     case: the workspace resolved it during load). */
  if(manageVehicleDraftUserIdCache){
    writeManageVehicleEditDraftNow(vehicleId);
    return;
  }
  const userId = await resolveManageVehicleDraftUserId();
  if(!userId){ return; }
  writeManageVehicleEditDraftNow(vehicleId);
}

function scheduleManageVehicleEditDraftSave(){
  if(manageVehicleDraftRestoring){ return; }
  if(!manageVehicleDraftVehicleId){ return; }
  if(!document.getElementById("manageVehicleRoot")){ return; }
  manageVehicleDraftPendingVehicleId = manageVehicleDraftVehicleId;
  if(manageVehicleDraftSaveTimer){
    clearTimeout(manageVehicleDraftSaveTimer);
  }
  manageVehicleDraftSaveTimer = setTimeout(()=>{
    manageVehicleDraftSaveTimer = null;
    saveManageVehicleEditDraftNow();
  }, MANAGE_VEHICLE_EDIT_DRAFT_SAVE_DELAY_MS);
}

/* Flush a pending debounced write immediately (pagehide / SPA nav
click). Writes SYNCHRONOUSLY when the user id is cached so the
value always lands before the form DOM disappears. */
async function flushManageVehicleEditDraftNow(){
  if(!manageVehicleDraftSaveTimer){ return; }
  clearTimeout(manageVehicleDraftSaveTimer);
  manageVehicleDraftSaveTimer = null;
  const vehicleId =
  manageVehicleDraftPendingVehicleId || manageVehicleDraftVehicleId;
  if(manageVehicleDraftUserIdCache){
    writeManageVehicleEditDraftNow(vehicleId);
    return;
  }
  await saveManageVehicleEditDraftNow();
}

/* Cancels any pending write first, so nothing can re-save the
draft after it has been cleared (successful save). */
function clearManageVehicleEditDraft(vehicleId){
  if(manageVehicleDraftSaveTimer){
    clearTimeout(manageVehicleDraftSaveTimer);
    manageVehicleDraftSaveTimer = null;
  }
  manageVehicleDraftPendingVehicleId = "";
  const userId = sanitizeManageVehicleDraftKeyPart(
    manageVehicleDraftUserIdCache
  );
  const target = sanitizeManageVehicleDraftKeyPart(
    vehicleId || manageVehicleDraftVehicleId
  );
  if(!userId || !target){ return; }
  clearManageVehicleEditDraftRecord(
    MANAGE_VEHICLE_EDIT_DRAFT_WORKFLOW,
    `u_${userId}_v_${target}`
  );
}


/* ---------- restore ---------- */

function manageVehicleDraftSelectHasOption(select, value){
  if(!select || !select.options){ return false; }
  for(const option of select.options){
    if(option.value === value){ return true; }
  }
  return false;
}

function ensureManageVehicleSelectValue(select, value, label = "saved value"){
  if(!select || value === null || value === undefined || String(value) === "") return false;
  const wanted = String(value);
  if(manageVehicleDraftSelectHasOption(select, wanted)) return true;
  const option = document.createElement("option");
  option.value = wanted;
  option.textContent = `${wanted} (${label}; preserve as-is)`;
  option.dataset.manageLegacyValue = "true";
  select.appendChild(option);
  return true;
}

/* Applies one field value. Selects only accept a value whose
option actually exists, so a restored value can never silently
blank a select whose option list does not contain it. */
function setManageVehicleDraftValue(id, value){
  if(typeof value !== "string"){ return; }
  const el = document.getElementById(id);
  if(!el){ return; }
  if(el.options){
    ensureManageVehicleSelectValue(el, value, "draft value");
    el.value = value;
    return;
  }
  if(typeof el.value === "undefined"){ return; }
  el.value = value;
}

/* Re-runs the page's OWN change-driven behaviour (commercial /
motorcycle wrapper visibility, EV wrapper visibility) for a
restored value. */
function dispatchManageVehicleDraftChange(id){
  const el = document.getElementById(id);
  if(!el){ return; }
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

async function rebuildManageVehicleDraftModels(makeValue){
  const modelSelect = document.getElementById("vehicle_model");
  if(!modelSelect){ return; }
  const models = await getModels(
    makeValue || "",
    document.getElementById("vehicle_category")?.value || null
  );
  modelSelect.innerHTML =
  `
  <option value="">
  Select Model
  </option>
  `;
  models.forEach(model=>{
    const modelValue =
    typeof model === "string" ? model : model.value;
    const option = document.createElement("option");
    option.value = modelValue;
    option.textContent = modelValue;
    modelSelect.appendChild(option);
  });
  ensureManageVehicleSelectValue(modelSelect, modelSelect.dataset.managePreserveValue, "saved model");
}

async function rebuildManageVehicleDraftVariants(makeValue, modelValue){
  const variantSelect = document.getElementById("vehicle_variant");
  if(!variantSelect){ return; }
  const variants = await getVariants(
    makeValue || "",
    modelValue || "",
    document.getElementById("vehicle_category")?.value || null
  );
  variantSelect.innerHTML =
  `
  <option value="">
  Select Variant (Optional)
  </option>
  `;
  variants.forEach(variant=>{
    const value = typeof variant === "string" ? variant : variant.value;
    const option = document.createElement("option");
    option.value = value;
    option.textContent = value;
    variantSelect.appendChild(option);
  });
  ensureManageVehicleSelectValue(variantSelect, variantSelect.dataset.managePreserveValue, "saved variant");
}

/* make → model → variant, rebuilding each dependent option list
for the restored parent (exactly what the page's own change
listeners do). */
async function restoreManageVehicleEditDraftMakeModelVariant(fields, boot = manageVehicleBootSeq){
  const makeSelect = document.getElementById("vehicle_make");
  const modelSelect = document.getElementById("vehicle_model");
  const variantSelect = document.getElementById("vehicle_variant");
  if(!makeSelect || !modelSelect || !variantSelect){ return; }

  const draftMake =
  typeof fields.vehicle_make === "string" ? fields.vehicle_make : "";
  const draftModel =
  typeof fields.vehicle_model === "string" ? fields.vehicle_model : "";
  const draftVariant =
  typeof fields.vehicle_variant === "string" ? fields.vehicle_variant : "";

  if(
    draftMake &&
    draftMake !== makeSelect.value &&
    manageVehicleDraftSelectHasOption(makeSelect, draftMake)
  ){
    makeSelect.value = draftMake;
    await rebuildManageVehicleDraftModels(makeSelect.value);
    if(boot !== manageVehicleBootSeq){ return; }
    modelSelect.value = "";
    variantSelect.value = "";
  }

  if(
    draftModel &&
    draftModel !== modelSelect.value &&
    manageVehicleDraftSelectHasOption(modelSelect, draftModel)
  ){
    modelSelect.value = draftModel;
    await rebuildManageVehicleDraftVariants(
      makeSelect.value,
      modelSelect.value
    );
    if(boot !== manageVehicleBootSeq){ return; }
    variantSelect.value = "";
  }

  if(
    draftVariant &&
    manageVehicleDraftSelectHasOption(variantSelect, draftVariant)
  ){
    variantSelect.value = draftVariant;
  }
}

/* province → city, rebuilding the city option list for the
restored province (the same catalogue call the existing province
change listener uses). */
async function restoreManageVehicleEditDraftProvinceCity(fields, boot = manageVehicleBootSeq){
  const provinceSelect = document.getElementById("vehicle_province");
  const citySelect = document.getElementById("vehicle_city");
  if(!provinceSelect || !citySelect){ return; }

  const draftProvince =
  typeof fields.vehicle_province === "string"
    ? fields.vehicle_province
    : "";
  const draftCity =
  typeof fields.vehicle_city === "string" ? fields.vehicle_city : "";

  if(
    draftProvince &&
    draftProvince !== provinceSelect.value &&
    manageVehicleDraftSelectHasOption(provinceSelect, draftProvince)
  ){
    provinceSelect.value = draftProvince;
    const cities = await getCities(provinceSelect.value);
    if(boot !== manageVehicleBootSeq){ return; }
    citySelect.innerHTML =
    `
    <option value="">
    Select City
    </option>
    `;
    cities.forEach(city=>{
      const cityValue = typeof city === "string" ? city : city.value;
      const option = document.createElement("option");
      option.value = cityValue;
      option.textContent = cityValue;
      citySelect.appendChild(option);
    });
    citySelect.value = "";
  }

  if(
    draftCity &&
    manageVehicleDraftSelectHasOption(citySelect, draftCity)
  ){
    citySelect.value = draftCity;
  }
}

function applyManageVehicleEditDraftFeatures(features){
  const container =
  document.getElementById("vehicle_features_container");
  if(!container || !Array.isArray(features)){ return; }
  const wanted = new Set(
    features.map(feature=>String(feature).trim())
  );
  Array.from(
    container.querySelectorAll("input[type='checkbox']")
  ).forEach(checkbox=>{
    const next = wanted.has(String(checkbox.value).trim());
    if(checkbox.checked === next){ return; }
    checkbox.checked = next;
    /* Reuses the picker's own change listener for chip styling. */
    checkbox.dispatchEvent(new Event("change", { bubbles: true }));
  });
  syncMvSelected();
}


/* Applies the temporary edit draft to the FULLY INITIALIZED
workspace (called after every option list exists), so cascading
selects restore in dependency order. */
async function restoreManageVehicleEditDraft(boot = manageVehicleBootSeq){
  if(manageVehicleDraftRestoring){ return; }
  const vehicleId = manageVehicleDraftVehicleId;
  if(!vehicleId){ return; }

  const userId = await resolveManageVehicleDraftUserId();
  if(!userId){ return; }
  if(boot !== manageVehicleBootSeq){ return; }

  /* The route may have moved on while resolving the user, or the
  workspace may have been replaced by another vehicle. */
  if(vehicleId !== manageVehicleDraftVehicleId){ return; }
  if(!manageVehicleDraftDomIsLive(vehicleId)){ return; }

  const parts = manageVehicleDraftKeyParts(vehicleId);
  if(!parts){ return; }

  const draft = loadManageVehicleEditDraftRecord(
    parts.workflow,
    parts.userKey
  );
  if(!isSafeManageVehicleEditDraft(draft)){ return; }

  /* Suppress debounced writes while draft values are applied. */
  manageVehicleDraftRestoring = true;

  try{

    const fields = draft.fields || {};
    for(const id of Object.keys(fields)){
      if(!id.startsWith("manageHufaCatalog")) manageCatalogManualFields.add(id);
    }

    /* 1. Plain fields (text / number / textarea / static select). */
    for(const id of MANAGE_VEHICLE_EDIT_DRAFT_PLAIN_IDS){
      setManageVehicleDraftValue(id, fields[id]);
    }

    /* 2. Vehicle category first: its change handler sets the
    commercial / motorcycle wrapper visibility AND clears the
    dependent commercial values for non-commercial categories. */
    setManageVehicleDraftValue(
      "vehicle_category",
      fields.vehicle_category
    );
    dispatchManageVehicleDraftChange("vehicle_category");

    /* 3. Commercial / motorcycle cascade (option lists already
    built by initialiseManageVehicleSelectors). */
    setManageVehicleDraftValue(
      "vehicle_commercial_category",
      fields.vehicle_commercial_category
    );
    setManageVehicleDraftValue(
      "vehicle_cab_configuration",
      fields.vehicle_cab_configuration
    );
    setManageVehicleDraftValue(
      "vehicle_payload_capacity",
      fields.vehicle_payload_capacity
    );
    setManageVehicleDraftValue(
      "vehicle_towing_capacity",
      fields.vehicle_towing_capacity
    );
    setManageVehicleDraftValue(
      "vehicle_motorcycle_type",
      fields.vehicle_motorcycle_type
    );

    /* 4. Fuel type drives the EV wrapper visibility. */
    setManageVehicleDraftValue(
      "spec_fuel_type",
      fields.spec_fuel_type
    );
    dispatchManageVehicleDraftChange("spec_fuel_type");

    setManageVehicleDraftValue(
      "ev_battery_capacity",
      fields.ev_battery_capacity
    );
    setManageVehicleDraftValue("ev_range", fields.ev_range);
    setManageVehicleDraftValue(
      "ev_charging_time",
      fields.ev_charging_time
    );

    /* 5. Catalogue cascades. */
    await restoreManageVehicleEditDraftMakeModelVariant(fields, boot);
    if(boot !== manageVehicleBootSeq){ return; }
    await restoreManageVehicleEditDraftProvinceCity(fields, boot);
    if(boot !== manageVehicleBootSeq){ return; }
    await refreshManageHufaCatalog(null, fields.manageHufaCatalogId || "");
    if(boot !== manageVehicleBootSeq){ return; }

    /* 6. Feature checkboxes. */
    applyManageVehicleEditDraftFeatures(draft.features);

  }catch(e){

    console.warn("Manage Vehicle draft restore failed", e);

  }finally{

    manageVehicleDraftRestoring = false;

  }

}

/* Rebuild the Manage Vehicle workspace after an inventory action
   while retaining the user's separate unsaved edit draft. */
async function refreshManageVehicleWorkspace(vehicle, {
  includeActivity = false,
  includePromotion = false,
  restoreDraft = true
} = {}){

  const boot = manageVehicleImageOperationBoot ?? manageVehicleBootSeq;
  const vehicleId = manageVehicleDraftVehicleId;
  const root = document.getElementById("manageVehicleRoot");
  if(boot !== manageVehicleBootSeq || !root || !vehicleId || vehicle?.id !== vehicleId){
    return false;
  }

  root.inert = true;
  root.setAttribute("aria-busy", "true");

  try{
    await flushManageVehicleEditDraftNow();
    if(boot !== manageVehicleBootSeq || !document.body.contains(root)) return false;

    renderOverview(vehicle);
    renderImageManager(vehicle);
    renderVehicleDetails(vehicle);
    renderVehicleLocation(vehicle);
    renderVehicleClassification(vehicle);
    renderVehicleHistory(vehicle);
    renderVehicleProtection(vehicle);
    renderVehicleDescription(vehicle);
    renderVehicleSpecifications(vehicle);
    renderVehicleFeatures(vehicle);

    await initialiseManageVehicleSelectors(vehicle);
    if(boot !== manageVehicleBootSeq || !document.body.contains(root)) return false;

    await renderPerformance(vehicle);
    if(boot !== manageVehicleBootSeq || !document.body.contains(root)) return false;
    await renderEnquiries(vehicle);
    if(boot !== manageVehicleBootSeq || !document.body.contains(root)) return false;
    await renderFinanceApplications(vehicle);
    if(boot !== manageVehicleBootSeq || !document.body.contains(root)) return false;
    await renderVehicleNotes(vehicle);
    if(boot !== manageVehicleBootSeq || !document.body.contains(root)) return false;

    if(includeActivity){
      await renderActivityTimeline(vehicle);
      if(boot !== manageVehicleBootSeq || !document.body.contains(root)) return false;
    }
    if(includePromotion){
      renderPromotionControls(vehicle);
      renderDangerZone(vehicle);
    }

    renderBottomActionBar(vehicle);
    if(restoreDraft){
      await restoreManageVehicleEditDraft(boot);
    }
    return boot === manageVehicleBootSeq && document.body.contains(root);
  }finally{
    if(document.body.contains(root)){
      root.inert = false;
      root.removeAttribute("aria-busy");
    }
  }

}


/* ---------- listeners (registered ONCE per module lifetime) ---------- */

/* Delegated capture-phase binding: the workspace re-renders its
whole form after several existing actions (save, note, image
operations), so per-element listeners would be lost. Matching is
deliberately narrow: allowlisted form controls only. */
function manageVehicleDraftEventTargetsField(target){
  if(!(target instanceof Element)){ return false; }
  const id = typeof target.id === "string" ? target.id : "";
  if(id && MANAGE_VEHICLE_EDIT_DRAFT_FIELD_ID_SET.has(id)){
    return true;
  }
  return target.matches(
    "#vehicle_features_container input[type='checkbox']"
  );
}

function handleManageVehicleDraftFieldEvent(e){
  if(manageVehicleDraftRestoring){ return; }
  if(!manageVehicleDraftVehicleId){ return; }
  if(!manageVehicleDraftEventTargetsField(e.target)){ return; }
  scheduleManageVehicleEditDraftSave();
}

document.addEventListener(
  "input",
  handleManageVehicleDraftFieldEvent,
  true
);

document.addEventListener(
  "change",
  handleManageVehicleDraftFieldEvent,
  true
);

/* Refresh / tab close. */
window.addEventListener(
  "pagehide",
  ()=>{
    flushManageVehicleEditDraftNow();
  }
);

/* SPA navigation does NOT fire pagehide, so a click on any in-app
navigation control flushes the pending write in the capture phase,
BEFORE the router unmounts the workspace form. */
document.addEventListener(
  "click",
  (e)=>{

    if(!manageVehicleDraftSaveTimer){ return; }

    const target = e.target;

    if(!(target instanceof Element)){ return; }

    const navEl =
    target.closest(
      "a[href], a[data-link], [data-link], " +
      "[onclick*='navigate('], " +
      "[onclick*='loadView('], " +
      "[onclick*='goDashboardView('], " +
      "[onclick*='previewVehicle(']"
    );

    if(navEl){
      flushManageVehicleEditDraftNow();
    }

  },
  true
);

/* Browser back/forward replaces the SPA route without a click. Flush
   the current edit draft before the route's next-frame render. */
window.addEventListener(
  "popstate",
  ()=>{
    flushManageVehicleEditDraftNow();
  }
);


/* ---------- loading state (same principle as Upload Vehicle) ---------- */

/* The workspace is initialized asynchronously (vehicle row +
catalogue option lists + draft restore). This overlay reuses the
EXISTING publish-overlay markup/classes already used by the publish
flow and Upload Vehicle, so the unfinished form is never shown
uninitialized and no page design is changed. */
function mountManageVehicleLoadingOverlay(){

  manageVehicleBootSeq++;

  if(!document.getElementById("manageVehicleLoading")){

    const overlay = document.createElement("div");
    overlay.id = "manageVehicleLoading";
    overlay.className = "hufa-publish-overlay hufa-publish-visible";
    overlay.setAttribute("role","status");
    overlay.setAttribute("aria-live","polite");
    overlay.innerHTML = `
      <div class="hufa-publish-backdrop"></div>
      <div class="hufa-publish-center">
        <div class="hufa-publish-card bg-white manage-page-skeleton" aria-label="Loading vehicle workspace">
          <div class="manage-skeleton-heading"><span class="skeleton-shimmer h-3 w-32 rounded"></span><span class="skeleton-shimmer h-7 w-56 rounded-md"></span></div>
          <section class="manage-skeleton-section"><span class="skeleton-shimmer h-5 w-44 rounded-md"></span><div class="manage-skeleton-images"><span class="skeleton-shimmer h-36 rounded-xl"></span><span class="skeleton-shimmer h-36 rounded-xl"></span><span class="skeleton-shimmer h-36 rounded-xl"></span></div></section>
          <section class="manage-skeleton-section"><span class="skeleton-shimmer h-5 w-48 rounded-md"></span><div class="manage-skeleton-fields">${Array.from({length:6},()=>`<span class="skeleton-shimmer h-12 rounded-lg"></span>`).join("")}</div></section>
          <section class="manage-skeleton-section"><span class="skeleton-shimmer h-5 w-40 rounded-md"></span><div class="manage-skeleton-fields">${Array.from({length:4},()=>`<span class="skeleton-shimmer h-12 rounded-lg"></span>`).join("")}</div></section>
          <section class="manage-skeleton-section"><span class="skeleton-shimmer h-5 w-48 rounded-md"></span><span class="skeleton-shimmer h-36 rounded-xl"></span></section>
        </div>
      </div>`;

    document.body.appendChild(overlay);

  }

  document.documentElement.style.overflow = "hidden";
  window.scrollTo(0, 0);

  return manageVehicleBootSeq;

}

function unmountManageVehicleLoadingOverlay(){

  document.getElementById("manageVehicleLoading")?.remove();

  document.documentElement.style.overflow = "";

}


export async function ManageVehiclePage(){

const params =
new URLSearchParams(
window.location.search
);

const vehicleId =
params.get("id");

if(!vehicleId){

return `

<div class="
max-w-7xl
mx-auto
p-4
">

<div class="
rounded-[32px]
bg-white
border
border-red-200
p-8
">

<h1 class="
text-xl
font-black
text-red-600
">
Vehicle Not Found
</h1>

<p class="mt-3 text-gray-500">
Missing vehicle id.
</p>

</div>

</div>

`;

}

/* PHASE 5 — show the loading state FIRST, before any page work,
and register this workspace as the active draft context. */
const manageVehicleBoot = mountManageVehicleLoadingOverlay();

manageVehicleDraftVehicleId = vehicleId;
manageSelectedHufaCatalog = null;
manageCatalogRequestSeq++;
manageCatalogManualFields.clear();
manageCatalogWrittenFields.clear();
manageCatalogApplying = false;

/* Any pending write from the previous workspace belongs to that
vehicle and has already been flushed on the navigation click;
never carry it into this one. */
manageVehicleDraftPendingVehicleId = "";
if(manageVehicleDraftSaveTimer){
  clearTimeout(manageVehicleDraftSaveTimer);
  manageVehicleDraftSaveTimer = null;
}

/* Eager draft-user-ID resolution (fire-and-forget) so the
pagehide / SPA-nav flush functions always find the user id
already cached and can write synchronously before unload.
The cache is invalidated first so a sign-out/sign-in without a
full reload can never write a draft under the previous user. */
manageVehicleDraftUserIdCache = "";

resolveManageVehicleDraftUserId();

setTimeout(
() => {

/* A NEWER mount supersedes this one: skip stale init so the
full load (which ends with the draft restore) runs only for
the LATEST mount. */
if(manageVehicleBoot !== manageVehicleBootSeq){ return; }

loadVehicleWorkspace(vehicleId, manageVehicleBoot)
.catch((loadError)=>{
console.warn("Manage Vehicle init failed", loadError);
const root = document.getElementById("manageVehicleRoot");
if(root){
  root.innerHTML = `<div role="alert" class="rounded-[20px] border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">The vehicle workspace couldn’t be loaded. Refresh the page to try again.</div>`;
}
})
.finally(()=>{
/* Only the CURRENT boot may take the overlay down — a stale
init finishing late must never reveal the newer mount's
uninitialized form. When the workspace DOM is already gone
(route changed while loading) the overlay must never stay
stuck, so it is removed as well. */
if(
manageVehicleBoot === manageVehicleBootSeq ||
!document.getElementById("manageVehicleRoot")
){
unmountManageVehicleLoadingOverlay();
}
});

},
0
);

return renderDashboardShell({
activeNav: "inventory",
mobileTitle: "Manage Vehicle",
content: `

<div class="container-main manage-vehicle-form max-w-6xl mx-auto space-y-6">
${renderDashboardPageHeading("editvehicle")}

<div id="manageVehicleRoot" class="space-y-6">

<div class="
rounded-[20px]
bg-white
border
border-[#E2E8F0]
p-4
shadow-[0_25px_70px_rgba(15,23,42,0.08)]
">

Loading Vehicle...

</div>

</div>

</div>

`
});

}

async function loadVehicleWorkspace(id, boot = manageVehicleBootSeq){

const root =
document.getElementById(
"manageVehicleRoot"
);

const user =
await getAuthUser();

if(boot !== manageVehicleBootSeq || !document.body.contains(root)){
  return;
}

if(!user){

navigate("/login");
return;

}

/* PHASE 5 — cache the authenticated user id for the draft key
(user + vehicle scoping) as early as possible. */
const userId =
typeof user.id === "string" ? user.id : "";

if(userId){
manageVehicleDraftUserIdCache = userId;
}

const {
data:vehicle,
error
}
=
await supabase
.from("vehicles")
.select("*")
.eq("id",id)
.eq("seller_id",user.id)
.single();

if(boot !== manageVehicleBootSeq || !document.body.contains(root)){
  return;
}

if(error || !vehicle){

root.innerHTML = `

<div class="
rounded-[32px]
bg-white
border
border-red-200
p-4
">

<h2 class="
text-xl
font-black
text-red-600
">
Vehicle Not Found
</h2>

</div>

`;

return;

}

renderOverview(vehicle);
renderImageManager(vehicle);
renderVehicleDetails(vehicle);
renderVehicleLocation(vehicle);
renderVehicleClassification(vehicle);
renderVehicleHistory(vehicle);
renderVehicleProtection(vehicle);
renderVehicleDescription(vehicle);
renderVehicleSpecifications(vehicle);
renderVehicleFeatures(vehicle);

await initialiseManageVehicleSelectors(
vehicle
);

if(boot !== manageVehicleBootSeq || !document.body.contains(root)) return;

await renderPerformance(vehicle);
if(boot !== manageVehicleBootSeq || !document.body.contains(root)) return;
await renderEnquiries(vehicle);
if(boot !== manageVehicleBootSeq || !document.body.contains(root)) return;
await renderFinanceApplications(vehicle);
if(boot !== manageVehicleBootSeq || !document.body.contains(root)) return;
await renderVehicleNotes(vehicle);
if(boot !== manageVehicleBootSeq || !document.body.contains(root)) return;

renderBottomActionBar(vehicle);

/* PHASE 5 — the workspace is now fully rendered (details, location,
classification, history, description, specifications, feature
checkboxes, notes) and every cascade option list exists, so the
temporary edit draft can be re-applied over the published values.
Nothing is written to Supabase here: the published row is only
changed by the existing Save Changes action. */
await restoreManageVehicleEditDraft(boot);

}

function renderImageManager(vehicle){

const root =
document.getElementById(
"manageVehicleRoot"
);

const existingSection =
document.getElementById(
"imageManagerSection"
);

if(existingSection){
existingSection.remove();
}

const images = [
...(vehicle.images || [])
];

if(
vehicle.image_url &&
!images.includes(
vehicle.image_url
)
){
images.unshift(
vehicle.image_url
);
}

const totalImages =
images.length;

root.insertAdjacentHTML(
"beforeend",
`

<div
id="imageManagerSection"
class="
manage-image-manager
rounded-2xl
bg-white
border
border-slate-200
shadow-sm
overflow-hidden
">

<div class="manage-image-manager-content">

<div class="
flex
flex-col
sm:flex-row
sm:items-center
sm:justify-between
gap-4
mb-4
">

<div>

<p class="
uppercase
tracking-[0.18em]
text-[12px]
font-black
text-[#E48A2F]
mb-2
">
Image Manager
</p>

<h2 class="
text-xl
font-bold
tracking-[-0.03em]
text-[#08111F]
leading-tight
">
Vehicle Images
</h2>

<p class="mt-1.5 text-sm text-[#64748B]">
Upload a cover image and additional photos. The first image is displayed as the primary listing image. You can replace, remove or reorder saved photos below.
</p>

</div>

<div class="
flex
items-center
gap-2
flex-wrap
">



<div
class="
inline-flex
items-center
px-3
py-1.5
rounded-full
bg-slate-50
text-slate-600
border
border-slate-200
text-xs
font-semibold
">

${totalImages} / ${MAX_MANAGE_VEHICLE_IMAGES} Images

</div>

</div>

</div>

<button
onclick="uploadVehicleImages('${vehicle.id}')"
${totalImages >= MAX_MANAGE_VEHICLE_IMAGES ? "disabled" : ""}
title="${totalImages >= MAX_MANAGE_VEHICLE_IMAGES ? "Remove an image before adding another" : "Upload vehicle images"}"
class="
manage-image-dropzone
block
w-full
border
border-dashed
border-slate-300
rounded-xl
bg-slate-50
px-5
py-6
text-center
transition-colors
hover:border-orange-400
hover:bg-orange-50/60
focus-visible:outline
focus-visible:outline-2
focus-visible:outline-orange-400
disabled:opacity-50
disabled:cursor-not-allowed
">

<span class="block text-base font-semibold text-[#08111F]">Upload Vehicle Images</span>
<span class="mt-1.5 block text-sm text-slate-500">Click to select images from your device</span>
<span class="mt-2 block text-xs text-slate-400">Maximum 5 images · JPG · PNG · WEBP</span>

</button>

${totalImages > MAX_MANAGE_VEHICLE_IMAGES ? `<p class="w-full text-xs text-amber-700">This listing has more than ${MAX_MANAGE_VEHICLE_IMAGES} existing images. They remain available to manage; remove one before adding another.</p>` : ""}

<input
id="vehicleImageInput"
type="file"
multiple
accept="image/jpeg,image/jpg,image/png,image/webp"
class="hidden"
/>

<input
id="replaceVehicleImageInput"
type="file"
accept="image/jpeg,image/jpg,image/png,image/webp"
class="hidden"
/>

</div>

<div class="
grid
grid-cols-2
md:grid-cols-3
gap-4
items-start
mt-5
">

${images.map((img,index)=>`

<div class="
group relative flex flex-col
rounded-xl
overflow-hidden
border border-slate-200
bg-white
shadow-sm
transition-all duration-200
hover:border-orange-300
hover:shadow-md
">

<div class="relative overflow-hidden bg-[#F8FAFC]">

<img
src="${img}"
loading="lazy"
class="
w-full h-40 object-cover
transition-transform duration-300
group-hover:scale-[1.02]
"
/>

<span class="manage-image-position" aria-hidden="true">${index + 1}</span>

${
index === 0
?
`
<span class="
absolute top-2 left-2 inline-flex items-center
px-2 py-1 rounded-md bg-[#E48A2F] text-[#08111F]
text-[10px] font-bold uppercase tracking-wide shadow-sm
">
Cover
</span>
`
: ""
}

${
index > 0
?
`
<button
onclick="moveVehicleImageLeft('${vehicle.id}','${img}')"
class="
absolute left-2 top-1/2 -translate-y-1/2
flex items-center justify-center w-7 h-7 rounded-full
bg-white/95 border border-[#E2E8F0] shadow-sm
text-[17px] leading-none text-[#08111F]
hover:bg-[#E48A2F] hover:text-white transition-colors
"
>
‹
</button>
`
: ""
}

${
index < totalImages - 1
?
`
<button
onclick="moveVehicleImageRight('${vehicle.id}','${img}')"
class="
absolute right-2 top-1/2 -translate-y-1/2
flex items-center justify-center w-7 h-7 rounded-full
bg-white/95 border border-[#E2E8F0] shadow-sm
text-[17px] leading-none text-[#08111F]
hover:bg-[#E48A2F] hover:text-white transition-colors
"
>
›
</button>
`
: ""
}


</div>

<div class="
flex flex-col gap-2.5
border-t border-slate-100
bg-white
px-2.5
py-2.5
">

${
index === 0
?
`
<span class="manage-cover-image-badge inline-flex w-full items-center justify-center text-[11px] font-bold">
Cover Image
</span>
`
:
`
<button
onclick="setCoverImage('${vehicle.id}','${img}')"
class="
w-full inline-flex items-center justify-center
min-h-[36px] px-2 py-1.5 rounded-lg text-xs font-semibold
text-[#08111F] bg-white border border-slate-200
hover:border-orange-400 hover:text-orange-700 hover:bg-orange-50/60
transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-400
"
>
Make Cover
</button>
`
}

<div class="grid grid-cols-2 gap-2">

<button
onclick="replaceVehicleImage('${vehicle.id}','${img}')"
class="
min-h-[36px] py-1.5 rounded-lg text-xs font-semibold
bg-white text-[#08111F] border border-slate-200 hover:bg-slate-50 transition-colors
"
>
Replace
</button>

<button
onclick="deleteVehicleImage('${vehicle.id}','${img}')"
class="
min-h-[36px] py-1.5 rounded-lg text-xs font-semibold
bg-white text-red-600 border border-red-200 hover:bg-red-50 transition-colors
"
>
Delete
</button>

</div>

</div>

</div>

`).join("")}

</div>

</div>

</div>

`
);

}

function renderVehicleDetails(vehicle){

const root =
document.getElementById(
"manageVehicleRoot"
);

root.insertAdjacentHTML(
"beforeend",
`

<div class="
rounded-[20px]
bg-white
border
border-[#E2E8F0]
shadow-[0_25px_70px_rgba(15,23,42,0.08)]
overflow-hidden
">

<div class="p-4">

<p class="
uppercase
tracking-[0.18em]
text-[12px]
font-black
text-[#E48A2F]
mb-2
">
Basic Information
</p>

<h2 class="
text-xl
font-black
tracking-[-0.04em]
text-[#08111F]
mb-2
">
Vehicle Details
</h2>

<p class="
text-[#64748B]
mb-2
">
Edit the core information used to identify and display your vehicle throughout the marketplace.
</p>

<div class="space-y-4">

<div>

<div class="
grid
grid-cols-1
md:grid-cols-2
gap-4
">

<div>

<label class="block mb-2 text-sm font-semibold text-slate-700">
Title
</label>

<input
id="vehicle_title"
value="${vehicle.make || ""} ${vehicle.model || ""}"
readonly
class="
w-full
rounded-xl
border
border-[#E2E8F0]
bg-[#F8FAFC]
text-[#64748B]
py-3 px-4
cursor-not-allowed
"
/>

</div>

<div>

<label class="block mb-2 text-sm font-semibold text-slate-700">
Price
</label>

<input
id="vehicle_price"
type="number"
inputmode="numeric"
min="0"
step="1000"
placeholder="Enter Vehicle Price"
value="${vehicle.price ?? ""}"
class="
rounded-xl
border
border-[#E2E8F0]
bg-white
py-2.5 px-4
text-[#08111F]
focus:border-[#E48A2F]
focus:ring-2 focus:ring-[#E48A2F]/20
transition-colors
outline-none
"
/>

</div>

<div>

<label class="block mb-2 text-sm font-semibold text-slate-700">
Make
</label>

<select
id="vehicle_make"
class="
rounded-xl
border
border-[#E2E8F0]
bg-white
py-2.5 px-4
text-[#08111F]
focus:border-[#E48A2F]
focus:ring-2 focus:ring-[#E48A2F]/20
transition-colors
outline-none
">

<option value="">
Select Make
</option>

</select>

</div>

<div>

<label class="block mb-2 text-sm font-semibold text-slate-700">
Model
</label>

<select
id="vehicle_model"
class="
rounded-xl
border
border-[#E2E8F0]
bg-white
py-2.5 px-4
text-[#08111F]
focus:border-[#E48A2F]
focus:ring-2 focus:ring-[#E48A2F]/20
transition-colors
outline-none
">

<option value="">
Select Model
</option>

</select>

</div>

<div>

<label class="block mb-2 text-sm font-semibold text-slate-700">
Variant
</label>

<select
id="vehicle_variant"
class="
rounded-xl
border
border-[#E2E8F0]
bg-white
py-2.5 px-4
text-[#08111F]
focus:border-[#E48A2F]
focus:ring-2 focus:ring-[#E48A2F]/20
transition-colors
outline-none
">

<option value="">
Select Variant (Optional)
</option>

</select>

</div>

<div>

<label class="block mb-2 text-sm font-semibold text-slate-700">
Year
</label>

<input
id="vehicle_year"
value="${vehicle.year || ""}"
type="number"
class="
rounded-xl
border
border-[#E2E8F0]
bg-white
py-2.5 px-4
text-[#08111F]
focus:border-[#E48A2F]
focus:ring-2 focus:ring-[#E48A2F]/20
transition-colors
outline-none
"
/>

</div>

<div>

<label class="block mb-2 text-sm font-semibold text-slate-700">
Mileage
</label>

<input
id="vehicle_mileage"
value="${vehicle.mileage || ""}"
type="number"
class="
rounded-xl
border
border-[#E2E8F0]
bg-white
py-2.5 px-4
text-[#08111F]
focus:border-[#E48A2F]
focus:ring-2 focus:ring-[#E48A2F]/20
transition-colors
outline-none
"
/>

</div>

<div class="md:col-span-2 manage-hufa-catalog rounded-xl border border-slate-200 bg-slate-50 p-4">
  <div class="mb-3">
    <p class="text-xs font-black uppercase tracking-[0.14em] text-[#E48A2F]">HUFA vehicle catalogue</p>
    <p class="mt-1 text-sm text-slate-600">Choose the matching catalogue year and variant. Existing manual values remain editable.</p>
  </div>
  <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
    <label class="block text-sm font-semibold text-slate-700">Catalogue year
      <select id="manageHufaCatalogYear" class="manage-field mt-2"><option value="">Select catalogue year</option></select>
    </label>
    <label class="block text-sm font-semibold text-slate-700">Catalogue variant
      <select id="manageHufaCatalogVariant" class="manage-field mt-2"><option value="">Select a year first</option></select>
    </label>
  </div>
  <p id="manageHufaCatalogStatus" class="mt-3 text-xs text-slate-600" role="status" aria-live="polite">Catalogue choices load for the selected make and model.</p>
  <input id="manageHufaCatalogId" type="hidden" value="">
  <input id="manageHufaCatalogCode" type="hidden" value="">
</div>

<div>

<label class="block mb-2 text-sm font-semibold text-slate-700">
Finance Available
</label>

<select
id="vehicle_finance_available"
class="
rounded-xl
border
border-[#E2E8F0]
bg-white
py-2.5 px-4
text-[#08111F]
focus:border-[#E48A2F]
focus:ring-2 focus:ring-[#E48A2F]/20
transition-colors
outline-none
">

<option value="" ${vehicle.finance_available == null ? "selected" : ""}>Not specified</option>
<option value="true" ${vehicle.finance_available === true ? "selected" : ""}>Yes</option>
<option value="false" ${vehicle.finance_available === false ? "selected" : ""}>No</option>

</select>

</div>

<div>

<label class="block mb-2 text-sm font-semibold text-slate-700">
Price Negotiable
</label>

<select
id="vehicle_price_negotiable"
class="
rounded-xl
border
border-[#E2E8F0]
bg-white
py-2.5 px-4
text-[#08111F]
focus:border-[#E48A2F]
focus:ring-2 focus:ring-[#E48A2F]/20
transition-colors
outline-none
">

<option value="" ${vehicle.price_negotiable == null ? "selected" : ""}>Not specified</option>
<option value="true" ${vehicle.price_negotiable === true ? "selected" : ""}>Yes</option>
<option value="false" ${vehicle.price_negotiable === false ? "selected" : ""}>No</option>

</select>

</div>

<div>

<label class="block mb-2 text-sm font-semibold text-slate-700">
VAT Included
</label>

<select
id="vehicle_vat_included"
class="
rounded-xl
border
border-[#E2E8F0]
bg-white
py-2.5 px-4
text-[#08111F]
focus:border-[#E48A2F]
focus:ring-2 focus:ring-[#E48A2F]/20
transition-colors
outline-none
">

<option value="" ${vehicle.vat_included == null ? "selected" : ""}>Not specified</option>
<option value="true" ${vehicle.vat_included === true ? "selected" : ""}>Yes</option>
<option value="false" ${vehicle.vat_included === false ? "selected" : ""}>No</option>

</select>

</div>

<div>

<label class="block mb-2 text-sm font-semibold text-slate-700">
Status
</label>

<select
id="vehicle_status"
class="
rounded-xl
border
border-[#E2E8F0]
bg-white
py-2.5 px-4
text-[#08111F]
focus:border-[#E48A2F]
focus:ring-2 focus:ring-[#E48A2F]/20
transition-colors
outline-none
">

<option value="active" ${(vehicle.status || "active") === "active" ? "selected" : ""}>Active</option>
<option value="pending" ${(vehicle.status || "active") === "pending" ? "selected" : ""}>Pending</option>
<option value="sold" ${(vehicle.status || "active") === "sold" ? "selected" : ""}>Sold</option>
<option value="draft" ${(vehicle.status || "active") === "draft" ? "selected" : ""}>Draft</option>

</select>

</div>

</div>

</div>

</div>

</div>

`
);

}

function renderVehicleLocation(vehicle){

const root =
document.getElementById(
"manageVehicleRoot"
);

root.insertAdjacentHTML(
"beforeend",
`
<section class="manage-vehicle-section"><div class="manage-vehicle-section-body"><div class="mt-8">

<div class="
flex
items-center
gap-2
mb-1
">

<span class="block w-2 h-2 rounded-full bg-[#E48A2F]"></span>
<h3 class="
text-lg
font-black
tracking-[-0.03em]
text-[#08111F]
">
Location
</h3>

</div>

<p class="
mt-1
text-sm
text-[#64748B]
mb-5
leading-relaxed
">
Choose where this vehicle is located so buyers can find listings near them.
</p>

<div class="h-px w-full bg-[#E2E8F0]"></div>

<div class="
pt-5
grid
grid-cols-1
md:grid-cols-2
gap-4
sm:gap-5
">

<div>

<label class="block mb-2 text-sm font-semibold text-slate-700">

Province

</label>

<select
id="vehicle_province"
class="
rounded-xl
border
border-[#E2E8F0]
bg-white
py-2.5 px-4
text-[#08111F]
focus:border-[#E48A2F]
focus:ring-2 focus:ring-[#E48A2F]/20
transition-colors
outline-none
"
>

<option value="">

Select Province

</option>

</select>

</div>

<div>

<label class="block mb-2 text-sm font-semibold text-slate-700">

City

</label>

<select
id="vehicle_city"
class="
rounded-xl
border
border-[#E2E8F0]
bg-white
py-2.5 px-4
text-[#08111F]
focus:border-[#E48A2F]
focus:ring-2 focus:ring-[#E48A2F]/20
transition-colors
outline-none
"
>

<option value="">

Select City

</option>

</select>

</div>

</div>

</div></div></section>
`
);

}

function renderVehicleClassification(vehicle){

const root =
document.getElementById(
"manageVehicleRoot"
);

root.insertAdjacentHTML(
"beforeend",
`
<section class="manage-vehicle-section"><div class="manage-vehicle-section-body"><div class="mt-8">

<div class="
flex
items-center
justify-center
my-6
">

<div class="
w-full
max-w-[220px]
h-[2px]
rounded-full
bg-gradient-to-r
from-transparent
via-[#163A70]
to-transparent
"></div>

</div>

<h3 class="
text-xl
font-black
text-[#08111F]
mb-2
">
Vehicle Category
</h3>

<p class="
text-sm
text-[#64748B]
mb-6
leading-relaxed
">
Specify the vehicle category and commercial type where applicable.
</p>

<div class="
grid
grid-cols-1
md:grid-cols-2
gap-3
">

<div>

<label class="block mb-1 text-sm font-semibold">
Vehicle Category
</label>

<select
id="vehicle_category"
class="
w-full
rounded-xl
border
border-[#E2E8F0]
py-3 px-4
">

<option value="">
Select Vehicle Category
</option>

<option value="Passenger Vehicle">
Passenger Vehicle
</option>

<option value="Commercial Vehicle">
Commercial Vehicle
</option>

<option value="Motorcycle">
Motorcycle
</option>

<option value="Quad Bike">
Quad Bike
</option>

<option value="ATV">
ATV
</option>

<option value="Side-by-Side">
Side-by-Side
</option>

</select>

</div>

<div
id="commercial_category_wrapper"
>

<label class="block mb-1 text-sm font-semibold">
Commercial Category
</label>

<select
id="vehicle_commercial_category"
class="
w-full
rounded-xl
border
border-[#E2E8F0]
py-3 px-4
">

<option value="">
Select Category
</option>

</select>

</div>

<div
id="cab_configuration_wrapper"
style="display:none;"
>

<label class="block mb-1 text-sm font-semibold">
Cab Configuration
</label>

<select
id="vehicle_cab_configuration"
class="
w-full
rounded-xl
border
border-[#E2E8F0]
py-3 px-4
">

<option value="">
Select Cab Configuration
</option>

</select>

</div>

<div
id="payload_capacity_wrapper"
style="display:none;"
>

<label class="block mb-1 text-sm font-semibold">
Payload Capacity (kg)
</label>

<input
id="vehicle_payload_capacity"
type="number" min="0" step="1" inputmode="numeric"
value="${vehicle.payload_capacity_kg ?? ""}"
class="
w-full
rounded-xl
border
border-[#E2E8F0]
py-3 px-4
" placeholder="Payload Capacity (kg)" />

</div>
<div
id="towing_capacity_wrapper"
style="display:none;"
>

<label class="block mb-1 text-sm font-semibold">
Towing Capacity (kg)
</label>

<input
id="vehicle_towing_capacity"
type="number" min="0" step="1" inputmode="numeric"
value="${vehicle.towing_capacity_kg ?? ""}"
class="
w-full
rounded-xl
border
border-[#E2E8F0]
py-3 px-4
" placeholder="Towing Capacity (kg)" />

</div>

<div
id="motorcycle_type_wrapper"
style="display:none;"
>

<label class="block mb-1 text-sm font-semibold">
Motorcycle Type
</label>

<select
id="vehicle_motorcycle_type"
class="
w-full
rounded-xl
border
border-[#E2E8F0]
py-3 px-4
">

<option value="">
Select Motorcycle Type
</option>

</select>

</div>

</div>

</div></div></section>
`
);

}

function renderVehicleHistory(vehicle){

const root =
document.getElementById(
"manageVehicleRoot"
);

root.insertAdjacentHTML(
"beforeend",
`
<section class="manage-vehicle-section"><div class="manage-vehicle-section-body"><div class="mt-8">

<div class="
flex
items-center
gap-2
mb-1
">

<span class="block w-2 h-2 rounded-full bg-[#E48A2F]"></span>
<h3 class="
text-lg
font-black
tracking-[-0.03em]
text-[#08111F]
">
Vehicle History & Verification
</h3>

</div>

<p class="
mt-1
text-sm
text-[#64748B]
mb-5
leading-relaxed
">
Review ownership and verification information that builds buyer confidence.
</p>

<div class="h-px w-full bg-[#E2E8F0]"></div>

<div class="
pt-5
grid
grid-cols-1
md:grid-cols-2
gap-4
mb-3
">

<div>

<label class="block mb-2 text-sm font-semibold text-slate-700">
Previous Owners
</label>

<input
id="vehicle_owners"
type="number"
value="${vehicle.owners ?? ""}"
class="
rounded-xl
border
border-[#E2E8F0]
bg-white
py-2.5 px-4
text-[#08111F]
focus:border-[#E48A2F]
focus:ring-2 focus:ring-[#E48A2F]/20
transition-colors
outline-none
"
/>

</div>

</div>

<div class="grid grid-cols-1 md:grid-cols-2 gap-4 mb-5">
${[
  ["vehicle_service_history", "Full Service History", vehicle.service_history],
  ["vehicle_accident_free", "Accident Free", vehicle.accident_free],
  ["vehicle_roadworthy_certificate", "Roadworthy Certificate", vehicle.roadworthy_certificate],
  ["vehicle_ownership_verified", "Ownership Verified", vehicle.ownership_verified],
  ["vehicle_certified_pre_owned", "Certified Pre-Owned", vehicle.certified_pre_owned]
].map(([id, label, value]) => `
  <label class="block text-sm font-semibold text-slate-700">${label}
    <select id="${id}" class="manage-field mt-2">
      <option value="" ${value == null ? "selected" : ""}>Not specified</option>
      <option value="true" ${value === true ? "selected" : ""}>Yes</option>
      <option value="false" ${value === false ? "selected" : ""}>No</option>
    </select>
  </label>
`).join("")}
</div>

<div class="
grid
grid-cols-1
sm:grid-cols-2
md:grid-cols-3
xl:grid-cols-4
gap-3
mb-3
">

${overviewChip(
"Previous Owners",
vehicle.owners ?? "-"
)}

${overviewChip(
"Accident Free",
vehicle.accident_free ? "Yes" : "No"
)}

${overviewChip(
"Full Service History",
vehicle.service_history ? "Yes" : "No"
)}

${overviewChip(
"Roadworthy Certificate",
vehicle.roadworthy_certificate ? "Yes" : "No"
)}

${overviewChip(
"Ownership Verified",
vehicle.ownership_verified ? "Yes" : "No"
)}

${overviewChip(
"Certified Pre-Owned",
vehicle.certified_pre_owned ? "Yes" : "No"
)}

${overviewChip(
"Demo Vehicle",
vehicle.demo_vehicle ? "Yes" : "No"
)}

${overviewChip(
"Imported Vehicle",
vehicle.imported_vehicle ? "Yes" : "No"
)}

${overviewChip(
"Last Updated",
vehicle.updated_at
? new Date(vehicle.updated_at).toLocaleDateString()
: "-"
)}

</div>

</div></div></section>
`
);

}

function renderVehicleDescription(vehicle){

const root =
document.getElementById(
"manageVehicleRoot"
);

root.insertAdjacentHTML(
"beforeend",
`
<section class="manage-vehicle-section"><div class="manage-vehicle-section-body"><div class="mt-8">

<div class="
flex
items-center
gap-2
mb-1
">

<span class="block w-2 h-2 rounded-full bg-[#E48A2F]"></span>
<h3 class="
text-lg
font-black
tracking-[-0.03em]
text-[#08111F]
">
Vehicle Description
</h3>

</div>

<p class="
mt-1
text-sm
text-[#64748B]
mb-5
leading-relaxed
">
Describe the vehicle's condition, features and anything buyers should know before enquiring.
</p>

<div class="h-px w-full bg-[#E2E8F0]"></div>

<div class="
pt-5
grid
grid-cols-1
gap-4
">

<div>

<label class="block mb-2 text-sm font-semibold text-slate-700">
Description
</label>

<textarea
id="vehicle_description"
rows="6"
class="
rounded-xl
border
border-[#E2E8F0]
bg-white
py-2.5 px-4
text-[#08111F]
focus:border-[#E48A2F]
focus:ring-2 focus:ring-[#E48A2F]/20
transition-colors
outline-none
"
>${vehicle.description || ""}</textarea>

</div>

</div>

</div></div></section>
`
);

}

function renderVehicleProtection(vehicle){
  const root = document.getElementById("manageVehicleRoot");
  const triState = (id, label, value)=>`
    <label class="block text-sm font-semibold text-slate-700">${label}
      <select id="${id}" class="manage-field mt-2">
        <option value="" ${value == null ? "selected" : ""}>Not specified</option>
        <option value="true" ${value === true ? "selected" : ""}>Yes</option>
        <option value="false" ${value === false ? "selected" : ""}>No</option>
      </select>
    </label>`;
  root.insertAdjacentHTML("beforeend", `
    <section class="manage-vehicle-section">
      <div class="manage-vehicle-section-body">
        <p class="manage-section-eyebrow">Protection</p>
        <h2 class="manage-section-title">Warranty &amp; Service Plans</h2>
        <p class="manage-section-description">Update included protection and expiry dates. Blank status means not specified.</p>
        <div class="manage-edit-grid">
          ${triState("vehicle_warranty_included", "Warranty Included", vehicle.warranty_included)}
          <label class="block text-sm font-semibold text-slate-700">Warranty Expiry
            <input id="vehicle_warranty_expiry_date" class="manage-field mt-2" type="date" value="${vehicle.warranty_expiry_date || ""}">
          </label>
          ${triState("vehicle_service_plan_included", "Service Plan Included", vehicle.service_plan_included)}
          <label class="block text-sm font-semibold text-slate-700">Service Plan Expiry
            <input id="vehicle_service_plan_expiry_date" class="manage-field mt-2" type="date" value="${vehicle.service_plan_expiry_date || ""}">
          </label>
          ${triState("vehicle_maintenance_plan_included", "Maintenance Plan Included", vehicle.maintenance_plan_included)}
          <label class="block text-sm font-semibold text-slate-700">Maintenance Plan Expiry
            <input id="vehicle_maintenance_plan_expiry_date" class="manage-field mt-2" type="date" value="${vehicle.maintenance_plan_expiry_date || ""}">
          </label>
        </div>
      </div>
    </section>
  `);
}

async function initialiseManageVehicleSelectors(
vehicle
){

const makeSelect =
document.getElementById(
"vehicle_make"
);

const modelSelect =
document.getElementById(
"vehicle_model"
);

const variantSelect =
document.getElementById(
"vehicle_variant"
);

const provinceSelect =
document.getElementById(
"vehicle_province"
);

const citySelect =
document.getElementById(
"vehicle_city"
);

const fuelSelect =
document.getElementById(
"spec_fuel_type"
);

const transmissionSelect =
document.getElementById(
"spec_transmission"
);

const driveTypeSelect =
document.getElementById(
"spec_drive_type"
);

const bodyTypeSelect =
document.getElementById(
"spec_body_type"
);

const colourSelect =
document.getElementById(
"spec_color"
);

const conditionSelect =
document.getElementById(
"spec_condition"
);

const vehicleCategorySelect =
document.getElementById(
"vehicle_category"
);

const commercialCategorySelect =
document.getElementById(
"vehicle_commercial_category"
);

const cabConfigurationSelect =
document.getElementById(
"vehicle_cab_configuration"
);

const featuresContainer =
document.getElementById(
"vehicle_features_container"
);

if(!featuresContainer){
return;
}

if(
!makeSelect ||
!modelSelect ||
!variantSelect ||
!provinceSelect ||
!citySelect ||
!vehicleCategorySelect ||
!commercialCategorySelect
){
return;
}

const makes =
await getMakes(vehicle.vehicle_category || null);


const models =
await getModels(
vehicle.make,
vehicle.vehicle_category || null
);

const vehicleVariants =
await getVariants(
vehicle.make,
vehicle.model,
vehicle.vehicle_category || null
);



console.log("MAKES", makes);
console.log("MODELS", models);
console.log("VARIANTS", vehicleVariants);

console.log(
"MANAGE VARIANTS",
vehicleVariants.length
);

// Loaded from catalog.js

makeSelect.innerHTML =
`
<option value="">
Select Make
</option>
`;

makes.forEach(make=>{

const option =
document.createElement(
"option"
);

option.value =
make;

option.textContent =
make;

if(
make === vehicle.make
){
option.selected = true;
}

makeSelect.appendChild(
option
);

});
ensureManageVehicleSelectValue(makeSelect, vehicle.make, "saved make");
makeSelect.value = vehicle.make || "";
makeSelect.dataset.managePreserveValue = vehicle.make || "";

// Loaded from catalog.js

modelSelect.innerHTML =
`
<option value="">
Select Model
</option>
`;

models.forEach(model=>{

const option =
document.createElement(
"option"
);

option.value =
model;

option.textContent =
model;

if(
model === vehicle.model
){
option.selected = true;
}

modelSelect.appendChild(
option
);

});
ensureManageVehicleSelectValue(modelSelect, vehicle.model, "saved model");
modelSelect.value = vehicle.model || "";
modelSelect.dataset.managePreserveValue = vehicle.model || "";

console.log(
"MODELS",
models
);

// Loaded from catalog.js

variantSelect.innerHTML =
`
<option value="">
Select Variant (Optional)
</option>
`;

vehicleVariants.forEach(variant=>{

const option =
document.createElement(
"option"
);

option.value =
variant;

option.textContent =
variant;

if(
variant === vehicle.variant
){
option.selected = true;
}

variantSelect.appendChild(
option
);

});
ensureManageVehicleSelectValue(variantSelect, vehicle.variant, "saved variant");
variantSelect.value = vehicle.variant || "";
variantSelect.dataset.managePreserveValue = vehicle.variant || "";

console.log(
"VEHICLE VARIANTS",
vehicleVariants
);

const provinces =
await getProvinces();

provinceSelect.innerHTML =
`
<option value="">
Select Province
</option>
`;

provinces.forEach(province=>{

const provinceValue =
typeof province === "string"
? province
: province.value;

const option =
document.createElement(
"option"
);

option.value =
provinceValue;

option.textContent =
provinceValue;

if(
provinceValue === vehicle.province
){
option.selected = true;
}

provinceSelect.appendChild(
option);

});

ensureManageVehicleSelectValue(provinceSelect, vehicle.province, "saved province");
provinceSelect.value = vehicle.province || "";
provinceSelect.dataset.managePreserveValue = vehicle.province || "";

if(vehicle.province){

const cities =
await getCities(
vehicle.province
);

citySelect.innerHTML =
`
<option value="">
Select City
</option>
`;

cities.forEach(city=>{

const cityValue =
typeof city === "string"
? city
: city.value;

const option =
document.createElement(
"option"
);

option.value =
cityValue;

option.textContent =
cityValue;

if(
cityValue === vehicle.city
){
option.selected = true;
}

citySelect.appendChild(
option);

});

ensureManageVehicleSelectValue(citySelect, vehicle.city, "saved city");
citySelect.value = vehicle.city || "";
citySelect.dataset.managePreserveValue = vehicle.city || "";

}

const supportsEvFields = fuelType =>

[
"Electric",
"Hybrid",
"Plug-in Hybrid"
].includes(fuelType);

const savedTransmission = parseStoredTransmission(vehicle.transmission);
const [
fuelTypes,
transmissionTypes,
driveTypes,
bodyTypes,
colours,
conditions,
batteryCapacities,
evRanges,
chargingTimes
] = await Promise.all([

getFuelTypes(),
getTransmissionTypes(),
getDriveTypes(),
getBodyTypes(),
getColours(),
getConditions(),
getBatteryCapacities(),
getEvRanges(),
getChargingTimes()

]);

if(fuelSelect){

fuelSelect.innerHTML =
`<option value="">Fuel Type</option>`;

fuelTypes.forEach(item=>{

const option =
document.createElement("option");

option.value = item;
option.textContent = item;

if(item===vehicle.fuel_type){
option.selected=true;
}

fuelSelect.appendChild(option);

});
ensureManageVehicleSelectValue(fuelSelect, vehicle.fuel_type, "saved fuel type");
fuelSelect.value = vehicle.fuel_type || "";

fuelSelect.addEventListener(
"change",
()=>{

toggleEvFields(
fuelSelect.value
);

}
);

}

if(transmissionSelect){

transmissionSelect.innerHTML =
`<option value="">Transmission</option>`;

  const transmissionCategories = new Set(["Automatic", "Manual"]);
  transmissionTypes.forEach(item=>{
    const category = classifyTransmission(item).category;
    if(category) transmissionCategories.add(category);
  });
  transmissionCategories.forEach(item=>{

const option =
document.createElement("option");

option.value=item;
option.textContent=item;

  if(item===savedTransmission.category){
option.selected=true;
}

transmissionSelect.appendChild(option);

});

if(savedTransmission.category && !Array.from(transmissionSelect.options).some(option=>option.value === savedTransmission.category)){
  ensureManageVehicleSelectValue(transmissionSelect, savedTransmission.category, "saved transmission category");
}

  if(!savedTransmission.category && vehicle.transmission){
    const option = document.createElement("option");
    option.value = "__legacy__";
    option.textContent = "Unclassified saved value (preserve unless changed)";
    option.selected = true;
    transmissionSelect.appendChild(option);
  }
  const detailInput = document.getElementById("spec_transmission_detail");
  if(detailInput) detailInput.value = savedTransmission.category ? savedTransmission.detail : (vehicle.transmission || "");

}

if(driveTypeSelect){

driveTypeSelect.innerHTML =
`<option value="">Drive Type</option>`;

mergeDriveTypeValues(driveTypes, DRIVE_TYPE_VALUES, vehicle.drive_type).forEach(item=>{

const option =
document.createElement("option");

option.value=item;
option.textContent=item;

if(item===vehicle.drive_type){
option.selected=true;
}

driveTypeSelect.appendChild(option);

});
ensureManageVehicleSelectValue(driveTypeSelect, vehicle.drive_type, "saved drive type");
driveTypeSelect.value = vehicle.drive_type || "";

}

if(bodyTypeSelect){

bodyTypeSelect.innerHTML =
`<option value="">Body Type</option>`;

bodyTypes.forEach(item=>{

const option =
document.createElement("option");

option.value=item;
option.textContent=item;

if(item===vehicle.body_type){
option.selected=true;
}

bodyTypeSelect.appendChild(option);

});
ensureManageVehicleSelectValue(bodyTypeSelect, vehicle.body_type, "saved body type");
bodyTypeSelect.value = vehicle.body_type || "";

}

if(colourSelect){

colourSelect.innerHTML =
`<option value="">Colour</option>`;

colours.forEach(item=>{

const option =
document.createElement("option");

option.value=item;
option.textContent=item;

if(item===vehicle.color){
option.selected=true;
}

colourSelect.appendChild(option);

});
ensureManageVehicleSelectValue(colourSelect, vehicle.color, "saved colour");
colourSelect.value = vehicle.color || "";

}

if(conditionSelect){

conditionSelect.innerHTML =
`<option value="">Condition</option>`;

conditions.forEach(item=>{

const option =
document.createElement("option");

option.value = item;
option.textContent = item;

if(item === vehicle.condition){
option.selected = true;
}

conditionSelect.appendChild(option);

});
ensureManageVehicleSelectValue(conditionSelect, vehicle.condition, "saved condition");
conditionSelect.value = vehicle.condition || "";

}

const savedCategory = vehicle.vehicle_category ||
(
vehicle.commercial_vehicle
? "Commercial Vehicle"
: "Passenger Vehicle"
);
ensureManageVehicleSelectValue(vehicleCategorySelect, savedCategory, "saved category");
vehicleCategorySelect.value = savedCategory;

const showCommercialCategory =
vehicleCategorySelect.value ===
"Commercial Vehicle";

const commercialCategories =
await getCommercialCategories();

commercialCategorySelect.innerHTML =
`
<option value="">
Select Category
</option>
`;

[...new Set([...commercialCategories, "Pickup", vehicle.commercial_category].filter(Boolean))].forEach(item=>{

const option =
document.createElement("option");

option.value = item;
option.textContent = item;

if(item === vehicle.commercial_category){
option.selected = true;
}

commercialCategorySelect.appendChild(option);

});

ensureManageVehicleSelectValue(commercialCategorySelect, vehicle.commercial_category, "saved commercial category");
commercialCategorySelect.value = vehicle.commercial_category || "";

const motorcycleTypeSelect =
document.getElementById(
"vehicle_motorcycle_type"
);

if(motorcycleTypeSelect){

motorcycleTypeSelect.innerHTML =
`
<option value="">
Select Motorcycle Type
</option>
`;

  [
"Sport Bike",
"Naked Bike",
"Adventure Bike",
"Cruiser",
"Touring",
"Scooter",
"Off-Road",
"Motocross",
"Enduro",
"Dual Sport",
"ATV",
"Quad Bike",
"Side-by-Side"
].forEach(item=>{

const option =
document.createElement("option");

option.value = item;
option.textContent = item;

if(item === vehicle.motorcycle_type){

option.selected = true;

}

motorcycleTypeSelect.appendChild(option);

});

}

if(cabConfigurationSelect){

cabConfigurationSelect.innerHTML =
`
<option value="">
Select Cab Configuration
</option>
`;

[
"Single Cab",
"Space Cab",
"Extended Cab",
"Double Cab",
"Crew Cab",
  "Chassis Cab",
  vehicle.cab_configuration
  ].filter(Boolean).filter((item, index, values)=>values.indexOf(item) === index).forEach(item=>{

const option =
document.createElement("option");

option.value = item;
option.textContent = item;

if(item === vehicle.cab_configuration){

option.selected = true;

}

cabConfigurationSelect.appendChild(option);

});

}

const payloadCapacitySelect =
document.getElementById(
"vehicle_payload_capacity"
);

const towingCapacitySelect =
document.getElementById(
"vehicle_towing_capacity"
);

if(payloadCapacitySelect) payloadCapacitySelect.value = vehicle.payload_capacity_kg ?? "";
if(towingCapacitySelect) towingCapacitySelect.value = vehicle.towing_capacity_kg ?? "";

commercialCategorySelect
.closest("div")
.style.display =
showCommercialCategory
? ""
: "none";

const financeAvailable =
document.getElementById(
"vehicle_finance_available"
);

if(financeAvailable){

financeAvailable.value =
String(vehicle.finance_available);

}

const priceNegotiable =
document.getElementById(
"vehicle_price_negotiable"
);

if(priceNegotiable){

priceNegotiable.value =
String(vehicle.price_negotiable);

}

const vatIncluded =
document.getElementById(
"vehicle_vat_included"
);

if(vatIncluded){

vatIncluded.value =
String(vehicle.vat_included);

}

const toggleEvFields = fuelType => {

const showEvFields =
supportsEvFields(fuelType) || vehicle.is_electric === true || vehicle.is_hybrid === true || vehicle.is_plugin_hybrid === true;

document.querySelectorAll(
"[id^='ev_']"
).forEach(field=>{

const wrapper =
field.closest("div");

if(wrapper){

wrapper.style.display =
showEvFields
? ""
: "none";

}

});

};

toggleEvFields(
vehicle.fuel_type
);

const features =
await getFeatures();

const selectedFeatures = parseVehicleFeatures(vehicle.features);

featuresContainer.innerHTML = "";

const groupedFeatures = {};

const featureCategoryOrder = [];

features.forEach(feature=>{

const featureValue =
typeof feature === "string"
? feature
: feature.value;

let category = "General";

if(
typeof feature === "object" &&
feature !== null
){

category =
feature.category ||
feature.parent ||
"General";

}

if(!groupedFeatures[category]){

groupedFeatures[category] = [];

featureCategoryOrder.push(category);

}

groupedFeatures[category].push(featureValue);

});

featureCategoryOrder.forEach(category=>{

featuresContainer.insertAdjacentHTML(
"beforeend",
`
<div class="col-span-full mt-6 mv-col" data-mv-category="${category}">

<h4 class="
text-sm
font-black
uppercase
tracking-[0.12em]
text-[#163A70]
mb-3
">
${category}
</h4>

<div
class="
grid
grid-cols-2
md:grid-cols-3
xl:grid-cols-4
gap-3
"
id="feature_group_${category.replace(/\s+/g,'_')}"
>

</div>

</div>
`
);

const group =
document.getElementById(
`feature_group_${category.replace(/\s+/g,'_')}`
);

groupedFeatures[category].forEach(featureValue=>{

const id =
`feature_${featureValue
.replace(/\s+/g,"_")
.toLowerCase()}`;

const checked =
selectedFeatures.includes(
String(featureValue).trim()
);

group.insertAdjacentHTML(
"beforeend",
`

<label
class="
flex
items-center
gap-3
rounded-xl
border
border-[#E2E8F0]
p-3
cursor-pointer
hover:bg-[#F8FAFC]
"
data-mv-name="${featureValue.toLowerCase()}"
>

<input
type="checkbox"
id="${id}"
value="${featureValue}"
${checked ? "checked" : ""}
/>

<span>${featureValue}</span>

</label>

`
);

});

});

mvFeatureGroups = groupedFeatures;
mvFeatureCategories = [...featureCategoryOrder].sort((a,b)=>a.localeCompare(b));
mvActiveCategory = featureCategoryOrder.length
? featureCategoryOrder[0]
: "";
mvSelected = new Set(
selectedFeatures.map(
item=>String(item).trim()
)
);

initManageFeaturePicker();

provinceSelect.addEventListener(
"change",
async ()=>{

const cities =
await getCities(
provinceSelect.value
);

citySelect.innerHTML =
`
<option value="">
Select City
</option>
`;

cities.forEach(city=>{

const cityValue =
typeof city === "string"
? city
: city.value;

const option =
document.createElement(
"option"
);

option.value =
cityValue;

option.textContent =
cityValue;

citySelect.appendChild(
option);

});

});

const updateCommercialCategoryVisibility = ()=>{

const commercialSection =
document.getElementById(
"commercial_category_wrapper"
);

const cabConfigurationSection =
document.getElementById(
"cab_configuration_wrapper"
);

const payloadCapacitySection =
document.getElementById(
"payload_capacity_wrapper"
);

const towingCapacitySection =
document.getElementById(
"towing_capacity_wrapper"
);

const motorcycleTypeSection =
document.getElementById(
"motorcycle_type_wrapper"
);

const engineCapacitySection =
document.getElementById(
"engine_capacity_wrapper"
);

const isCommercial =
vehicleCategorySelect.value ===
"Commercial Vehicle";

if(commercialSection){

commercialSection.style.display =
isCommercial
? ""
: "none";

}

if(cabConfigurationSection){

cabConfigurationSection.style.display =
isCommercial
? ""
: "none";

}

if(payloadCapacitySection){

payloadCapacitySection.style.display =
isCommercial
? ""
: "none";

}

if(towingCapacitySection){

towingCapacitySection.style.display =
isCommercial
? ""
: "none";

}

const isMotorcycleCategory =
[
"Motorcycle",
"ATV",
"Quad Bike",
"Side-by-Side"
].includes(
vehicleCategorySelect.value
);

if(motorcycleTypeSection){

motorcycleTypeSection.style.display =
isMotorcycleCategory
? ""
: "none";

}

if(engineCapacitySection){

engineCapacitySection.style.display =
isMotorcycleCategory
? ""
: "none";

}

if(!isCommercial){

commercialCategorySelect.value = "";

const cabConfiguration =
document.getElementById(
"vehicle_cab_configuration"
);

if(cabConfiguration){

cabConfiguration.value = "";

}

const payloadCapacity =
document.getElementById(
"vehicle_payload_capacity"
);

if(payloadCapacity){

payloadCapacity.value = "";

}

const towingCapacity =
document.getElementById(
"vehicle_towing_capacity"
);

if(towingCapacity){

towingCapacity.value = "";

}

}

};

updateCommercialCategoryVisibility();

vehicleCategorySelect.addEventListener(
"change",
async ()=>{
  updateCommercialCategoryVisibility();
  if(manageVehicleDraftRestoring || manageCatalogApplying) return;
  const selectedCategory = vehicleCategorySelect.value || null;
  const currentMake = makeSelect.value;
  const currentModel = modelSelect.value;
  const currentVariant = variantSelect.value;
  const makesForCategory = await getMakes(selectedCategory);
  makeSelect.innerHTML = '<option value="">Select Make</option>';
  makesForCategory.forEach(value=>{
    const option = document.createElement("option");
    option.value = value;
    option.textContent = value;
    makeSelect.appendChild(option);
  });
  ensureManageVehicleSelectValue(makeSelect, currentMake, "saved make");
  makeSelect.value = currentMake;
  const modelsForCategory = await getModels(currentMake, selectedCategory);
  modelSelect.innerHTML = '<option value="">Select Model</option>';
  modelsForCategory.forEach(value=>{
    const option = document.createElement("option");
    option.value = value;
    option.textContent = value;
    modelSelect.appendChild(option);
  });
  ensureManageVehicleSelectValue(modelSelect, currentModel, "saved model");
  modelSelect.value = currentModel;
  const variantsForCategory = await getVariants(currentMake, currentModel, selectedCategory);
  variantSelect.innerHTML = '<option value="">Select Variant (Optional)</option>';
  variantsForCategory.forEach(value=>{
    const option = document.createElement("option");
    option.value = value;
    option.textContent = value;
    variantSelect.appendChild(option);
  });
  ensureManageVehicleSelectValue(variantSelect, currentVariant, "saved variant");
  variantSelect.value = currentVariant;
  await refreshManageHufaCatalog(vehicle);
}
);

makeSelect.addEventListener(
"change",
async ()=>{

const selectedMake =
makeSelect.value;

const selectedModel =
modelSelect.value;

const titleInput =
document.getElementById(
"vehicle_title"
);

if(titleInput){

titleInput.value =
[
selectedMake,
selectedModel
]
.filter(Boolean)
.join(" ");

}

const models =
await getModels(
 selectedMake,
 vehicleCategorySelect.value || null
);

modelSelect.innerHTML =
`
<option value="">
Select Model
</option>
`;

variantSelect.innerHTML =
`
<option value="">
Select Variant (Optional)
</option>
`;

models.forEach(model=>{

const modelValue =
typeof model === "string"
? model
: model.value;

const option =
document.createElement(
"option"
);

option.value =
modelValue;

option.textContent =
modelValue;

modelSelect.appendChild(
option
);

});

variantSelect.innerHTML =
`
<option value="">
Select Variant (Optional)
</option>
`;

variantSelect.value = "";

await refreshManageHufaCatalog(vehicle);

}
);

modelSelect.addEventListener(
"change",
async ()=>{

const selectedMake =
makeSelect.value;

const selectedModel =
modelSelect.value;

const titleInput =
document.getElementById(
"vehicle_title"
);

if(titleInput){

titleInput.value =
[
selectedMake,
selectedModel
]
.filter(Boolean)
.join(" ");

}

const vehicleVariants =
await getVariants(
selectedMake,
selectedModel,
vehicleCategorySelect.value || null
);

variantSelect.innerHTML =
`
<option value="">
Select Variant (Optional)
</option>
`;

variantSelect.value = "";

vehicleVariants.forEach(variant=>{

const variantValue =
typeof variant === "string"
? variant
: variant.value;

const option =
document.createElement(
"option"
);

option.value =
variantValue;

option.textContent =
variantValue;

variantSelect.appendChild(
option
);

});

await refreshManageHufaCatalog(vehicle);

}
);

bindManageCatalogFieldTracking();
await refreshManageHufaCatalog(vehicle);

}

function populateEvSelect(id, options, selected){

const select =
document.getElementById(id);

if(!select){
return;
}

const firstOption =
select.options[0]?.outerHTML ||
'<option value="">Select</option>';

select.innerHTML =
firstOption;

const selectedValue =
selected == null
? ""
: String(selected).trim().toLowerCase();

options.forEach(option=>{

const element =
document.createElement("option");

element.value = option;
element.textContent = option;

const optionValue =
String(option)
.trim()
.toLowerCase();

if(
optionValue === selectedValue ||
optionValue.includes(selectedValue) ||
selectedValue.includes(optionValue)
){
element.selected = true;
}

select.appendChild(element);

});

}

function manageCatalogStatus(message){
  const status = document.getElementById("manageHufaCatalogStatus");
  if(status) status.textContent = message;
}

function manageCatalogSetSelection(row, { apply = false } = {}){
  manageSelectedHufaCatalog = row || null;
  const id = document.getElementById("manageHufaCatalogId");
  const code = document.getElementById("manageHufaCatalogCode");
  const variant = document.getElementById("manageHufaCatalogVariant");
  if(id) id.value = row?.id == null ? "" : String(row.id);
  if(code) code.value = row?.vehicle_code || "";
  if(row){
    if(variant && Array.from(variant.options).some(option=>option.value === String(row.id))){
      variant.value = String(row.id);
    }
    manageCatalogStatus(`Selected ${row.variant || "catalogue variant"}${row.vehicle_code ? ` · HUFA ${row.vehicle_code}` : ""} · ${row.year_active}.`);
    if(apply) applyManageCatalogRow(row);
  }
}

function applyManageCatalogRow(row){
  if(!row) return;
  const category = resolveHufaVehicleCategory(row, getVariantCategoryById(row.variant_id));
  const transmission = classifyTransmission(row.transmission);
  const values = {
    vehicle_variant: row.variant,
    vehicle_year: row.year_active,
    spec_body_type: row.body_style,
    spec_fuel_type: row.fuel_type,
    spec_transmission: transmission.resolved ? transmission.category : null,
    spec_transmission_detail: transmission.resolved ? transmission.detail : row.transmission,
    spec_drive_type: row.drive_type,
    spec_engine_capacity_cc: row.cc,
    spec_power_kw: row.kw,
    spec_engine_size_l: row.engine_size_l,
    spec_torque_nm: row.torque_nm,
    spec_cylinders: row.cylinders,
    spec_turbocharged: row.turbocharged,
    spec_fuel_consumption_l100: row.fuel_consumption_l100,
    spec_co2_emissions_gkm: row.co2_emissions_gkm,
    spec_fast_charge: row.fast_charging,
    spec_is_electric: row.is_electric,
    spec_is_hybrid: row.is_hybrid,
    spec_is_plugin_hybrid: row.is_plugin_hybrid,
    spec_doors: row.doors,
    spec_seats: row.seats,
    ev_battery_capacity: row.battery_capacity_kwh,
    ev_range: row.battery_range_km,
    ev_charging_time: row.charging_time_hours,
    vehicle_commercial_category: row.commercial_category,
    vehicle_cab_configuration: row.cab_configuration,
    vehicle_payload_capacity: row.payload_capacity_kg,
    vehicle_towing_capacity: row.towing_capacity_kg
  };
  manageCatalogApplying = true;
  try{
    if(category && !manageCatalogManualFields.has("vehicle_category")){
      const categorySelect = document.getElementById("vehicle_category");
      ensureManageVehicleSelectValue(categorySelect, category, "catalogue category");
      if(categorySelect){ categorySelect.value = category; }
      categorySelect?.dispatchEvent(new Event("change", { bubbles: true }));
    }
    for(const [id, raw] of Object.entries(values)){
      if(raw === null || raw === undefined || manageCatalogManualFields.has(id)) continue;
      const field = document.getElementById(id);
      if(!field) continue;
      let value = raw;
      if(id === "spec_transmission" && !transmission.resolved) continue;
      if(field.options){
        ensureManageVehicleSelectValue(field, String(value), "catalogue value");
      }
      field.value = String(value);
      manageCatalogWrittenFields.set(id, String(value));
      if(id === "spec_fuel_type") field.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }finally{
    manageCatalogApplying = false;
  }
}

async function refreshManageHufaCatalog(vehicle = null, preferredCatalogId = ""){
  const yearSelect = document.getElementById("manageHufaCatalogYear");
  const variantSelect = document.getElementById("manageHufaCatalogVariant");
  if(!yearSelect || !variantSelect) return;
  const make = String(document.getElementById("vehicle_make")?.value || "").trim();
  const model = String(document.getElementById("vehicle_model")?.value || "").trim();
  const category = document.getElementById("vehicle_category")?.value || null;
  const request = ++manageCatalogRequestSeq;
  manageSelectedHufaCatalog = null;
  document.getElementById("manageHufaCatalogId").value = "";
  document.getElementById("manageHufaCatalogCode").value = "";
  yearSelect.innerHTML = '<option value="">Select catalogue year</option>';
  variantSelect.innerHTML = '<option value="">Select a year first</option>';
  if(!make || !model){
    manageCatalogStatus("Select a make and model to load catalogue years.");
    return;
  }
  manageCatalogStatus("Loading catalogue years…");
  let years = [];
  try{ years = await getHufaCatalogYears(make, model); }catch(e){ years = []; }
  if(request !== manageCatalogRequestSeq) return;
  const savedYear = String(document.getElementById("vehicle_year")?.value || vehicle?.year || "");
  const normalizedYears = [...new Set((years || []).map(Number).filter(Number.isFinite))];
  for(const year of normalizedYears){
    const option = document.createElement("option");
    option.value = String(year);
    option.textContent = String(year);
    yearSelect.appendChild(option);
  }
  if(savedYear && !normalizedYears.includes(Number(savedYear))){
    ensureManageVehicleSelectValue(yearSelect, savedYear, "saved year not in active catalogue");
  }
  const wantedYear = savedYear && Array.from(yearSelect.options).some(option=>option.value === savedYear)
    ? savedYear
    : "";
  if(!normalizedYears.length){
    manageCatalogStatus("No active HUFA catalogue years are available for this make and model. The saved year and variant remain available for manual editing.");
    return;
  }
  if(!wantedYear){
    manageCatalogStatus("Choose a catalogue year to load its variants.");
    return;
  }
  yearSelect.value = wantedYear;
  manageCatalogStatus(`Loading ${wantedYear} catalogue variants…`);
  let rows = [];
  try{ rows = await getHufaCatalogVariants(make, model, wantedYear); }catch(e){ rows = []; }
  if(request !== manageCatalogRequestSeq) return;
  if(category){
    rows = rows.filter(row=>{
      const resolved = resolveHufaVehicleCategory(row, getVariantCategoryById(row.variant_id));
      return !resolved || resolved === category;
    });
  }
  variantSelect.innerHTML = '<option value="">Select catalogue variant</option>';
  rows.forEach(row=>{
    const option = document.createElement("option");
    option.value = String(row.id);
    option.textContent = `${row.variant || "Variant"}${row.vehicle_code ? ` · HUFA ${row.vehicle_code}` : ""}`;
    variantSelect.appendChild(option);
  });
  const savedVariant = String(document.getElementById("vehicle_variant")?.value || vehicle?.variant || "");
  const matchingRows = rows.filter(row=>String(row.variant || "") === savedVariant);
  const restoredRow = preferredCatalogId
    ? rows.find(row=>String(row.id) === String(preferredCatalogId))
    : matchingRows.length === 1 ? matchingRows[0] : null;
  if(restoredRow){
    manageCatalogSetSelection(restoredRow, { apply: false });
  }else if(rows.length){
    manageCatalogStatus("Choose the matching variant. Existing listing fields have not been changed.");
  }else{
    manageCatalogStatus("No catalogue variants were found for this year. Existing values remain available for manual editing.");
  }
}

function bindManageCatalogFieldTracking(){
  const root = document.getElementById("manageVehicleRoot");
  if(!root || root.dataset.catalogTrackingBound === "true") return;
  root.dataset.catalogTrackingBound = "true";
  root.addEventListener("input", event=>{
    const field = event.target;
    if(manageCatalogApplying || manageVehicleDraftRestoring || !field?.id) return;
    manageCatalogManualFields.add(field.id);
  });
  root.addEventListener("change", event=>{
    const field = event.target;
    if(manageCatalogApplying || manageVehicleDraftRestoring || !field?.id) return;
    manageCatalogManualFields.add(field.id);
    if(field.id === "vehicle_make" || field.id === "vehicle_model" || field.id === "vehicle_category"){
      refreshManageHufaCatalog().catch(()=>{});
    }
    if(field.id === "vehicle_year"){
      const yearSelect = document.getElementById("manageHufaCatalogYear");
      if(yearSelect && Array.from(yearSelect.options).some(option=>option.value === field.value)){
        yearSelect.value = field.value;
        refreshManageHufaCatalog().catch(()=>{});
      }
    }
  });
  document.getElementById("manageHufaCatalogYear")?.addEventListener("change", ()=>{
    manageCatalogManualFields.add("vehicle_year");
    const year = document.getElementById("manageHufaCatalogYear")?.value || "";
    if(year) document.getElementById("vehicle_year").value = year;
    refreshManageHufaCatalog().catch(()=>{});
  });
  document.getElementById("manageHufaCatalogVariant")?.addEventListener("change", ()=>{
    const id = document.getElementById("manageHufaCatalogVariant")?.value;
    if(!id){
      manageSelectedHufaCatalog = null;
      document.getElementById("manageHufaCatalogId").value = "";
      document.getElementById("manageHufaCatalogCode").value = "";
      return;
    }
    const make = document.getElementById("vehicle_make")?.value || "";
    const model = document.getElementById("vehicle_model")?.value || "";
    const year = document.getElementById("manageHufaCatalogYear")?.value || "";
    getHufaCatalogVariants(make, model, year).then(rows=>{
      const row = rows.find(item=>String(item.id) === String(id));
      if(row) manageCatalogSetSelection(row, { apply: true });
    }).catch(()=>{});
  });
}

function renderVehicleSpecifications(vehicle){

const root =
document.getElementById(
"manageVehicleRoot"
);

root.insertAdjacentHTML(
"beforeend",
`

<div class="
rounded-[20px]
bg-white
border
border-[#E2E8F0]
shadow-[0_25px_70px_rgba(15,23,42,0.08)]
overflow-hidden
">

<div class="p-4">

<p class="
uppercase
tracking-[0.18em]
text-[12px]
font-black
text-[#E48A2F]
mb-2
">
Specifications
</p>

<h2 class="
text-xl
font-black
tracking-[-0.04em]
text-[#08111F]
mb-3
">
Vehicle Specifications
</h2>

<div class="
grid
grid-cols-1
md:grid-cols-2
gap-3
">

<div>
<label class="block mb-1 text-sm font-semibold">
Fuel Type
</label>
<select
id="spec_fuel_type"
class="w-full rounded-xl border border-[#E2E8F0] py-3 px-4"
>
<option value="">
Fuel Type
</option>
</select>
</div>

<div>
<label class="block mb-1 text-sm font-semibold">
Transmission
</label>
<select
id="spec_transmission"
class="w-full rounded-xl border border-[#E2E8F0] py-3 px-4"
>
<option value="">
Transmission
</option>
</select>
<label class="block mt-3 mb-1 text-sm font-semibold" for="spec_transmission_detail">Gearbox detail</label>
<input id="spec_transmission_detail" type="text" maxlength="120" class="w-full rounded-xl border border-[#E2E8F0] py-3 px-4" placeholder="Exact gearbox description" />
</div>

<div>
<label class="block mb-1 text-sm font-semibold">
Drive Type
</label>
<select
id="spec_drive_type"
class="w-full rounded-xl border border-[#E2E8F0] py-3 px-4"
>
<option value="">
Drive Type
</option>
</select>
</div>

<div>
<label class="block mb-1 text-sm font-semibold">
Body Type
</label>
<select
id="spec_body_type"
class="w-full rounded-xl border border-[#E2E8F0] py-3 px-4"
>
<option value="">
Body Type
</option>
</select>
</div>

<div>
<label class="block mb-1 text-sm font-semibold">
Color
</label>
<select
id="spec_color"
class="w-full rounded-xl border border-[#E2E8F0] py-3 px-4"
>
<option value="">
Colour
</option>
</select>
</div>

<div
id="engine_capacity_wrapper"
>

<label class="block mb-1 text-sm font-semibold">
Engine Capacity (cc)
</label>

<input
id="spec_engine_capacity_cc"
value="${vehicle.engine_capacity_cc || ""}"
type="number"
class="
w-full
rounded-xl
border
border-[#E2E8F0]
py-3 px-4
"
/>

</div>

<div>

<label class="block mb-1 text-sm font-semibold">
Power Output (kW)
</label>

<input
id="spec_power_kw"
value="${vehicle.power_kw || ""}"
type="number"
class="
w-full
rounded-xl
border
border-[#E2E8F0]
py-3 px-4
"
/>

</div>

${[
  ["engine_size_l", "Engine Size (L)"], ["torque_nm", "Torque (Nm)"],
  ["cylinders", "Cylinders"], ["fuel_consumption_l100", "Fuel Consumption (L/100 km)"],
  ["co2_emissions_gkm", "CO₂ Emissions (g/km)"]
].map(([key, label]) => `<div><label class="block mb-1 text-sm font-semibold" for="spec_${key}">${label}</label><input id="spec_${key}" type="number" min="0" step="any" value="${vehicle[key] ?? ""}" class="manage-field" /></div>`).join("")}

<div><label class="block mb-1 text-sm font-semibold" for="spec_turbocharged">Turbocharged</label><select id="spec_turbocharged" class="manage-field"><option value="" ${vehicle.turbocharged == null ? "selected" : ""}>Unknown / not specified</option><option value="true" ${vehicle.turbocharged === true ? "selected" : ""}>Yes</option><option value="false" ${vehicle.turbocharged === false ? "selected" : ""}>No</option></select></div>
<div><label class="block mb-1 text-sm font-semibold" for="spec_fast_charge">Fast Charging</label><select id="spec_fast_charge" class="w-full rounded-xl border border-[#E2E8F0] py-3 px-4"><option value="">Unknown / Not specified</option><option value="true">Yes</option><option value="false">No</option></select></div>
${[["is_electric", "Electric powertrain flag"], ["is_hybrid", "Hybrid powertrain flag"], ["is_plugin_hybrid", "Plug-in hybrid powertrain flag"]].map(([key, label]) => `<div><label class="block mb-1 text-sm font-semibold" for="spec_${key}">${label}</label><select id="spec_${key}" class="w-full rounded-xl border border-[#E2E8F0] py-3 px-4"><option value="">Unknown / Not specified</option><option value="true">Yes</option><option value="false">No</option></select></div>`).join("")}

<div>

<label class="block mb-1 text-sm font-semibold">
Seats
</label>
<input
id="spec_seats"
value="${vehicle.seats || ""}"
type="number"
class="w-full rounded-xl border border-[#E2E8F0] py-3 px-4"
/>
</div>

<div>
<label class="block mb-1 text-sm font-semibold">
Doors
</label>
<input
id="spec_doors"
value="${vehicle.doors || ""}"
type="number"
class="w-full rounded-xl border border-[#E2E8F0] py-3 px-4"
/>
</div>

<div>

<label class="block mb-1 text-sm font-semibold">
Condition
</label>

<select
id="spec_condition"
class="w-full rounded-xl border border-[#E2E8F0] py-3 px-4"
>

<option value="">
Condition
</option>

</select>

</div>



<div class="md:col-span-2 mt-8">

<div class="
flex
items-center
justify-center
my-6
">

<div class="
w-full
max-w-[220px]
h-[2px]
rounded-full
bg-gradient-to-r
from-transparent
via-[#163A70]
to-transparent
"></div>

</div>

<h3 class="
text-xl
font-black
text-[#08111F]
mb-2
">
Electric Vehicle Specifications
</h3>

<p class="
text-sm
text-[#64748B]
mb-6
leading-relaxed
">
These fields are only displayed for Electric, Hybrid and Plug-in Hybrid vehicles.
</p>

</div>

<div>

<label class="block mb-1 text-sm font-semibold">
Battery Capacity
</label>

<input
id="ev_battery_capacity"
type="number" min="0" step="any" value="${vehicle.battery_capacity_kwh ?? ""}"
class="w-full rounded-xl border border-[#E2E8F0] py-3 px-4" placeholder="Battery Capacity (kWh)" />

</div>

<div>

<label class="block mb-1 text-sm font-semibold">
Battery Range
</label>

<input
id="ev_range"
type="number" min="0" step="any" value="${vehicle.battery_range_km ?? ""}"
class="w-full rounded-xl border border-[#E2E8F0] py-3 px-4" placeholder="Battery Range (km)" />

</div>

<div>

<label class="block mb-1 text-sm font-semibold">
Charging Time
</label>

<input
id="ev_charging_time"
type="number" min="0" step="any" value="${vehicle.charging_time_hours ?? ""}"
class="w-full rounded-xl border border-[#E2E8F0] py-3 px-4" placeholder="Charging Time (Hours)" />

</div>



</div>

</div>

</div>

`
);

for(const [id, value] of [
  ["spec_fast_charge", vehicle.fast_charge],
  ["spec_is_electric", vehicle.is_electric],
  ["spec_is_hybrid", vehicle.is_hybrid],
  ["spec_is_plugin_hybrid", vehicle.is_plugin_hybrid]
]){
  const field = document.getElementById(id);
  if(field){ field.value = value === null || value === undefined ? "" : String(value); }
}

}

function renderVehicleFeatures(vehicle){

const root =
document.getElementById(
"manageVehicleRoot"
);

root.insertAdjacentHTML(
"beforeend",
`
<section class="manage-vehicle-section"><div class="manage-vehicle-section-body"><div class="mt-8">

<div class="
flex
items-center
justify-center
my-6
">

<div class="
w-full
max-w-[220px]
h-[2px]
rounded-full
bg-gradient-to-r
from-transparent
via-[#163A70]
to-transparent
"></div>

</div>

<h3 class="
text-xl
font-black
text-[#08111F]
mb-2
">
Vehicle Features
</h3>

<p class="
text-sm
text-[#64748B]
mb-6
leading-relaxed
">
Select all factory and optional features available on this vehicle.
</p>

<!-- Feature picker (shared across mobile AND desktop — category tabs + search) -->
<div
id="mvFeaturePicker"
class="
mv-feature-picker
"
>

<div class="mv-feature-search">
<input
id="mvFeatureSearch"
type="text"
autocomplete="off"
placeholder="Search vehicle features..."
aria-label="Search vehicle features"
>
</div>

<div
id="mvFeatureNav"
class="mv-feature-nav"
role="tablist"
aria-label="Feature categories"
></div>

</div>

<div
id="vehicle_features_container"
class="
grid
grid-cols-2
md:grid-cols-3
xl:grid-cols-4
gap-3
"
>

</div>

</div></div></section>
`
);

}

/* =========================================================
   VEHICLE FEATURES PICKER — Manage Vehicle (ALL VIEWPORTS)
   Pure presentation layer. Reuses the existing checkbox inputs
   already rendered inside #vehicle_features_container (so the
   existing save logic that reads
     "#vehicle_features_container input[type='checkbox']:checked"
   keeps working untouched). It only toggles the VISIBILITY of the
   pre-built category blocks + feature labels plus the active
   category navigation, and never alters feature data, ids, values
   or selection state. Mobile stacks the tabs one per row; desktop
   wraps them horizontally (see styles.css DESKTOP/TABLET block).
   ========================================================= */

let mvFeatureGroups = {};
let mvFeatureCategories = [];
let mvSelected = new Set();
let mvActiveCategory = "";

/* Attach change listeners to every rendered feature checkbox so the
   selected chip styling stays in sync, then build the category nav
   and apply the current view. */
function initManageFeaturePicker(){

const container =
document.getElementById(
"vehicle_features_container"
);

if(!container){
return;
}

Array.from(
container.querySelectorAll(
"input[type='checkbox']"
)
).forEach(checkbox=>{

checkbox.addEventListener(
"change",
()=>{

const label =
checkbox.closest(
"label"
);

if(label){
label.classList.toggle(
"mv-checked",
checkbox.checked
);
}

syncMvSelected();

}
);

});

const searchInput =
document.getElementById(
"mvFeatureSearch"
);

if(searchInput){

searchInput.addEventListener(
"input",
()=>{

applyManageFeatureView();

}
);

}

renderMobileFeatureNav();

applyManageFeatureView();

}

/* Keep module-level selection set in sync with the DOM checkboxes.
   Not used for saving (save reads the DOM directly) — used only to
   preserve selected styling across view toggles. */
function syncMvSelected(){

const container =
document.getElementById(
"vehicle_features_container"
);

if(!container){
return;
}

mvSelected = new Set(
Array.from(
container.querySelectorAll(
"#vehicle_features_container input[type='checkbox']:checked"
)
)
.map(
item=>String(item.value).trim()
)
);

}

/* Build the horizontally-scrollable category navigation (mobile only)
   using the SAME visual classes the Upload Vehicle page uses, so the
   category-selection experience is identical. */
function renderMobileFeatureNav(){

const nav =
document.getElementById(
"mvFeatureNav"
);

if(!nav || !mvFeatureCategories.length){
return;
}

nav.innerHTML = "";

mvFeatureCategories.forEach(category=>{

const tab =
document.createElement(
"button"
);

tab.type = "button";

const isActive =
category === mvActiveCategory;

tab.className =
(
isActive
? "hufa-tab-active hufa-feature-tab shrink-0 whitespace-nowrap px-4 py-2.5 rounded-full bg-[#005BBF] text-white text-sm font-semibold shadow-sm ring-2 ring-[#E48A2F]/60 "
: "hufa-tab hufa-feature-tab shrink-0 whitespace-nowrap px-4 py-2.5 rounded-full border border-slate-200 bg-white text-slate-600 text-sm font-medium hover:border-[#E48A2F] hover:text-[#08111F] transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E48A2F]/60 "
);

if(isActive){
tab.setAttribute(
"aria-selected",
"true"
);
}

tab.textContent =
category;

tab.onclick =
()=>{

mvActiveCategory =
category;

renderMobileFeatureNav();

applyManageFeatureView();

};

nav.appendChild(
tab
);

});

/* keep the active tab visible after render */
const activeTab =
Array.from(
nav.querySelectorAll(
".hufa-feature-tab"
)
).find(
tab=>tab.textContent === mvActiveCategory
);

if(
activeTab &&
typeof nav.scrollTo === "function"
){

try{

nav.scrollTo({
left: Math.max(
0,
activeTab.offsetLeft -
(nav.clientWidth - activeTab.offsetWidth) / 2
),
behavior: "smooth"
});

}
catch(e){

try{
nav.scrollLeft = activeTab.offsetLeft;
}
catch(_){
/* no-op */
}

}

}

}

/* Apply the mobile presentation to the static feature markup:
   - no search  -> show only the active category's feature block
   - searching  -> show matches across ALL categories (the Upload
                   Vehicle behaviour) with category headings visible
   - preserving every checkbox's selected state.
   Never re-creates feature inputs, so nothing about saving/data
   changes. */
function applyManageFeatureView(){

const container =
document.getElementById(
"vehicle_features_container"
);

if(!container){
return;
}

const searchInput =
document.getElementById(
"mvFeatureSearch"
);

const searchTerm =
(searchInput?.value || "")
.toLowerCase()
.trim();

const searching =
searchTerm.length > 0;

if(searching){
container.classList.add("mv-searching");
}
else{
container.classList.remove("mv-searching");
}

Array.from(
container.querySelectorAll(
":scope > .mv-col"
)
).forEach(wrapper=>{

const category =
wrapper.getAttribute(
"data-mv-category"
) || "";

const labels =
Array.from(
wrapper.querySelectorAll(
"label[data-mv-name]"
)
);

let wrapperVisible = false;

labels.forEach(label=>{

const name =
label.getAttribute(
"data-mv-name"
) || "";

const matches =
searching
? name.includes(searchTerm)
: true;

if(searching && !matches){
label.setAttribute("data-mv-hidden","true");
}
else{
label.setAttribute("data-mv-hidden","false");
}

if(
name.length >= 22 &&
matches
){
label.classList.add("mv-full");
}
else{
label.classList.remove("mv-full");
}

const checkbox =
label.querySelector(
"input[type='checkbox']"
);

if(checkbox?.checked){
label.classList.add("mv-checked");
}
else{
label.classList.remove("mv-checked");
}

if(matches){
wrapperVisible = true;
}

});

wrapper.setAttribute(
"data-mv-visible",
(
!searching
? category === mvActiveCategory
: wrapperVisible
)
? "true"
: "false"
);

});

}



async function renderPerformance(vehicle){

const root =
document.getElementById(
"manageVehicleRoot"
);

const [
viewsResult,
savedResult,
enquiriesResult,
financeResult
] = await Promise.all([

supabase
.from("vehicle_views")
.select("*",{count:"exact",head:true})
.eq("vehicle_id",vehicle.id),

supabase
.from("saved_vehicles")
.select("*",{count:"exact",head:true})
.eq("vehicle_id",vehicle.id),

supabase
.from("enquiries")
.select("*",{count:"exact",head:true})
.eq("vehicle_id",vehicle.id),

supabase
.from("finance_applications")
.select("*",{count:"exact",head:true})
.eq("vehicle_id",vehicle.id)

]);

root.insertAdjacentHTML(
"beforeend",
`

<div class="
rounded-[20px]
bg-white
border
border-[#E2E8F0]
shadow-[0_25px_70px_rgba(15,23,42,0.08)]
overflow-hidden
">

<div class="p-4">

<p class="
uppercase
tracking-[0.18em]
text-[12px]
font-black
text-[#E48A2F]
mb-2
">
Performance
</p>

<h2 class="
text-xl
font-black
tracking-[-0.04em]
text-[#08111F]
mb-3
">
Vehicle Performance
</h2>

<div class="
grid
grid-cols-2
lg:grid-cols-4
gap-3
">

${performanceCard(
"Views",
viewsResult.count || 0
)}

${performanceCard(
"Saved",
savedResult.count || 0
)}

${performanceCard(
"Enquiries",
enquiriesResult.count || 0
)}

${performanceCard(
"Finance",
financeResult.count || 0
)}

</div>

</div>

</div>

`
);

}

function performanceCard(
label,
value
){

return `

<div class="
rounded-[20px]
border
border-[#E2E8F0]
bg-[#F8FAFC]
p-4
">

<p class="
text-xs
uppercase
tracking-[0.14em]
text-[#64748B]
mb-3
">
${label}
</p>

<p class="
text-xl
font-black
text-[#08111F]
">
${value}
</p>

</div>

`;

}

async function renderEnquiries(vehicle){

const root =
document.getElementById(
"manageVehicleRoot"
);

const {
data:enquiries
} =
await supabase
.from("enquiries")
.select("*")
.eq("vehicle_id",vehicle.id)
.order(
"created_at",
{ ascending:false }
);

root.insertAdjacentHTML(
"beforeend",
`

<div class="
rounded-[20px]
bg-white
border
border-[#E2E8F0]
shadow-[0_25px_70px_rgba(15,23,42,0.08)]
overflow-hidden
">

<div class="p-4">

<p class="
uppercase
tracking-[0.18em]
text-[12px]
font-black
text-[#E48A2F]
mb-2
">
Leads
</p>

<h2 class="
text-xl
font-black
tracking-[-0.04em]
text-[#08111F]
mb-3
">
Vehicle Enquiries
</h2>

${
!enquiries?.length
?
`
<div class="
rounded-xl
border
border-dashed
border-[#CBD5E1]
p-4
text-center
text-[#64748B]
">
No enquiries yet
</div>
`
:
enquiries.map(e => `

<div class="
border
border-[#E2E8F0]
rounded-xl
p-4
mb-2
">

<div class="
flex
items-center
justify-between
mb-2
">

<h3 class="
font-black
text-lg
text-[#08111F]
">
${e.name || "Unknown"}
</h3>

<select
onchange="
updateEnquiryStatus(
'${e.id}',
this.value
)
"
class="
px-3
py-2
rounded-full
bg-[#F8FAFC]
border
border-[#E2E8F0]
text-xs
font-bold
"
>

<option
value="new"
${(e.status || "new") === "new" ? "selected" : ""}
>
New
</option>

<option
value="contacted"
${e.status === "contacted" ? "selected" : ""}
>
Contacted
</option>

<option
value="interested"
${e.status === "interested" ? "selected" : ""}
>
Interested
</option>

<option
value="test_drive_booked"
${e.status === "test_drive_booked" ? "selected" : ""}
>
Test Drive Booked
</option>

<option
value="negotiating"
${e.status === "negotiating" ? "selected" : ""}
>
Negotiating
</option>

<option
value="closed_won"
${e.status === "closed_won" ? "selected" : ""}
>
Closed Won
</option>

<option
value="closed_lost"
${e.status === "closed_lost" ? "selected" : ""}
>
Closed Lost
</option>

</select>

</div>

<div class="space-y-2">

<p>
<strong>Email:</strong>
${e.email || "-"}
</p>

<p>
<strong>Phone:</strong>
${e.phone || "-"}
</p>

<p>
<strong>Message:</strong>
</p>

<div class="
bg-[#F8FAFC]
rounded-xl
py-3 px-4
">
${e.message || "-"}
</div>

</div>

</div>

`).join("")
}

</div>

</div>

`
);

}

async function renderFinanceApplications(vehicle){

const root =
document.getElementById(
"manageVehicleRoot"
);

const {
data:applications
}
=
await supabase
.from("finance_applications")
.select("*")
.eq("vehicle_id",vehicle.id)
.order(
"created_at",
{ ascending:false }
);

root.insertAdjacentHTML(
"beforeend",
`

<div class="
rounded-[20px]
bg-white
border
border-[#E2E8F0]
shadow-[0_25px_70px_rgba(15,23,42,0.08)]
overflow-hidden
">

<div class="p-4">

<p class="
uppercase
tracking-[0.18em]
text-[12px]
font-black
text-[#E48A2F]
mb-2
">
Finance
</p>

<h2 class="
text-xl
font-black
tracking-[-0.04em]
text-[#08111F]
mb-3
">
Finance Applications
</h2>

${
!applications?.length
?
`
<div class="
rounded-xl
border
border-dashed
border-[#CBD5E1]
p-4
text-center
text-[#64748B]
">
No finance applications yet
</div>
`
:
applications.map(app => `

<div class="
border
border-[#E2E8F0]
rounded-xl
p-4
mb-2
">

<div class="
flex
items-center
justify-between
mb-2
">

<h3 class="
font-black
text-lg
text-[#08111F]
">
${app.name || ""} ${app.surname || ""}
</h3>

<select
onchange="
updateFinanceStatus(
'${app.id}',
this.value
)
"
class="
px-3
py-2
rounded-full
bg-[#F8FAFC]
border
border-[#E2E8F0]
text-xs
font-bold
"
>

<option
value="pending"
${(app.status || "pending") === "pending" ? "selected" : ""}
>
Pending
</option>

<option
value="reviewing"
${app.status === "reviewing" ? "selected" : ""}
>
Reviewing
</option>

<option
value="documents_requested"
${app.status === "documents_requested" ? "selected" : ""}
>
Documents Requested
</option>

<option
value="approved"
${app.status === "approved" ? "selected" : ""}
>
Approved
</option>

<option
value="declined"
${app.status === "declined" ? "selected" : ""}
>
Declined
</option>

<option
value="funded"
${app.status === "funded" ? "selected" : ""}
>
Funded
</option>

</select>

</div>

<div class="
grid
grid-cols-1
md:grid-cols-2
gap-3
">

<div>
<strong>Email:</strong>
${app.email || "-"}
</div>

<div>
<strong>Contact:</strong>
${app.phone || "-"}
</div>

<div>
<strong>Credit Score:</strong>
${app.credit_score || "-"}
</div>

<div>
<strong>Income:</strong>
R ${Number(
app.income || 0
).toLocaleString()}
</div>

<div>
<strong>Employment:</strong>
${app.employment_status || "-"}
</div>

<div>
<strong>Account Type:</strong>
${app.account_type || "-"}
</div>

<div>
<strong>Date:</strong>
${new Date(
app.created_at
).toLocaleDateString()}
</div>

</div>

</div>

`).join("")
}

</div>

</div>

`
);

}

async function renderVehicleNotes(vehicle){

const root =
document.getElementById(
"manageVehicleRoot"
);

const {
data:notes
}
=
await supabase
.from("vehicle_notes")
.select("*")
.eq(
"vehicle_id",
vehicle.id
)
.order(
"created_at",
{
ascending:false
}
);

root.insertAdjacentHTML(
"beforeend",
`

<div class="
rounded-[20px]
bg-white
border
border-[#E2E8F0]
shadow-[0_25px_70px_rgba(15,23,42,0.08)]
overflow-hidden
">

<div class="p-4">

<p class="
uppercase
tracking-[0.18em]
text-[12px]
font-black
text-[#E48A2F]
mb-2
">
Notes
</p>

<h2 class="
text-xl
font-black
tracking-[-0.04em]
text-[#08111F]
mb-3
">
Vehicle Notes
</h2>

<div class="mb-2">

<textarea
id="vehicle_note_input"
rows="3"
placeholder="Add a note..."
class="
w-full
rounded-xl
border
border-[#E2E8F0]
py-3 px-4
"
></textarea>

<button
onclick="
addVehicleNote(
'${vehicle.id}'
)
"
class="
mt-4
px-5
py-2.5
rounded-xl
dashboard-primary-btn
"
>
Add Note
</button>

</div>

<div class="space-y-4">

${
(notes || [])
.map(note => `

<div class="
rounded-xl
border
border-[#E2E8F0]
py-3 px-4
">

<div class="
text-xs
text-[#64748B]
mb-2
">
${new Date(
note.created_at
).toLocaleString()}
</div>

<div>
${note.note}
</div>

</div>

`)
.join("")
}

</div>

</div>

</div>

`
);

}

async function renderActivityTimeline(vehicle){

const root =
document.getElementById(
"manageVehicleRoot"
);

const {
data:activities
}
=
await supabase
.from("vehicle_activity")
.select("*")
.eq(
"vehicle_id",
vehicle.id
)
.order(
"created_at",
{
ascending:false
}
);

root.insertAdjacentHTML(
"beforeend",
`

<div class="
rounded-[20px]
bg-white
border
border-[#E2E8F0]
shadow-[0_25px_70px_rgba(15,23,42,0.08)]
overflow-hidden
">

<div class="p-4">

<p class="
uppercase
tracking-[0.18em]
text-[12px]
font-black
text-[#E48A2F]
mb-2
">
Timeline
</p>

<h2 class="
text-xl
font-black
tracking-[-0.04em]
text-[#08111F]
mb-3
">
Vehicle Activity
</h2>

<div class="space-y-4">

${
(activities || [])
.map(item => `

<div class="
rounded-xl
border
border-[#E2E8F0]
py-3 px-4
">

<div class="
text-xs
text-[#64748B]
mb-2
">
${new Date(
item.created_at
).toLocaleString()}
</div>

<div class="
font-semibold
">
${item.activity_text}
</div>

</div>

`)
.join("")
}

</div>

</div>

</div>

`
);

}

function renderDangerZone(vehicle){

const root =
document.getElementById(
"manageVehicleRoot"
);

root.insertAdjacentHTML(
"beforeend",
`

<div class="
rounded-[20px]
bg-white
border
border-red-200
shadow-[0_25px_70px_rgba(15,23,42,0.08)]
overflow-hidden
">

<div class="p-4">

<p class="
uppercase
tracking-[0.18em]
text-[12px]
font-black
text-red-500
mb-2
">
Danger Zone
</p>

<h2 class="
text-xl
font-black
tracking-[-0.04em]
text-[#08111F]
mb-3
">
Vehicle Management
</h2>

<div class="
flex
flex-wrap
gap-3
">

<button
onclick="markVehicleSold()"
class="
px-6
py-2.5
rounded-xl
bg-[#E48A2F]
text-[#08111F]
font-bold
shadow-[0_8px_20px_rgba(228,138,47,0.28)]
">
Mark Sold
</button>

<button
onclick="activateVehicle()"
class="
px-5
py-2
rounded-xl
bg-green-100
text-green-700
font-bold
">
Activate
</button>

<button
onclick="archiveVehicle()"
class="
px-5
py-2
rounded-xl
bg-slate-100
text-slate-700
font-bold
">
Archive
</button>

<button
onclick="deleteVehicle()"
class="
px-5
py-2
rounded-xl
bg-red-100
text-red-600
font-bold
">
Delete Vehicle
</button>

</div>

</div>

</div>

`
);

}

function renderPromotionControls(vehicle){

const root =
document.getElementById(
"manageVehicleRoot"
);

root.insertAdjacentHTML(
"beforeend",
`

<div class="
rounded-[20px]
bg-white
border
border-[#E2E8F0]
shadow-[0_25px_70px_rgba(15,23,42,0.08)]
overflow-hidden
">

<div class="p-4">

<p class="
uppercase
tracking-[0.18em]
text-[12px]
font-black
text-[#E48A2F]
mb-2
">
Promotion
</p>

<h2 class="
text-xl
font-black
tracking-[-0.04em]
text-[#08111F]
mb-3
">
Promotion Controls
</h2>

<div class="
grid
grid-cols-1
md:grid-cols-3
gap-3
">

${overviewChip(
"Featured",
vehicle.is_featured ? "Enabled" : "Disabled"
)}

${overviewChip(
"Sponsored",
vehicle.is_sponsored ? "Enabled" : "Disabled"
)}

${overviewChip(
"Homepage Boost",
vehicle.homepage_boost ? "Enabled" : "Disabled"
)}

</div>

</div>

</div>

`
);

}

function renderOverview(v){

const root =
document.getElementById(
"manageVehicleRoot"
);

root.innerHTML = `

<div class="space-y-6">

<!-- HEADER -->
<div class="
flex
flex-col
lg:flex-row
lg:items-end
lg:justify-between
gap-5
">

<div class="min-w-0">

<p class="
dashboard-page-label
uppercase
tracking-[0.18em]
text-xs
font-black
text-[#E48A2F]
mb-3
">
Vehicle Workspace
</p>

<h1 class="
dashboard-page-title
text-2xl
sm:text-3xl
font-black
tracking-[-0.04em]
leading-none
text-[#08111F]
">
${[
v.make,
v.model,
v.variant
]
.filter(Boolean)
.join(" ")}
</h1>

<p class="
mt-4
text-2xl
font-black
tracking-[-0.02em]
text-[#08111F]
">
R ${Number(
v.price || 0
).toLocaleString()}
</p>

<div class="
mt-2
text-sm
leading-relaxed
text-[#64748B]
flex
flex-wrap
items-center
gap-x-3
gap-y-1
">
<span>${v.year || "-"}</span>
<span class="opacity-50">•</span>
<span>${Number(
v.mileage || 0
).toLocaleString()} km</span>
<span class="opacity-50">•</span>
<span>${v.fuel_type || "-"}</span>
<span class="opacity-50">•</span>
<span>${v.transmission || "-"}</span>
<span class="opacity-50">•</span>
<span>${v.drive_type || "-"}</span>
</div>

</div>

<div class="flex lg:items-end">

<button
onclick="previewVehicle('${v.id}')"
class="
self-start
lg:self-auto
inline-flex
items-center
gap-2
px-6
py-3
rounded-xl
bg-[#005BBF]
text-white
text-sm
font-semibold
shadow-[0_12px_30px_rgba(8,17,31,0.22)]
hover:bg-[#004FA8]
hover:-translate-y-[1px]
transition-all
duration-200
">

Preview Listing

</button>

</div>

</div>

<!-- SUMMARY CARD -->

<div class="
rounded-[20px]
overflow-hidden
bg-white
border
border-[#E2E8F0]
shadow-[0_25px_70px_rgba(15,23,42,0.08)]
">

<div class="
grid
grid-cols-1
xl:grid-cols-[400px_1fr]
">

<div class="
relative
min-h-[220px]
xl:min-h-[320px]
bg-[#F8FAFC]
">

<img
src="${
v.image_url ||
PLACEHOLDER
}"
class="
absolute
inset-0
w-full
h-full
object-contain
"
/>

</div>

<div class="
p-4
md:p-6
lg:p-8
space-y-6
">

<div class="
flex
flex-wrap
items-baseline
justify-between
gap-3
">

<h2 class="
text-2xl
font-bold
tracking-[-0.03em]
text-[#08111F]
">
R ${Number(
v.price || 0
).toLocaleString()}
</h2>

<p class="
text-sm
text-[#64748B]
">
${v.year || ""} &nbsp;•&nbsp; ${v.mileage || 0} km
</p>

</div>

<!-- LISTING -->
<div>

<p class="
text-xs
uppercase
tracking-[0.16em]
font-black
text-[#E48A2F]
mb-3
">
Listing
</p>

<div class="
grid
grid-cols-2
md:grid-cols-4
gap-3
">

${overviewChip(
"Status",
(v.status || "active").toUpperCase()
)}

${overviewChip(
"Featured",
v.is_featured
? "Yes"
: "No"
)}

${overviewChip(
"Vehicle Category",
v.vehicle_category || "-"
)}

${overviewChip(
"Condition",
v.condition || "-"
)}

</div>

</div>

<!-- PRICING -->
<div>

<p class="
text-xs
uppercase
tracking-[0.16em]
font-black
text-[#E48A2F]
mb-3
">
Pricing
</p>

<div class="
grid
grid-cols-2
md:grid-cols-4
gap-3
">

${overviewChip(
"Price",
`R ${Number(v.price || 0).toLocaleString()}`
)}

${overviewChip(
"Original Price",
v.original_price
? `R ${Number(v.original_price).toLocaleString()}`
: "-"
)}

${overviewChip(
"Price Reduced",
v.is_price_reduced ? "Yes" : "No"
)}

${overviewChip(
"Reduction Count",
v.reduction_count || 0
)}

</div>

</div>

<!-- LOCATION & FUEL -->
<div>

<p class="
uppercase
text-xs
tracking-[0.16em]
font-black
text-[#E48A2F]
mb-3
">
Location &amp; Fuel
</p>

<div class="
grid
grid-cols-1
sm:grid-cols-2
gap-3
">

${overviewChip(
"Location",
[
v.city,
v.province
]
.filter(Boolean)
.join(", ") || "-"
)}

${overviewChip(
"Fuel Type",
v.fuel_type || "-"
)}

</div>

</div>

</div>

</div>

</div>

</div>

`;

}

function renderBottomActionBar(vehicle){

const root =
document.getElementById(
"manageVehicleRoot"
);

root.insertAdjacentHTML(
"beforeend",
`

<div
class="
mt-10
mb-10
flex
flex-wrap
items-center
justify-end
gap-3
"
>

<!-- PHASE 5 — explicit discard for the temporary edit draft.
Existing bottom action bar only: discards the unsaved edit draft
for THIS user + vehicle and reloads the workspace from the
published row. Published vehicle data is never touched. -->
<button
type="button"
onclick="discardVehicleDraftChanges()"
class="
px-6
py-3
rounded-xl
border
border-slate-200
bg-white
text-slate-600
font-bold
transition-all
duration-300
hover:bg-red-50
hover:text-red-600
hover:border-red-200
active:scale-[0.98]
"
>

Discard Unsaved Changes

</button>

<button
id="saveVehicleChangesBtn"
onclick="saveVehicleChanges()"
class="
px-8
py-3
rounded-xl
bg-[#005BBF]
text-white
font-bold
shadow-[0_14px_35px_rgba(8,17,31,0.25)]
hover:bg-[#004FA8]
hover:-translate-y-[1px]
transition-all
duration-300
"
>

Save Changes

</button>

</div>

`
);

}

/* PHASE 5 — discard the temporary edit draft (explicit user
cancel/discard). Clears ONLY the draft for this user + vehicle and
re-renders the workspace from the published row, so the user is
returned to the normal saved vehicle state. */
window.discardVehicleDraftChanges =
async function(){

const params =
new URLSearchParams(
window.location.search
);

const vehicleId =
params.get("id");

if(!vehicleId){ return; }

const confirmed =
confirm(
"Discard unsaved changes and restore the saved vehicle details?"
);

if(!confirmed){ return; }

await resolveManageVehicleDraftUserId();

clearManageVehicleEditDraft(vehicleId);

const boot =
mountManageVehicleLoadingOverlay();

try{

  await loadVehicleWorkspace(vehicleId, boot);

}catch(e){

console.warn("Manage Vehicle reload failed", e);

}finally{

if(boot === manageVehicleBootSeq){
unmountManageVehicleLoadingOverlay();
}

}

};

function overviewChip(
label,
value
){

return `

<div class="
rounded-xl
border
border-[#E2E8F0]
bg-[#F8FAFC]
py-3 px-4
">

<p class="
text-xs
uppercase
tracking-[0.12em]
text-[#64748B]
mb-2
">
${label}
</p>

<p class="
font-black
text-[#08111F]
">
${value}
</p>

</div>

`;

}

window.previewVehicle =
function(id){

navigate(
"/vehicle?id="+id
);

};

function manageVehicleOptionalNumber(id){
const raw = document.getElementById(id)?.value;
if(raw === undefined || raw === "") return null;
const value = Number(raw);
return Number.isFinite(value) && value >= 0 ? value : null;
}

function manageVehicleIntegerValue(id){
return parseNullableVehicleInteger(document.getElementById(id)?.value).value;
}

function manageVehicleOptionalBoolean(id){
  const raw = document.getElementById(id)?.value;
  if(raw === "true") return true;
  if(raw === "false") return false;
  return null;
}

/* These catalogue-only fields are not columns on public.vehicles.
   Keep a final boundary at the listing write in case the form payload
   is extended or modified later. */
const MANAGE_VEHICLE_UNSUPPORTED_LISTING_FIELDS = [
  "electric_range_km",
  "powertrain_type",
  "charge_port",
  "charge_port_location"
];

function manageVehicleListingPayload(payload){
  const listingPayload = { ...payload };
  for(const field of MANAGE_VEHICLE_UNSUPPORTED_LISTING_FIELDS){
    delete listingPayload[field];
  }
  return listingPayload;
}

window.saveVehicleChanges =
async function(){

if(manageVehicleSaveInProgress){
  return;
}
manageVehicleSaveInProgress = true;

const savingRoot = document.getElementById("manageVehicleRoot");
const saveButton = document.getElementById("saveVehicleChangesBtn");
const saveButtonLabel = saveButton?.textContent || "Save Changes";
const workspaceBoot = manageVehicleBootSeq;
if(savingRoot){
  savingRoot.inert = true;
  savingRoot.setAttribute("aria-busy", "true");
}
if(saveButton){
  saveButton.textContent = "Saving...";
}

try{

const params =
new URLSearchParams(
window.location.search
);

const vehicleId =
params.get("id");

if(!vehicleId || vehicleId !== manageVehicleDraftVehicleId){
  alert("This vehicle workspace is no longer active. Reopen it before saving.");
  return;
}

const user =
await getAuthUser();

if(!user){
return;
}

if(workspaceBoot !== manageVehicleBootSeq || !document.body.contains(savingRoot)){
  return;
}

const priceRaw = String(document.getElementById("vehicle_price")?.value ?? "").trim();
const validatedPrice = priceRaw === "" ? NaN : Number(priceRaw);
if(!Number.isFinite(validatedPrice) || validatedPrice <= 0 || validatedPrice > 50000000){
  await saveManageVehicleEditDraftNow();
  document.getElementById("vehicle_price")?.focus();
  alert("Enter a vehicle price greater than zero and no more than R 50,000,000. Your edit draft is preserved.");
  return;
}

const provinceValue = document.getElementById("vehicle_province")?.value || "";
const cityValue = document.getElementById("vehicle_city")?.value || "";
if(!provinceValue || !cityValue){
  await saveManageVehicleEditDraftNow();
  const invalidLocationControl = document.getElementById(!provinceValue ? "vehicle_province" : "vehicle_city");
  invalidLocationControl?.focus();
  alert("Select a province and city before saving. Your edit draft is preserved.");
  return;
}

const integerValidation = validateVehicleIntegerFields([
  { id: "vehicle_year", label: "Year", value: document.getElementById("vehicle_year")?.value },
  { id: "vehicle_mileage", label: "Mileage", value: document.getElementById("vehicle_mileage")?.value },
  { id: "vehicle_owners", label: "Owners", value: document.getElementById("vehicle_owners")?.value },
  { id: "vehicle_payload_capacity", label: "Payload capacity", value: document.getElementById("vehicle_payload_capacity")?.value },
  { id: "vehicle_towing_capacity", label: "Towing capacity", value: document.getElementById("vehicle_towing_capacity")?.value },
  { id: "spec_seats", label: "Seats", value: document.getElementById("spec_seats")?.value },
  { id: "spec_doors", label: "Doors", value: document.getElementById("spec_doors")?.value },
  { id: "spec_engine_capacity_cc", label: "Engine capacity", value: document.getElementById("spec_engine_capacity_cc")?.value },
  { id: "spec_power_kw", label: "Power output", value: document.getElementById("spec_power_kw")?.value },
  { id: "spec_torque_nm", label: "Torque", value: document.getElementById("spec_torque_nm")?.value },
  { id: "spec_cylinders", label: "Cylinders", value: document.getElementById("spec_cylinders")?.value },
  { id: "spec_co2_emissions_gkm", label: "CO₂ emissions", value: document.getElementById("spec_co2_emissions_gkm")?.value },
  { id: "ev_range", label: "Battery range", value: document.getElementById("ev_range")?.value }
]);
if(!integerValidation.valid){
  await saveManageVehicleEditDraftNow();
  if(savingRoot){ savingRoot.inert = false; }
  const invalidControl = document.getElementById(integerValidation.field.id);
  invalidControl?.focus();
  alert(`Enter a whole number for ${integerValidation.field.label}; decimals are not allowed. Your edit draft is preserved.`);
  return;
}

const {
data:existingVehicle,
error:existingVehicleError
}
=
await supabase
.from("vehicles")
.select(`
title,
make,
model,
variant,
transmission,
province,
city,
location,
price,
original_price,
is_price_reduced,
reduction_count,
last_reduction_date
`)
.eq("id",vehicleId)
.eq("seller_id",user.id)
.single();

if(existingVehicleError){
  throw existingVehicleError;
}

if(workspaceBoot !== manageVehicleBootSeq || !document.body.contains(savingRoot)){
  return;
}

const currentPrice =
Number(
existingVehicle?.price || 0
);

const newPrice = validatedPrice;

const priceChanged =
newPrice !== currentPrice;

const priceReduced =
newPrice < currentPrice;

const originalPrice =
existingVehicle?.original_price ??
currentPrice;

const ownersInput = String(document.getElementById("vehicle_owners")?.value ?? "").trim();
const parsedOwners = ownersInput === "" ? NaN : Number(ownersInput);
const ownersValue = Number.isInteger(parsedOwners) ? parsedOwners : null;

const payload = {

title:
(
[
document.getElementById(
"vehicle_make"
)?.value,

document.getElementById(
"vehicle_model"
)?.value
]
.filter(Boolean)
.join(" ")
||
existingVehicle?.title
||
""
),

price: validatedPrice,

year:
manageVehicleIntegerValue("vehicle_year"),

mileage:
manageVehicleIntegerValue("vehicle_mileage"),

make:
document.getElementById(
"vehicle_make"
)?.value
?.trim()
||
existingVehicle?.make
||
"",

model:
document.getElementById(
"vehicle_model"
)?.value
||
existingVehicle?.model
||
"",

variant:
document.getElementById(
"vehicle_variant"
)?.value
||
existingVehicle?.variant
||
"",

province:
document.getElementById(
"vehicle_province"
)?.value
||
existingVehicle?.province
||
"",

city:
document.getElementById(
"vehicle_city"
)?.value
||
existingVehicle?.city
||
"",

location:
[
document.getElementById(
"vehicle_city"
)?.value,

document.getElementById(
"vehicle_province"
)?.value

]
.filter(Boolean)
.join(", "),

service_history: manageVehicleOptionalBoolean("vehicle_service_history"),
accident_free: manageVehicleOptionalBoolean("vehicle_accident_free"),
roadworthy_certificate: manageVehicleOptionalBoolean("vehicle_roadworthy_certificate"),
ownership_verified: manageVehicleOptionalBoolean("vehicle_ownership_verified"),
certified_pre_owned: manageVehicleOptionalBoolean("vehicle_certified_pre_owned"),
warranty_included: manageVehicleOptionalBoolean("vehicle_warranty_included"),
warranty_expiry_date: manageVehicleOptionalBoolean("vehicle_warranty_included") === false ? null : (document.getElementById("vehicle_warranty_expiry_date")?.value || null),
service_plan_included: manageVehicleOptionalBoolean("vehicle_service_plan_included"),
service_plan_expiry_date: manageVehicleOptionalBoolean("vehicle_service_plan_included") === false ? null : (document.getElementById("vehicle_service_plan_expiry_date")?.value || null),
maintenance_plan_included: manageVehicleOptionalBoolean("vehicle_maintenance_plan_included"),
maintenance_plan_expiry_date: manageVehicleOptionalBoolean("vehicle_maintenance_plan_included") === false ? null : (document.getElementById("vehicle_maintenance_plan_expiry_date")?.value || null),

vehicle_category:
document.getElementById(
"vehicle_category"
)?.value || "",

motorcycle_type:
[
"Motorcycle",
"ATV",
"Quad Bike",
"Side-by-Side"
].includes(
document.getElementById(
"vehicle_category"
)?.value || ""
)
? document.getElementById(
"vehicle_motorcycle_type"
)?.value || ""
: null,

commercial_vehicle:
document.getElementById(
"vehicle_category"
)?.value === "Commercial Vehicle",

commercial_category:
document.getElementById(
"vehicle_category"
)?.value === "Commercial Vehicle"
? (document.getElementById(
"vehicle_commercial_category"
)?.value || null)
: null,

cab_configuration:
document.getElementById(
"vehicle_category"
)?.value === "Commercial Vehicle"
? (document.getElementById(
"vehicle_cab_configuration"
)?.value || null)
: null,

payload_capacity_kg:
document.getElementById(
"vehicle_category"
)?.value === "Commercial Vehicle"
? (
manageVehicleIntegerValue("vehicle_payload_capacity")
)
: null,

towing_capacity_kg:
document.getElementById(
"vehicle_category"
)?.value === "Commercial Vehicle"
? (
manageVehicleIntegerValue("vehicle_towing_capacity")
)
: null,

description:
document.getElementById(
"vehicle_description"
)?.value || "",

fuel_type:
document.getElementById(
"spec_fuel_type"
)?.value || "",

  transmission: document.getElementById("spec_transmission")?.value === "__legacy__"
    ? (existingVehicle?.transmission || document.getElementById("spec_transmission_detail")?.value || "")
    : formatTransmission(document.getElementById("spec_transmission")?.value, document.getElementById("spec_transmission_detail")?.value),

drive_type:
document.getElementById(
"spec_drive_type"
)?.value || "",

body_type:
document.getElementById(
"spec_body_type"
)?.value || "",

color:
document.getElementById(
"spec_color"
)?.value || "",

seats:
manageVehicleIntegerValue("spec_seats"),

doors:
manageVehicleIntegerValue("spec_doors"),

condition:
document.getElementById(
"spec_condition"
)?.value || "",

engine_capacity_cc:
manageVehicleIntegerValue("spec_engine_capacity_cc"),

power_kw:
manageVehicleIntegerValue("spec_power_kw"),

engine_size_l: manageVehicleOptionalNumber("spec_engine_size_l"),
torque_nm: manageVehicleIntegerValue("spec_torque_nm"),
cylinders: manageVehicleIntegerValue("spec_cylinders"),
turbocharged: manageVehicleOptionalBoolean("spec_turbocharged"),
fuel_consumption_l100: manageVehicleOptionalNumber("spec_fuel_consumption_l100"),
co2_emissions_gkm: manageVehicleIntegerValue("spec_co2_emissions_gkm"),
fast_charge: manageVehicleOptionalBoolean("spec_fast_charge"),
is_electric: manageVehicleOptionalBoolean("spec_is_electric"),
is_hybrid: manageVehicleOptionalBoolean("spec_is_hybrid"),
is_plugin_hybrid: manageVehicleOptionalBoolean("spec_is_plugin_hybrid"),

owners: ownersValue,

finance_available: manageVehicleOptionalBoolean("vehicle_finance_available"),

price_negotiable: manageVehicleOptionalBoolean("vehicle_price_negotiable"),

vat_included: manageVehicleOptionalBoolean("vehicle_vat_included"),

status:
(
document.getElementById(
"vehicle_status"
)?.value
||
existingVehicle?.status
||
"active"
),

battery_capacity_kwh: manageVehicleOptionalNumber("ev_battery_capacity"),

battery_range_km: manageVehicleIntegerValue("ev_range"),

charging_time_hours: manageVehicleOptionalNumber("ev_charging_time"),

features: serializeVehicleFeatures(collectManageVehicleEditDraftFeatures()),

original_price:
priceReduced
? originalPrice
: existingVehicle?.original_price,

previous_price:
priceChanged
? currentPrice
: existingVehicle?.previous_price,

price_reduction_amount:
priceReduced
? currentPrice - newPrice
: (
existingVehicle?.price_reduction_amount || 0
),

is_price_reduced:
priceReduced
? true
: existingVehicle?.is_price_reduced,

reduction_count:
priceReduced
? (
existingVehicle?.reduction_count || 0
) + 1
: (
existingVehicle?.reduction_count || 0
),

last_reduction_date:
priceReduced
? new Date().toISOString()
: existingVehicle?.last_reduction_date

};

const { error } =
await supabase
.from("vehicles")
.update(manageVehicleListingPayload(payload))
.eq("id",vehicleId)
.eq("seller_id",user.id)
.select("id")
.single();

if(workspaceBoot !== manageVehicleBootSeq || !document.body.contains(savingRoot)){
  return;
}

if(error){

alert(error.message);
return;

}

/* PHASE 5 — the user's edits are now saved to the published
vehicle row, so the temporary edit draft for THIS user + vehicle
is no longer needed. Cleared immediately (and only) on success;
a failed update above keeps the draft intact. */
clearManageVehicleEditDraft(vehicleId);

const {
data:updatedVehicle,
error:refreshError
}
=
await supabase
.from("vehicles")
.select("*")
.eq("id",vehicleId)
.eq("seller_id",user.id)
.single();

if(workspaceBoot !== manageVehicleBootSeq || !document.body.contains(savingRoot)){
  return;
}

if(refreshError){

alert(refreshError.message);
return;

}

await refreshManageVehicleWorkspace(updatedVehicle, { restoreDraft: false });

alert(
"Vehicle updated successfully"
);

}catch(saveError){
  console.error("Vehicle update failed", saveError);
  alert(saveError?.message || "Vehicle could not be saved. Your unsaved changes are still available.");
}finally{
  manageVehicleSaveInProgress = false;
  if(savingRoot && document.body.contains(savingRoot)){
    savingRoot.inert = false;
    savingRoot.removeAttribute("aria-busy");
  }
  if(saveButton && document.body.contains(saveButton)){
    saveButton.textContent = saveButtonLabel;
  }
}

};

window.uploadVehicleImages =
async function(vehicleId){

if(manageVehicleImageUploadInProgress){
  return;
}

const input =
document.getElementById(
"vehicleImageInput"
);

if(!input){
return;
}

input.click();

input.onchange =
async ()=>{

const files =
Array.from(
input.files || []
);

if(!files.length){
return;
}

if(manageVehicleImageUploadInProgress){
  return;
}
manageVehicleImageUploadInProgress = true;
const uploadBoot = manageVehicleBootSeq;
const uploadRoot = document.getElementById("manageVehicleRoot");
const uploadedStoragePaths = [];
let imageUpdateCommitted = false;
if(uploadRoot){
  uploadRoot.inert = true;
  uploadRoot.setAttribute("aria-busy", "true");
}

try{

const {
data:user
}
=
await supabase.auth.getUser();

if(!user?.user){
return;
}

const {
data:vehicle,
error:vehicleError
}
=
await supabase
.from("vehicles")
.select("*")
.eq("id",vehicleId)
.eq("seller_id",user.user.id)
.single();

if(vehicleError){

alert(vehicleError.message);
return;

}

const existingImages =
vehicle.images || [];

if(existingImages.length + files.length > MAX_MANAGE_VEHICLE_IMAGES){
  alert(`You can have up to ${MAX_MANAGE_VEHICLE_IMAGES} vehicle images. Remove an image before adding more.`);
  return;
}

const uploadedUrls = [];

for(const file of files){

/* PHASE 1 — strict validation before upload.
   Only real JPG/PNG/WEBP images; ZIPs (even
   renamed ones) and documents are rejected. */

const validation =
await validateImageFile(file);

if(!validation.ok){

alert(validation.error);

continue;

}

let uploadFile;
try{
  uploadFile = (await optimizeVehicleImage(file)) || file;
}catch(imageOptimizationError){
  console.warn("Vehicle image optimization skipped", imageOptimizationError);
  uploadFile = file;
}

const extension =
uploadFile.name.split(".").pop();

const fileName =
`${vehicleId}/${Date.now()}-${Math.random()
.toString(36)
.substring(2)}.${extension}`;

const {
error:uploadError
}
=
await supabase
.storage
.from("vehicle-images")
.upload(
fileName,
uploadFile
);

if(uploadError){

alert(uploadError.message);
continue;

}

uploadedStoragePaths.push(fileName);

const {
data:urlData
}
=
supabase
.storage
.from("vehicle-images")
.getPublicUrl(
fileName
);

uploadedUrls.push(
urlData.publicUrl
);

}

const updatedImages = [

...existingImages,
...uploadedUrls

];

const {
error:updateError
}
=
await supabase
.from("vehicles")
.update({

images:updatedImages,
image_url:
vehicle.image_url ||
updatedImages[0] ||
null

})
.eq("id",vehicleId)
.eq("seller_id",user.user.id)
.select("id")
.single();

if(updateError){

alert(updateError.message);
return;

}

imageUpdateCommitted = true;

const {
data:updatedVehicle,
error:refreshError
}
=
await supabase
.from("vehicles")
.select("*")
.eq("id",vehicleId)
.eq("seller_id",user.user.id)
.single();

if(refreshError){

alert(refreshError.message);
return;

}

if(
uploadBoot !== manageVehicleBootSeq ||
!document.body.contains(uploadRoot) ||
vehicleId !== manageVehicleDraftVehicleId
){
return;
}

await refreshManageVehicleWorkspace(updatedVehicle);

}catch(imageUploadError){
  console.error("Vehicle image upload failed", imageUploadError);
  alert(imageUploadError?.message || "Vehicle images could not be saved. Please try again.");
}finally{
  if(uploadedStoragePaths.length && !imageUpdateCommitted){
    try{
      const { error:cleanupError } = await supabase
        .storage.from("vehicle-images").remove(uploadedStoragePaths);
      if(cleanupError){
        console.warn("Failed to remove unreferenced vehicle images", cleanupError);
      }
    }catch(cleanupError){
      console.warn("Failed to remove unreferenced vehicle images", cleanupError);
    }
  }
  manageVehicleImageUploadInProgress = false;
  input.value = "";
  if(uploadRoot && document.body.contains(uploadRoot)){
    uploadRoot.inert = false;
    uploadRoot.removeAttribute("aria-busy");
  }
}

};

};

window.setCoverImage =
async function(
vehicleId,
imageUrl
){

const {
data:user
}
=
await supabase.auth.getUser();

if(!user?.user){
return;
}

const {
data:vehicle,
error:loadError
}
=
await supabase
.from("vehicles")
.select("*")
.eq("id",vehicleId)
.eq("seller_id",user.user.id)
.single();

if(loadError){

alert(loadError.message);
return;

}

const images =
[...(vehicle.images || [])];

const filtered =
images.filter(
img => img !== imageUrl
);

filtered.unshift(imageUrl);

const {
error:updateError
}
=
await supabase
.from("vehicles")
.update({

images:filtered,
image_url:filtered[0] || null

})
.eq("id",vehicleId)
.eq("seller_id",user.user.id)
.select("id")
.single();

if(updateError){

alert(updateError.message);
return;

}

const {
data:updatedVehicle,
error:refreshError
}
=
await supabase
.from("vehicles")
.select("*")
.eq("id",vehicleId)
.eq("seller_id",user.user.id)
.single();

if(refreshError){

alert(refreshError.message);
return;

}

await refreshManageVehicleWorkspace(updatedVehicle, {
  includeActivity: true,
  includePromotion: true
});

};

window.replaceVehicleImage =
async function(
vehicleId,
imageUrl
){

if(manageVehicleImageUploadInProgress){
  return;
}

const input =
document.getElementById(
"replaceVehicleImageInput"
);

if(!input){
return;
}

input.click();

input.onchange =
async ()=>{

const file =
input.files?.[0];

if(!file){
return;
}

if(manageVehicleImageUploadInProgress){
  return;
}
manageVehicleImageUploadInProgress = true;
const replaceBoot = manageVehicleBootSeq;
const replaceRoot = document.getElementById("manageVehicleRoot");
let uploadedStoragePath = "";
let imageUpdateCommitted = false;
if(replaceRoot){
  replaceRoot.inert = true;
  replaceRoot.setAttribute("aria-busy", "true");
}

try{

/* PHASE 1 — strict validation before upload.
   Only real JPG/PNG/WEBP images; ZIPs (even
   renamed ones) and documents are rejected. */

const validation =
await validateImageFile(file);

if(!validation.ok){

alert(validation.error);

return;

}

const {
data:user
}
=
await supabase.auth.getUser();

if(!user?.user){
return;
}

const {
data:vehicle
}
=
await supabase
.from("vehicles")
.select("*")
.eq("id",vehicleId)
.eq("seller_id",user.user.id)
.single();

const extension =
file.name.split(".").pop();

const fileName =
`${vehicleId}/${Date.now()}-${Math.random()
.toString(36)
.substring(2)}.${extension}`;

const {
error:uploadError
}
=
await supabase
.storage
.from("vehicle-images")
.upload(
fileName,
file
);

if(uploadError){

alert(uploadError.message);
return;

}

uploadedStoragePath = fileName;

const {
data:urlData
}
=
supabase
.storage
.from("vehicle-images")
.getPublicUrl(
fileName
);

const images =
(vehicle.images || []).map(
img =>
img === imageUrl
? urlData.publicUrl
: img
);

const coverImage =
vehicle.image_url === imageUrl
? urlData.publicUrl
: vehicle.image_url;

const {
error:updateError
}
=
await supabase
.from("vehicles")
.update({

images,
image_url:coverImage

})
.eq("id",vehicleId)
.eq("seller_id",user.user.id)
.select("id")
.single();

if(updateError){

alert(updateError.message);
return;

}

imageUpdateCommitted = true;

const {
data:updatedVehicle
}
=
await supabase
.from("vehicles")
.select("*")
.eq("id",vehicleId)
.eq("seller_id",user.user.id)
.single();

if(
replaceBoot !== manageVehicleBootSeq ||
!document.body.contains(replaceRoot) ||
vehicleId !== manageVehicleDraftVehicleId
){
return;
}

await refreshManageVehicleWorkspace(updatedVehicle, {
  includeActivity: true,
  includePromotion: true
});

}catch(replaceImageError){
  console.error("Vehicle image replacement failed", replaceImageError);
  alert(replaceImageError?.message || "The replacement image could not be saved. Please try again.");
}finally{
  if(uploadedStoragePath && !imageUpdateCommitted){
    try{
      const { error:cleanupError } = await supabase
        .storage.from("vehicle-images").remove([uploadedStoragePath]);
      if(cleanupError){
        console.warn("Failed to remove unreferenced replacement image", cleanupError);
      }
    }catch(cleanupError){
      console.warn("Failed to remove unreferenced replacement image", cleanupError);
    }
  }
  manageVehicleImageUploadInProgress = false;
  input.value = "";
  if(replaceRoot && document.body.contains(replaceRoot)){
    replaceRoot.inert = false;
    replaceRoot.removeAttribute("aria-busy");
  }
}

};

};

window.deleteVehicleImage =
async function(
vehicleId,
imageUrl
){

const confirmDelete =
confirm(
"Delete this image?"
);

if(!confirmDelete){
return;
}

const {
data:user
}
=
await supabase.auth.getUser();

if(!user?.user){
return;
}

const {
data:vehicle,
error:loadError
}
=
await supabase
.from("vehicles")
.select("*")
.eq("id",vehicleId)
.eq("seller_id",user.user.id)
.single();

if(loadError){

alert(loadError.message);
return;

}

const updatedImages =
(vehicle.images || [])
.filter(
img => img !== imageUrl
);

const newCover =
updatedImages[0] || null;

const {
error:updateError
}
=
await supabase
.from("vehicles")
.update({

images:updatedImages,
image_url:newCover

})
.eq("id",vehicleId)
.eq("seller_id",user.user.id);

if(updateError){

alert(updateError.message);
return;

}

const {
data:updatedVehicle,
error:refreshError
}
=
await supabase
.from("vehicles")
.select("*")
.eq("id",vehicleId)
.eq("seller_id",user.user.id)
.single();

if(refreshError){

alert(refreshError.message);
return;

}

await refreshManageVehicleWorkspace(updatedVehicle, {
  includeActivity: true,
  includePromotion: true
});

};

window.markVehicleSold =
async function(){

const confirmed =
confirm(
"Mark this vehicle as sold?"
);

if(!confirmed){
return;
}

const vehicleId =
new URLSearchParams(
window.location.search
).get("id");

const user =
await getAuthUser();

if(!user){
return;
}

const { error } =
await supabase
.from("vehicles")
.update({
status:"sold"
})
.eq("id",vehicleId)
.eq("seller_id",user.id);

if(error){

alert(error.message);
return;

}

location.reload();

};

window.archiveVehicle =
async function(){

const confirmed =
confirm(
"Archive this vehicle?"
);

if(!confirmed){
return;
}

const vehicleId =
new URLSearchParams(
window.location.search
).get("id");

const user =
await getAuthUser();

if(!user){
return;
}

const { error } =
await supabase
.from("vehicles")
.update({
status:"archived"
})
.eq("id",vehicleId)
.eq("seller_id",user.id);

if(error){

alert(error.message);
return;

}

location.reload();

};

window.activateVehicle =
async function(){

const vehicleId =
new URLSearchParams(
window.location.search
).get("id");

const user =
await getAuthUser();

if(!user){
return;
}

const { error } =
await supabase
.from("vehicles")
.update({
status:"active"
})
.eq("id",vehicleId)
.eq("seller_id",user.id);

if(error){

alert(error.message);
return;

}

location.reload();

};

window.updateEnquiryStatus =
async function(
enquiryId,
status
){

const { error } =
await supabase
.from("enquiries")
.update({
status
})
.eq(
"id",
enquiryId
);

if(error){

alert(error.message);
return;

}

};

window.updateFinanceStatus =
async function(
applicationId,
status
){

const { error } =
await supabase
.from("finance_applications")
.update({
status
})
.eq(
"id",
applicationId
);

if(error){

alert(error.message);
return;

}

};

window.addVehicleNote =
async function(
vehicleId
){

const input =
document.getElementById(
"vehicle_note_input"
);

if(!input){
return;
}

const note =
input.value.trim();

if(!note){
return;
}

const user =
await getAuthUser();

if(!user){
return;
}

const { error } =
await supabase
.from("vehicle_notes")
.insert({

vehicle_id:
vehicleId,

user_id:
user.id,

note

});

if(!error){

const {
error:activityError
}
=
await supabase
.from("vehicle_activity")
.insert({

vehicle_id:
vehicleId,

activity_type:
"note",

activity_text:
"Vehicle note added"

});

console.log(
"Activity Error:",
activityError
);

}

if(error){

alert(error.message);
return;

}

const params =
new URLSearchParams(
window.location.search
);

const currentVehicleId =
params.get("id");

const {
data:updatedVehicle,
error:reloadError
}
=
await supabase
.from("vehicles")
.select("*")
.eq("id",currentVehicleId)
.eq("seller_id",user.id)
.single();

if(reloadError){

alert(reloadError.message);
return;

}

await refreshManageVehicleWorkspace(updatedVehicle);

};

window.moveVehicleImageLeft =
async function(
vehicleId,
imageUrl
){

const {
data:user
}
=
await supabase.auth.getUser();

if(!user?.user){
return;
}

const {
data:vehicle,
error:loadError
}
=
await supabase
.from("vehicles")
.select("*")
.eq("id",vehicleId)
.eq("seller_id",user.user.id)
.single();

if(loadError){

alert(loadError.message);
return;

}

const images =
[...(vehicle.images || [])];

const index =
images.indexOf(imageUrl);

if(
index === -1 ||
index <= 0
){
return;
}

[
images[index - 1],
images[index]
]
=
[
images[index],
images[index - 1]
];

const {
error:updateError
}
=
await supabase
.from("vehicles")
.update({

images,
image_url:images[0] || null

})
.eq("id",vehicleId)
.eq("seller_id",user.user.id);

if(updateError){

alert(updateError.message);
return;

}

const {
data:updatedVehicle,
error:refreshError
}
=
await supabase
.from("vehicles")
.select("*")
.eq("id",vehicleId)
.eq("seller_id",user.user.id)
.single();

if(refreshError){

alert(refreshError.message);
return;

}

await refreshManageVehicleWorkspace(updatedVehicle, {
  includeActivity: true,
  includePromotion: true
});

};

window.moveVehicleImageRight =
async function(
vehicleId,
imageUrl
){

const {
data:user
}
=
await supabase.auth.getUser();

if(!user?.user){
return;
}

const {
data:vehicle,
error:loadError
}
=
await supabase
.from("vehicles")
.select("*")
.eq("id",vehicleId)
.eq("seller_id",user.user.id)
.single();

if(loadError){

alert(loadError.message);
return;

}

const images =
[...(vehicle.images || [])];

const index =
images.indexOf(imageUrl);

if(
index === -1 ||
index >= images.length - 1
){
return;
}

[
images[index],
images[index + 1]
]
=
[
images[index + 1],
images[index]
];

const {
error:updateError
}
=
await supabase
.from("vehicles")
.update({

images,
image_url:images[0] || null

})
.eq("id",vehicleId)
.eq("seller_id",user.user.id);

if(updateError){

alert(updateError.message);
return;

}

const {
data:updatedVehicle,
error:refreshError
}
=
await supabase
.from("vehicles")
.select("*")
.eq("id",vehicleId)
.eq("seller_id",user.user.id)
.single();

if(refreshError){

alert(refreshError.message);
return;

}

await refreshManageVehicleWorkspace(updatedVehicle, {
  includeActivity: true,
  includePromotion: true
});

};

/* Serialize the remaining read/modify/write image actions against
   uploads and each other so two stale image arrays cannot race. */
for(const actionName of [
  "setCoverImage",
  "deleteVehicleImage",
  "moveVehicleImageLeft",
  "moveVehicleImageRight"
]){
  const action = window[actionName];
  if(typeof action !== "function"){ continue; }
  window[actionName] = async (...args)=>{
    if(manageVehicleImageUploadInProgress){ return; }
    manageVehicleImageUploadInProgress = true;
    manageVehicleImageOperationBoot = manageVehicleBootSeq;
    try{
      return await action(...args);
    }finally{
      manageVehicleImageOperationBoot = null;
      manageVehicleImageUploadInProgress = false;
    }
  };
}

window.deleteVehicle =
async function(){

const confirmed =
confirm(
"This will permanently delete the vehicle. Continue?"
);

if(!confirmed){
return;
}

const vehicleId =
new URLSearchParams(
window.location.search
).get("id");

const user =
await getAuthUser();

if(!user){
return;
}

const { error } =
await supabase
.from("vehicles")
.delete()
.eq("id",vehicleId)
.eq("seller_id",user.id);

if(error){

alert(error.message);
return;

}

navigate("/dashboard");

};
