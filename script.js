/* =================== UTIL =================== */
const $ = sel => document.querySelector(sel);
const $$ = sel => [...document.querySelectorAll(sel)];
const store = {
  get(k, fb){ try{ return JSON.parse(localStorage.getItem(k)) ?? fb }catch{ return fb } },
  set(k, v){ localStorage.setItem(k, JSON.stringify(v)) },
  del(k){ localStorage.removeItem(k) }
};
const currency = n => (n||0).toFixed(2);
const toastEl = $('#toast');
function toast(msg){ toastEl.textContent = msg; toastEl.classList.remove('hidden'); setTimeout(()=>toastEl.classList.add('hidden'), 2200); }
function switchSection(hideEl, showEl){ hideEl.classList.add('hidden'); showEl.classList.remove('hidden'); }

/* =================== SPLASH =================== */
const elSplash = $('#splash'), elLogin = $('#login');
const splashText = $('#splashText'), cross = $('.cross');
let iType=0, fullText='PRABHU MEDICALS';
function typeStep(){ if(iType<=fullText.length){ splashText.textContent=fullText.slice(0,iType++); setTimeout(typeStep,120);} }
window.addEventListener('load', ()=>{
  typeStep(); setTimeout(()=>{ cross.style.strokeOpacity=1; cross.style.transform='scale(1.06)' }, 500);
  setTimeout(()=>switchSection(elSplash, elLogin), 2600);
});

/* =================== SEED DATA =================== */
(function seedPasswords(){
  const pwd = store.get('pm_passwords', null);
  if(!pwd) store.set('pm_passwords', { admin:'Rajuop24', employee:'Sathish' });
})();
(function seedInventory(){
  if(store.get('pm_inventory', null)) return;
  const today=new Date(); const plus=d=>new Date(today.getTime()+d*86400000).toISOString().slice(0,10);
  store.set('pm_inventory', [
    {barcode:'890123000001', name:'Paracetamol 500mg', price:28, stock:50, expiry:plus(365)},
    {barcode:'890123000002', name:'Amoxicillin 250mg', price:120, stock:30, expiry:plus(180)},
    {barcode:'890123000003', name:'Cetirizine 10mg', price:45, stock:40, expiry:plus(420)},
    {barcode:'890123000004', name:'Vitamin D3 60k', price:110, stock:25, expiry:plus(90)},
    {barcode:'890123000005', name:'ORS Sachet', price:20, stock:100, expiry:plus(720)}
  ]);
})();

/* =================== LOGIN =================== */
$('#noDOB').addEventListener('change', e=>{
  $('#ageWrap').style.display = e.target.checked ? 'block' : 'none';
  $('#custDOB').disabled = e.target.checked;
});
$('#btnCust').addEventListener('click', ()=>{
  const name = $('#custName').value.trim();
  if(!name) return toast('Please enter your name');
  let age = null;
  const useAge = $('#noDOB').checked;
  if(useAge){
    age = parseInt($('#custAge').value,10);
    if(isNaN(age)||age<=0) return toast('Enter a valid age');
  }else{
    const dob = $('#custDOB').value;
    if(!dob) return toast('Please select Date of Birth or tick “I will enter age”.');
    age = calcAge(dob);
  }
  // Enforce single profile
  const existing = store.get('pm_profile', null);
  if(existing && existing.name !== name){
    if(!confirm(`This device already has a profile for ${existing.name}. Replace it with ${name}?`)) return;
    // wipe previous health records if replacing
    store.del('pm_health');
    store.del('pm_hr_frequent');
  }
  const profile = { name, age };
  store.set('pm_profile', profile);
  initCustomerSession(profile);
  switchSection(elLogin, $('#customer'));
});

$('#btnEmp').addEventListener('click', ()=>{
  const pass = $('#empPass').value;
  const { employee } = store.get('pm_passwords', {employee:'Sathish'});
  if(pass !== employee) return toast('Incorrect Employee password');
  initEmployee();
  switchSection(elLogin, $('#employee'));
});
$('#btnAdm').addEventListener('click', ()=>{
  const pass = $('#admPass').value;
  const { admin } = store.get('pm_passwords', {admin:'Rajuop24'});
  if(pass !== admin) return toast('Incorrect Admin password');
  initAdmin();
  switchSection(elLogin, $('#admin'));
});

$('#logoutCust').onclick = $('#logoutEmp').onclick = $('#logoutAdm').onclick = ()=>location.reload();

function calcAge(dobStr){
  const d=new Date(dobStr), t=new Date(); let age=t.getFullYear()-d.getFullYear();
  const m=t.getMonth()-d.getMonth(); if(m<0 || (m===0 && t.getDate()<d.getDate())) age--;
  return age;
}

/* =================== CUSTOMER PROFILE & GREETING =================== */
function initCustomerSession(profile){
  const {name, age} = profile;
  $('#custHello').textContent = `Customer — ${name}`;
  $('#custNameDisplay').textContent = name;
  $('#custAgeDisplay').textContent = age;
  // HR defaults
  $('#hrWhen').value = new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,16);
  // Setup tabs listeners
  setupTabs();
  // Setup HR
  hrSetup(profile);
  // Shop + Orders
  initShopControls();
  renderShopResults();
  renderOrderHistory();
}

