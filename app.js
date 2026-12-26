"use strict";

const $ = id => document.getElementById(id);
const STORAGE_KEY = "grand-line-rdv-v2";
const IS_ANDROID = new URLSearchParams(location.search).get("android") === "1";
let nativeSavePending = null;
const MODES = { physical: "Présentiel", online: "En ligne", unknown: "À préciser" };
const FILTERS = new Set(["all", "future", "today", "past"]);
const PARIS = "Europe/Paris";
const dateFormatter = new Intl.DateTimeFormat("fr-FR", { timeZone: PARIS, year: "numeric", month: "2-digit", day: "2-digit" });
const timeFormatter = new Intl.DateTimeFormat("fr-FR", { timeZone: PARIS, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const formatLong = new Intl.DateTimeFormat("fr-FR", { timeZone: "UTC", weekday: "long", year: "numeric", month: "long", day: "numeric" });
const formatMonth = new Intl.DateTimeFormat("fr-FR", { timeZone: "UTC", month: "long", year: "numeric" });
const shortMonth = new Intl.DateTimeFormat("fr-FR", { timeZone: "UTC", month: "short" });

function todayKey() {
  const p = Object.fromEntries(dateFormatter.formatToParts(new Date()).map(x => [x.type, x.value]));
  return p.year + "-" + p.month + "-" + p.day;
}
function nowTime() { return timeFormatter.format(new Date()); }
function asDate(key) { return new Date(key + "T12:00:00Z"); }
function longDate(key) { return formatLong.format(asDate(key)); }
function cap(s) { return s ? s[0].toUpperCase() + s.slice(1) : ""; }
function timeLabel(r) {
  return r.start ? r.start.replace(":", "h") + (r.end ? " – " + r.end.replace(":", "h") : "") : "Heure non renseignée";
}
function validDate(v) {
  return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(asDate(v).getTime()) && asDate(v).toISOString().slice(0, 10) === v;
}
function validTime(v) { return typeof v === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v); }
function trim(value, max) { return typeof value === "string" ? value.trim().slice(0, max) : ""; }
function safeURL(value) {
  if (!value) return "";
  try {
    const u = new URL(value);
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : "";
  } catch { return ""; }
}
function safeImage(value) {
  if (typeof value !== "string") return "";
  if (/^assets\/[a-zA-Z0-9._-]+\.(?:png|jpe?g|webp|gif)$/i.test(value)) {
    const portable = window.RDV_EMBEDDED_ASSETS?.[value];
    return typeof portable === "string" && portable.startsWith("data:image/") ? safeImage(portable) : value;
  }
  if (value.length < 1500000 && /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(value)) return value;
  return "";
}
function newId() { return globalThis.crypto?.randomUUID?.() || "rdv-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10); }
function normalize(raw, seen = new Set()) {
  if (!raw || typeof raw !== "object") throw new Error("Un rendez-vous est invalide.");
  const title = trim(raw.title, 160);
  if (!title || !validDate(raw.date)) throw new Error("Chaque rendez-vous doit avoir un titre et une date valides.");
  const start = validTime(raw.start) ? raw.start : "";
  const end = validTime(raw.end) && start && raw.end > start ? raw.end : "";
  let id = trim(raw.id, 100);
  if (!/^[\w-]+$/.test(id) || seen.has(id)) id = newId();
  seen.add(id);
  const mode = Object.hasOwn(MODES, raw.mode) ? raw.mode : "unknown";
  return {
    id, title, date: raw.date, start, end, mode,
    place: trim(raw.place, 250),
    address: mode === "online" ? "" : trim(raw.address, 500),
    link: safeURL(trim(raw.link, 2000)),
    linkLabel: trim(raw.linkLabel, 100),
    notes: trim(raw.notes, 5000),
    image: safeImage(raw.image)
  };
}
function normalizeList(raw) {
  const list = Array.isArray(raw) ? raw : raw?.appointments;
  if (!Array.isArray(list) || list.length > 2000) throw new Error("Le fichier doit contenir une liste de 2 000 rendez-vous maximum.");
  const seen = new Set();
  return list.map(r => normalize(r, seen));
}
function initialData() {
  try { return normalizeList(window.RDV_DATA || []); }
  catch { return []; }
}
let localMode = false;
let storageProblem = false;
let appointments = initialData();
try {
  const stored = localStorage.getItem(STORAGE_KEY);
  if (stored !== null) {
    appointments = normalizeList(JSON.parse(stored));
    localMode = true;
  }
} catch {
  storageProblem = true;
}
let filter = "all";
let chosenDay = "";
let month = asDate(todayKey());
month.setUTCDate(1);
let selectedId = null;
let view = "list";
let editingId = null;
let editingImage = "";
let toastTimer;
let clockDay = todayKey();

function toast(message) {
  $("toast").textContent = message;
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $("toast").hidden = true; }, 4500);
}
// Browser: standard download. Android: native Storage Access Framework save dialog.
function download(name, content, mime) {
  if (IS_ANDROID) {
    if (!window.RDVAndroid || typeof window.RDVAndroid.postMessage !== "function") {
      toast("Mets à jour Android System WebView pour utiliser l’export dans l’application.");
      return Promise.resolve(false);
    }
    if (nativeSavePending) { toast("Un enregistrement est déjà en cours."); return Promise.resolve(false); }
    return new Promise(resolve => {
      nativeSavePending = resolve;
      window.RDVAndroid.onmessage = event => {
        if (!nativeSavePending) return;
        const finish = nativeSavePending; nativeSavePending = null;
        finish(event.data === "saved");
        if (event.data === "error") toast("Le fichier n’a pas pu être enregistré.");
      };
      try {
        window.RDVAndroid.postMessage(JSON.stringify({ type: "save", name, mime, content }));
      } catch {
        nativeSavePending = null; resolve(false); toast("Impossible d’ouvrir le sélecteur de fichiers.");
      }
    });
  }
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = document.createElement("a");
  a.href = url; a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return Promise.resolve(true);
}
function persist(next) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    toast("Enregistrement impossible. Vérifie le stockage du navigateur ou réduis la taille des images.");
    return false;
  }
  appointments = next; localMode = true; storageProblem = false;
  return true;
}
function setStorageLabel() {
  $("storage-label").textContent = storageProblem ? "Stockage local indisponible" : localMode ? "Modifications locales" : "Données du site";
}
function state(r, today = todayKey()) {
  if (r.date > today) return "future";
  if (r.date < today) return "past";
  return "today";
}
function statusLabel(s) { return { future: "À venir", today: "Aujourd’hui", past: "Passé" }[s]; }
function badge(el, r) {
  const s = state(r); el.className = "badge " + s; el.textContent = statusLabel(s);
}
function dateOrder(a, b) { return a.date.localeCompare(b.date) || (a.start || "99:99").localeCompare(b.start || "99:99") || a.title.localeCompare(b.title, "fr"); }
function ordered() {
  const today = todayKey(), active = appointments.filter(r => r.date >= today).sort(dateOrder);
  return active.concat(appointments.filter(r => r.date < today).sort((a,b) => dateOrder(b,a)));
}
function nextRdv() {
  const today = todayKey(), now = nowTime();
  return appointments.filter(r => r.date > today || (r.date === today && (!r.start || (r.end || r.start) >= now))).sort(dateOrder)[0];
}
function el(tag, className, value) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value !== undefined) node.textContent = value;
  return node;
}
function searchText(s) { return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(); }
function navigateTo(id) {
  if (!id) { if (location.hash !== "#rdv") location.hash = "#rdv"; else renderRoute(); return; }
  const h = "#rdv/" + encodeURIComponent(id);
  if (location.hash !== h) location.hash = h;
  else renderRoute();
}
function renderRoute() {
  const raw = location.hash.startsWith("#rdv/") ? location.hash.slice(5) : "";
  let id = "";
  try { id = decodeURIComponent(raw); } catch { /* malformed hash */ }
  view = raw ? "detail" : "list";
  if (view === "detail") selectedId = appointments.some(r => r.id === id) ? id : null;
  $("list-view").hidden = view !== "list";
  $("detail-view").hidden = view !== "detail";
  $("crumb").textContent = view === "list" ? "Mes rendez-vous" : "Fiche détaillée";
  document.querySelectorAll("[data-view]").forEach(b => {
    if (b.dataset.view === view) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  });
  renderAll();
  window.scrollTo({ top: 0, behavior: "instant" });
}
function renderHeader() {
  const today = todayKey(), date = asDate(today);
  $("today-label").textContent = longDate(today);
  $("hero-day").textContent = String(date.getUTCDate()).padStart(2, "0");
  $("hero-month").textContent = new Intl.DateTimeFormat("fr-FR", { timeZone: "UTC", month: "long" }).format(date);
  $("nav-count").textContent = appointments.length;
  setStorageLabel();
}
function renderStats() {
  $("stat-all").textContent = appointments.length;
  for (const f of ["future","today","past"]) $("stat-" + f).textContent = appointments.filter(r => state(r) === f).length;
  document.querySelectorAll("[data-filter]").forEach(b => {
    const active = b.dataset.filter === filter && !chosenDay;
    b.classList.toggle("selected", active);
    b.setAttribute("aria-pressed", String(active));
  });
  $("filter").value = filter;
}
function renderList() {
  const q = searchText($("search").value.trim());
  const rows = ordered().filter(r => (filter === "all" || state(r) === filter) && (!chosenDay || r.date === chosenDay) && (!q || searchText([r.title, r.place, r.address, r.notes, r.date, MODES[r.mode]].join(" ")).includes(q)));
  const list = $("appointment-list");
  list.replaceChildren();
  $("count-label").textContent = chosenDay ? cap(longDate(chosenDay)) + " · " + rows.length + " RDV" : rows.length + " rendez-vous" + (rows.length === 1 ? "" : " affichés");
  $("clear-day").hidden = !chosenDay;
  for (const r of rows) {
    const row = el("button", "appointment-row");
    row.type = "button";
    row.setAttribute("aria-label", r.title + ", " + longDate(r.date) + ", " + timeLabel(r) + ", ouvrir les détails");
    row.addEventListener("click", () => navigateTo(r.id));
    const date = asDate(r.date);
    const tile = el("span", "date-tile");
    tile.append(el("b", "", String(date.getUTCDate()).padStart(2,"0")), el("small", "", shortMonth.format(date)), el("span", "", String(date.getUTCFullYear())));
    const main = el("span", "appointment-main");
    const title = el("strong", "", r.title);
    const meta = el("span", "appointment-meta");
    meta.append(el("span","",timeLabel(r)), el("span","","·"), el("span","",MODES[r.mode]));
    main.append(title, meta);
    const end = el("span", "row-end");
    const status = el("span", "badge");
    badge(status,r);
    const chevron = el("span","chevron","›"); chevron.setAttribute("aria-hidden","true");
    end.append(status,chevron);
    row.append(tile,main,end); list.append(row);
  }
  $("empty").hidden = rows.length > 0;
  $("empty-text").textContent = appointments.length ? "Aucun résultat pour les filtres sélectionnés." : "Crée ton premier rendez-vous pour commencer ton agenda.";
  $("empty-action").textContent = appointments.length ? "Voir tous les RDV" : "Nouveau RDV";
}
function renderCalendar() {
  const grid = $("calendar-grid");
  grid.replaceChildren();
  $("calendar-month").textContent = formatMonth.format(month);
  for (const name of ["Lun","Mar","Mer","Jeu","Ven","Sam","Dim"]) grid.append(el("span","weekday",name));
  const offset = (month.getUTCDay() + 6) % 7;
  for (let i = 0; i < offset; i++) grid.append(el("span"));
  const y = month.getUTCFullYear(), m = month.getUTCMonth();
  const total = new Date(Date.UTC(y,m+1,0)).getUTCDate();
  const today = todayKey();
  for (let i=1;i<=total;i++) {
    const date = new Date(Date.UTC(y,m,i,12)).toISOString().slice(0,10);
    const count = appointments.filter(r => r.date === date).length;
    const b = el("button","day",String(i));
    b.type = "button";
    b.classList.toggle("current",date===today);
    b.classList.toggle("selected",date===chosenDay);
    b.classList.toggle("has-rdv",count>0);
    b.setAttribute("aria-label",longDate(date) + (count ? ", " + count + " rendez-vous" : ""));
    b.setAttribute("aria-pressed",String(date===chosenDay));
    if (date === today) b.setAttribute("aria-current","date");
    b.onclick = () => { chosenDay = chosenDay === date ? "" : date; filter = "all"; renderStats(); renderList(); renderCalendar(); };
    grid.append(b);
  }
  const next = nextRdv(), target = $("next-appointment");
  target.replaceChildren();
  if (!next) target.textContent = "Aucun rendez-vous à venir.";
  else {
    const b = el("button","next-link",next.title);
    b.onclick = () => navigateTo(next.id);
    target.append(b, el("p","",cap(longDate(next.date)) + " · " + timeLabel(next)));
  }
}
function setLink(node, url, title) {
  node.replaceChildren();
  if (url) {
    const a = el("a","",title || "Ouvrir le lien");
    a.href=url; a.target="_blank"; a.rel="noopener noreferrer"; node.append(a);
  } else node.textContent="Non renseigné";
}
function renderDetail() {
  const r = appointments.find(r => r.id === selectedId);
  $("detail-empty").hidden = Boolean(r);
  $("detail-content").hidden = !r;
  if (!r) return;
  badge($("detail-status"),r);
  $("detail-title").textContent=r.title;
  $("detail-lead").textContent=cap(longDate(r.date))+" · "+timeLabel(r);
  $("detail-date").textContent=cap(longDate(r.date));
  $("detail-time").textContent=timeLabel(r);
  $("detail-mode").textContent=MODES[r.mode];
  $("detail-place").textContent=r.place || "Non renseigné";
  $("detail-address").textContent=r.mode === "online" ? "Sans adresse physique" : r.address || "Non renseignée";
  setLink($("detail-link"),r.link,r.linkLabel);
  $("detail-notes").textContent=r.notes || "Aucune note pour ce rendez-vous.";
  $("reference-panel").hidden = !r.image;
  const image = $("detail-image"), ref = $("open-reference");
  if (r.image) {
    image.src = r.image;
    const show = () => {
      $("image-full").src = r.image;
      $("image-dialog").showModal();
    };
    image.onclick = show;
    ref.onclick = show;
  } else {
    image.removeAttribute("src");
    image.onclick = null;
    ref.onclick = null;
  }
  const preview=$("map-preview"), prevFrame=preview.querySelector("iframe");
  if (prevFrame) prevFrame.remove();
  $("map-empty").hidden=false;
  $("map-link").hidden=true; $("online-link").hidden=true; $("load-map").hidden=true;
  $("map-link").removeAttribute("href"); $("online-link").removeAttribute("href");
  $("map-address").textContent="";
  if (r.mode === "online") {
    $("map-subtitle").textContent="Rendez-vous à distance";
    $("map-title").textContent="Rendez-vous en ligne";
    $("map-text").textContent="Aucune adresse physique : utilise le lien du rendez-vous.";
    $("map-address").textContent=r.place || "Plateforme non renseignée";
    if (r.link) { $("online-link").href=r.link; $("online-link").textContent=r.linkLabel || "Ouvrir le lien"; $("online-link").hidden=false; }
  } else if (r.address) {
    $("map-subtitle").textContent="Adresse du rendez-vous";
    $("map-title").textContent="Carte interactive";
    $("map-text").textContent="Charge Google Maps pour visualiser le lieu. Une connexion Internet est nécessaire.";
    $("map-address").textContent=[r.place,r.address].filter(Boolean).join(" · ");
    $("map-link").href="https://www.google.com/maps/search/?api=1&query="+encodeURIComponent(r.address);
    $("map-link").hidden=false;
    $("load-map").hidden=false;
    $("load-map").onclick=()=>{
      const frame=el("iframe");
      frame.title="Carte de "+r.address;
      frame.src="https://maps.google.com/maps?q="+encodeURIComponent(r.address)+"&output=embed";
      frame.referrerPolicy="no-referrer";
      frame.loading="lazy";
      $("map-empty").hidden=true;
      preview.append(frame);
    };
  } else {
    $("map-subtitle").textContent="Adresse non renseignée";
    $("map-title").textContent="Carte indisponible";
    $("map-text").textContent="Ajoute une adresse dans la fiche pour afficher une carte.";
    $("map-address").textContent=r.place || "";
  }
}
function renderAll() {
  renderHeader(); renderStats(); renderList(); renderCalendar();
  if (view==="detail") renderDetail();
}
function clearFilters() {
  filter="all"; chosenDay=""; $("search").value=""; renderStats(); renderList(); renderCalendar();
}
function selectFilter(f) {
  filter=FILTERS.has(f)?f:"all"; chosenDay=""; renderStats(); renderList(); renderCalendar();
}
function updateAddressField() {
  $("address-field").hidden = $("f-mode").value === "online";
}
function openForm(id = null) {
  const r = appointments.find(a=>a.id===id);
  editingId=r?.id || null;
  editingImage=r?.image || "";
  $("rdv-form").reset();
  $("form-title").textContent=r?"Modifier le rendez-vous":"Nouveau rendez-vous";
  $("f-title").value=r?.title || "";
  $("f-date").value=r?.date || chosenDay || todayKey();
  $("f-start").value=r?.start || "";
  $("f-end").value=r?.end || "";
  $("f-mode").value=r?.mode || "unknown";
  $("f-place").value=r?.place || "";
  $("f-address").value=r?.address || "";
  $("f-link").value=r?.link || "";
  $("f-link-label").value=r?.linkLabel || "";
  $("f-notes").value=r?.notes || "";
  $("f-image").value="";
  $("existing-image").hidden=!editingImage;
  $("form-error").textContent="";
  $("form-submit").disabled=false;
  updateAddressField();
  $("edit-dialog").showModal();
  $("f-title").focus();
}
function fileToImage(file) {
  return new Promise((resolve,reject)=>{
    if (!file) return resolve("");
    if (file.size>1024*1024 || !/^image\/(png|jpeg|webp|gif)$/.test(file.type)) return reject(new Error("Choisis une image PNG, JPG, WebP ou GIF de 1 Mo maximum."));
    const reader=new FileReader();
    reader.onerror=()=>reject(new Error("L’image n’a pas pu être lue."));
    reader.onload=()=>{ const result=safeImage(reader.result); result?resolve(result):reject(new Error("Image non valide.")); };
    reader.readAsDataURL(file);
  });
}
$("rdv-form").addEventListener("submit",async e=>{
  e.preventDefault();
  $("form-error").textContent="";
  $("form-submit").disabled=true;
  try {
    const start=$("f-start").value,end=$("f-end").value, link=$("f-link").value.trim();
    if (end && (!start || end <= start)) throw new Error("L’heure de fin doit être après l’heure de début.");
    if (link && !safeURL(link)) throw new Error("Le lien doit commencer par https:// ou http://.");
    const file=$("f-image").files[0];
    const image=file?await fileToImage(file):editingImage;
    const r=normalize({
      id:editingId||newId(),title:$("f-title").value,date:$("f-date").value,start,end,mode:$("f-mode").value,
      place:$("f-place").value,address:$("f-address").value,link,linkLabel:$("f-link-label").value,notes:$("f-notes").value,image
    });
    const updated=editingId?appointments.map(a=>a.id===editingId?r:a):[...appointments,r];
    if (!persist(updated)) throw new Error("Impossible d’enregistrer ce rendez-vous dans le navigateur.");
    $("edit-dialog").close();
    toast(editingId?"Rendez-vous modifié.":"Rendez-vous ajouté.");
    selectedId=r.id; navigateTo(r.id);
  } catch(err) { $("form-error").textContent=err.message || "Une erreur est survenue."; }
  finally { $("form-submit").disabled=false; }
});
$("delete").onclick=()=>{
  const r=appointments.find(a=>a.id===selectedId);
  if (!r || !confirm("Supprimer définitivement « "+r.title+" » de tes données locales ?")) return;
  if (persist(appointments.filter(a=>a.id!==r.id))) { selectedId=null; navigateTo(null); toast("Rendez-vous supprimé."); }
};
$("remove-image").onclick=()=>{editingImage="";$("existing-image").hidden=true;};
$("f-mode").onchange=updateAddressField;
$("add").onclick=()=>openForm();
$("detail-add").onclick=()=>openForm();
$("edit").onclick=()=>openForm(selectedId);
$("back").onclick=()=>navigateTo(null);
$("manage").onclick=()=>$("data-dialog").showModal();
document.querySelectorAll(".close-dialog").forEach(b=>b.onclick=()=>b.closest("dialog").close());
document.querySelectorAll("[data-view]").forEach(b=>b.onclick=()=>{
  if (b.dataset.view==="list") navigateTo(null);
  else navigateTo(appointments.some(r=>r.id===selectedId)?selectedId:ordered()[0]?.id || "aucun");
});
document.querySelectorAll("[data-filter]").forEach(b=>b.onclick=()=>{selectFilter(b.dataset.filter);});
$("search").oninput=renderList;
$("filter").onchange=()=>selectFilter($("filter").value);
$("clear-day").onclick=()=>{chosenDay="";renderStats();renderList();renderCalendar();};
$("empty-action").onclick=()=>appointments.length?clearFilters():openForm();
$("prev-month").onclick=()=>{month.setUTCMonth(month.getUTCMonth()-1);renderCalendar();};
$("next-month").onclick=()=>{month.setUTCMonth(month.getUTCMonth()+1);renderCalendar();};
$("calendar-today").onclick=()=>{month=asDate(todayKey());month.setUTCDate(1);chosenDay=todayKey();filter="all";renderStats();renderList();renderCalendar();};

