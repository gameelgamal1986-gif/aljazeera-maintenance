
import { initializeApp } from "firebase/app";

import {
  getAuth,
  signInWithEmailAndPassword,
  onAuthStateChanged,
  signOut
} from "firebase/auth";

import {
  initializeFirestore,
  getFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  collection,
  getDocs,
  getDocsFromCache,
  doc,
  getDoc,
  getDocFromCache,
  writeBatch,
  serverTimestamp,
  runTransaction,
  addDoc,
  updateDoc,
  deleteDoc
} from "firebase/firestore";

// إعدادات Firebase
const firebaseConfig = {
  apiKey: "AIzaSyBPNkMCqJ1iuDwJXpvCXpM60_xmW-PcaKw",
  authDomain: "aljazeera-maintenance.firebaseapp.com",
  projectId: "aljazeera-maintenance",
  storageBucket: "aljazeera-maintenance.firebasestorage.app",
  messagingSenderId: "632421407368",
  appId: "1:632421407368:web:53da009c84c09abde91d3d",
  measurementId: "G-B5SXD1FSWB"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);

let db;

try {
  db = initializeFirestore(app, {
    localCache: persistentLocalCache({
      tabManager: persistentMultipleTabManager()
    })
  });
} catch (error) {
  console.warn("استخدام قاعدة البيانات الموجودة:", error);
  db = getFirestore(app);
}

const $ = id => document.getElementById(id);

const status = $("status");
const login = $("login");
const dashboard = $("dashboard");
const content = $("content");

let currentSection = "equipment";
let equipmentRecords = [];
let planRecords = [];
let currentUser = null;
let currentProfile = null;
let editingPlan = null;

// سجلات المجمدة رقم 1 A وB المخفية مؤقتاً
// لا يتم حذفها من Firebase
const HIDDEN_EQUIPMENT_IDS = new Set([
  "FREEZER-01-B",
  "FhB7Ke8id50dAhFQWecx",
  "freezer_1_A",
  "freezer_1_B"
]);

// سجلات محتملة التكرار للمراجعة فقط
// لا يتم حذفها أو دمجها تلقائياً
const POSSIBLE_DUPLICATE_IDS = new Set([
  "FREEZER-02",
  "freezer_2"
]);

// أسماء المعدات بالعربية والإنجليزية
const EQUIPMENT_NAMES = {
  "equipmentName": "مصنع الثلج | Ice Factory",
  "FREEZER-02": "المجمدة رقم 2 | Freezer No. 2",
  "freezer_2": "المجمدة رقم 2 | Freezer No. 2",
  "freezer_3": "المجمدة رقم 3 | Freezer No. 3",
  "ac_packaging_hall": "وحدة تكييف صالة التغليف | Packaging Hall AC",
  "ac_stores_hall_16_17": "وحدة تكييف صالة مخازن 16 و17 | Stores Hall AC",
  "chiller_unit": "وحدة الشيلر | Chiller Unit",
  "cold_store_16_1": "مخزن التبريد رقم 16 - الوحدة 1 | Cold Store 16 - Unit 1",
  "cold_store_16_2": "مخزن التبريد رقم 16 - الوحدة 2 | Cold Store 16 - Unit 2",
  "cold_store_17_1": "مخزن التبريد رقم 17 - الوحدة 1 | Cold Store 17 - Unit 1",
  "cold_store_17_2": "مخزن التبريد رقم 17 - الوحدة 2 | Cold Store 17 - Unit 2",
  "cold_store_8_1": "مخزن التبريد رقم 8 - الوحدة 1 | Cold Store 8 - Unit 1",
  "cold_store_8_2": "مخزن التبريد رقم 8 - الوحدة 2 | Cold Store 8 - Unit 2",
  "holding_unit_1": "الحافظة رقم 1 | Holding Unit 1",
  "holding_unit_2": "الحافظة رقم 2 | Holding Unit 2",
  "holding_unit_3": "الحافظة رقم 3 | Holding Unit 3",
  "holding_unit_3_2": "الحافظة رقم 3 - الوحدة 2 | Holding Unit 3 - Unit 2"
};

function isHiddenEquipment(item) {
  const id = String(item.id || "").trim();

  const number = String(
    item.equipment_number ||
    item.equipmentNumber ||
    ""
  ).trim();

  return (
    HIDDEN_EQUIPMENT_IDS.has(id) ||
    HIDDEN_EQUIPMENT_IDS.has(number)
  );
}

function getEquipmentName(item) {
  const id = String(item.id || "").trim();

  const number = String(
    item.equipment_number ||
    item.equipmentNumber ||
    ""
  ).trim();

  return (
    EQUIPMENT_NAMES[id] ||
    EQUIPMENT_NAMES[number] ||
    item.equipment_name ||
    item.equipmentName ||
    item.name ||
    id ||
    "معدة غير مسماة"
  );
}

function isPossibleDuplicate(item) {
  const id = String(item.id || "").trim();

  const number = String(
    item.equipment_number ||
    item.equipmentNumber ||
    ""
  ).trim();

  return (
    POSSIBLE_DUPLICATE_IDS.has(id) ||
    POSSIBLE_DUPLICATE_IDS.has(number)
  );
}

function showStatus(message) {
  status.textContent = message;
}

function showLogin() {
  login.classList.remove("hidden");
  dashboard.classList.add("hidden");
}

function showDashboard() {
  login.classList.add("hidden");
  dashboard.classList.remove("hidden");
}

function updateConnection() {
  $("connection").textContent = navigator.onLine
    ? "متصل بالإنترنت"
    : "غير متصل - البيانات المحلية متاحة";
}

window.addEventListener("online", async () => {
  updateConnection();
  if (currentUser) await loadSection();
});

window.addEventListener("offline", updateConnection);

// إنشاء العناصر بطريقة آمنة
function make(tag, value = "", className = "") {
  const el = document.createElement(tag);
  el.textContent = value;

  if (className) {
    el.className = className;
  }

  return el;
}

function button(label, action, className = "") {
  const b = make("button", label, className);
  b.type = "button";
  b.addEventListener("click", action);
  return b;
}

function field(label, value = "", type = "text") {
  const wrapper = document.createElement("div");
  const caption = make("label", label);
  const input = document.createElement("input");

  input.type = type;
  input.value = value ?? "";
  input.style.width = "100%";
  input.style.padding = "12px";
  input.style.margin = "6px 0 12px";
  input.style.border = "1px solid #cbd5e1";
  input.style.borderRadius = "8px";

  wrapper.append(caption, input);

  return { wrapper, input };
}

function selectField(label, options, selected = "") {
  const wrapper = document.createElement("div");
  wrapper.appendChild(make("label", label));

  const select = document.createElement("select");

  select.style.cssText =
    "width:100%;padding:12px;margin:6px 0 12px;border:1px solid #cbd5e1;border-radius:8px";

  options.forEach(item => {
    const option = document.createElement("option");
    option.value = item.value;
    option.textContent = item.label;
    option.selected = item.value === selected;
    select.appendChild(option);
  });

  wrapper.appendChild(select);

  return { wrapper, input: select };
}

// تسجيل الدخول
$("loginBtn").addEventListener("click", async () => {
  const email = $("email").value.trim();
  const password = $("password").value;

  $("loginError").textContent = "";

  if (!email || !password) {
    $("loginError").textContent =
      "أدخل البريد الإلكتروني وكلمة المرور";
    return;
  }

  $("loginBtn").disabled = true;

  try {
    await signInWithEmailAndPassword(auth, email, password);
  } catch (error) {
    $("loginError").textContent =
      "تعذر تسجيل الدخول: " + error.message;
  } finally {
    $("loginBtn").disabled = false;
  }
});