/* =================== TABS =================== */
function setupTabs(){
  $$('.tabs .tab').forEach(btn=>{
    btn.addEventListener('click', ()=>{
      const wrap = btn.closest('section');
      wrap.querySelectorAll('.tab').forEach(t=>t.classList.remove('active'));
      wrap.querySelectorAll('.tabpanel').forEach(tp=>tp.classList.add('hidden'));
      btn.classList.add('active');
      const target = btn.getAttribute('data-tab');
      $('#'+target).classList.remove('hidden');
      $('#'+target).classList.add('active');
      if(target==='cust-orders') renderOrderHistory();
    });
  });
}

/* =================== HEALTH RECORDS (Categories → Tests) =================== */
/* Data model: categories with tests. Each test has:
   key, unit, eval(age, value) => { ok:boolean, severity:'slight'|'high'|'low', advice:string }
   Advice is friendly & professional; ok => green; !ok => red; severity tunes message.
*/
const CATS = [
  {
    cat:'Vitals',
    tests:[
      bpTest('Blood Pressure (Systolic)','mmHg','sys'),
      bpTest('Blood Pressure (Diastolic)','mmHg','dia')
    ]
  },
  {
    cat:'Diabetes',
    tests:[
      simpleRange('Fasting Sugar','mg/dL', v=>({
        ok: v<100, severity: v>=100 && v<126 ? 'slight' : v>=126 ? 'high' : '',
        advice: v<100 ? 'Healthy fasting glucose. Keep balanced meals and regular activity.'
          : v<126 ? 'Slightly high. Reduce refined carbs, walk 30 mins daily, hydrate well.'
          : 'High. Prioritize low-GI foods, daily exercise, and monitor regularly.'
      })),
      simpleRange('Postprandial Sugar (2h After Food)','mg/dL', v=>({
        ok: v<140, severity: v>=140 && v<200 ? 'slight' : v>=200 ? 'high' : '',
        advice: v<140 ? 'Healthy after-meal glucose. Great!'
          : v<200 ? 'Slightly high. Eat smaller portions, add fiber and protein to meals.'
          : 'High. Limit sweets & refined carbs; pair carbs with protein/fiber; walk after meals.'
      })),
      simpleRange('HbA1c','%', v=>({
        ok: v<5.7, severity: v>=5.7 && v<6.5 ? 'slight' : v>=6.5 ? 'high' : '',
        advice: v<5.7 ? 'Excellent glycemic control.'
          : v<6.5 ? 'Borderline. Improve meal quality, portion control, and consistency.'
          : 'High. Emphasize whole foods, regular activity, and follow monitoring schedule.'
      }))
    ]
  },
  {
    cat:'Lipid Profile',
    tests:[
      simpleRange('Total Cholesterol','mg/dL', v=>({
        ok: v<200, severity: v>=200 && v<240 ? 'slight' : v>=240 ? 'high' : '',
        advice: v<200 ? 'Healthy cholesterol level.'
          : v<240 ? 'Slightly high. Cut fried/processed foods; add oats, nuts, veggies.'
          : 'High. Focus on fiber-rich diet, avoid trans fats, and be consistent with exercise.'
      })),
      simpleRange('LDL Cholesterol','mg/dL', v=>({
        ok: v<100, severity: v>=100 && v<160 ? 'slight' : v>=160 ? 'high' : '',
        advice: v<100 ? 'Optimal LDL.'
          : v<160 ? 'Slightly high. Reduce saturated fat, add oats, legumes, and nuts.'
          : 'High. Limit red meat & fried foods; prioritize fiber and regular exercise.'
      })),
      simpleRange('HDL Cholesterol','mg/dL', v=>({
        ok: v>=40, severity: v<40 ? 'low' : '',
        advice: v>=40 ? 'Good HDL. Keep active.'
          : 'A bit low. Add healthy fats (nuts, olive oil), exercise, avoid smoking.'
      })),
      simpleRange('Triglycerides','mg/dL', v=>({
        ok: v<150, severity: v>=150 && v<200 ? 'slight' : v>=200 ? 'high' : '',
        advice: v<150 ? 'Healthy triglycerides.'
          : v<200 ? 'Slightly high. Reduce sugar/alcohol; increase activity.'
          : 'High. Cut refined carbs; focus on lean protein, veggies, and daily movement.'
      }))
    ]
  },
  {
    cat:'Thyroid Function',
    tests:[
      simpleRange('TSH','mIU/L', v=>({
        ok: v>=0.4 && v<=4.0,
        severity: v>4.0 && v<=10 ? 'slight' : (v>10 || v<0.1) ? 'high' : (v<0.4 ? 'slight' : ''),
        advice: v>=0.4&&v<=4.0 ? 'TSH is within range.'
          : v>4.0&&v<=10 ? 'Slightly elevated. Ensure iodine (iodized salt, seafood); recheck as advised.'
          : v>10 ? 'High. Support with balanced diet and follow monitoring plan.'
          : v<0.4 ? 'A bit low. Maintain consistent meal/timing; follow up as needed.'
          : 'Please recheck if symptoms persist.'
      })),
      simpleRange('Free T4','ng/dL', v=>({
        ok: v>=0.8 && v<=1.8,
        severity: v<0.8 ? 'low' : v>1.8 ? 'high' : '',
        advice: v>=0.8&&v<=1.8 ? 'Free T4 looks good.'
          : v<0.8 ? 'Slightly low. Ensure adequate iodine/protein; keep routine consistent.'
          : 'Slightly high. Maintain regular sleep and stress control; follow plan.'
      })),
      simpleRange('Free T3','pg/mL', v=>({
        ok: v>=2.3 && v<=4.2,
        severity: v<2.3 ? 'low' : v>4.2 ? 'high' : '',
        advice: v>=2.3&&v<=4.2 ? 'Free T3 within healthy range.'
          : v<2.3 ? 'A bit low. Balanced diet with iodine & selenium (eggs, fish, nuts).'
          : 'A bit high. Focus on regular routines and stress management.'
      })),
      simpleRange('Thyroid Antibodies (TPO)','IU/mL', v=>({
        ok: v<35, severity: v>=35 && v<100 ? 'slight' : v>=100 ? 'high' : '',
        advice: v<35 ? 'Antibodies within expected range.'
          : v<100 ? 'Mildly elevated. Prioritize anti-inflammatory foods and stress control.'
          : 'Elevated. Focus on balanced nutrition, gentle activity, and follow monitoring plan.'
      }))
    ]
  },
  {
    cat:'Liver Function (LFT)',
    tests:[
      simpleRange('ALT (SGPT)','U/L', v=>({
        ok: v>=7 && v<=56, severity: v<7 ? 'low' : v>56 ? 'high' : '',
        advice: v>=7&&v<=56 ? 'ALT is within range.'
          : v>56 ? 'Slightly high. Limit alcohol/fried foods; hydrate well.'
          : 'Slightly low—often not concerning if asymptomatic.'
      })),
      simpleRange('AST (SGOT)','U/L', v=>({
        ok: v>=10 && v<=40, severity: v<10 ? 'low' : v>40 ? 'high' : '',
        advice: v>=10&&v<=40 ? 'AST is within range.'
          : v>40 ? 'Slightly high. Emphasize hydration, rest, and avoid heavy alcohol.'
          : 'A bit low—usually not worrisome.'
      })),
      simpleRange('Bilirubin (Total)','mg/dL', v=>({
        ok: v>=0.1 && v<=1.2, severity: v<0.1 ? 'low' : v>1.2 ? 'high' : '',
        advice: v>=0.1&&v<=1.2 ? 'Bilirubin within range.'
          : v>1.2 ? 'Slightly high. Stay hydrated; if persistent, follow up.'
          : 'A bit low—generally fine.'
      })),
      simpleRange('Albumin','g/dL', v=>({
        ok: v>=3.5 && v<=5.0, severity: v<3.5 ? 'low' : v>5.0 ? 'high' : '',
        advice: v>=3.5&&v<=5.0 ? 'Albumin is healthy.'
          : v<3.5 ? 'Slightly low. Ensure adequate protein intake (pulses, eggs, fish).'
          : 'Slight rise—hydrate and maintain balanced protein intake.'
      }))
    ]
  },
  {
    cat:'Kidney Function (KFT)',
    tests:[
      simpleRange('Creatinine (Serum)','mg/dL', v=>({
        ok: v>=0.6 && v<=1.3, severity: v<0.6 ? 'low' : v>1.3 ? 'high' : '',
        advice: v>=0.6&&v<=1.3 ? 'Creatinine is in range.'
          : v>1.3 ? 'Slightly high. Hydrate well; moderate protein and salt.'
          : 'A bit low—can be normal in low muscle mass.'
      })),
      simpleRange('Urea (BUN)','mg/dL', v=>({
        ok: v>=7 && v<=20, severity: v<7 ? 'low' : v>20 ? 'high' : '',
        advice: v>=7&&v<=20 ? 'BUN within range.'
          : v>20 ? 'Slightly high. Increase fluids; review protein intake.'
          : 'Slightly low. Ensure adequate nutrition.'
      })),
      simpleRange('Sodium','mEq/L', v=>({
        ok: v>=135 && v<=145, severity: v<135 ? 'low' : v>145 ? 'high' : '',
        advice: v>=135&&v<=145 ? 'Sodium in range.'
          : v<135 ? 'A bit low. Hydrate with electrolyte balance; avoid excessive water alone.'
          : 'A bit high. Limit salty foods; hydrate adequately.'
      })),
      simpleRange('Potassium','mEq/L', v=>({
        ok: v>=3.5 && v<=5.0, severity: v<3.5 ? 'low' : v>5.0 ? 'high' : '',
        advice: v>=3.5&&v<=5.0 ? 'Potassium looks good.'
          : v<3.5 ? 'Slightly low. Add potassium-rich foods (banana, spinach, avocado).'
          : 'Slightly high. Moderate high-potassium foods; follow electrolyte balance.'
      }))
    ]
  },
  {
    cat:'CBC (Complete Blood Count)',
    tests:[
      simpleRange('Hemoglobin','g/dL', v=>({
        ok: v>=12 && v<=17.5, severity: v<12 ? 'low' : v>17.5 ? 'high' : '',
        advice: v>=12&&v<=17.5 ? 'Hemoglobin within expected range.'
          : v<12 ? 'Slightly low. Add iron-rich foods (greens, legumes), vitamin C with meals.'
          : 'Slightly high—hydrate and consider rechecking if persistent.'
      })),
      simpleRange('WBC','10^3/µL', v=>({
        ok: v>=4 && v<=11, severity: v<4 ? 'low' : v>11 ? 'high' : '',
        advice: v>=4&&v<=11 ? 'WBC count is normal.'
          : v<4 ? 'A bit low—support with sleep, nutrition, and hygiene.'
          : 'Slightly high—common with minor infections; rest and fluids.'
      })),
      simpleRange('Platelets','10^3/µL', v=>({
        ok: v>=150 && v<=450, severity: v<150 ? 'low' : v>450 ? 'high' : '',
        advice: v>=150&&v<=450 ? 'Platelets are in range.'
          : v<150 ? 'A little low—avoid unnecessary aspirin; recheck if symptomatic.'
          : 'A little high—hydrate; recheck if persistent.'
      }))
    ]
  },
  {
    cat:'Vitamins & Minerals',
    tests:[
      simpleRange('Vitamin D','ng/mL', v=>({
        ok: v>=30 && v<=100, severity: v<30 ? (v<20?'high':'slight') : v>100 ? 'high' : '',
        advice: v>=30&&v<=100 ? 'Great Vitamin D level.'
          : v<20 ? 'Deficient. Get sunlight, include fortified foods, and follow supplementation advice.'
          : v<30 ? 'Insufficient. Increase sunlight exposure and Vitamin D-rich foods.'
          : 'High—avoid excess supplementation.'
      })),
      simpleRange('Vitamin B12','pg/mL', v=>({
        ok: v>=300 && v<=900, severity: v<300 ? (v<200?'high':'slight') : v>900 ? 'high' : '',
        advice: v>=300&&v<=900 ? 'Vitamin B12 is in range.'
          : v<300 ? 'A bit low. Add dairy, eggs, fish; consider supplementation guidance.'
          : 'A little high—usually from supplements.'
      })),
      simpleRange('Calcium','mg/dL', v=>({
        ok: v>=8.6 && v<=10.2, severity: v<8.6 ? 'low' : v>10.2 ? 'high' : '',
        advice: v>=8.6&&v<=10.2 ? 'Calcium looks good.'
          : v<8.6 ? 'Slightly low. Include dairy, leafy greens; ensure Vitamin D.'
          : 'Slightly high—hydrate; moderate high-calcium supplements.'
      })),
      simpleRange('Serum Iron','µg/dL', v=>({
        ok: v>=60 && v<=170, severity: v<60 ? 'low' : v>170 ? 'high' : '',
        advice: v>=60&&v<=170 ? 'Serum iron is in range.'
          : v<60 ? 'A bit low. Iron-rich foods + vitamin C; avoid tea/coffee with meals.'
          : 'A bit high—avoid excess iron supplements.'
      }))
    ]
  }
];