$("export-json").onclick=async()=>{
  if (await download("mes-rdv-sauvegarde.json",JSON.stringify({ version:2,appointments },null,2),"application/json")) {
    toast(IS_ANDROID ? "Sauvegarde JSON enregistrée." : "Sauvegarde JSON téléchargée.");
  }
};
$("import-json").onclick=()=>$("import-file").click();
$("import-file").onchange=async()=>{
  const file=$("import-file").files[0];
  if (!file) return;
  try {
    if (file.size>12*1024*1024) throw new Error("Fichier trop volumineux.");
    const list=normalizeList(JSON.parse(await file.text()));
    if (confirm("Importer "+list.length+" rendez-vous et remplacer la liste locale actuelle ?") && persist(list)) {
      $("data-dialog").close();selectedId=null;clearFilters();navigateTo(null);toast("Sauvegarde importée.");
    }
  } catch(err) { alert("Import impossible : "+err.message); }
  finally { $("import-file").value=""; }
};
$("export-site").onclick=async()=>{
  if (!confirm("Les rendez-vous de ce fichier seront accessibles publiquement si tu le publies sur GitHub Pages. Vérifie qu’il ne contient aucune donnée sensible. Exporter le fichier ?")) return;
  const payload=JSON.stringify(appointments,null,2).replace(/</g,"\\u003c");
  if (await download("rdv-data.js","/* Données publiées : ne pas inclure de données sensibles. */\nwindow.RDV_DATA = "+payload+";\n","text/javascript")) {
    toast("rdv-data.js enregistré. Remplace-le dans ton dépôt GitHub.");
  }
};
$("reset-data").onclick=()=>{
  if (!confirm("Effacer les modifications locales et recharger les données publiées ? Fais une sauvegarde JSON si nécessaire.")) return;
  try {
    localStorage.removeItem(STORAGE_KEY);
    appointments=initialData();localMode=false;storageProblem=false;selectedId=null;
    $("data-dialog").close();clearFilters();navigateTo(null);toast("Données de départ restaurées.");
  } catch { toast("Impossible d’effacer les données locales."); }
};
if (IS_ANDROID) {
  document.addEventListener("click", e => {
    const a = e.target.closest?.('a[target="_blank"]');
    if (!a || !safeURL(a.href)) return;
    if (window.RDVAndroid && typeof window.RDVAndroid.postMessage === "function") {
      e.preventDefault();
      window.RDVAndroid.postMessage(JSON.stringify({type:"open", url:a.href}));
    } else {
      a.target = "_self";
    }
  });
}
window.addEventListener("hashchange",renderRoute);
window.addEventListener("storage",e=>{
  if(e.key!==STORAGE_KEY)return;
  try {appointments=e.newValue===null?initialData():normalizeList(JSON.parse(e.newValue));localMode=e.newValue!==null;storageProblem=false;renderAll();}
  catch {toast("Une autre fenêtre a modifié les données, mais leur format est invalide.");}
});
setInterval(()=>{
  const today=todayKey();
  if(today!==clockDay){clockDay=today;renderAll();}
  else if(view==="list")renderCalendar();
},60000);
renderRoute();
if (storageProblem) toast("Données locales non accessibles. Les rendez-vous du site sont affichés.");
