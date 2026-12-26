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
function app(android) {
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
    console, Intl, Date, URL:BrowserURL, URLSearchParams, Blob, Math, Object, Set, JSON, Number, String, Array, RegExp, Error,
    document:doc,window:win,
    location:{hash:"",search:android?"?android=1":""},
    localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},
    setTimeout:()=>0,clearTimeout(){},setInterval:()=>0,confirm:()=>true,alert:m=>{throw Error(m)}
  });
  vm.runInContext("window.RDV_DATA = " + JSON.stringify(fixture),ctx);
  for (const f of ["assets/portable-reference.js","app.js"]) vm.runInContext(read(f),ctx);
  const run=code=>vm.runInContext(code,ctx);
  return {elements,store,browserExports,androidExports,run};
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

  // Desktop creates a new physical appointment and exports the very same v2 JSON.
  pc.run("openForm()");
  await submit(pc,{title:"Entretien à Toulouse",date:"2099-01-15",start:"10:00",end:"11:00",mode:"physical",place:"Bureau",address:"Place du Capitole, Toulouse, France",link:"https://example.org",notes:"Éléments à préparer."});
  assert.equal(pc.run("appointments.length"),2);
  assert.equal(pc.elements["detail-title"].textContent,"Entretien à Toulouse");
  assert.ok(pc.elements["map-link"].href.includes("Place%20du%20Capitole"));
  pc.elements["load-map"].onclick();
  assert.ok(pc.elements["map-preview"].children.some(a=>a.tagName==="iframe"));
  await pc.elements["export-json"].onclick();
  const pcJson=await pc.browserExports[0].text();
  const pcBackup=JSON.parse(pcJson);
  assert.equal(pcBackup.version,2);
  assert.equal(pcBackup.appointments.length,2);
  assert.ok(pcBackup.appointments[0].image.startsWith("data:image/webp;base64,"));

  // Android imports the desktop backup and changes a title.
  await importFile(phone,pcJson);
  assert.equal(phone.run("appointments.length"),2);
  assert.equal(phone.run("appointments.find(r=>r.title==='Entretien à Toulouse').notes"),"Éléments à préparer.");
  phone.run("openForm(appointments.find(r=>r.title==='Entretien à Toulouse').id)");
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

  // Legacy backup with previous relative image reference also remains compatible.
  const legacy={version:2,appointments:[{id:"old",title:"Ancien RDV",date:"2024-03-28",mode:"online",image:"assets/jobteaser-studapart.webp"}]};
  await importFile(pc,JSON.stringify(legacy));
  assert.equal(pc.run("appointments[0].id"),"old");
  assert.ok(pc.run("appointments[0].image.startsWith('data:image/webp;base64,')"));
  assert.equal(pc.run("safeURL('javascript:alert(1)')"),"");
  assert.equal(pc.run("safeImage('data:image/svg+xml;base64,abc=')"),"");
  pc.run("location.hash='#rdv';renderRoute();selectFilter('past')");
  assert.equal(pc.elements["appointment-list"].children.length,1);
  pc.elements["reset-data"].onclick();
  assert.equal(pc.run("appointments[0].id"),"jobteaser-studapart-2024");

  for(const name of ["index.html","style.css","app.js","rdv-data.js","assets/rdv-icon.png","assets/portable-reference.js","assets/jobteaser-studapart.webp"])
    assert.ok(fs.existsSync(path.join(root,name)),name);
  assert.deepEqual(fs.readFileSync(path.join(root,"assets/rdv-icon.png")),fs.readFileSync(path.join(root,"android/app/src/main/res/drawable-nodpi/ic_launcher.png")));
  console.log("OK — sauvegarde PC → Android → PC, ancien JSON V2, image embarquée, fiche/carte, stockage local, export GitHub identique.");
})().catch(err=>{console.error(err);process.exitCode=1;});