// Helpers to define tests
function simpleRange(key, unit, evaluator){ return { key, unit, eval: evaluator }; }
function bpTest(key, unit, which){
  return {
    key, unit,
    eval:(age, v)=>{
      const val = Number(v);
      // Age-aware upper ranges (rough guide)
      const ranges = which==='sys'
        ? (age<40? [90,130] : age<60? [90,135] : [100,145])
        : (age<40? [60,85]  : age<60? [60,88]  : [65,90]);
      const [lo, hi] = ranges;
      if(val>=lo && val<=hi) return {ok:true, severity:'', advice: `Healthy ${which==='sys'?'systolic':'diastolic'} pressure. Keep active, manage stress, and sleep well.`};
      if(val>hi){
        const diff=val-hi;
        return {
          ok:false,
          severity: diff<=10 ? 'slight':'high',
          advice: diff<=10
            ? `Slightly high — focus on stress management, limit salt, and add potassium-rich foods (banana, spinach, avocado, potatoes).`
            : `High — reduce salt, avoid processed foods, maintain daily walks, and track readings consistently.`
        };
      }else{
        const diff=lo-val;
        return {
          ok:false,
          severity: diff<=10 ? 'slight':'high',
          advice: diff<=10
            ? `A little low — hydrate well, consider slightly increasing salt intake, and eat small, frequent meals.`
            : `Low — stay hydrated, avoid sudden standing, and monitor symptoms like dizziness.`
        };
      }
    }
  };
}

