import { stripBase } from "./basePath.js";

const PENDING_AUTH_RETURN = "hufaPendingAuthReturn";

export function safeVehicleActionReturn(value){
  if(typeof value !== "string" || !value.startsWith("/" ) || value.startsWith("//")) return "";
  try{
    const url = new URL(value, window.location.origin);
    if(url.origin !== window.location.origin || stripBase(url.pathname) !== "/vehicle") return "";
    const id = url.searchParams.get("id");
    const action = url.searchParams.get("action");
    if(!id || !["message", "interest"].includes(action)) return "";
    return `/vehicle?id=${encodeURIComponent(id)}&action=${action}`;
  }catch(err){ return ""; }
}
export function rememberAuthReturn(value){
  const safe = safeVehicleActionReturn(value);
  if(!safe) return "";
  try{ sessionStorage.setItem(PENDING_AUTH_RETURN, safe); }catch(err){}
  return safe;
}

export function getAuthReturn(){
  const query = new URLSearchParams(window.location.search).get("returnTo");
  const safeQuery = safeVehicleActionReturn(query);
  if(safeQuery){ rememberAuthReturn(safeQuery); return safeQuery; }
  try{ return safeVehicleActionReturn(sessionStorage.getItem(PENDING_AUTH_RETURN)); }catch(err){ return ""; }
}

export function clearAuthReturn(){
  try{ sessionStorage.removeItem(PENDING_AUTH_RETURN); }catch(err){}
}