// التحقق من الحساب والصلاحيات
onAuthStateChanged(auth, async user => {
  currentUser = user;

  if (!user) {
    showLogin();
    showStatus("يرجى تسجيل الدخول");
    return;
  }

  showStatus("جاري التحقق من الصلاحيات...");

  try {
    const profileRef = doc(db, "users", user.uid);
    let profileSnap;

    try {
      profileSnap = await getDoc(profileRef);
    } catch {
      profileSnap = await getDocFromCache(profileRef);
    }

    if (!profileSnap.exists()) {
      throw new Error("ملف المستخدم غير موجود");
    }

    const profile = profileSnap.data();
    currentProfile = profile;

    if (
      profile.status !== "active" ||
      !["admin", "manager", "supervisor", "technician", "management", "storekeeper", "warehouse_manager"].includes(profile.role)
    ) {
      throw new Error("الحساب غير مفعل أو لا يملك صلاحية الدخول");
    }

    showDashboard();
    updateConnection();
    showStatus("تم تسجيل الدخول بنجاح");

    await loadSection();

  } catch (error) {
    showStatus("فشل التحقق: " + error.message);
    await signOut(auth);
  }
});

// قراءة البيانات مع دعم التخزين المحلي
async function readCollection(name) {
  try {
    const result = await getDocs(collection(db, name));

    return result.docs.map(item => ({
      id: item.id,
      ...item.data()
    }));

  } catch (error) {
    console.warn("قراءة البيانات المحلية:", error);

    const cached = await getDocsFromCache(collection(db, name));

    return cached.docs.map(item => ({
      id: item.id,
      ...item.data()
    }));
  }
}

// توحيد شكل بنود الصيانة للعرض
function normalizeTasks(tasks) {
  if (!Array.isArray(tasks)) return [];

  return tasks.map(task => {
    if (typeof task === "string") return task;

    return task?.tasks || task?.description || "";

  }).filter(Boolean);
}

// تحديد مستندات الخطط الحقيقية
function getVisiblePlans(items) {
  const referencedIds = new Set(
    items.map(item => item.tasksDocumentId).filter(Boolean)
  );

  return items.filter(item => {
    if (referencedIds.has(item.id)) return false;

    return Boolean(
      item.planName ||
      item.equipmentNumber ||
      item.frequency ||
      item.maintenanceFrequency ||
      item.equipmentId
    );
  });
}

// تحميل المعدات والخطط
async function loadSection() {
  if (!currentUser) return;

  showStatus("جاري تحميل البيانات...");

  try {
    equipmentRecords = await readCollection("equipment");
    planRecords = await readCollection("maintenancePlans");

    if (currentSection === "equipment") renderEquipment();
    else if (currentSection === "plans") renderPlans();
    else if (currentSection === "tasks") await renderTasks();
    else if (currentSection === "reports") renderReports();
    else if (currentSection === "users") await renderUsers();
    else if (currentSection === "audit") await renderAudit();
    else if (currentSection === "daily") await renderDailyWork();
    else if (currentSection === "inventory") await renderInventory();
    else if (currentSection === "faults") await renderFaultLogs();
    else content.replaceChildren(make("p", "القسم غير متاح حالياً."));

    showStatus(
      navigator.onLine
        ? "تم تحميل البيانات من قاعدة البيانات"
        : "تم عرض البيانات المحلية المتاحة"
    );
  } catch (error) {
    console.error(error);
    showStatus("تعذر تحميل القسم: " + error.message);
    content.replaceChildren(make("p", "تعذر عرض البيانات. تحقق من الاتصال والصلاحيات ثم حاول التحديث."));
  }
}

function sectionHeading(ar, en) {
  content.replaceChildren();
  content.appendChild(make("h3", ar + " | " + en, "section-title"));
}

function valueText(value) {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "object") {
    try { return JSON.stringify(value); } catch { return "[بيانات]"; }
  }
  return String(value);
}

function renderRecordCards(records, emptyText, preferredFields = []) {
  if (!records.length) {
    content.appendChild(make("p", emptyText, "empty"));
    return;
  }
  records.forEach(record => {
    const card = make("article", "", "item");
    const title = record.name || record.title || record.taskName ||
      record.description || record.planName || record.id;
    card.appendChild(make("h3", valueText(title)));
    const keys = [...new Set([...preferredFields, ...Object.keys(record)])]
      .filter(key => key !== "id" && record[key] !== undefined)
      .slice(0, 12);
    keys.forEach(key => card.appendChild(
      make("p", key + ": " + valueText(record[key]))
    ));
    content.appendChild(card);
  });
}

async function renderTasks() {
  sectionHeading("مهام الصيانة", "Maintenance Tasks");
  const records = await readCollection("maintenanceTasks");
  const legacy = await readCollection("tasks");
  let all = records.length ? records : legacy;
  if (!all.length) {
    all = getVisiblePlans(planRecords).flatMap(plan =>
      getPlanTasks(plan).map((task, index) => ({
        id: plan.id + "-task-" + index,
        taskName: task,
        equipmentName: plan.equipmentName || plan.equipmentId,
        planName: plan.planName,
        status: "بند ضمن الخطة - لم يسجل تنفيذه"
      }))
    );
  }
  content.appendChild(make("p", "المهام المسجلة أو المستخرجة من الخطط: " + all.length));
  renderRecordCards(all, "لا توجد مهام مسجلة في مجموعة المهام حالياً.");
}

function renderReports() {
  sectionHeading("التقارير", "Reports");
  const plans = getVisiblePlans(planRecords);
  const equipment = equipmentRecords.filter(item => !isHiddenEquipment(item));
  const stats = make("div", "", "grid");
  [
    ["المعدات الظاهرة", equipment.length],
    ["خطط الصيانة", plans.length],
    ["إجمالي المعدات المسجلة", equipmentRecords.length]
  ].forEach(([label, count]) => {
    const box = make("div", "", "stat");
    box.append(make("span", label), make("strong", String(count)));
    stats.appendChild(box);
  });
  content.appendChild(stats);
  content.appendChild(make("p", "ملخص المعدات والخطط المسجلة. تقارير التكلفة التفصيلية تعتمد على حركات الصرف المعتمدة فقط."));
  content.appendChild(button("تقرير تكلفة قطع الغيار لكل معدة", renderEquipmentCostReport));
  content.appendChild(button("تحديث التقرير", loadSection));
}

async function renderUsers() {
  sectionHeading("المستخدمون", "Users");
  const records = await readCollection("users");
  content.appendChild(make("p", "عدد حسابات المستخدمين: " + records.length));
  renderRecordCards(records, "لا توجد ملفات مستخدمين متاحة للعرض.", ["email", "username", "role", "status"]);
}

async function renderAudit() {
  sectionHeading("سجل العمليات", "Audit Log");
  const records = await readCollection("auditLogs");
  content.appendChild(make("p", "عدد العمليات المسجلة: " + records.length));
  renderRecordCards(records, "لا توجد سجلات عمليات في مجموعة auditLogs حالياً.", ["action", "user", "createdAt", "details"]);
}

