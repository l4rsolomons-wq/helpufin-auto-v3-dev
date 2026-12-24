function positionToasts(){
  let offset = window.innerWidth <= 480 ? 12 : 24;
  const boxes = Array.from(document.querySelectorAll('.toast'));
  boxes.reverse().forEach(box=>{
    box.style.bottom = `${offset}px`;
    offset += box.offsetHeight + 10;
  });
}

function existingToast(key){
  return Array.from(document.querySelectorAll('.toast[data-hufa-toast-key]'))
    .find(box=>box.dataset.hufaToastKey === key && box.dataset.dismissed !== 'true');
}

/* Presentation-only HTML escaping for shared feedback components */
function escapeUiText(value){
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const TONE_ICONS = {
  success: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 4.5 4.5L19 7"/></svg>',
  error: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v4.5"/><path d="M12 16.2h.01"/></svg>',
  warning: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 9v4.5"/><path d="M12 17h.01"/><path d="M10.3 3.9 2.8 17a2 2 0 0 0 1.7 3h15a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/></svg>',
  info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 8h.01"/></svg>'
};

export function toast(msg){
const key = `message:${String(msg)}`;
const existing = existingToast(key);
if(existing) return existing;
const tone = /failed|could not|couldn't|error|something went wrong|not found|unavailable|cannot|not allowed/i.test(String(msg)) ? 'error' : /please|only|limited|login|sign in/i.test(String(msg)) ? 'warning' : 'success';
const box = document.createElement("div");
box.className = "toast";
box.dataset.hufaToastKey = key;
box.dataset.tone = tone;
box.setAttribute("role", "status");
box.setAttribute("aria-live", "polite");
box.setAttribute("aria-atomic", "true");

box.innerHTML = `
<div class="hufa-toast-inner">
  <span class="hufa-toast-icon" aria-hidden="true">${TONE_ICONS[tone] || TONE_ICONS.info}</span>
  <div class="hufa-toast-copy">${escapeUiText(msg)}</div>
  <button type="button" class="hufa-toast-close" aria-label="Dismiss notification">&times;</button>
</div>
`;

document.body.appendChild(box);
const dismiss = () => {
  if(box.dataset.dismissed) return;
  box.dataset.dismissed = 'true';
  box.classList.remove("show");
  setTimeout(()=>{
    box.remove();
    positionToasts();
  },300);
};
box.querySelector('.hufa-toast-close').addEventListener('click', dismiss);
positionToasts();

requestAnimationFrame(()=>{

box.classList.add("show");

});

setTimeout(()=>dismiss,5500);
return box;
}

export function toastSuccess(title, description){
  const key = `success:${String(title)}:${String(description)}`;
  const existing = existingToast(key);
  if(existing) return existing;
  const box = document.createElement("div");
  box.className = "toast toast-hufa-success";
  box.dataset.hufaToastKey = key;
  box.setAttribute("role", "status");
  box.setAttribute("aria-live", "polite");
  box.setAttribute("aria-atomic", "true");

  const icon = document.createElement("span");
  icon.className = "toast-success-icon";
  icon.setAttribute("aria-hidden", "true");
  icon.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 4 4L19 6"/></svg>`;

  const copy = document.createElement("span");
  copy.className = "toast-success-copy";
  const heading = document.createElement("strong");
  heading.textContent = title;
  const supporting = document.createElement("span");
  supporting.textContent = description;
  copy.append(heading, supporting);

  const close = document.createElement("button");
  close.type = "button";
  close.className = "toast-success-close";
  close.setAttribute("aria-label", "Dismiss notification");
  close.textContent = "×";

  box.append(icon, copy, close);
  document.body.appendChild(box);
  const dismiss = () => {
    if(box.dataset.dismissed) return;
    box.dataset.dismissed = "true";
    box.classList.remove("show");
    setTimeout(() => {
      box.remove();
      positionToasts();
    }, 320);
  };
  close.addEventListener("click", dismiss);
  requestAnimationFrame(() => box.classList.add("show"));
  setTimeout(dismiss, 4000);
  return box;
}



/* ========================== */
/* 🔥 MODAL */
/* ========================== */

let modalReturnFocus = null;
let modalKeysBound = false;

function modalFocusable(modal){
  return Array.from(modal.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'))
    .filter(el=>el.getClientRects().length && getComputedStyle(el).visibility !== "hidden");
}

function handleModalKeys(event){
  const modal = document.getElementById("modal");
  if(!modal || modal.classList.contains("hidden")) return;
  if(event.key === "Escape"){
    event.preventDefault();
    closeModal();
    return;
  }
  if(event.key !== "Tab") return;
  const focusable = modalFocusable(modal);
  if(!focusable.length){
    event.preventDefault();
    modal.querySelector('.modal-box')?.focus();
    return;
  }
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if(event.shiftKey && (document.activeElement === first || !modal.contains(document.activeElement))){
    event.preventDefault();
    last.focus();
  }else if(!event.shiftKey && (document.activeElement === last || !modal.contains(document.activeElement))){
    event.preventDefault();
    first.focus();
  }
}

export function showModal(html){
  const modal = document.getElementById("modal");
  if(!modal) return;
  if(modal.classList.contains("hidden")) modalReturnFocus = document.activeElement;
  modal.innerHTML = html;
  modal.classList.remove("hidden");
  modal.removeAttribute("aria-hidden");
  modal.setAttribute("role", "dialog");
  modal.setAttribute("aria-modal", "true");
  document.body.classList.add("hufa-modal-open");

  const box = modal.querySelector('.modal-box');
  const heading = modal.querySelector('[data-modal-title],h1,h2,h3');
  if(heading){
    if(!heading.id) heading.id = "hufa-modal-title";
    modal.setAttribute("aria-labelledby", heading.id);
    modal.removeAttribute("aria-label");
  }else{
    modal.removeAttribute("aria-labelledby");
    modal.setAttribute("aria-label", "Dialog");
  }
  if(box && !box.hasAttribute('tabindex')) box.setAttribute('tabindex','-1');
  if(!modalKeysBound){
    modalKeysBound = true;
    document.addEventListener('keydown', handleModalKeys);
  }
  const target = modal.querySelector('[autofocus]') || modalFocusable(modal)[0] || box;
  requestAnimationFrame(()=>{ if(!modal.classList.contains('hidden')) target?.focus({preventScroll:true}); });
}

export function closeModal(){
  const modal = document.getElementById("modal");
  if(!modal || modal.classList.contains("hidden")) return;
  modal.classList.add("hidden");
  modal.setAttribute("aria-hidden", "true");
  document.body.classList.remove("hufa-modal-open");
  if(modalReturnFocus?.isConnected) modalReturnFocus.focus({preventScroll:true});
  modalReturnFocus = null;
  modal.dispatchEvent(new CustomEvent("hufaModalClosed"));
}

/* ========================== */
/* 🔥 CONFIRMATION DIALOG
   Shared promise-based confirm for destructive or consequential
   actions. Presentation only — callers keep full control of what
   happens after the user chooses. */
/* ========================== */

export function confirmDialog({ title = "Are you sure?", message = "", confirmLabel = "Confirm", cancelLabel = "Cancel", tone = "danger" } = {}){

  return new Promise((resolve)=>{
    let settled = false;
    const finish = (value)=>{
      if(settled) return;
      settled = true;
      modal?.removeEventListener("hufaModalClosed", onClose);
      resolve(value);
    };
    const modal = document.getElementById("modal");
    const onClose = ()=>finish(false);

    const icon = tone === "danger"
      ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 9v4.5"/><path d="M12 17h.01"/><path d="M10.3 3.9 2.8 17a2 2 0 0 0 1.7 3h15a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/></svg>'
      : TONE_ICONS.info;

    showModal(`
      <div class="modal-box" style="max-width:420px;">
        <div class="hufa-confirm-icon" aria-hidden="true">${icon}</div>
        <h2 id="hufaConfirmTitle" class="hufa-confirm-title">${escapeUiText(title)}</h2>
        <p class="hufa-confirm-message">${escapeUiText(message)}</p>
        <div class="hufa-confirm-actions">
          <button id="hufaConfirmCancel" type="button" class="btn btn-clean w-full">${escapeUiText(cancelLabel)}</button>
          <button id="hufaConfirmOk" type="button" class="btn ${tone === 'danger' ? 'hufa-btn-danger' : 'btn-gold'} w-full">${escapeUiText(confirmLabel)}</button>
        </div>
      </div>
    `);

    const live = document.getElementById("modal");
    live?.addEventListener("hufaModalClosed", onClose, { once:true });

    document.getElementById("hufaConfirmOk")?.addEventListener("click", ()=>{ closeModal(); finish(true); });
    document.getElementById("hufaConfirmCancel")?.addEventListener("click", ()=>{ closeModal(); finish(false); });
  });

}

/* ========================== */
/* 🔥 BUTTON LOADING STATE
   Shared spinner state for form submissions and slow actions.
   Presentation only — callers decide when to start/stop. */
/* ========================== */

export function setButtonLoading(button, loading){
  if(!button) return;
  if(loading){
    if(!button.dataset.hufaBtnLabel) button.dataset.hufaBtnLabel = button.innerHTML;
    button.classList.add("hufa-btn-loading");
    button.setAttribute("aria-busy", "true");
    button.disabled = true;
  }else{
    button.classList.remove("hufa-btn-loading");
    button.removeAttribute("aria-busy");
    button.disabled = false;
  }
}

/* ========================== */
/* 🔥 GUEST LIMIT MESSAGE
   Shared HUFA-style notice shown when a GUEST reaches the
   save / compare limit. Never redirects the user away from
   the page; offers Sign In / Create Account / Cancel. */
/* ========================== */

export function showGuestLimitModal(kind = "save"){

const isCompare =
kind === "compare";

const limit =
isCompare ? GUEST_COMPARE_LIMIT : GUEST_SAVE_LIMIT;

const title =
isCompare
? "Guest Compare Limit Reached"
: "Guest Save Limit Reached";

const verb =
isCompare ? "compare" : "save";

showModal(`

<div class="modal-box text-center space-y-3" style="max-width:420px;">

  <div
  class="hufa-confirm-icon"
  style="background:var(--hufa-blue-tint);color:var(--hufa-blue-deep);"
  aria-hidden="true"
  >

    <svg
    width="26"
    height="26"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    >
      <path d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-4-7 4V5z"/>
    </svg>

  </div>

  <h2 id="hufaGuestLimitTitle" class="hufa-confirm-title">
    ${title}
  </h2>

  <p class="hufa-confirm-message">
    You can ${verb} up to ${limit} vehicles as a guest.
    Sign in or create a free account to ${verb} more vehicles.
  </p>

  <div class="hufa-confirm-actions">

    <button
      id="guestLimitSignIn"
      type="button"
      class="btn btn-gold w-full"
    >
      Sign In
    </button>

    <button
      id="guestLimitSignUp"
      type="button"
      class="btn btn-dark w-full"
    >
      Create Account
    </button>

    <button
      id="guestLimitCancel"
      type="button"
      class="btn btn-clean w-full"
    >
      Cancel
    </button>

  </div>

</div>

`);

const go = (path)=>{

  closeModal();

  if(typeof window.navigate === "function"){
    window.navigate(path);
    return;
  }

  window.location.href = path;

};

const signIn =
document.getElementById("guestLimitSignIn");

if(signIn){
  signIn.onclick = () => go("/login");
}

const signUp =
document.getElementById("guestLimitSignUp");

if(signUp){
  signUp.onclick = () => go("/signup");
}

const cancel =
document.getElementById("guestLimitCancel");

if(cancel){
  cancel.onclick = () => closeModal();
}

}



/* ========================== */
/* 🔥 SKELETON (UPGRADED) */
/* ========================== */

export function skeleton(n = 6){
  let html = "";

  for(let i = 0; i < n; i++){
    html += `
      <div class="skeleton-card" aria-hidden="true">
        <div class="skeleton-image hufa-skeleton-media"></div>
        <div class="hufa-skeleton-body">
          <div class="skeleton-shimmer h-4 w-3/4 rounded-md"></div>
          <div class="skeleton-shimmer h-5 w-1/2 rounded-md"></div>
          <div class="skeleton-shimmer h-3 w-2/3 rounded"></div>
          <div class="hufa-skeleton-specs">
            <div class="skeleton-shimmer h-12 rounded-lg"></div>
            <div class="skeleton-shimmer h-12 rounded-lg"></div>
            <div class="skeleton-shimmer h-12 rounded-lg"></div>
          </div>
          <div class="hufa-skeleton-cta skeleton-shimmer"></div>
        </div>
      </div>
    `;
  }

  return html;
}



/* ========================== */
/* 🔥 PAGINATION (IMPROVED UX) */
/* ========================== */

export function pager(page,total,cb){

let html="";

for(let i=1;i<=total;i++){

html+=`

<button
class="pageBtn ${i===page ? 'active' : ''}"
data-page="${i}"
${i===page ? 'aria-current="page"' : ''}
aria-label="Go to page ${i}"
>
${i}
</button>

`;

}

setTimeout(()=>{

document
.querySelectorAll(".pageBtn")
.forEach(b=>{

b.onclick=()=>{

cb(
parseInt(
b.dataset.page
)
);

};

});

});

return html;

}



/* ========================== */
/* 🔥 CAROUSEL */
/* ========================== */

export function carousel(images){

let i=0;

function show(){

document.getElementById(
"carImg"
).src = images[i];

}

window.nextImg=function(){

i++;
if(i>=images.length) i=0;

show();

}

window.prevImg=function(){

i--;
if(i<0) i=images.length-1;

show();

}

setTimeout(show);

}



/* ========================== */
/* 🔥 IMAGE MODAL */
/* ========================== */

export function openImage(src){
  showModal(`
    <div class="modal-box">
      <h2 class="sr-only">Image viewer</h2>
      <img src="${src}" class="max-w-full" alt="Vehicle image">
      <div class="hufa-image-caption">
        <p>Vehicle gallery image</p>
        <button id="hufa-image-modal-close" type="button" class="btn btn-dark">Close</button>
      </div>
    </div>
  `);
  document.getElementById('hufa-image-modal-close')?.addEventListener('click', closeModal);
}



/* ========================== */
/* 🔥 REVEAL ANIMATION */
/* ========================== */

export function revealInit(){

const items =
document.querySelectorAll(".reveal");

function show(){

const h =
window.innerHeight;

items.forEach(el=>{

const top =
el.getBoundingClientRect().top;

if(top < h-50){

el.classList.add("show");

}

});

}

window.addEventListener(
"scroll",
show
);

show();

}

/* ========================== */
/* 🔥 GLOBAL COMPARE SYSTEM
   Comparison data is OWNER-SCOPED:
   - Guests           → localStorage key "hufa_guest_compare_vehicles"
     (browser-side only, capped at GUEST_COMPARE_LIMIT). This is the
     SAME UI/data path as signed-in users, just a different key.
   - Logged-in users  → localStorage key "compare_<userId>"
   The legacy shared "compare" key is never read or displayed, so a
   visitor can never see a previous user's list.
   ========================== */

import { getAuthUser } from "./api.js";

import {
  GUEST_COMPARE_KEY,
  GUEST_COMPARE_LIMIT
} from "./guestStore.js";

/* Current compare-list owner: "guest" or a Supabase user id */
let compareOwner = "guest";

/* Existing authenticated compare cap (unchanged). */
const MAX_COMPARE = 2;

function compareKey(){

  /* Owner-scoped storage:
     - Guests          → their own browser-side guest key (never a
       previous user's list, and never the legacy shared "compare").
     - Signed-in users → the existing "compare_<userId>" key. */
  return compareOwner === "guest"
    ? GUEST_COMPARE_KEY
    : `compare_${compareOwner}`;

}

/* The active cap for the current owner. Guests use the centralised
   guest limit; authenticated users keep the existing cap. */
function compareLimit(){

  return compareOwner === "guest"
    ? GUEST_COMPARE_LIMIT
    : MAX_COMPARE;

}

/* Read a compare list straight from storage (no owner logic). */
function readCompareKey(key){

  try{

    const parsed = JSON.parse(
      localStorage.getItem(key) || "[]"
    );

    return Array.isArray(parsed) ? parsed.filter(Boolean) : [];

  }catch(e){

    return [];

  }

}

/* Sync the owner with the authenticated user.
   Runs on load and whenever auth state changes. */
export async function syncCompareOwner(){

  let nextOwner = "guest";

  try{

    const user = await getAuthUser();

    if(user?.id) nextOwner = user.id;

  }catch(e){

    nextOwner = "guest";

  }

  if(nextOwner === compareOwner) return;

  const previousOwner = compareOwner;

  /* SIGN-IN TRANSITION — preserve guest compare selections.
     Merge the guest list into the new user's list (deduped and
     capped) then clear the guest key. No duplicate entries and no
     change to the authenticated storage design. */
  if(previousOwner === "guest" && nextOwner !== "guest"){

    try{

      const guestList = readCompareKey(GUEST_COMPARE_KEY);

      if(guestList.length){

        const userKey = `compare_${nextOwner}`;

        const merged =
          [...new Set([...readCompareKey(userKey), ...guestList])]
          .slice(0, MAX_COMPARE);

        localStorage.setItem(
          userKey,
          JSON.stringify(merged)
        );

        localStorage.removeItem(GUEST_COMPARE_KEY);

      }

    }catch(e){

      /* storage unavailable — ignore */

    }

  }

  compareOwner = nextOwner;

  /* Reload every compare-driven UI with the correct owner's list */
  window.dispatchEvent(new Event("compareUpdated"));

}

syncCompareOwner();

window.addEventListener("authChanged", syncCompareOwner);

export function getCompare(){

  const key = compareKey();

  /* Normalize legacy/oversized lists to the active owner's
     maximum (guest limit or the existing authenticated cap),
     preserving the first entries. */
  return readCompareKey(key).slice(0, compareLimit());

}



export function setCompare(compare){

  const key = compareKey();

  /* Hard cap: never store more than the active owner's maximum */
  localStorage.setItem(
    key,
    JSON.stringify(
      (Array.isArray(compare) ? compare : [])
      .slice(0, compareLimit())
    )
  );

  window.dispatchEvent(
    new Event("compareUpdated")
  );

}



export function inCompare(id){

  const compare = getCompare();

  return compare.includes(id);

}



export function toggleCompare(id){

  let compare = getCompare();

  if(compare.includes(id)){

    compare = compare.filter(v=>v!==id);

    setCompare(compare);

    toast("Removed from compare");

    return false;

  }

  if(compare.length >= compareLimit()){

    /* Compare limit reached. Blocks only NEW additions — removing an
       already-compared vehicle (handled above) still works.
       Guests get the dedicated HUFA guest-limit message; signed-in
       users keep the existing notice. */
    if(compareOwner === "guest"){

      showGuestLimitModal("compare");

    }else{

      toast("Compare is limited to 2 vehicles.");

    }

    return false;

  }

  compare.push(id);

  setCompare(compare);

  toast("Added to compare");

  return true;

}



export function clearCompare(){

  /* Clears ONLY the current owner's list (guest key or user key) */
  const key = compareKey();

  try{
    localStorage.removeItem(key);
  }catch(e){
    /* ignore */
  }

  window.dispatchEvent(
    new Event("compareUpdated")
  );

}


/* ========================== */
/* 🔥 COMPARE HELPERS */
/* ========================== */

window.goComparePage = function(){

if(window.navigate){
window.navigate("/compare");
return;
}

window.location.href =
"/compare";

};

/* ========================== */
/* 🔥 COMPARE BUTTON UI */
/* ========================== */

export function compareButton(vehicleId){

const active =
inCompare(vehicleId);

return `

<button
onclick="event.stopPropagation();toggleVehicleCompare('${vehicleId}')"
class="
compare-card-btn
${active ? 'active' : ''}
"
>

<span class="
material-symbols-outlined
text-[18px]
">

balance

</span>

${active ? 'Added' : 'Compare'}

</button>

`;

}

/* ========================== */
/* 🔥 TOGGLE BUTTON HANDLER */
/* ========================== */

window.toggleVehicleCompare =
function(vehicleId){

toggleCompare(vehicleId);


setTimeout(()=>{

document
.querySelectorAll(
".compare-card-btn"
)
.forEach(btn=>{

btn.classList.remove(
"active"
);

});

const compare =
getCompare();

compare.forEach(id=>{

document
.querySelectorAll(
`[onclick*="${id}"]`
)
.forEach(btn=>{

btn.classList.add(
"active"
);

});

});

},50);

};

