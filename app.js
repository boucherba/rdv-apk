"use strict";

const $ = id => document.getElementById(id);
const STORAGE_KEY = "grand-line-rdv-v2";
const IS_ANDROID = new URLSearchParams(location.search).get("android") === "1";
let nativeSavePending = null;
const MODES = { physical: "Présentiel", online: "En ligne", unknown: "À préciser" };
const FILTERS = new Set(["all", "future", "ongoing", "past", "untimed"]);
const PERIODS = new Set(["all", "today", "tomorrow", "week", "custom"]);
const PARIS = "Europe/Paris";
const dateFormatter = new Intl.DateTimeFormat("fr-FR", { timeZone: PARIS, year: "numeric", month: "2-digit", day: "2-digit" });
const timeFormatter = new Intl.DateTimeFormat("fr-FR", { timeZone: PARIS, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const clockFormatter = new Intl.DateTimeFormat("fr-FR", { timeZone: PARIS, hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
const parisWallFormatter = new Intl.DateTimeFormat("en-GB", { timeZone: PARIS, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
const stampCache = new Map();
const formatLong = new Intl.DateTimeFormat("fr-FR", { timeZone: "UTC", weekday: "long", year: "numeric", month: "long", day: "numeric" });
const formatMonth = new Intl.DateTimeFormat("fr-FR", { timeZone: "UTC", month: "long", year: "numeric" });
const shortMonth = new Intl.DateTimeFormat("fr-FR", { timeZone: "UTC", month: "short" });

function todayKey(now = Date.now()) {
  const p = Object.fromEntries(dateFormatter.formatToParts(new Date(now)).map(x => [x.type, x.value]));
  return p.year + "-" + p.month + "-" + p.day;
}
function nowTime(now = Date.now()) { return timeFormatter.format(new Date(now)); }
// Resolve a Paris wall-clock date/time to an instant, including changing UTC offsets.
// At an autumn clock overlap use the first occurrence; a nonexistent spring time
// has no countdown instead of being silently shifted.
function parisParts(now) {
  return Object.fromEntries(parisWallFormatter.formatToParts(new Date(now)).map(x => [x.type, x.value]));
}
function parisStamp(date, time) {
  if (!validDate(date) || !validTime(time)) return null;
  const key = date + "T" + time;
  if (stampCache.has(key)) return stampCache.get(key);
  const desired = Date.parse(key + ":00Z");
  const offsets = new Set([-86400000, 0, 86400000].map(delta => {
    const instant = desired + delta, p = parisParts(instant);
    const wall = Date.parse(p.year + "-" + p.month + "-" + p.day + "T" + p.hour + ":" + p.minute + ":" + p.second + "Z");
    return wall - instant;
  }));
  const candidates = [...offsets].map(offset => desired - offset).filter(t => {
    const p = parisParts(t);
    return p.year + "-" + p.month + "-" + p.day + "T" + p.hour + ":" + p.minute === key;
  }).sort((a,b) => a-b);
  const stamp = candidates.length ? candidates[0] : null;
  if (stampCache.size > 8192) stampCache.clear();
  stampCache.set(key, stamp);
  return stamp;
}
function shiftDate(date, days) {
  const d = asDate(date); d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0,10);
}
function durationParts(ms) {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  return [Math.floor(sec / 86400), Math.floor(sec / 3600) % 24, Math.floor(sec / 60) % 60, sec % 60];
}
function durationText(ms) {
  const [d,h,m,s] = durationParts(ms), pad = n => String(n).padStart(2,"0");
  return (d ? d + "j " : "") + pad(h) + "h " + pad(m) + "m " + pad(s) + "s";
}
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
// New images are HTTPS references, not file uploads. Keep the existing
// version-2 image property and older embedded/relative images readable.
function safeImageURL(value) {
  if (typeof value !== "string") return "";
  const text = value.trim();
  if (!text || text.length > 4096 || !/^https:\/\//i.test(text)) return "";
  try {
    const url = new URL(text);
    return url.protocol === "https:" && !url.username && !url.password && url.href.length <= 4096 ? url.href : "";
  } catch { return ""; }
}
function safeImage(value) {
  if (typeof value !== "string") return "";
  const external = safeImageURL(value);
  if (external) return external;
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
let period = "all";
let rowTimers = [];
let lastClockSignature = "";
let month = asDate(todayKey());
month.setUTCDate(1);
let selectedId = null;
let view = "list";
let editingId = null;
let editingImage = "";
let toastTimer;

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
function timedInfo(r) {
  const start = parisStamp(r.date, r.start);
  const rawEnd = parisStamp(r.date, r.end);
  return {start, end: start !== null && rawEnd !== null && rawEnd > start ? rawEnd : null};
}
function state(r, now = Date.now(), today = todayKey(now)) {
  if (r.date > today) return "future";
  if (r.date < today) return "past";
  const {start,end} = timedInfo(r);
  if (start === null) return "untimed";
  if (now < start) return "future";
  if (end === null) return "started";
  return now < end ? "ongoing" : "past";
}
function statusLabel(s) { return { future: "À venir", ongoing: "En cours", started: "Début passé", untimed: "Heure à préciser", past: "Passé" }[s] || "À préciser"; }
function badge(el, r, now = Date.now(), today = todayKey(now)) {
  const s = state(r,now,today); el.className = "badge " + s; el.textContent = statusLabel(s);
}
function matchesStatus(r, value, now, today) {
  if (value === "all") return true;
  if (value === "untimed") return timedInfo(r).start === null;
  const s = state(r,now,today);
  return value === "past" ? (s === "past" || s === "started") : s === value;
}
function dateOrder(a, b) { return a.date.localeCompare(b.date) || (a.start || "99:99").localeCompare(b.start || "99:99") || a.title.localeCompare(b.title, "fr"); }
function ordered(now = Date.now(), source = appointments, sort = "priority") {
  if (sort === "asc") return [...source].sort(dateOrder);
  if (sort === "desc") return [...source].sort((a,b) => dateOrder(b,a));
  const today = todayKey(now);
  const priority = r => { const s = state(r,now,today); return s === "ongoing" ? 0 : (s === "future" || s === "untimed") ? 1 : 2; };
  return [...source].sort((a,b) => priority(a)-priority(b) || (priority(a)===2 ? dateOrder(b,a) : dateOrder(a,b)));
}
function nextRdv(now = Date.now()) {
  const today = todayKey(now);
  return appointments.filter(r => ["future","untimed"].includes(state(r,now,today))).sort(dateOrder)[0];
}
function countdownTarget(now = Date.now()) {
  let upcoming = null, ongoing = null;
  for (const r of appointments) {
    const {start,end} = timedInfo(r);
    if (start !== null && start > now && (!upcoming || start < upcoming.at)) {
      upcoming = {rdv:r, at:start, kind:"start"};
    } else if (start !== null && start <= now && end !== null && end > now && (!ongoing || end < ongoing.at)) {
      ongoing = {rdv:r, at:end, kind:"end"};
    }
  }
  return upcoming || ongoing;
}
function countdownFor(r, now = Date.now()) {
  const {start,end} = timedInfo(r);
  if (start !== null && start > now) return {at:start, label:"Début dans", prefix:"Dans "};
  if (start !== null && start <= now && end !== null && end > now) return {at:end, label:"Fin dans", prefix:"Fin dans "};
  return null;
}
function aroundNow(now = Date.now()) {
  const hour = Number(nowTime(now).slice(0,2));
  return {from:String(Math.max(0,hour-1)).padStart(2,"0")+":00",to:hour+2>=24?"23:59":String(hour+2).padStart(2,"0")+":00"};
}
function dateRange(now = Date.now()) {
  const today = todayKey(now);
  if (period === "today") return [today,today];
  if (period === "tomorrow") { const d = shiftDate(today,1); return [d,d]; }
  if (period === "week") return [today,shiftDate(today,6)];
  if (period === "custom") return [$("date-from").value,$("date-to").value];
  return ["",""];
}
function selectedDay(now = Date.now()) {
  const [from,to] = dateRange(now);
  return from && from===to && validDate(from) ? from : "";
}
function readCriteria(now = Date.now()) {
  const [fromDate,toDate] = dateRange(now);
  const fromTime = $("time-from").value, toTime = $("time-to").value;
  const q = searchText($("search").value.trim());
  let error = "";
  if ((fromDate && !validDate(fromDate)) || (toDate && !validDate(toDate))) error = "Renseigne des dates valides.";
  else if (fromDate && toDate && fromDate > toDate) error = "La date de fin doit être après ou égale à la date de début.";
  else if ((fromTime && !validTime(fromTime)) || (toTime && !validTime(toTime))) error = "Renseigne des heures valides.";
  else if (fromTime && toTime && fromTime > toTime) error = "L’heure de fin doit être après ou égale à l’heure de début.";
  return {fromDate,toDate,fromTime,toTime,status:filter,overlap:!!$("include-overlap").checked,sort:$("sort-order").value || "priority",q,error};
}
function matchesCriteria(r, c, now, today) {
  if (c.error) return false;
  if (c.fromDate && r.date < c.fromDate || c.toDate && r.date > c.toDate) return false;
  if (!matchesStatus(r,c.status,now,today)) return false;
  if (c.fromTime || c.toTime) {
    // By default compare the start (both limits inclusive). Optional overlap
    // also includes a known interval extending into the range.
    if (timedInfo(r).start === null) return false;
    const from = c.fromTime || "00:00", to = c.toTime || "23:59";
    const inside = r.start >= from && r.start <= to;
    const overlaps = c.overlap && timedInfo(r).end !== null && r.start <= to && r.end > from;
    if (!inside && !overlaps) return false;
  }
  return !c.q || searchText([r.title,r.place,r.address,r.notes,r.date,r.start,r.end,MODES[r.mode]].join(" ")).includes(c.q);
}
function matchingRows(c, now = Date.now()) {
  const today = todayKey(now);
  return ordered(now,appointments.filter(r => matchesCriteria(r,c,now,today)),c.sort);
}
function renderFilterControls(now = Date.now()) {
  $("period").value = period; $("filter").value = filter;
  $("custom-dates").hidden = period !== "custom";
  const c = readCriteria(now), around = aroundNow(now);
  $("quick-now").textContent = "Autour de maintenant · "+around.from.replace(":","h")+" – "+around.to.replace(":","h");
  const active = {
    "quick-today": period==="today" && filter==="all" && !c.fromTime && !c.toTime,
    "quick-now": period==="today" && filter==="all" && c.fromTime===around.from && c.toTime===around.to,
    "quick-future": period==="all" && filter==="future" && !c.fromTime && !c.toTime
  };
  Object.entries(active).forEach(([id,v]) => { $(id).classList.toggle("active",v); $(id).setAttribute("aria-pressed",String(v)); });
}
function filterSummary(c, now = Date.now()) {
  const parts = [];
  if (period==="today") parts.push("Aujourd’hui");
  else if (period==="tomorrow") parts.push("Demain");
  else if (period==="week") parts.push("7 prochains jours");
  else if (period==="custom" && (c.fromDate || c.toDate) && !c.error) {
    if (c.fromDate && c.fromDate===c.toDate) parts.push(cap(longDate(c.fromDate)));
    else if(c.fromDate && c.toDate) parts.push("Du "+longDate(c.fromDate)+" au "+longDate(c.toDate));
    else if(c.fromDate) parts.push("À partir du "+longDate(c.fromDate));
    else parts.push("Jusqu’au "+longDate(c.toDate));
  }
  if (c.fromTime || c.toTime) parts.push((c.fromTime || "00:00").replace(":","h")+" – "+(c.toTime || "23:59").replace(":","h")+(c.overlap ? " (chevauchement inclus)" : ""));
  if (c.status!=="all") parts.push(c.status==="past" ? "Passés / début passé" : c.status==="untimed" ? "Sans horaire" : statusLabel(c.status));
  return parts.join(" · ");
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
function renderHeader(now = Date.now()) {
  const today = todayKey(now), date = asDate(today);
  $("today-label").textContent = longDate(today);
  $("hero-day").textContent = String(date.getUTCDate()).padStart(2, "0");
  $("hero-month").textContent = new Intl.DateTimeFormat("fr-FR", { timeZone: "UTC", month: "long" }).format(date);
  $("nav-count").textContent = appointments.length;
  setStorageLabel();
}
function renderStats(now = Date.now()) {
  const today = todayKey(now), c = readCriteria(now);
  $("stat-all").textContent = appointments.length;
  $("stat-future").textContent = appointments.filter(r => matchesStatus(r,"future",now,today)).length;
  $("stat-today").textContent = appointments.filter(r => r.date === today).length;
  $("stat-past").textContent = appointments.filter(r => matchesStatus(r,"past",now,today)).length;
  document.querySelectorAll("[data-filter]").forEach(b => {
    const active = !c.fromTime && !c.toTime && (b.dataset.filter==="today" ? (period==="today" && filter==="all") : (period==="all" && b.dataset.filter===filter));
    b.classList.toggle("selected", active);
    b.setAttribute("aria-pressed", String(active));
  });
  renderFilterControls(now);
}
function renderList(now = Date.now()) {
  const today = todayKey(now), c = readCriteria(now), rows = matchingRows(c,now);
  const list = $("appointment-list");
  list.replaceChildren(); rowTimers=[];
  $("count-label").textContent = rows.length + " rendez-vous affiché" + (rows.length === 1 ? "" : "s") + " sur " + appointments.length;
  const summary=filterSummary(c,now);
  $("filter-summary").textContent=summary;
  $("filter-summary").hidden=!summary || !!c.error;
  $("filter-error").textContent=c.error;
  $("filter-error").hidden=!c.error;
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
    const timer = el("span","row-timer");
    main.append(title, meta, timer);
    const end = el("span", "row-end");
    const status = el("span", "badge");
    badge(status,r,now,today);
    const chevron = el("span","chevron","›"); chevron.setAttribute("aria-hidden","true");
    end.append(status,chevron);
    row.append(tile,main,end); list.append(row);
    rowTimers.push({rdv:r,node:timer});
  }
  $("empty").hidden = rows.length > 0;
  $("empty-text").textContent = c.error ? "Corrige la plage sélectionnée pour afficher les rendez-vous." : appointments.length ? "Aucun résultat pour les filtres sélectionnés." : "Crée ton premier rendez-vous pour commencer ton agenda.";
  $("empty-action").textContent = appointments.length ? "Voir tous les RDV" : "Nouveau RDV";
  updateRowTimers(now);
}
function renderCalendar(now = Date.now()) {
  const grid = $("calendar-grid");
  grid.replaceChildren();
  $("calendar-month").textContent = formatMonth.format(month);
  for (const name of ["Lun","Mar","Mer","Jeu","Ven","Sam","Dim"]) grid.append(el("span","weekday",name));
  const offset = (month.getUTCDay() + 6) % 7;
  for (let i = 0; i < offset; i++) grid.append(el("span"));
  const y = month.getUTCFullYear(), m = month.getUTCMonth();
  const total = new Date(Date.UTC(y,m+1,0)).getUTCDate();
  const today = todayKey(now), chosenDay = selectedDay(now);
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
    b.onclick = () => {
      if (selectedDay() === date) { period="all"; }
      else { period="custom"; $("date-from").value=date; $("date-to").value=date; }
      filter="all"; refreshFilters();
    };
    grid.append(b);
  }
  const next = nextRdv(now), target = $("next-appointment");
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
  updateDetailTimer(r,Date.now());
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
  const image = $("detail-image"), ref = $("open-reference"), source = $("image-source-link"), error = $("image-error");
  // Reset the previous RDV's image state before loading the selected reference.
  image.onload = null; image.onerror = null;
  image.removeAttribute("src");
  image.hidden = !r.image; ref.hidden = !r.image; error.hidden = true;
  const external = safeImageURL(r.image);
  source.hidden = !external;
  if (external) source.href = external;
  else source.removeAttribute("href");
  if (r.image) {
    image.onload = () => { image.hidden = false; ref.hidden = false; error.hidden = true; };
    image.onerror = () => { image.hidden = true; ref.hidden = true; error.hidden = false; };
    const show = () => {
      $("image-full").src = r.image;
      $("image-dialog").showModal();
    };
    image.onclick = show;
    ref.onclick = show;
    image.src = r.image;
  } else {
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
function updateRowTimers(now = Date.now()) {
  for (const {rdv,node} of rowTimers) {
    const timer = countdownFor(rdv,now);
    node.hidden = !timer;
    node.textContent = timer ? timer.prefix + durationText(timer.at-now) : "";
  }
}
function updateDetailTimer(r, now = Date.now()) {
  const timer = countdownFor(r,now);
  $("detail-timing").hidden=!timer;
  if (timer) { $("detail-timing-label").textContent=timer.label; $("detail-timing-value").textContent=durationText(timer.at-now); }
}
function updateLive(now = Date.now()) {
  $("live-clock").textContent = clockFormatter.format(new Date(now));
  $("live-date").textContent = cap(longDate(todayKey(now)));
  const target = countdownTarget(now);
  $("countdown-title").hidden=!target;
  $("countdown-digits").hidden=!target;
  $("countdown-empty").hidden=!!target;
  $("countdown-label").textContent=target?.kind==="end"?"Fin du rendez-vous en cours":"Prochain rendez-vous";
  $("countdown-date").textContent=target ? cap(longDate(target.rdv.date))+" · "+timeLabel(target.rdv)+(target.kind==="end" ? " · fin dans" : " · début dans") : "";
  if (target) {
    $("countdown-title").textContent=target.rdv.title;
    $("countdown-title").onclick=()=>navigateTo(target.rdv.id);
    const [d,h,m,sec]=durationParts(target.at-now);
    const pad=n=>String(n).padStart(2,"0");
    $("cd-days").textContent=pad(d); $("cd-hours").textContent=pad(h); $("cd-minutes").textContent=pad(m); $("cd-seconds").textContent=pad(sec);
  } else {
    $("countdown-title").textContent=""; $("countdown-title").onclick=null;
  }
  updateRowTimers(now);
  if (view==="detail") {
    const r=appointments.find(x=>x.id===selectedId);
    if(r) { badge($("detail-status"),r,now,todayKey(now)); updateDetailTimer(r,now); }
  }
}
function clockSignature(now = Date.now()) {
  const today=todayKey(now);
  return today+"|"+nowTime(now).slice(0,2)+"|"+appointments.map(r=>r.id+":"+state(r,now,today)).join("|");
}
function tick(now = Date.now()) {
  const current=clockSignature(now);
  if(current!==lastClockSignature) {
    lastClockSignature=current;
    renderHeader(now); renderStats(now); renderList(now); renderCalendar(now);
  }
  updateLive(now);
}
function renderAll() {
  const now=Date.now();
  renderHeader(now); renderStats(now); renderList(now); renderCalendar(now);
  if (view==="detail") renderDetail();
  lastClockSignature=clockSignature(now); updateLive(now);
}
function alignCalendar(date) {
  if(validDate(date)) { month=asDate(date); month.setUTCDate(1); }
}
function refreshFilters(now = Date.now()) {
  renderStats(now); renderList(now); renderCalendar(now); updateLive(now);
}
function resetAdvanced() {
  filter="all"; period="all";
  $("date-from").value=""; $("date-to").value="";
  $("time-from").value=""; $("time-to").value="";
  $("include-overlap").checked=false; $("sort-order").value="priority";
}
function clearFilters() {
  resetAdvanced(); $("search").value=""; refreshFilters();
}
function selectFilter(f) {
  resetAdvanced();
  if (f==="today") { period="today"; $("sort-order").value="asc"; alignCalendar(todayKey()); }
  else filter=FILTERS.has(f)?f:"all";
  refreshFilters();
}
function pickAroundNow(now = Date.now()) {
  resetAdvanced(); period="today"; const range=aroundNow(now);
  $("time-from").value=range.from; $("time-to").value=range.to;
  $("sort-order").value="asc"; alignCalendar(todayKey(now));
  refreshFilters(now);
}
function updateAddressField() {
  $("address-field").hidden = $("f-mode").value === "online";
}
function openForm(id = null) {
  const r = appointments.find(a=>a.id===id);
  editingId=r?.id || null;
  const imageURL = safeImageURL(r?.image);
  editingImage = imageURL ? "" : r?.image || "";
  $("rdv-form").reset();
  $("form-title").textContent=r?"Modifier le rendez-vous":"Nouveau rendez-vous";
  $("f-title").value=r?.title || "";
  $("f-date").value=r?.date || selectedDay() || todayKey();
  $("f-start").value=r?.start || "";
  $("f-end").value=r?.end || "";
  $("f-mode").value=r?.mode || "unknown";
  $("f-place").value=r?.place || "";
  $("f-address").value=r?.address || "";
  $("f-link").value=r?.link || "";
  $("f-link-label").value=r?.linkLabel || "";
  $("f-notes").value=r?.notes || "";
  $("f-image-url").value=imageURL;
  $("existing-image").hidden=!editingImage;
  $("form-error").textContent="";
  $("form-submit").disabled=false;
  updateAddressField();
  $("edit-dialog").showModal();
  $("f-title").focus();
}
$("rdv-form").addEventListener("submit",async e=>{
  e.preventDefault();
  $("form-error").textContent="";
  $("form-submit").disabled=true;
  try {
    const start=$("f-start").value,end=$("f-end").value, link=$("f-link").value.trim();
    if (end && (!start || end <= start)) throw new Error("L’heure de fin doit être après l’heure de début.");
    const formDate=$("f-date").value;
    if ((start && parisStamp(formDate,start)===null) || (end && parisStamp(formDate,end)===null)) throw new Error("Cette heure n’existe pas à Paris à cette date (changement d’heure).");
    if (link && !safeURL(link)) throw new Error("Le lien doit commencer par https:// ou http://.");
    const rawImageURL = $("f-image-url").value.trim();
    const imageURL = safeImageURL(rawImageURL);
    if (rawImageURL && !imageURL) throw new Error("Le lien de l’image doit être une adresse HTTPS valide.");
    const image = imageURL || editingImage;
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
$("search").oninput=()=>renderList();
$("filter").onchange=()=>{filter=FILTERS.has($("filter").value)?$("filter").value:"all";refreshFilters();};
$("period").onchange=()=>{
  period=PERIODS.has($("period").value)?$("period").value:"all";
  if(period==="custom" && !$("date-from").value && !$("date-to").value) { $("date-from").value=todayKey(); $("date-to").value=todayKey(); }
  if(period!=="all") alignCalendar(dateRange()[0] || dateRange()[1]);
  refreshFilters();
};
for(const id of ["date-from","date-to"]) $(id).onchange=()=>{alignCalendar($(id).value);refreshFilters();};
for(const id of ["time-from","time-to","include-overlap","sort-order"]) $(id).onchange=()=>refreshFilters();
$("quick-today").onclick=()=>selectFilter("today");
$("quick-now").onclick=()=>pickAroundNow();
$("quick-future").onclick=()=>selectFilter("future");
$("reset-filters").onclick=clearFilters;
$("empty-action").onclick=()=>appointments.length?clearFilters():openForm();
$("prev-month").onclick=()=>{month.setUTCMonth(month.getUTCMonth()-1);renderCalendar();};
$("next-month").onclick=()=>{month.setUTCMonth(month.getUTCMonth()+1);renderCalendar();};
$("calendar-today").onclick=()=>{month=asDate(todayKey());month.setUTCDate(1);period="today";filter="all";refreshFilters();};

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
setInterval(()=>tick(),1000);
document.addEventListener("visibilitychange",()=>tick());
renderRoute();
if (storageProblem) toast("Données locales non accessibles. Les rendez-vous du site sont affichés.");