/* HR UI state */
let hrChart = null;
let hrSelectedTest = null;
let currentProfile = null;

function hrSetup(profile){
  currentProfile = profile;
  // categories
  const catBox = $('#hrCategories'); catBox.innerHTML='';
  CATS.forEach(c=>{
    const chip=document.createElement('button'); chip.className='chip'; chip.textContent=c.cat;
    chip.onclick=()=>renderHRTestsForCategory(c.cat);
    catBox.appendChild(chip);
  });
  // search
  $('#hrSearchBtn').onclick = filterHRTests;
  $('#hrSearch').addEventListener('input', filterHRTests);
  // controls
  $('#hrAddBtn').onclick = hrAddRecord;
  $('#hrExport').onclick = hrExportPDF;
  $('#hrResetProfile').onclick = resetProfile;
  $('#hrCompareA').addEventListener('change', renderHRCompare);
  $('#hrCompareB').addEventListener('change', renderHRCompare);
  // defaults
  renderHRFrequent();
  filterHRTests();
}

function renderHRTestsForCategory(catName){
  const cat = CATS.find(c=>c.cat===catName);
  const box = $('#hrResults'); box.innerHTML='';
  if(!cat) return;
  cat.tests.forEach(t=>{
    const chip=document.createElement('button'); chip.className='chip'; chip.textContent=t.key;
    chip.onclick=()=>selectHRTest(t.key, true);
    box.appendChild(chip);
  });
}