async function renderDailyWork() {
  sectionHeading("العمل اليومي", "DAILY WORK LOG");
  content.appendChild(make("p", "تسجل محطة التبريد والتجميد ثلاث ورديات يومياً. لكل وردية سجل مستقل باسم المشغل والتوقيع والقراءات."));
  content.appendChild(button("إضافة سجل المجمدة رقم 3", () => openDailyLogForm("freezer3")));
  content.appendChild(button("إضافة سجل محطة التبريد والتجميد", () => openDailyLogForm("plant")));
  const records = await readCollection("dailyWorkLogs");
  content.appendChild(make("h3", "السجلات السابقة"));
  if(!records.length) content.appendChild(make("p","لا توجد سجلات عمل يومي محفوظة بعد.","empty"));
  records.slice().sort((a,b)=>String(b.date||"").localeCompare(String(a.date||""))).forEach(record=>{
    const card=make("article","","item");
    card.append(make("h3",record.formType==="freezer3"?"المجمدة رقم 3":"محطة التبريد والتجميد"),
      make("p","التاريخ: "+valueText(record.date)+" | الوردية: "+valueText(record.shift)),
      make("p","المشغل: "+valueText(record.operator)));
    const readings=record.readings||{};
    const preview=Object.entries(readings).filter(([,v])=>v!==""&&v!==null&&v!==undefined).slice(0,5)
      .map(([k,v])=>k+": "+v).join(" | ");
    if(preview)card.appendChild(make("p",preview));
    card.appendChild(make("p","ملاحظات: "+valueText(record.maintenanceRemark)));
    if(isInventoryAdmin()){
      card.appendChild(button("تعديل السجل",()=>openDailyLogForm(record.formType,record)));
      card.appendChild(button("حذف السجل",async()=>{
        if(!confirm("هل تريد حذف سجل هذه الوردية نهائياً؟"))return;
        try{await deleteDoc(doc(db,"dailyWorkLogs",record.id));alert("تم حذف السجل.");await renderDailyWork();}
        catch(e){alert("تعذر حذف السجل: "+e.message);}
      },"danger"));
    }
    content.appendChild(card);
  });
}

function openDailyLogForm(formType, existing = null) {
  const isFreezer = formType === "freezer3";
  const old = existing || {};
  const oldReadings = old.readings || {};
  content.replaceChildren(make("h3", isFreezer ? "سجل المجمدة رقم 3" : "سجل محطة التبريد والتجميد"));
  const date = field("التاريخ", old.date || new Date().toLocaleDateString("en-CA"), "date");
  const shift = selectField("الوردية", [
    {value:"shift1",label:"الوردية الأولى"},
    {value:"shift2",label:"الوردية الثانية"},
    {value:"shift3",label:"الوردية الثالثة"}
  ], old.shift || "shift1");
  const operator = field("اسم المشغل",old.operator||"");
  const readingFields = [];
  const addGroup = (title, fields) => {
    content.appendChild(make("h3",title));
    fields.forEach(([key,label,type="text"])=>{
      const f=field(label,oldReadings[key]??"",type);
      readingFields.push([key,f.input]);
      content.appendChild(f.wrapper);
    });
  };
  content.append(date.wrapper,shift.wrapper,operator.wrapper);

  if(isFreezer){
    addGroup("ضاغط SABROE TSMC 108E - القراءات",[
      ["suctionTemp","حرارة السحب"],["suctionPress","ضغط السحب"],
      ["dischargeTemp","حرارة الطرد"],["dischargePress","ضغط الطرد"],
      ["oilPress","ضغط الزيت"],["oilTemp","حرارة الزيت"],["oilLevel","مستوى الزيت"],
      ["intercoolerInletTemp","حرارة دخول المبرد الوسيط"],["intercoolerOutletTemp","حرارة خروج المبرد الوسيط"],
      ["intercoolerPress","ضغط المبرد الوسيط"],["capacity","نسبة الحمل %"],["current","التيار A"],
      ["runningHours","ساعات التشغيل"],["roomTemp","درجة حرارة غرفة التجميد"]
    ]);
  } else {
    addGroup("درجات حرارة المخازن الباردة",[
      ["coldStore1","مخزن 1 °C"],["coldStore2","مخزن 2 °C"],["coldStore3","مخزن 3 °C"],
      ["coldStore8","مخزن 8 °C"],["coldStore16","مخزن 16 °C"],["coldStore17","مخزن 17 °C"],
      ["coldStoreTime","وقت قراءة المخازن","time"]
    ]);
    addGroup("آلة الثلج القشري - Flake Ice Maker",[
      ["flakeTime","وقت القراءة","time"],["flakeSuctionPress","ضغط السحب"],["flakeDischargePress","ضغط الطرد"],
      ["flakeOilPress","ضغط الزيت"],["flakeOilLevel","مستوى الزيت"],["flakeMotorAmp","تيار المحرك A"],
      ["flakeCapacity","الحمل %"]
    ]);
    addGroup("المجمد اللوحي - Plate Freezer",[
      ["plateOperator","اسم المشغل"],["plateUnit1RoomTemp","حرارة غرفة الوحدة 1"],
      ["plateUnit1SuctionPress","ضغط سحب الوحدة 1"],["plateUnit1LWTemp","حرارة L.W للوحدة 1"],
      ["plateUnit1OilPress","ضغط زيت الوحدة 1"],["plateUnit1WaterTemp","حرارة ماء الدخول للوحدة 1"],
      ["plateUnit2RoomTemp","حرارة غرفة الوحدة 2"],["plateUnit2SuctionPress","ضغط سحب الوحدة 2"],
      ["plateUnit2LWTemp","حرارة L.W للوحدة 2"],["plateUnit2OilPress","ضغط زيت الوحدة 2"],
      ["plateUnit2WaterTemp","حرارة ماء الدخول للوحدة 2"],["plateRoomTemp","حرارة غرفة المجمد اللوحي"]
    ]);
    addGroup("الزيت المضاف والصيانة",[
      ["oilMachineCode","رمز المعدة"],["oilType","نوع الزيت"],["oilQuantity","كمية الزيت"],
      ["maintenanceRemark","ملاحظات الصيانة"]
    ]);
    addGroup("ضاغط TSMC 108E - محطة التبريد والتجميد",[
      ["plantSuctionTemp","حرارة السحب"],["plantSuctionPress","ضغط السحب"],
      ["plantDischargeTemp","حرارة الطرد"],["plantDischargePress","ضغط الطرد"],
      ["plantOilPress","ضغط الزيت"],["plantOilTemp","حرارة الزيت"],["plantOilLevel","مستوى الزيت"],
      ["plantIntercoolerInlet","حرارة دخول المبرد الوسيط"],["plantIntercoolerOutlet","حرارة خروج المبرد الوسيط"],
      ["plantIntercoolerPress","ضغط المبرد الوسيط"],["plantCapacity","الحمل %"],["plantCurrent","التيار A"],
      ["plantRunningHours","ساعات التشغيل"],["plantRoomTemp","حرارة غرفة التجميد"]
    ]);
  }
  const remark = field("ملاحظات إضافية",old.maintenanceRemark||"");
  const signature = field("توقيع المشغل",old.operatorSignature||"");
  content.append(remark.wrapper,signature.wrapper);
  content.appendChild(button(existing?"حفظ التعديلات":"حفظ سجل الوردية", async () => {
    if (!date.input.value || !operator.input.value.trim()) {
      alert("أدخل التاريخ واسم المشغل أولاً."); return;
    }
    const readings=Object.fromEntries(readingFields.map(([key,input])=>[key,input.value.trim()]));
    const payload={
      formType,date:date.input.value,shift:shift.input.value,
      operator:operator.input.value.trim(),readings,
      maintenanceRemark:remark.input.value.trim(),operatorSignature:signature.input.value.trim(),
      updatedBy:currentUser.email,updatedAt:serverTimestamp()
    };
    try {
      if(existing) await updateDoc(doc(db,"dailyWorkLogs",existing.id),payload);
      else await addDoc(collection(db,"dailyWorkLogs"),{...payload,createdBy:currentUser.email,createdAt:serverTimestamp()});
      alert("تم حفظ سجل الوردية.");
      await renderDailyWork();
    } catch (error) { alert("تعذر حفظ السجل: " + error.message); }
  }));
  content.appendChild(button("رجوع", renderDailyWork, "secondary"));
}
function isInventoryAdmin() {
  const p = currentProfile || {};
  return p.role === "admin" || p.isDelegatedAdmin === true ||
    p.delegatedAdmin === true || p.permissions?.allAdmin === true ||
    p.permissions?.inventoryManage === true;
}

