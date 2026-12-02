const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root=path.join(__dirname,'..');
function file(s){return fs.readFileSync(path.join(root,s),'utf8');}
test('frontend fornisce le sezioni di gestione',()=>{
  const html=file('frontend/index.html');
  for(const name of ['dashboard','reports','sales','payments','customers','orchards','harvests','stock','expenses','archive']){
    assert.ok(html.includes(`data-nav="${name}"`), name);
  }
  assert.ok(html.includes('data-action="check-updates"'));
});
test('CRUD, salvataggio asincrono e importazione OLEA in frontend',()=>{
  const js=file('frontend/app.js');
  assert.match(js,/async function commit\(previous\)/);
  assert.match(js,/desktopInvoke\('save_archive'/);
  assert.match(js,/expectedRevision:desktopRevision/);
  assert.match(js,/desktopInvoke\('load_archive'/);
  assert.match(js,/async function importFile/);
  assert.match(js,/async function saveRecord/);
  assert.match(js,/async function removeRecord/);
});
test('SQLite: WAL + transazione + storico + backup consistente',()=>{
  const rust=file('src-tauri/src/lib.rs');
  for(const bit of ['PRAGMA journal_mode=WAL','PRAGMA synchronous=FULL','TransactionBehavior::Immediate','archive_history','VACUUM INTO','expected_revision','integrity_check'])assert.ok(rust.includes(bit),bit);
});
test('build GitHub e updater SHA-256 integrato',()=>{
  const workflow=file('.github/workflows/release.yml');
  assert.match(workflow,/workflow_dispatch:/);
  assert.match(workflow,/TAURI_SIGNING_PRIVATE_KEY:/);
  assert.match(workflow,/--features updates/);
  assert.match(file('scripts/configure_updates.py'),/latest\.json/);
});

test('modulo vendite con barra Salva sempre visibile',()=>{
  const css=file('frontend/style.css');
  const js=file('frontend/app.js');
  assert.match(css, /#entry-form\{display:flex;flex:1 1 auto;min-height:0;flex-direction:column;overflow:hidden;\}/);
  assert.match(css, /#entry-form>\.dialog-body\{flex:1 1 auto;min-height:0;overflow-y:auto;/);
  assert.match(css, /#entry-form>\.dialog-footer\{flex:0 0 auto;/);
  assert.ok(js.includes("'Salva vendita'"));
});

test('CI Windows pubblica release e nessun tool extra è richiesto sul PC',()=>{
  const ci=file('.github/workflows/ci.yml');
  assert.ok(ci.includes('gh release create'));
  assert.ok(ci.includes('npx tauri build'));
  const js=file('frontend/app.js');
  assert.ok(js.includes('setTimeout(()=>checkForUpdates(true),1800)'));
  const cargo=file('src-tauri/Cargo.toml');
  assert.ok(cargo.includes('sha2 = "0.10"'));
  assert.ok(cargo.includes('reqwest ='));
});

test('updater GitHub integrato e protetto da verifica hash SHA256',()=>{
  const rust=file('src-tauri/src/github_updates.rs');
  const js=file('frontend/app.js');
  assert.match(rust,/api.github.com\/repos\/MatteoPorcu08\/olea-desktop\/releases/);
  assert.match(rust,/Sha256::digest/);
  assert.match(rust,/pre-update-/);
  assert.match(rust,/expected_version/);
  assert.match(js,/expectedVersion:info.version/);
  assert.match(js,/checkForUpdates\(true\),1800/);
});

test('mes e pari: percentuali diverse, vecchi oliveti e giacenza vendibile per campagna',()=>{
  const vm=require('node:vm');
  const js=file('frontend/app.js');
  const names=['round','sum','dataSeason','ownerPct','ownerLiters','myLiters','metrics','stockYear'];
  const functions=names.map(name=>{
    const source=js.split('\n').find(line=>line.startsWith('function '+name+'('));
    assert.ok(source, 'Funzione assente: '+name);
    return source;
  }).join('\n');
  const data={
    orchards:[
      {id:'a',name:'In mezzadria',sharecropping:true,ownerSharePercent:50},
      {id:'b',name:'Vecchio oliveto'}
    ],
    harvests:[
      {id:'h1',orchardId:'a',season:2026,liters:200,olivesKg:1200},
      {id:'h2',orchardId:'b',season:2026,liters:40,olivesKg:300},
      {id:'h3',orchardId:'a',season:2025,liters:100,olivesKg:600}
    ],
    sales:[{id:'s1',season:2026,liters:70,price:10}],
    adjustments:[{id:'ad1',season:2026,liters:10}],
    expenses:[],payments:[]
  };
  const ui={season:2026};
  const context={db:data,ui,CURRENT_YEAR:2026,
    bySeason:arr=>arr.filter(x=>x.season===ui.season),
    expensesOfSeason:()=>[],
    saleTotal:s=>s.liters*s.price,
    paid:()=>0
  };
  const fn=vm.runInNewContext(functions+'\n({ownerPct,ownerLiters,myLiters,metrics,stockYear})',context);
  assert.equal(fn.ownerPct(data.orchards[1]),0,'oliveti vecchi: quota tua 100%');
  assert.equal(fn.ownerPct({sharecropping:true}),50,'default 50%');
  assert.equal(fn.ownerLiters(data.harvests[0]),100);
  assert.equal(fn.myLiters(data.harvests[0]),100);
  let m=fn.metrics();
  assert.equal(m.produced,240,'produzione lorda sempre totale');
  assert.equal(m.ownerProduced,100);
  assert.equal(m.myProduced,140);
  assert.equal(m.stock,80,'magazzino = quota tua + rettifiche - vendite');
  assert.equal(fn.stockYear(2026),80);
  assert.equal(fn.stockYear(2025),50,'campagne separate');
  data.orchards[0].ownerSharePercent=30;
  m=fn.metrics();
  assert.equal(m.ownerProduced,60);
  assert.equal(m.myProduced,180);
  assert.equal(m.stock,120);
  data.orchards[0].sharecropping=false;
  m=fn.metrics();
  assert.equal(m.ownerProduced,0);
  assert.equal(m.myProduced,240);
  assert.equal(m.stock,180);
  data.orchards[0].sharecropping=true;
  data.orchards[0].ownerSharePercent=100;
  assert.equal(fn.stockYear(2026),-20,'una modifica a 100% deve risultare non valida per la giacenza');
  const precise={liters:1.01,orchardId:'a'};
  data.orchards[0].ownerSharePercent=50;
  assert.equal(fn.ownerLiters(precise)+fn.myLiters(precise),1.01,'quote sommate senza perdita per arrotondamento');
});

test('mes e pari: modulo oliveto, retroattività, blocco giacenze negative e CSV',()=>{
  const js=file('frontend/app.js'),css=file('frontend/style.css'),rust=file('src-tauri/src/lib.rs');
  for(const required of ['id="form-sharecropping"','id="form-ownerSharePercent"','updateOrchardSharePreview','fd.has(\'sharecropping\')',
    'ownerPct(old)!==ownerPct(p)',"type==='orchard'&&(!old||ownerPct(old)!==ownerPct(p))",'m.ownerProduced','m.myProduced',
    "'Quota proprietario'", "'La tua quota'", "'Mes e pari'"]) {
    assert.ok(js.includes(required),'Manca '+required);
  }
  assert.ok(css.includes('.summary-strip.summary-strip-five'));
  assert.ok(css.includes('.field .checkbox-row input[type="checkbox"]'));
  assert.ok(rust.includes('ownerSharePercent'));
  assert.ok(rust.includes('test_owner_share_validation'));
});

test('ripartizione spese: tua quota, proprietario, 50/50, frantoio e archivio storico',()=>{
  const vm=require('node:vm');
  const app=file('frontend/app.js');
  const helpers=app.slice(app.indexOf('const COST_ALLOCATION ='),app.indexOf('function metrics('));
  assert.ok(helpers.includes('function costParts('));
  const metricLine=app.split('\n').find(l=>l.startsWith('function metrics('));
  const groupLine=app.split('\n').find(l=>l.startsWith('function costGroups('));
  const db={
    expenses:[
      {id:'own',season:2026,category:'Raccolta',amount:100},
      {id:'split',season:2026,category:'Potatura',amount:300,costAllocation:'split',ownerCostPercent:40},
      {id:'owner',season:2026,category:'Carburante',amount:250,costAllocation:'owner'},
      {id:'legacy',season:2026,category:'Raccolta',amount:80},
      {id:'otherYear',season:2025,category:'Raccolta',amount:999,costAllocation:'mine'}
    ],
    harvests:[
      {id:'h1',season:2026,orchardId:'o1',liters:100,olivesKg:900,millingCost:220,costAllocation:'split',ownerCostPercent:50},
      {id:'h2',season:2026,orchardId:'o1',liters:50,olivesKg:400,millingCost:100,costAllocation:'owner'}
    ],
    orchards:[{id:'o1'}],
    sales:[{id:'sale1',season:2026,liters:5,price:200}],
    adjustments:[], payments:[]
  };
  const ctx={
    db,
    round:n=>Math.round((n+Number.EPSILON)*100)/100,
    sum:(arr,fn)=>arr.reduce((x,v)=>x+Number(fn(v)||0),0),
    bySeason:arr=>arr.filter(x=>x.season===2026),
    saleTotal:s=>s.liters*s.price,
    paid:()=>0,
    ownerLiters:()=>0,
    myLiters:h=>h.liters
  };
  const fn=vm.runInNewContext(helpers+'\n'+metricLine+'\n'+groupLine+'\n({costParts,costMode,expensesOfSeason,metrics,costGroups})',ctx);
  const a=fn.costParts({costAllocation:'split',ownerCostPercent:30},101.01);
  assert.equal(a.ownerAmount,30.30);
  assert.equal(a.mineAmount,70.71);
  assert.ok(Math.abs(a.ownerAmount+a.mineAmount-101.01)<0.000001,'le quote sommate devono ricostruire il totale al centesimo');
  assert.equal(fn.costParts({costAllocation:'owner'},200).mineAmount,0);
  assert.equal(fn.costParts({costAllocation:'mine'},200).mineAmount,200);
  assert.equal(fn.costParts({},200).mineAmount,200,'spese storiche non cambiano');
  const rows=fn.expensesOfSeason();
  assert.equal(rows.length,6,'4 spese manuali e 2 costi frantoio, senza doppioni');
  assert.equal(rows.find(x=>x.id==='owner').mineAmount,0);
  assert.equal(rows.find(x=>x.id==='h2').mineAmount,0);
  const m=fn.metrics();
  assert.equal(m.costsGross,1050);
  assert.equal(m.manualCosts,360);
  assert.equal(m.millingCosts,110);
  assert.equal(m.ownerCosts,580);
  assert.equal(m.costs,470);
  assert.equal(m.net,530,'il proprietario non riduce il ricavo personale');
  const groups=fn.costGroups();
  assert.equal(groups.some(g=>g[0]==='Carburante'),false,'nessun costo proprietario nei grafici');
  assert.equal(groups.find(g=>g[0]==='Frantoio')[1],110);
});

test('moduli spesa e frantoio: divisione selezionabile e voci escluse dal bilancio',()=>{
 const js=file('frontend/app.js'),css=file('frontend/style.css'),rust=file('src-tauri/src/lib.rs');
 for(const bit of ["field('costAllocation'","name=\"ownerCostPercent\"","costFormValues(fd)",
  "Paga tutto il proprietario","A tuo carico","m.manualCosts","m.millingCosts",
  "Pagate dal proprietario · non conteggiate","x.mineAmount===0",
  "updateCostSharePreview","costMode(x)"])assert.ok(js.includes(bit),'Manca: '+bit);
 assert.ok(js.includes('expensesOfSeason().filter(e=>e.mineAmount>0)'), 'ultime registrazioni senza costi del proprietario');
 assert.ok(css.includes('.cost-share-preview'));
 assert.ok(rust.includes('test_expense_cost_allocation_validation'));
 assert.ok(rust.includes('collection == "expenses" || collection == "harvests"'));
});