function filterHRTests(){
  const q = $('#hrSearch').value.toLowerCase().trim();
  const box = $('#hrResults'); box.innerHTML='';
  CATS.flatMap(c=>c.tests).filter(t=>t.key.toLowerCase().includes(q)).forEach(t=>{
    const chip=document.createElement('button'); chip.className='chip'; chip.textContent=t.key;
    chip.onclick=()=>selectHRTest(t.key, true);
    box.appendChild(chip);
  });
}

function renderHRFrequent(){
  const freqAll = store.get('pm_hr_frequent', {});
  const list = (freqAll.profileName===currentProfile?.name ? (freqAll.items||[]) : []);
  const box = $('#hrFrequent'); box.innerHTML = '';
  if(list && list.length){
    const label=document.createElement('div'); label.className='muted mini'; label.textContent='Recent tests:';
    box.appendChild(label);
    list.slice(0,6).forEach(k=>{
      const chip=document.createElement('button'); chip.className='chip'; chip.textContent=k;
      chip.onclick=()=>selectHRTest(k,false);
      box.appendChild(chip);
    });
  }
}

function selectHRTest(name, recordFreq=false){
  hrSelectedTest = name;
  $('#hrSelected').value = name;
  if(recordFreq){
    const f = store.get('pm_hr_frequent', {});
    const items = f.profileName===currentProfile.name ? (f.items||[]) : [];
    const updated = [name, ...items.filter(x=>x!==name)];
    store.set('pm_hr_frequent', { profileName: currentProfile.name, items: updated });
    renderHRFrequent();
  }
  renderHRTable(); // refresh chart and table for selected test
}

function getHRAll(){ return store.get('pm_health', {}); }
function setHRAll(all){ store.set('pm_health', all); }

function hrAddRecord(){
  if(!hrSelectedTest) return toast('Select a test first');
  const val = parseFloat($('#hrValue').value);
  if(isNaN(val)) return toast('Enter a valid number');
  const when = $('#hrWhen').value || new Date().toISOString();

  const def = findTest(hrSelectedTest);
  if(!def) return toast('Test not found');

  const result = def.eval(currentProfile.age, val);
  const rec = { date: when, value: val, status: result.ok?'Green':'Red', advice: personalize(result.advice) };

  const all = getHRAll();
  if(!all[currentProfile.name]) all[currentProfile.name] = {};
  if(!all[currentProfile.name][hrSelectedTest]) all[currentProfile.name][hrSelectedTest]=[];
  all[currentProfile.name][hrSelectedTest].push(rec);
  setHRAll(all);

  $('#hrValue').value='';
  renderHRTable();
}

function personalize(msg){ return msg.replaceAll('[Name]', currentProfile.name); }

function findTest(key){ for(const c of CATS){ const t=c.tests.find(x=>x.key===key); if(t) return t; } return null; }

function renderHRTable(){
  const tbody = $('#hrTableBody'); tbody.innerHTML='';
  const all = getHRAll();
  const list = ((all[currentProfile?.name]||{})[hrSelectedTest]||[]);
  list.forEach(r=>{
    const tr=document.createElement('tr');
    tr.innerHTML=`
      <td>${fmtDate(r.date)}</td>
      <td>${r.value}</td>
      <td>${r.status==='Green' ? '<span class="status-ok">Green</span>' : '<span class="status-bad">Red</span>'}</td>
      <td>${r.advice}</td>`;
    tbody.appendChild(tr);
  });
  // compare selects
  const selA=$('#hrCompareA'), selB=$('#hrCompareB');
  [selA,selB].forEach(sel=>{ sel.innerHTML='<option value="">Select</option>'; });
  list.forEach((r,idx)=>{
    const o=document.createElement('option'); o.value=idx; o.textContent=`${fmtDate(r.date)} — ${r.value}`;
    selA.appendChild(o); selB.appendChild(o.cloneNode(true));
  });
  renderHRChart(list);
  renderHRCompare();
}