function isStoreApprover() {
  const p = currentProfile || {};
  return isInventoryAdmin() || p.role === "storekeeper" ||
    p.role === "warehouse_manager" || p.permissions?.approveStockIssues === true;
}

function numberValue(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function inventoryItemName(item) {
  return item.itemName || item.name || item.partName || item.partNumber || item.id;
}

async function renderInventory() {
  sectionHeading("مخزن قطع الغيار", "Spare Parts Inventory");
  const [items, movements, requests, issueRequests] = await Promise.all([
    readCollection("inventoryItems"),
    readCollection("inventoryMovements"),
    readCollection("purchaseRequests"),
    readCollection("stockIssueRequests")
  ]);
  const pending = requests.filter(r => ["pending_review", "pending"].includes(r.status));
  const pendingIssues = issueRequests.filter(r => r.status === "pending_approval");
  const totalValue = items.reduce((sum, item) =>
    sum + numberValue(item.quantity ?? item.currentStock) * numberValue(item.unitPrice), 0);
  const stats = make("div", "", "grid");
  [["عدد الأصناف", items.length], ["حركات المخزون", movements.length],
   ["طلبات شراء معلقة", pending.length], ["طلبات صرف تنتظر الاعتماد", pendingIssues.length],
   ["قيمة المخزون", totalValue.toFixed(2)]]
    .forEach(([label, value]) => {
      const box = make("div", "", "stat");
      box.append(make("span", label), make("strong", String(value)));
      stats.appendChild(box);
    });
  content.appendChild(stats);

  if (isInventoryAdmin()) {
    content.appendChild(button("+ إضافة صنف جديد", openInventoryItemForm));
  }
  content.appendChild(button("استلام مشتريات / توريد", () => openStockReceiptForm(items)));
  content.appendChild(button("طلب صرف قطعة", () => openStockIssueForm(items)));
  content.appendChild(button("تقرير تكلفة المعدات", renderEquipmentCostReport, "secondary"));

  content.appendChild(make("h3", "الأصناف والأرصدة"));
  if (!items.length) content.appendChild(make("p", "لا توجد أصناف مسجلة بعد.", "empty"));
  items.forEach(item => {
    const qty = numberValue(item.quantity ?? item.currentStock);
    const threshold = numberValue(item.reorderLevel ?? 2) || 2;
    const card = make("article", "", "item");
    card.append(make("h3", inventoryItemName(item)));
    card.append(make("p", "رقم القطعة: " + (item.partNumber || item.itemCode || "—")));
    card.append(make("p", "الرصيد الحالي: " + qty + " | حد إعادة الطلب: " + threshold));
    card.append(make("p", "سعر الوحدة: " + numberValue(item.unitPrice).toFixed(2) + " " + (item.currency || "USD")));
    if (qty <= threshold) {
      const alert = make("p", "تنبيه: وصل الصنف إلى حد إعادة الطلب أو أقل.");
      alert.style.color = "#b91c1c";
      card.appendChild(alert);
    }
    content.appendChild(card);
  });

  content.appendChild(make("h3", "طلبات الصرف"));
  if (!issueRequests.length) content.appendChild(make("p", "لا توجد طلبات صرف.", "empty"));
  issueRequests.forEach(req => {
    const card=make("article","","item");
    card.append(make("h3",req.partName||req.itemId||"طلب صرف"),
      make("p","المعدة: "+valueText(req.equipmentName)),
      make("p","الكمية: "+valueText(req.requestedQuantity)+" | الفني: "+valueText(req.technician)),
      make("p","سبب الصرف: "+valueText(req.reason)),
      make("p","الحالة: "+valueText(req.status)));
    if(req.status==="pending_approval" && isStoreApprover())
      card.appendChild(button("اعتماد الصرف وخصم الرصيد",()=>approveStockIssue(req),"danger"));
    content.appendChild(card);
  });

  content.appendChild(make("h3", "طلبات الشراء")); 
  if (!requests.length) content.appendChild(make("p", "لا توجد طلبات شراء.", "empty"));
  requests.forEach(req => {
    const card = make("article", "", "item");
    card.append(make("h3", req.partName || req.itemId || "طلب شراء"));
    card.append(make("p", "الكمية المطلوبة: " + valueText(req.requestedQuantity)));
    card.append(make("p", "الرصيد عند الطلب: " + valueText(req.stockAtRequest)));
    card.append(make("p", "الحالة: " + valueText(req.status)));
    if (isStoreApprover() && ["pending_review", "pending"].includes(req.status)) {
      card.appendChild(button("اعتماد طلب الشراء", () => approvePurchaseRequest(req)));
    }
    content.appendChild(card);
  });

  content.appendChild(make("h3", "آخر حركات المخزون"));
  renderRecordCards(movements.slice().sort((a,b) =>
    String(b.createdAt?.seconds || b.date || "").localeCompare(String(a.createdAt?.seconds || a.date || ""))
  ).slice(0, 30), "لا توجد حركات مخزون مسجلة.", ["type", "partName", "quantity", "equipmentName", "technician", "totalCost", "date"]);
}

function openInventoryItemForm() {
  if (!isInventoryAdmin()) { alert("هذه الصلاحية متاحة لمدير النظام أو المفوض بصلاحية إدارة المخزون."); return; }
  content.replaceChildren(make("h3", "إضافة صنف إلى المخزن المركزي"));
  const name = field("اسم القطعة");
  const part = field("رقم القطعة");
  const qty = field("الرصيد الافتتاحي", "0", "number");
  const price = field("سعر الوحدة", "0", "number");
  const currency = selectField("العملة", [{value:"USD",label:"دولار أمريكي USD"},{value:"YER",label:"ريال يمني YER"}], "USD");
  const reorder = field("حد إعادة الطلب", "2", "number");
  const supplier = field("المورد");
  [name,part,qty,price,currency,reorder,supplier].forEach(x=>content.appendChild(x.wrapper));
  content.appendChild(button("حفظ الصنف", async () => {
    if (!name.input.value.trim() || !part.input.value.trim()) { alert("اسم القطعة ورقمها مطلوبان."); return; }
    const q=numberValue(qty.input.value), p=numberValue(price.input.value), level=numberValue(reorder.input.value);
    if (q<0 || p<0 || level<0) { alert("لا تقبل القيم السالبة."); return; }
    try {
      const ref=doc(collection(db,"inventoryItems"));
      const moveRef=doc(collection(db,"inventoryMovements"));
      await runTransaction(db, async tx => {
        tx.set(ref,{itemName:name.input.value.trim(),partNumber:part.input.value.trim(),quantity:q,unitPrice:p,currency:currency.input.value,reorderLevel:level,supplier:supplier.input.value.trim(),createdAt:serverTimestamp(),createdBy:currentUser.email});
        if(q>0) tx.set(moveRef,{type:"opening_balance",itemId:ref.id,partName:name.input.value.trim(),partNumber:part.input.value.trim(),quantity:q,unitPrice:p,totalCost:q*p,currency:currency.input.value,date:new Date().toISOString().slice(0,10),createdAt:serverTimestamp(),createdBy:currentUser.email});
      });
      alert("تمت إضافة الصنف وحفظ رصيده الافتتاحي.");
      await renderInventory();
    } catch(e) { alert("تعذر حفظ الصنف: "+e.message); }
  }));
  content.appendChild(button("رجوع للمخزن", renderInventory, "secondary"));
}

function openStockReceiptForm(items) {
  if (!isStoreApprover()) { alert("لا تملك صلاحية تسجيل استلام المخزون."); return; }
  content.replaceChildren(make("h3","استلام قطع الغيار"));
  if(!items.length){content.appendChild(make("p","أضف الأصناف أولاً.","empty"));return;}
  const item=selectField("الصنف",items.map(x=>({value:x.id,label:inventoryItemName(x)+" ("+(x.partNumber||x.id)+")"})));
  const qty=field("الكمية المستلمة","1","number");
  const price=field("سعر الوحدة وقت الاستلام","0","number");
  const refNo=field("رقم فاتورة / سند الاستلام");
  const note=field("ملاحظات");
  [item,qty,price,refNo,note].forEach(x=>content.appendChild(x.wrapper));
  content.appendChild(button("تأكيد الاستلام وإضافة الرصيد",async()=>{
    const amount=numberValue(qty.input.value),unit=numberValue(price.input.value);
    if(amount<=0||unit<0){alert("أدخل كمية موجبة وسعراً صحيحاً.");return;}
    const itemRef=doc(db,"inventoryItems",item.input.value), moveRef=doc(collection(db,"inventoryMovements"));
    try{
      await runTransaction(db,async tx=>{
        const reorderRef=doc(db,"purchaseRequests","REORDER-"+itemRef.id);
        const [snap,reorderSnap]=await Promise.all([tx.get(itemRef),tx.get(reorderRef)]);
        if(!snap.exists()) throw new Error("الصنف غير موجود.");
        const data=snap.data(), old=numberValue(data.quantity??data.currentStock);
        const oldPrice=numberValue(data.unitPrice);
        const averagePrice=(old*oldPrice+amount*unit)/(old+amount);
        tx.update(itemRef,{quantity:old+amount,unitPrice:averagePrice,updatedAt:serverTimestamp()});
        tx.set(moveRef,{type:"receipt",itemId:itemRef.id,partName:inventoryItemName({id:itemRef.id,...data}),partNumber:data.partNumber||"",quantity:amount,unitPrice:unit,totalCost:amount*unit,currency:data.currency||"USD",reference:refNo.input.value.trim(),note:note.input.value.trim(),date:new Date().toISOString().slice(0,10),createdAt:serverTimestamp(),createdBy:currentUser.email});
        if(reorderSnap.exists() && ["pending_review","pending","approved"].includes(reorderSnap.data().status))
          tx.update(reorderRef,{status:"received",receivedAt:serverTimestamp(),receivedBy:currentUser.email});
      });
      alert("تم اعتماد الاستلام وزيادة الرصيد.");
      await renderInventory();
    }catch(e){alert("تعذر تسجيل الاستلام: "+e.message);}
  }));
  content.appendChild(button("رجوع",renderInventory,"secondary"));
}

function openStockIssueForm(items) {
  content.replaceChildren(make("h3","طلب صرف قطع غيار"));
  if(!items.length){content.appendChild(make("p","لا توجد أصناف للصرف.","empty"));return;}
  const item=selectField("القطعة",items.map(x=>({value:x.id,label:inventoryItemName(x)+" ("+(x.partNumber||x.id)+")"})));
  const equipment=selectField("المعدة المستفيدة",equipmentRecords.filter(x=>!isHiddenEquipment(x)).map(x=>({value:x.id,label:getEquipmentName(x)})));
  const qty=field("الكمية المطلوبة","1","number");
  const technician=field("اسم الفني");
  const reason=field("سبب الصرف");
  const shift=selectField("الوردية",[{value:"shift1",label:"الأولى"},{value:"shift2",label:"الثانية"},{value:"shift3",label:"الثالثة"}]);
  [item,equipment,qty,technician,reason,shift].forEach(x=>content.appendChild(x.wrapper));
  content.appendChild(make("p","سيتم تسجيل طلب الصرف أولاً. لا يُخصم الرصيد إلا بعد اعتماد أمين المخزن."));
  content.appendChild(button("إرسال طلب الصرف",async()=>{
    const amount=numberValue(qty.input.value);
    if(amount<=0||!equipment.input.value||!technician.input.value.trim()||!reason.input.value.trim()){alert("أكمل المعدة والكمية واسم الفني وسبب الصرف.");return;}
    try{
      const itemData=items.find(x=>x.id===item.input.value);
      await addDoc(collection(db,"stockIssueRequests"),{
        itemId:item.input.value,partName:inventoryItemName(itemData),partNumber:itemData.partNumber||"",
        requestedQuantity:amount,equipmentId:equipment.input.value,equipmentName:getEquipmentName(equipmentRecords.find(x=>x.id===equipment.input.value)),
        technician:technician.input.value.trim(),reason:reason.input.value.trim(),shift:shift.input.value,
        status:"pending_approval",requestedBy:currentUser.email,createdAt:serverTimestamp(),date:new Date().toISOString().slice(0,10)
      });
      alert("تم إرسال طلب الصرف للاعتماد. لم يتم خصم الرصيد.");
      await renderInventory();
    }catch(e){alert("تعذر إرسال الطلب: "+e.message);}
  }));
  content.appendChild(button("رجوع",renderInventory,"secondary"));
}

async function approveStockIssue(req) {
  if(!isStoreApprover()){alert("ليس لديك صلاحية اعتماد الصرف.");return;}
  if(!confirm("اعتماد صرف "+req.requestedQuantity+" من "+req.partName+"؟ سيتم خصم الرصيد وتسجيل التكلفة."))return;
  const itemRef=doc(db,"inventoryItems",req.itemId), requestRef=doc(db,"stockIssueRequests",req.id);
  const moveRef=doc(collection(db,"inventoryMovements"));
  const reorderRef=doc(db,"purchaseRequests","REORDER-"+req.itemId);
  try{
    await runTransaction(db,async tx=>{
      const [itemSnap,requestSnap,reorderSnap]=await Promise.all([tx.get(itemRef),tx.get(requestRef),tx.get(reorderRef)]);
      if(!itemSnap.exists()||!requestSnap.exists())throw new Error("الصنف أو طلب الصرف غير موجود.");
      if(requestSnap.data().status!=="pending_approval")throw new Error("تمت معالجة هذا الطلب مسبقاً.");
      const data=itemSnap.data(),stock=numberValue(data.quantity??data.currentStock),amount=numberValue(req.requestedQuantity);
      if(amount<=0||stock<amount)throw new Error("الرصيد الحالي غير كافٍ. الرصيد: "+stock);
      const price=numberValue(data.unitPrice),remaining=stock-amount;
      tx.update(itemRef,{quantity:remaining,updatedAt:serverTimestamp()});
      tx.update(requestRef,{status:"approved",approvedBy:currentUser.email,approvedAt:serverTimestamp(),unitPriceAtIssue:price,totalCost:amount*price,currency:data.currency||"USD"});
      tx.set(moveRef,{type:"issue",itemId:req.itemId,partName:inventoryItemName({id:req.itemId,...data}),partNumber:data.partNumber||"",quantity:amount,unitPrice:price,totalCost:amount*price,currency:data.currency||"USD",equipmentId:req.equipmentId,equipmentName:req.equipmentName,technician:req.technician,reason:req.reason,shift:req.shift,requestId:req.id,date:new Date().toISOString().slice(0,10),createdAt:serverTimestamp(),approvedBy:currentUser.email});
      const threshold=numberValue(data.reorderLevel??2);
      if(remaining<=threshold && (!reorderSnap.exists() || !["pending_review","pending","approved"].includes(reorderSnap.data().status))){
        tx.set(reorderRef,{itemId:req.itemId,partName:inventoryItemName({id:req.itemId,...data}),partNumber:data.partNumber||"",stockAtRequest:remaining,reorderLevel:threshold,requestedQuantity:numberValue(data.reorderQuantity)||Math.max(5,threshold*2-remaining),status:"pending_review",reason:"وصل الرصيد إلى حد إعادة الطلب بعد اعتماد الصرف",createdAt:serverTimestamp(),createdBy:"automatic"});
      }
    });
    alert("تم اعتماد الصرف وخصم الرصيد وتسجيل التكلفة.");
    await renderInventory();
  }catch(e){alert("لم يتم اعتماد الصرف: "+e.message);}
}

async function approvePurchaseRequest(req) {
  if(!isStoreApprover()){alert("ليس لديك صلاحية اعتماد طلب الشراء.");return;}
  if(!confirm("اعتماد طلب شراء "+req.partName+"؟"))return;
  try{
    await runTransaction(db,async tx=>{
      const ref=doc(db,"purchaseRequests",req.id),snap=await tx.get(ref);
      if(!snap.exists()||!["pending_review","pending"].includes(snap.data().status))throw new Error("الطلب لم يعد بانتظار المراجعة.");
      tx.update(ref,{status:"approved",approvedBy:currentUser.email,approvedAt:serverTimestamp()});
    });
    await renderInventory();
  }catch(e){alert("تعذر اعتماد الطلب: "+e.message);}
}

async function renderEquipmentCostReport() {
  sectionHeading("تكلفة قطع الغيار لكل معدة","Equipment Spare Parts Cost");
  const movements=await readCollection("inventoryMovements");
  const issues=movements.filter(m=>m.type==="issue");
  const now=new Date(), monthKey=now.toLocaleDateString("en-CA").slice(0,7), yearKey=String(now.getFullYear());
  const sumByCurrency=list=>{
    const totals={};
    list.forEach(m=>{const c=m.currency||"غير محددة";totals[c]=(totals[c]||0)+numberValue(m.totalCost);});
    return totals;
  };
  const allTotals=sumByCurrency(issues);
  const monthTotals=sumByCurrency(issues.filter(m=>String(m.date||"").startsWith(monthKey)));
  const yearTotals=sumByCurrency(issues.filter(m=>String(m.date||"").startsWith(yearKey)));
  const showTotals=(label,totals)=>{
    const p=make("p",label+": "+(Object.keys(totals).length?Object.entries(totals).map(([c,v])=>v.toFixed(2)+" "+c).join(" | "):"0"));
    content.appendChild(p);
  };
  showTotals("إجمالي تكلفة الصرف",allTotals);
  showTotals("تكلفة الشهر الحالي "+monthKey,monthTotals);
  showTotals("تكلفة السنة الحالية "+yearKey,yearTotals);
  content.appendChild(make("p","عدد عمليات الصرف المعتمدة: "+issues.length));
  if(!issues.length){content.appendChild(make("p","لا توجد عمليات صرف معتمدة بعد.","empty"));return;}
  const totals=new Map();
  issues.forEach(m=>{
    const equipmentId=m.equipmentId||"غير محددة",currency=m.currency||"غير محددة";
    const key=equipmentId+"|"+currency;
    const row=totals.get(key)||{name:m.equipmentName||equipmentId,currency,cost:0,count:0,qty:0};
    row.cost+=numberValue(m.totalCost);row.count++;row.qty+=numberValue(m.quantity);totals.set(key,row);
  });
  [...totals.entries()].sort((a,b)=>b[1].cost-a[1].cost).forEach(([key,row])=>{
    const card=make("article","","item");
    card.append(make("h3",row.name),make("p","رقم المعدة: "+key.split("|")[0]),
      make("p","إجمالي التكلفة: "+row.cost.toFixed(2)+" "+row.currency),
      make("p","الكمية المصروفة: "+row.qty+" | عدد العمليات: "+row.count));
    content.appendChild(card);
  });
  content.appendChild(make("h3","تفاصيل الصرف"));
  renderRecordCards(issues,"لا توجد تفاصيل.",["partName","partNumber","quantity","unitPrice","totalCost","currency","equipmentName","technician","date"]);
  content.appendChild(button("رجوع للمخزن",renderInventory,"secondary"));
}
// سجل الأعطال المفاجئة
async function renderFaultLogs() {
  sectionHeading("سجل الأعطال المفاجئة", "Breakdown & Fault Log");
  content.appendChild(make("p", "سجّل العطل فور حدوثه، مع المعدة والوردية والأعراض والإجراء الأولي. تبقى السجلات محفوظة للمتابعة والتقارير."));
  content.appendChild(button("+ تسجيل عطل جديد", () => openFaultForm()));

  const records = await readCollection("faultLogs");
  const sorted = records.slice().sort((a, b) =>
    String(b.date || "").localeCompare(String(a.date || ""))
  );
  content.appendChild(make("h3", "سجل البلاغات السابقة (" + sorted.length + ")"));
  if (!sorted.length) {
    content.appendChild(make("p", "لا توجد بلاغات أعطال مسجلة بعد.", "empty"));
    return;
  }

  sorted.forEach(record => {
    const card = make("article", "", "item");
    card.append(
      make("h3", record.equipmentName || record.equipmentId || "عطل غير محدد"),
      make("p", "تاريخ البلاغ: " + valueText(record.date) + " | الوردية: " + valueText(record.shift)),
      make("p", "درجة الخطورة: " + valueText(record.severity) + " | الحالة: " + valueText(record.status)),
      make("p", "وصف العطل: " + valueText(record.faultDescription)),
      make("p", "الأعراض والملاحظات: " + valueText(record.observedSymptoms)),
      make("p", "الإجراء الأولي: " + valueText(record.immediateAction)),
      make("p", "المبلّغ: " + valueText(record.reportedBy))
    );
    if (record.status !== "closed") {
      card.appendChild(button("تحديث الحالة إلى قيد الإصلاح", async () => {
        try {
          await updateDoc(doc(db, "faultLogs", record.id), {
            status: "in_progress", updatedAt: serverTimestamp(),
            updatedBy: currentUser.email
          });
          await renderFaultLogs();
        } catch (error) {
          alert("تعذر تحديث حالة العطل: " + error.message);
        }
      }, "secondary"));
      card.appendChild(button("إغلاق البلاغ", async () => {
        if (!confirm("تأكيد إغلاق بلاغ العطل بعد المعالجة؟")) return;
        try {
          await updateDoc(doc(db, "faultLogs", record.id), {
            status: "closed", closedAt: serverTimestamp(),
            closedBy: currentUser.email, updatedAt: serverTimestamp()
          });
          await renderFaultLogs();
        } catch (error) {
          alert("تعذر إغلاق البلاغ: " + error.message);
        }
      }));
    }
    if (isInventoryAdmin()) {
      card.appendChild(button("حذف البلاغ", async () => {
        if (!confirm("هل تريد حذف بلاغ العطل نهائياً؟")) return;
        try {
          await deleteDoc(doc(db, "faultLogs", record.id));
          await renderFaultLogs();
        } catch (error) {
          alert("تعذر حذف البلاغ: " + error.message);
        }
      }, "danger"));
    }
    content.appendChild(card);
  });
}

function openFaultForm() {
  content.replaceChildren(make("h3", "تسجيل عطل مفاجئ"));
  const options = equipmentRecords
    .filter(item => !isHiddenEquipment(item))
    .map(item => ({ value: item.id, label: getEquipmentName(item) }));
  const equipment = selectField("المعدة المتأثرة", options);
  const date = field("تاريخ البلاغ", new Date().toLocaleDateString("en-CA"), "date");
  const shift = selectField("الوردية", [
    {value:"shift1",label:"الأولى"},
    {value:"shift2",label:"الثانية"},
    {value:"shift3",label:"الثالثة"},
    {value:"unspecified",label:"غير محددة"}
  ], "unspecified");
  const severity = selectField("درجة الخطورة", [
    {value:"low",label:"منخفضة"},
    {value:"medium",label:"متوسطة"},
    {value:"high",label:"عالية"},
    {value:"critical",label:"حرجة"}
  ], "medium");
  const reporter = field("اسم المبلّغ / الفني", currentUser?.email || "");
  const description = field("وصف العطل", "");
  const symptoms = field("الأعراض والقراءات الملحوظة", "");
  const action = field("الإجراء الأولي المتخذ", "");
  [equipment, date, shift, severity, reporter, description, symptoms, action]
    .forEach(item => content.appendChild(item.wrapper));

  content.appendChild(button("حفظ بلاغ العطل", async () => {
    const selected = equipmentRecords.find(item => item.id === equipment.input.value);
    if (!selected || !date.input.value || !reporter.input.value.trim() || !description.input.value.trim()) {
      alert("اختر المعدة وأدخل التاريخ واسم المبلّغ ووصف العطل.");
      return;
    }
    try {
      await addDoc(collection(db, "faultLogs"), {
        equipmentId: selected.id,
        equipmentName: getEquipmentName(selected),
        date: date.input.value,
        shift: shift.input.value,
        severity: severity.input.value,
        reportedBy: reporter.input.value.trim(),
        faultDescription: description.input.value.trim(),
        observedSymptoms: symptoms.input.value.trim(),
        immediateAction: action.input.value.trim(),
        status: "open",
        createdBy: currentUser.email,
        createdAt: serverTimestamp()
      });
      alert("تم حفظ بلاغ العطل.");
      await renderFaultLogs();
    } catch (error) {
      alert("تعذر حفظ البلاغ. قد تكون صلاحيات قاعدة البيانات لا تسمح بإنشاء مجموعة faultLogs: " + error.message);
    }
  }));
  content.appendChild(button("إلغاء والعودة للسجل", renderFaultLogs, "secondary"));
}

// عرض المعدات
function renderEquipment() {
  content.replaceChildren();

  const visibleEquipment = equipmentRecords.filter(
    item => !isHiddenEquipment(item)
  );

  const heading = make("h3", "معدات الشركة | Company Equipment");
  content.appendChild(heading);

  content.appendChild(
    make("p", `عدد المعدات الظاهرة: ${visibleEquipment.length}`)
  );

  const possibleDuplicates = visibleEquipment.filter(
    isPossibleDuplicate
  );

  if (possibleDuplicates.length) {
    const warning = make(
      "div",
      "تنبيه: توجد سجلات محتملة التكرار للمجمدة رقم 2. تم الاحتفاظ بها جميعاً لحين مراجعتها.",
      "item"
    );

    warning.style.border = "1px solid #d97706";
    warning.style.padding = "12px";
    warning.style.marginBottom = "12px";

    content.appendChild(warning);
  }

  visibleEquipment.forEach(item => {
    const card = make("div", "", "item");

    card.appendChild(
      make("h3", getEquipmentName(item))
    );

    card.appendChild(
      make("p", "رقم المعدة: " + item.id)
    );

    card.appendChild(
      make(
        "p",
        "الموديل: " +
        (
          item.compressor_model ||
          item.compressorModel ||
          item.model ||
          "غير محدد"
        )
      )
    );

    if (isPossibleDuplicate(item)) {
      const duplicateNote = make(
        "p",
        "ملاحظة: سجل محتمل التكرار - يحتاج إلى مراجعة"
      );

      duplicateNote.style.color = "#b45309";
      card.appendChild(duplicateNote);
    }

    content.appendChild(card);
  });
}

// الحصول على بنود الخطة
function getPlanTasks(plan) {
  if (plan.tasksDocumentId) {
    const taskDoc = planRecords.find(
      item => item.id === plan.tasksDocumentId
    );

    if (taskDoc) return normalizeTasks(taskDoc.tasks);
  }

  return normalizeTasks(plan.tasks);
}

// عرض خطط الصيانة
function renderPlans() {
  content.replaceChildren();

  const plans = getVisiblePlans(planRecords);

  content.appendChild(
    make("h3", "خطط الصيانة | Maintenance Plans")
  );

  content.appendChild(
    make("p", `عدد الخطط: ${plans.length}`)
  );

  content.appendChild(
    button("+ إضافة خطة صيانة جديدة", () => openPlanForm())
  );

  if (!plans.length) {
    content.appendChild(make("p", "لا توجد خطط صيانة."));
    return;
  }

  plans.forEach(plan => {
    const card = make("div", "", "item");

    const equipmentName =
      plan.equipmentName ||
      plan.planName ||
      plan.equipmentNumber ||
      plan.equipmentId ||
      plan.id;

    card.appendChild(make("h3", equipmentName));

    card.appendChild(
      make("p", "رقم المستند: " + plan.id)
    );

    card.appendChild(
      make(
        "p",
        "التكرار: " +
        (
          plan.month ||
          plan.frequency ||
          plan.maintenanceFrequency ||
          "غير محدد"
        )
      )
    );

    card.appendChild(
      make(
        "p",
        "الفترة: " + (plan.intervalDays || 30) + " يوماً"
      )
    );

    const tasks = getPlanTasks(plan);

    card.appendChild(
      make("p", "عدد بنود الصيانة: " + tasks.length)
    );

    const list = document.createElement("ol");

    tasks.forEach(task => {
      list.appendChild(make("li", task));
    });

    card.appendChild(list);

    card.appendChild(
      button("تعديل الخطة", () => openPlanForm(plan))
    );

    card.appendChild(
      button("حذف الخطة", () => removePlan(plan), "secondary")
    );

    content.appendChild(card);
  });
}

// نموذج إضافة أو تعديل خطة
function openPlanForm(plan = null) {
  editingPlan = plan;
  content.replaceChildren();

  const form = make("div", "", "item");

  form.appendChild(
    make(
      "h3",
      plan ? "تعديل خطة الصيانة" : "إضافة خطة صيانة جديدة"
    )
  );

  // استبعاد المعدات المخفية من خيارات الخطط الجديدة
  const visibleEquipment = equipmentRecords.filter(
    item => !isHiddenEquipment(item)
  );

  const equipmentOptions = visibleEquipment.map(item => ({
    value: item.id,
    label: getEquipmentName(item)
  }));

  // إبقاء المعدة المخفية ظاهرة عند تعديل خطتها القديمة فقط
  const selectedEquipmentId =
    plan?.equipmentId || plan?.equipmentNumber || "";

  if (
    plan &&
    selectedEquipmentId &&
    !equipmentOptions.some(
      item => item.value === selectedEquipmentId
    )
  ) {
    const hiddenItem = equipmentRecords.find(
      item =>
        item.id === selectedEquipmentId ||
        item.equipment_number === selectedEquipmentId ||
        item.equipmentNumber === selectedEquipmentId
    );

    if (hiddenItem) {
      equipmentOptions.push({
        value: hiddenItem.id,
        label: getEquipmentName(hiddenItem) + " (مخفية حالياً)"
      });
    }
  }

  const equipmentSelect = selectField(
    "اختر المعدة",
    equipmentOptions,
    selectedEquipmentId
  );

  form.appendChild(equipmentSelect.wrapper);

  const name = field(
    "اسم الخطة",
    plan?.planName || ""
  );

  form.appendChild(name.wrapper);

  const interval = field(
    "الفترة بالأيام",
    plan?.intervalDays || 30,
    "number"
  );

  form.appendChild(interval.wrapper);

  const frequency = selectField(
    "تكرار الصيانة",
    [
      { value: "monthly", label: "شهري" },
      { value: "weekly", label: "أسبوعي" },
      { value: "quarterly", label: "كل ثلاثة أشهر" },
      { value: "yearly", label: "سنوي" }
    ],
    plan?.maintenanceFrequency || plan?.frequency || "monthly"
  );

  form.appendChild(frequency.wrapper);

  const tasksArea = document.createElement("textarea");

  tasksArea.style.cssText =
    "width:100%;min-height:220px;padding:12px;border:1px solid #cbd5e1;border-radius:8px";

  tasksArea.placeholder =
    "اكتب كل بند صيانة في سطر مستقل";

  tasksArea.value = getPlanTasks(plan || {}).join("\n");

  form.appendChild(make("label", "بنود الصيانة"));
  form.appendChild(tasksArea);

  form.appendChild(
    make(
      "p",
      "ضع كل مهمة في سطر مستقل، وسيتم حفظها كبند منفصل."
    )
  );

  form.appendChild(
    button("حفظ الخطة", async () => {
      await savePlan({
        plan,
        equipmentId: equipmentSelect.input.value,
        planName: name.input.value.trim(),
        intervalDays: Number(interval.input.value),
        frequency: frequency.input.value,
        tasks: tasksArea.value
          .split("\n")
          .map(item => item.trim())
          .filter(Boolean)
      });
    })
  );

  form.appendChild(
    button("إلغاء", renderPlans, "secondary")
  );

  content.appendChild(form);
}

// حفظ الخطة
async function savePlan(data) {
  const {
    plan,
    equipmentId,
    planName,
    intervalDays,
    frequency,
    tasks
  } = data;

  if (!equipmentId || !planName || !tasks.length) {
    alert(
      "يرجى اختيار المعدة وكتابة اسم الخطة وبند صيانة واحد على الأقل."
    );
    return;
  }

  if (!Number.isFinite(intervalDays) || intervalDays < 1) {
    alert("أدخل فترة صيانة صحيحة.");
    return;
  }

  if (!navigator.onLine) {
    alert(
      "لا يمكن إنشاء خطة جديدة الآن دون اتصال. احتفظ بالنص وأعد المحاولة عند عودة الإنترنت."
    );
    return;
  }

  try {
    showStatus("جاري حفظ خطة الصيانة...");

    const equipment = equipmentRecords.find(
      item => item.id === equipmentId
    );

    const equipmentName = equipment
      ? getEquipmentName(equipment)
      : equipmentId;

    const batch = writeBatch(db);

    let planRef;
    let taskRef;

    if (plan) {
      planRef = doc(db, "maintenancePlans", plan.id);

      if (plan.tasksDocumentId) {
        taskRef = doc(
          db,
          "maintenancePlans",
          plan.tasksDocumentId
        );

        batch.update(taskRef, {
          equipmentId,
          equipmentName,
          tasks,
          intervalDays,
          updatedAt: serverTimestamp()
        });

      } else {
        // الحفاظ على شكل بنود الخطة القديمة
        const oldTasks = Array.isArray(plan.tasks)
          ? plan.tasks
          : [];

        const usesTaskObjects = oldTasks.some(
          task => task && typeof task === "object"
        );

        const tasksToSave = usesTaskObjects
          ? tasks.map((task, index) => {
              const oldTask = oldTasks[index];

              if (
                oldTask &&
                typeof oldTask === "object"
              ) {
                if ("description" in oldTask && !("tasks" in oldTask)) {
                  return {
                    ...oldTask,
                    description: task
                  };
                }

                return {
                  ...oldTask,
                  tasks: task
                };
              }

              return { tasks: task };
            })
          : tasks;

        batch.update(planRef, {
          tasks: tasksToSave,
          updatedAt: serverTimestamp()
        });
      }

      batch.update(planRef, {
        equipmentId,
        equipmentNumber: equipmentId,
        equipmentName,
        planName,
        intervalDays,
        frequency,
        maintenanceFrequency: frequency,
        month: frequency === "monthly" ? "شهري" : frequency,
        updatedAt: serverTimestamp()
      });

    } else {
      taskRef = doc(collection(db, "maintenancePlans"));
      planRef = doc(collection(db, "maintenancePlans"));

      batch.set(taskRef, {
        equipmentId,
        equipmentName,
        tasks,
        intervalDays,
        createdAt: serverTimestamp()
      });

      batch.set(planRef, {
        planName,
        equipmentId,
        equipmentNumber: equipmentId,
        equipmentName,
        tasksDocumentId: taskRef.id,
        intervalDays,
        frequency,
        maintenanceFrequency: frequency,
        month: frequency === "monthly" ? "شهري" : frequency,
        planStatus: "active",
        assignedTo: currentUser.email,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
    }

    await batch.commit();

    alert("تم حفظ خطة الصيانة بنجاح.");
    await loadSection();

  } catch (error) {
    console.error(error);
    showStatus("تعذر حفظ الخطة: " + error.message);
    alert("لم يتم حفظ الخطة: " + error.message);
  }
}

// حذف الخطة
async function removePlan(plan) {
  const approved = confirm(
    "هل أنت متأكد من حذف خطة الصيانة؟ سيتم حذف مستند بنودها المرتبط أيضاً."
  );

  if (!approved) return;

  if (!navigator.onLine) {
    alert("يلزم الاتصال بالإنترنت لحذف الخطة.");
    return;
  }

  try {
    const batch = writeBatch(db);

    batch.delete(
      doc(db, "maintenancePlans", plan.id)
    );

    if (plan.tasksDocumentId) {
      batch.delete(
        doc(db, "maintenancePlans", plan.tasksDocumentId)
      );
    }

    await batch.commit();

    alert("تم حذف الخطة.");
    await loadSection();

  } catch (error) {
    showStatus("تعذر الحذف: " + error.message);
  }
}

// التنقل بين الأقسام
[
  ["equipmentTab", "equipment"],
  ["plansTab", "plans"],
  ["tasksTab", "tasks"],
  ["reportsTab", "reports"],
  ["usersTab", "users"],
  ["auditTab", "audit"],
  ["dailyTab", "daily"],
  ["inventoryTab", "inventory"],
  ["faultTab", "faults"]
].forEach(([id, section]) => {
  const tab = $(id);
  if (tab) tab.addEventListener("click", async () => {
    currentSection = section;
    await loadSection();
    window.scrollTo({top: 0, behavior: "smooth"});
  });
});

$("refreshBtn").addEventListener("click", loadSection);

$("logoutBtn").addEventListener("click", async () => {
  await signOut(auth);
  showStatus("تم تسجيل الخروج");
});

updateConnection();
