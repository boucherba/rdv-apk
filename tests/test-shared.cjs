"use strict";
// Runs on GitHub Actions before building: no third-party JS dependencies.
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const assert = require("node:assert/strict");
const root = path.resolve(__dirname, "..");
const read = f => fs.readFileSync(path.join(root,f),"utf8");
// Do not assert the user's mutable published list: it may be edited or emptied
// between APK builds. The round-trip tests use only this independent fixture.
const fixture = [{
  id:"jobteaser-studapart-2024", title:"JobTeaser × Studapart — Tirage au sort",
  date:"2024-03-28", start:"", end:"", mode:"online", place:"Live Instagram · @jobteaser_fr",
  address:"", link:"https://www.instagram.com/jobteaser_fr/", linkLabel:"Profil Instagram JobTeaser",
  notes:"Heure non indiquée.", image:"assets/jobteaser-studapart.webp"
}];
const idMatches = [...read("index.html").matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
assert.equal(idMatches.length,new Set(idMatches).size,"duplicate DOM id");

class Element {
  constructor(tag="div") {
    this.tagName=tag;this.textContent="";this.value="";this.files=[];this.children=[];
    this.attrs={};this.hidden=false;this.dataset={};this.listeners={};this.className="";
    this.classList={toggle(){},add(){},remove(){}};
  }
  append(...args){this.children.push(...args);}
  replaceChildren(...args){this.children=[...args];}
  setAttribute(k,v){this.attrs[k]=v;}
  removeAttribute(k){delete this.attrs[k];delete this[k];}
  addEventListener(k,v){this.listeners[k]=v;}
  querySelector(tag){return this.children.find(x=>x.tagName===tag)||null;}
  focus(){}
  remove(){}
  click(){if(this.onclick)this.onclick();}
  reset(){}
  showModal(){this.open=true;}
  close(){this.open=false;}
}
function app(android, initialNow = null) {
  let frozenNow = initialNow;
  class AppDate extends Date {
    constructor(...args) { super(...(args.length ? args : [frozenNow ?? Date.now()])); }
    static now() { return frozenNow ?? Date.now(); }
  }
  const elements=Object.fromEntries(idMatches.map(id=>[id,new Element()]));
  const doc={
    getElementById(id){assert.ok(elements[id],"unknown DOM id "+id);return elements[id];},
    createElement(tag){return new Element(tag);},
    querySelectorAll(){return [];},
    addEventListener(){},
    body:new Element("body")
  };
  const store=new Map(), browserExports=[], androidExports=[];
  class BrowserURL extends URL {
    static createObjectURL(blob){browserExports.push(blob);return "blob:local";}
    static revokeObjectURL(){}
  }
  const native={postMessage(message){
    const value=JSON.parse(message);
    androidExports.push(value);
    this.onmessage?.({data:"saved"});
  }};
  const win={addEventListener(){},scrollTo(){}};
  if(android)win.RDVAndroid=native;
  const ctx=vm.createContext({
    console, Intl, Date:AppDate, URL:BrowserURL, URLSearchParams, Blob, Math, Object, Set, JSON, Number, String, Array, RegExp, Error,
    document:doc,window:win,
    location:{hash:"",search:android?"?android=1":""},
    localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},
    setTimeout:()=>0,clearTimeout(){},setInterval:()=>0,confirm:()=>true,alert:m=>{throw Error(m)}
  });
  vm.runInContext("window.RDV_DATA = " + JSON.stringify(fixture),ctx);
  for (const f of ["assets/portable-reference.js","app.js"]) vm.runInContext(read(f),ctx);
  const run=code=>vm.runInContext(code,ctx);
  return {elements,store,browserExports,androidExports,run,setNow(value){frozenNow=value;}};
}