function renderHRChart(list){
  const ctx = $('#hrChart');
  const labels = list.map(r=>fmtDate(r.date));
  const data = list.map(r=>r.value);
  if(hrChart) hrChart.destroy();
  hrChart = new Chart(ctx, { type:'line', data:{ labels, datasets:[{label: hrSelectedTest||'Trend', data, borderWidth:2, tension:.3}]}, options:{responsive:true, animation:{duration:700}}});
}

function renderHRCompare(){
  const all = getHRAll();
  const list = ((all[currentProfile?.name]||{})[hrSelectedTest]||[]);
  const a=parseInt($('#hrCompareA').value,10), b=parseInt($('#hrCompareB').value,10);
  const out=$('#hrCompareOut');
  if(isNaN(a)||isNaN(b)||a===b){ out.textContent=''; return; }
  const A=list[a], B=list[b]; const diff=(B.value - A.value).toFixed(2);
  out.innerHTML = `<b>${fmtDate(A.date)}</b> vs <b>${fmtDate(B.date)}</b> → Difference: <b>${diff}</b>`;
}

function hrExportPDF(){
  if(!hrSelectedTest) return toast('Select a test first');
  const all=getHRAll(); const list=((all[currentProfile?.name]||{})[hrSelectedTest]||[]);
  if(!list.length) return toast('No records to export');
  const { jsPDF } = window.jspdf; const doc=new jsPDF();
  doc.setFontSize(18); doc.text(`My Health Records - ${hrSelectedTest}`, 14, 18);
  doc.setFontSize(12); let y=28;
  list.forEach(r=>{ const line=`${fmtDate(r.date)} — ${r.value} — ${r.status} — ${r.advice}`; doc.text(line,14,y); y+=8; if(y>280){doc.addPage(); y=20;} });
  doc.save(`${currentProfile.name}_${hrSelectedTest}_records.pdf`);
}

function fmtDate(d){ try{ const dt=new Date(d); return dt.toLocaleString(); }catch{ return d } }

function resetProfile(){
  if(!confirm('This will remove your health records on this device. Continue?')) return;
  store.del('pm_health'); store.del('pm_hr_frequent'); store.del('pm_profile');
  toast('Profile reset. Returning to login…'); setTimeout(()=>location.reload(), 600);
}

/* =================== SHOP / BOOKINGS =================== */
let custCart = [];
function inv(){ return store.get('pm_inventory', []); }
function setInv(v){ store.set('pm_inventory', v); }

function initShopControls(){
  // time selectors: hours 1-12, minutes 00/15/30/45
  const hSel=$('#pickupHour'), mSel=$('#pickupMinute');
  hSel.innerHTML = Array.from({length:12},(_,i)=>`<option>${i+1}</option>`).join('');
  mSel.innerHTML = ['00','15','30','45'].map(m=>`<option>${m}</option>`).join('');
  $('#shopSearchBtn').onclick = renderShopResults;
  $('#shopSearch').addEventListener('input', renderShopResults);
  $('#confirmBooking').onclick = confirmBooking;
}

function renderShopResults(){
  const q=$('#shopSearch').value.toLowerCase().trim();
  const box=$('#shopResults'); box.innerHTML='';
  inv().filter(m=>(m.name.toLowerCase().includes(q)||m.barcode.includes(q))&&m.stock>0).forEach(m=>{
    const el=document.createElement('div'); el.className='item';
    el.innerHTML=`
      <div class="meta">
        <b>${m.name}</b>
        <span class="muted">Barcode: ${m.barcode} • Exp: ${m.expiry}</span>
      </div>
      <div class="row gap">
        <span class="price">₹${currency(m.price)}</span>
        <input type="number" min="1" max="${m.stock}" value="1" class="input" style="width:80px" />
        <button class="btn blue">Add</button>
      </div>`;
    const qtyInput=el.querySelector('input');
    el.querySelector('button').onclick=()=>addToCart(m.barcode, parseInt(qtyInput.value||1,10));
    box.appendChild(el);
  });
  renderCart();
}

function addToCart(barcode, qty){
  const m=inv().find(x=>x.barcode===barcode); if(!m) return toast('Item not found');
  if(qty<1) return; if(qty>m.stock) return toast('Not enough stock');
  const ex=custCart.find(x=>x.barcode===barcode);
  if(ex) ex.qty = Math.min(ex.qty+qty, m.stock); else custCart.push({barcode:m.barcode, name:m.name, price:m.price, qty});
  renderCart();
}

function renderCart(){
  const body=$('#shopCartBody'); body.innerHTML=''; let total=0;
  custCart.forEach((it,i)=>{
    const line=it.price*it.qty; total+=line;
    const tr=document.createElement('tr');
    tr.innerHTML=`
      <td>${it.name}</td>
      <td><input data-i="${i}" type="number" min="1" value="${it.qty}" class="input" style="width:80px"></td>
      <td>₹${currency(it.price)}</td>
      <td>₹${currency(line)}</td>
      <td><button data-i="${i}" class="btn ghost">✕</button></td>`;
    tr.querySelector('input').onchange=(e)=>{
      const idx=parseInt(e.target.dataset.i,10); const q=parseInt(e.target.value,10)||1; custCart[idx].qty=q; renderCart();
    };
    tr.querySelector('button').onclick=(e)=>{ const idx=parseInt(e.target.dataset.i,10); custCart.splice(idx,1); renderCart(); };
    body.appendChild(tr);
  });
  $('#shopTotal').textContent = currency(total);
}

function confirmBooking(){
  if(!custCart.length) return toast('No medicines selected.');
  const date=$('#pickupDate').value, hr=$('#pickupHour').value, mn=$('#pickupMinute').value, ap=$('#pickupAmpm').value;
  if(!date) return toast('Please select a pickup date');
  const pickup = `${date} ${hr}:${mn} ${ap}`;
  const total = custCart.reduce((s,x)=>s+x.price*x.qty,0);
  const bookings = store.get('pm_bookings', []);
  const profile = store.get('pm_profile', {name:'Customer'});
  const order = {
    id: 'B'+Date.now(),
    user: profile.name,
    at: new Date().toISOString(),
    items: custCart.map(x=>({name:x.name, qty:x.qty, price:x.price})),
    pickup, total, status:'Placed'
  };
  bookings.push(order); store.set('pm_bookings', bookings);
  custCart=[]; renderCart(); renderOrderHistory();
  toast('🎉 Order placed! Please pay cash at pickup.');
}

function renderOrderHistory(){
  const box=$('#orderList'); if(!box) return;
  const profile=store.get('pm_profile', null); if(!profile){ box.innerHTML='<p class="muted">No profile</p>'; return; }
  const all=store.get('pm_bookings', []).filter(b=>b.user===profile.name);
  if(!all.length){ box.innerHTML='<p class="muted">No orders placed yet.</p>'; return; }
  box.innerHTML='';
  all.slice().reverse().forEach(b=>{
    const card=document.createElement('div'); card.className='item';
    const items=b.items.map(x=>`${x.name} ×${x.qty}`).join(', ');
    card.innerHTML=`
      <div class="meta">
        <b>📅 ${fmtDate(b.at)} — Pickup: ${b.pickup}</b>
        <span class="muted">💊 ${items}</span>
        <span class="strong">₹${currency(b.total)}</span>
      </div>
      <div class="row gap">
        <button class="btn red">Cancel</button>
      </div>`;
    card.querySelector('button').onclick=()=>{
      if(confirm('Cancel and delete this order?')){ deleteOrder(b.id); renderOrderHistory(); }
    };
    box.appendChild(card);
  });
}
function deleteOrder(id){
  const all=store.get('pm_bookings', []);
  const filtered=all.filter(b=>b.id!==id);
  store.set('pm_bookings', filtered);
}

/* =================== EMPLOYEE =================== */
let billItems=[];
$('#billAdd').onclick = ()=>{
  const bc=$('#billBarcode').value.trim(); const qty=parseInt($('#billQty').value||1,10);
  if(!bc) return toast('Enter barcode');
  const invList=inv(); const m=invList.find(x=>x.barcode===bc);
  if(!m) return toast('Item not found');
  if(qty<1) return; if(qty>m.stock) return toast('Not enough stock');
  const ex=billItems.find(x=>x.barcode===bc);
  if(ex) ex.qty=Math.min(ex.qty+qty,m.stock); else billItems.push({barcode:m.barcode,name:m.name,price:m.price,qty});
  renderBill();
};
$('#completeSale').onclick=()=>{
  if(!billItems.length) return toast('No items in bill');
  const invList=inv();
  billItems.forEach(it=>{ const m=invList.find(x=>x.barcode===it.barcode); if(m) m.stock=Math.max(0,m.stock-it.qty); });
  setInv(invList);
  const sales=store.get('pm_sales', []); const total=billItems.reduce((s,x)=>s+x.qty*x.price,0);
  sales.push({ at:new Date().toISOString(), items: billItems.map(x=>({name:x.name, qty:x.qty, price:x.price})), total });
  store.set('pm_sales', sales);
  billItems=[]; renderBill(); toast('Cash sale completed');
};
function renderBill(){
  const body=$('#billBody'); body.innerHTML=''; let total=0;
  billItems.forEach((it,i)=>{
    const line=it.qty*it.price; total+=line;
    const tr=document.createElement('tr');
    tr.innerHTML=`
      <td>${it.name}</td><td>${it.qty}</td><td>₹${currency(it.price)}</td><td>₹${currency(line)}</td>
      <td><button data-i="${i}" class="btn ghost">Remove</button></td>`;
    tr.querySelector('button').onclick=(e)=>{ const idx=parseInt(e.target.dataset.i,10); billItems.splice(idx,1); renderBill(); };
    body.appendChild(tr);
  });
  $('#billTotal').textContent=currency(total);
}
function initEmployee(){ renderBill(); setupTabs(); }