async function submit(x, fields) {
  for (const [k,v] of Object.entries(fields)) x.elements["f-"+k].value=v;
  await x.elements["rdv-form"].listeners.submit({preventDefault(){}});
  assert.equal(x.elements["form-error"].textContent,"");
  x.run("renderRoute()");
}
async function importFile(x, raw) {
  x.elements["import-file"].files=[{size:Buffer.byteLength(raw),text:async()=>raw}];
  await x.elements["import-file"].onchange();
  x.run("renderRoute()");
}
(async()=>{
  const pc=app(false), phone=app(true);
  // Parse and validate the user's actual published data without imposing fixture values.
  const published = vm.createContext({window:{}});
  vm.runInContext(read("rdv-data.js"),published);
  assert.ok(Array.isArray(published.window.RDV_DATA),"rdv-data.js must contain a list");
  pc.run("normalizeList(" + JSON.stringify(published.window.RDV_DATA) + ")");
  for (const x of [pc,phone]) {
    assert.equal(x.run("appointments.length"),1);
    assert.equal(x.run("appointments[0].date"),"2024-03-28");
    assert.equal(x.run("appointments[0].start"),"");
    assert.ok(x.run("appointments[0].image.startsWith('data:image/webp;base64,')"),"seed image must be portable");
    x.run("location.hash='#rdv/jobteaser-studapart-2024';renderRoute()");
    assert.equal(x.elements["detail-title"].textContent,"JobTeaser × Studapart — Tirage au sort");
    assert.equal(x.elements["online-link"].hidden,false);
    assert.equal(x.elements["map-link"].hidden,true);
  }

  // Desktop creates a new physical appointment with an HTTPS reference link.
  const referenceURL = "https://example.org/reference.webp?version=2";
  pc.run("openForm()");
  await submit(pc,{title:"Entretien à Toulouse",date:"2099-01-15",start:"10:00",end:"11:00",mode:"physical",place:"Bureau",address:"Place du Capitole, Toulouse, France",link:"https://example.org",notes:"Éléments à préparer.","image-url":referenceURL});
  assert.equal(pc.run("appointments.length"),2);
  assert.equal(pc.elements["detail-title"].textContent,"Entretien à Toulouse");
  assert.ok(pc.elements["map-link"].href.includes("Place%20du%20Capitole"));
  assert.equal(pc.elements["detail-image"].src,referenceURL);
  assert.equal(pc.elements["image-source-link"].href,referenceURL);
  assert.equal(pc.elements["image-source-link"].hidden,false);
  pc.elements["detail-image"].onerror();
  assert.equal(pc.elements["image-error"].hidden,false);
  assert.equal(pc.elements["detail-image"].hidden,true);
  assert.equal(pc.elements["image-source-link"].hidden,false);
  pc.elements["detail-image"].onload();
  assert.equal(pc.elements["image-error"].hidden,true);
  assert.equal(pc.elements["open-reference"].hidden,false);
  pc.elements["load-map"].onclick();
  assert.ok(pc.elements["map-preview"].children.some(a=>a.tagName==="iframe"));
  await pc.elements["export-json"].onclick();
  const pcJson=await pc.browserExports[0].text();
  const pcBackup=JSON.parse(pcJson);
  assert.equal(pcBackup.version,2);
  assert.equal(pcBackup.appointments.length,2);
  assert.ok(pcBackup.appointments[0].image.startsWith("data:image/webp;base64,"));
  assert.equal(pcBackup.appointments.find(r=>r.title==="Entretien à Toulouse").image,referenceURL);

  // Android imports the desktop backup and changes a title.
  await importFile(phone,pcJson);
  assert.equal(phone.run("appointments.length"),2);
  assert.equal(phone.run("appointments.find(r=>r.title==='Entretien à Toulouse').notes"),"Éléments à préparer.");
  phone.run("openForm(appointments.find(r=>r.title==='Entretien à Toulouse').id)");
  assert.equal(phone.elements["f-image-url"].value,referenceURL);
  await submit(phone,{title:"Entretien modifié sur Android"});
  assert.equal(phone.run("appointments.length"),2);
  assert.equal(phone.elements["detail-title"].textContent,"Entretien modifié sur Android");
  await phone.elements["export-json"].onclick();
  assert.equal(phone.androidExports[0].name,"mes-rdv-sauvegarde.json");
  assert.equal(phone.androidExports[0].mime,"application/json");
  const phoneJson=phone.androidExports[0].content;
  const phoneBackup=JSON.parse(phoneJson);
  assert.equal(phoneBackup.version,2);
  assert.equal(phoneBackup.appointments[0].image,pcBackup.appointments[0].image);
  assert.equal(phoneBackup.appointments.find(r=>r.title==="Entretien modifié sur Android").image,referenceURL);

  // The desktop restores the Android backup without losing fields or images.
  await importFile(pc,phoneJson);
  assert.equal(pc.run("appointments.find(r=>r.title==='Entretien modifié sur Android').address"),"Place du Capitole, Toulouse, France");
  assert.equal(pc.run("appointments.find(r=>r.title==='Entretien modifié sur Android').start"),"10:00");
  assert.equal(pc.run("JSON.stringify(appointments)"),phone.run("JSON.stringify(appointments)"));
  assert.equal(JSON.parse(pc.store.get("grand-line-rdv-v2")).length,2);

  // Both desktop and mobile can produce the same deployable data file.
  await pc.elements["export-site"].onclick();
  await phone.elements["export-site"].onclick();
  assert.equal(phone.androidExports[1].name,"rdv-data.js");
  const webScript=await pc.browserExports[1].text();
  const mobileScript=phone.androidExports[1].content;
  assert.equal(webScript,mobileScript);
  const exported=vm.createContext({window:{}});
  vm.runInContext(webScript,exported);
  assert.equal(exported.window.RDV_DATA.length,2);

  // Clear a linked image on Android; URL validation does not accept a file,
  // JavaScript, or HTTP in the new image field.
  phone.run("openForm(appointments.find(r=>r.title==='Entretien modifié sur Android').id)");
  await submit(phone,{"image-url":""});
  assert.equal(phone.run("appointments.find(r=>r.title==='Entretien modifié sur Android').image"),"");
  assert.equal(phone.elements["reference-panel"].hidden,true);
  for (const x of [pc,phone]) {
    assert.equal(x.run("safeImageURL('http://example.org/picture.png')"),"");
    assert.equal(x.run("safeImageURL('javascript:alert(1)')"),"");
    assert.equal(x.run("safeImageURL('https://user:pass@example.org/image.jpg')"),"");
    assert.equal(x.run("safeImageURL('https://example.org/picture.png')"),"https://example.org/picture.png");
    x.run("openForm()");
    x.elements["f-title"].value="Invalid URL";
    x.elements["f-date"].value="2099-01-15";
    x.elements["f-start"].value="";
    x.elements["f-end"].value="";
    x.elements["f-image-url"].value="http://example.org/no-https.png";
    await x.elements["rdv-form"].listeners.submit({preventDefault(){}});
    assert.ok(x.elements["form-error"].textContent.includes("HTTPS"));
    assert.equal(x.run("appointments.length"),2);
  }

  // Legacy backup with previous relative image reference also remains compatible.
  const legacy={version:2,appointments:[{id:"old",title:"Ancien RDV",date:"2024-03-28",mode:"online",image:"assets/jobteaser-studapart.webp"}]};
  await importFile(pc,JSON.stringify(legacy));
  assert.equal(pc.run("appointments[0].id"),"old");
  assert.ok(pc.run("appointments[0].image.startsWith('data:image/webp;base64,')"));
  const legacyImage=pc.run("appointments[0].image");
  pc.run("openForm('old')");
  assert.equal(pc.elements["f-image-url"].value,"");
  assert.equal(pc.elements["existing-image"].hidden,false);
  await submit(pc,{title:"Ancien RDV modifié"});
  assert.equal(pc.run("appointments[0].image"),legacyImage);
  pc.run("openForm('old')");
  pc.elements["remove-image"].onclick();
  await submit(pc,{});
  assert.equal(pc.run("appointments[0].image"),"");
  assert.equal(pc.run("safeURL('javascript:alert(1)')"),"");
  assert.equal(pc.run("safeImage('data:image/svg+xml;base64,abc=')"),"");
  pc.run("location.hash='#rdv';renderRoute();selectFilter('past')");
  assert.equal(pc.elements["appointment-list"].children.length,1);
  pc.elements["reset-data"].onclick();
  assert.equal(pc.run("appointments[0].id"),"jobteaser-studapart-2024");

  // Exact requested example and clock transitions, in both execution modes.
  const parisNow = Date.parse("2026-12-26T14:19:00Z");
  const demo = [
    {id:"overlap",title:"Chevauchement",date:"2026-12-26",start:"13:30",end:"14:15",mode:"physical"},
    {id:"boundary",title:"À 14 h",date:"2026-12-26",start:"14:00",end:"14:30"},
    {id:"ongoing",title:"En cours",date:"2026-12-26",start:"14:50",end:"16:00"},
    {id:"started",title:"Début passé",date:"2026-12-26",start:"15:00"},
    {id:"next",title:"À 16 h",date:"2026-12-26",start:"16:00",end:"16:30"},
    {id:"upper",title:"À 17 h",date:"2026-12-26",start:"17:00"},
    {id:"outside",title:"Après la plage",date:"2026-12-26",start:"17:01"},
    {id:"nohour",title:"Sans horaire",date:"2026-12-26",start:""},
    {id:"tomorrow",title:"Demain",date:"2026-12-27",start:"15:00"},
    {id:"yesterday",title:"Hier",date:"2026-12-25",start:"15:00"}
  ];
  for (const android of [false,true]) {
    const x=app(android,parisNow), e=x.elements;
    x.run("appointments=normalizeList("+JSON.stringify(demo)+");renderAll()");
    const ids=()=>JSON.parse(x.run("JSON.stringify(matchingRows(readCriteria()).map(r=>r.id))"));
    assert.equal(x.run("todayKey()"),"2026-12-26");
    assert.equal(x.run("nowTime()"),"15:19");
    assert.equal(e["live-clock"].textContent,"15:19:00");
    e["quick-now"].onclick();
    assert.equal(e["period"].value,"today");
    assert.equal(e["time-from"].value,"14:00");
    assert.equal(e["time-to"].value,"17:00");
    assert.deepEqual(ids(),["boundary","ongoing","started","next","upper"]);
    assert.equal(e["appointment-list"].children.length,5);
    assert.ok(e["filter-summary"].textContent.includes("14h00 – 17h00"));
    assert.equal(e["countdown-title"].textContent,"À 16 h");
    assert.equal(e["cd-minutes"].textContent,"41");
    assert.equal(e["cd-seconds"].textContent,"00");
    // Intersect date/hour/status, and optionally include intervals overlapping the start.
    e["include-overlap"].checked=true; e["include-overlap"].onchange();
    assert.deepEqual(ids(),["overlap","boundary","ongoing","started","next","upper"]);
    e["filter"].value="ongoing"; e["filter"].onchange();
    assert.deepEqual(ids(),["ongoing"]);
    // Time advances: no reload and no synthetic finish when duration is unknown.
    x.setNow(Date.parse("2026-12-26T15:00:00Z")); x.run("tick()");
    assert.deepEqual(ids(),["next"]);
    assert.equal(e["appointment-list"].children.length,1);
    assert.equal(e["countdown-title"].textContent,"À 17 h");
    assert.equal(e["cd-hours"].textContent,"01");
    assert.equal(x.run("state(appointments.find(r=>r.id==='started'))"),"started");
    x.run("location.hash='#rdv/next';renderRoute()");
    assert.equal(e["detail-status"].textContent,"En cours");
    assert.equal(e["detail-timing-label"].textContent,"Fin dans");
    assert.equal(e["detail-timing-value"].textContent,"00h 30m 00s");
    x.setNow(Date.parse("2026-12-26T15:00:01Z")); x.run("tick()");
    assert.equal(e["detail-timing-value"].textContent,"00h 29m 59s");
    // Invalid ranges, open limits, tomorrow and unknown times.
    e["reset-filters"].onclick();
    e["period"].value="today";e["period"].onchange();
    e["time-from"].value="17:00";e["time-to"].value="14:00";e["time-to"].onchange();
    assert.equal(e["filter-error"].hidden,false);assert.deepEqual(ids(),[]);
    e["time-from"].value="16:00";e["time-to"].value="";e["time-to"].onchange();
    assert.ok(ids().includes("next"));assert.ok(!ids().includes("nohour"));
    e["reset-filters"].onclick();
    e["period"].value="tomorrow";e["period"].onchange();
    assert.deepEqual(ids(),["tomorrow"]);
    e["period"].value="custom";e["period"].onchange();
    e["date-from"].value="2026-12-27";e["date-to"].value="2026-12-25";e["date-to"].onchange();
    assert.equal(e["filter-error"].hidden,false);assert.deepEqual(ids(),[]);
    e["reset-filters"].onclick();e["filter"].value="untimed";e["filter"].onchange();
    assert.deepEqual(ids(),["nohour"]);
    // Correct offsets across winter/summer and clock-change edge cases.
    assert.equal(x.run("parisStamp('2026-12-26','15:19')"),parisNow);
    assert.equal(x.run("parisStamp('2026-06-01','15:19')"),Date.parse("2026-06-01T13:19:00Z"));
    assert.equal(x.run("parisStamp('2026-03-29','02:30')"),null);
    assert.equal(x.run("parisStamp('2026-10-25','02:30')"),Date.parse("2026-10-25T00:30:00Z"));
    assert.equal(x.run("durationText(1001)"),"00h 00m 02s");
    assert.equal(x.run("aroundNow(Date.parse('2026-12-26T22:30:00Z')).to"),"23:59");
    assert.equal(x.run("aroundNow(Date.parse('2026-12-26T23:05:00Z')).from"),"00:00");
    x.run("appointments=normalizeList([{id:'past',title:'Passé',date:'2020-01-01',start:'10:00'}]);renderAll()");
    assert.equal(e["countdown-empty"].hidden,false);
    assert.equal(e["countdown-digits"].hidden,true);
  }
  console.log("OK — filtres 14h–17h à 15h19, chevauchement, états temps réel, compte à rebours, heures de Paris hiver/été, PC et Android.");

  for(const name of ["index.html","style.css","app.js","rdv-data.js","assets/rdv-icon.png","assets/portable-reference.js","assets/jobteaser-studapart.webp"])
    assert.ok(fs.existsSync(path.join(root,name)),name);
  assert.deepEqual(fs.readFileSync(path.join(root,"assets/rdv-icon.png")),fs.readFileSync(path.join(root,"android/app/src/main/res/drawable-nodpi/ic_launcher.png")));
  console.log("OK — sauvegarde PC → Android → PC, ancien JSON V2, image embarquée, fiche/carte, stockage local, export GitHub identique.");
})().catch(err=>{console.error(err);process.exitCode=1;});