/* =================== ADMIN =================== */
function initAdmin(){
  setupTabs(); renderInventory(); renderBookings(); renderSales();
  $('#invSearch').addEventListener('input', renderInventory);
  $('#saveMed').onclick=()=>{
    const med=grabMed(''); if(!med.barcode||!med.name) return toast('Barcode & Name required');
    const invList=inv(); const i=invList.findIndex(x=>x.barcode===med.barcode);
    if(i>=0) invList[i]={...invList[i],...med}; else invList.push(med);
    setInv(invList); renderInventory(); toast('Saved');
  };
  $('#delMed').onclick=()=>{
    const bc=$('#medBarcode').value.trim(); if(!bc) return;
    setInv(inv().filter(x=>x.barcode!==bc)); renderInventory(); toast('Deleted (if existed)');
  };
  $('#sendOtp').onclick=sendOTP; $('#applyPass').onclick=applyNewPassword;
}
function grabMed(s){ return { barcode:$('#medBarcode'+s).value.trim(), name:$('#medName'+s).value.trim(),
  price:parseFloat($('#medPrice'+s).value||0), stock:parseInt($('#medStock'+s).value||0,10), expiry:$('#medExpiry'+s).value }; }

function expiryStatus(exp){
  const today=new Date(), d=new Date(exp), diff=(d-today)/86400000;
  if(isNaN(diff)) return {text:'N/A', cls:'badge'};
  if(diff<0) return {text:'Expired', cls:'badge red'};
  if(diff<=30) return {text:`Exp in ${Math.ceil(diff)}d`, cls:'badge amber'};
  return {text:'OK', cls:'badge green'};
}
function renderInventory(){
  const q=($('#invSearch')?.value||'').toLowerCase().trim();
  const body=$('#invBody'); body.innerHTML='';
  inv().filter(m=>m.name.toLowerCase().includes(q)||m.barcode.includes(q)).forEach(m=>{
    const st=expiryStatus(m.expiry);
    const tr=document.createElement('tr');
    tr.innerHTML=`<td>${m.barcode}</td><td>${m.name}</td><td>₹${currency(m.price)}</td><td>${m.stock}</td><td>${m.expiry||'-'}</td><td><span class="${st.cls}">${st.text}</span></td>`;
    body.appendChild(tr);
  });
}
function renderBookings(){
  const body=$('#bookBody'); if(!body) return;
  const bookings=store.get('pm_bookings', []);
  body.innerHTML='';
  bookings.forEach((b,idx)=>{
    const items=b.items.map(x=>`${x.name} ×${x.qty}`).join(', ');
    const tr=document.createElement('tr');
    tr.innerHTML=`
      <td>${b.user}</td><td>${items}</td><td>${b.pickup}</td><td>₹${currency(b.total)}</td>
      <td><span class="badge ${b.status==='Placed'?'amber':'green'}">${b.status}</span></td>
      <td><button data-i="${idx}" class="btn ghost">Ready</button> <button data-d="${idx}" class="btn green">Picked</button></td>`;
    tr.querySelector('[data-i]').onclick=e=>{ bookings[e.target.dataset.i].status='Ready'; store.set('pm_bookings', bookings); renderBookings(); };
    tr.querySelector('[data-d]').onclick=e=>{ bookings[e.target.dataset.d].status='Picked'; store.set('pm_bookings', bookings); renderBookings(); };
    body.appendChild(tr);
  });
}
function renderSales(){
  const body=$('#salesBody'); if(!body) return; body.innerHTML=''; let total=0;
  const sales=store.get('pm_sales', []);
  sales.forEach(s=>{ total+=s.total; const items=s.items.map(x=>`${x.name}×${x.qty}`).join(', ');
    const tr=document.createElement('tr'); tr.innerHTML=`<td>${fmtDate(s.at)}</td><td>${items}</td><td>₹${currency(s.total)}</td>`; body.appendChild(tr);
  });
  $('#salesTotal').textContent=currency(total);
}

/* Security */
let tempOTP=null;
function sendOTP(){
  const pin=$('#secPin').value.trim();
  if(pin!=='1947') return toast('Invalid Security PIN');
  tempOTP=(''+Math.floor(100000+Math.random()*900000));
  $('#otpInfo').textContent=`OTP sent to 9902147053 / 9008336890 (demo OTP: ${tempOTP})`;
}
function applyNewPassword(){
  if(!tempOTP) return toast('Send OTP first');
  if($('#otpIn').value.trim()!==tempOTP) return toast('Incorrect OTP');
  const which=$('#whichPass').value; const newP=$('#newPass').value.trim(); if(!newP) return toast('Enter new password');
  const pwd=store.get('pm_passwords', {}); if(which==='admin') pwd.admin=newP; else pwd.employee=newP; store.set('pm_passwords', pwd);
  tempOTP=null; $('#otpInfo').textContent='Password updated.';
}

/* =================== INIT GLOBAL KEY HANDLERS =================== */
document.addEventListener('keydown', e=>{
  if(e.key==='Enter' && !$('#customer')?.classList.contains('hidden')){
    // no-op (prevent accidental submits)
  }
});

/* =================== RANGE HELPER GENERATOR =================== */
// Already implemented via per-test eval functions above.
