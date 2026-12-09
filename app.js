
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js";

import {
  getAuth,
  signInWithEmailAndPassword,
  onAuthStateChanged,
  signOut
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";

import {
  getFirestore,
  enableIndexedDbPersistence,
  collection,
  getDocs,
  getDoc,
  doc,
  addDoc,
  updateDoc,
  deleteDoc,
  query,
  orderBy,
  limit,
  serverTimestamp,
  writeBatch
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";

/* =====================================
   1. إعداد Firebase
===================================== */

const firebaseConfig = {
  apiKey: "AIzaSyBPNkMCqJ1iuDwJXpvCXpM60_xmW-PcaKw",
  authDomain: "aljazeera-maintenance.firebaseapp.com",
  projectId: "aljazeera-maintenance",
  storageBucket: "aljazeera-maintenance.firebasestorage.app",
  messagingSenderId: "632421407368",
  appId: "1:632421407368:web:53da009c84c09abde91d3d",
  measurementId: "G-B5SXD1FSWB"
};

const firebaseApp = initializeApp(firebaseConfig);
const auth = getAuth(firebaseApp);
const db = getFirestore(firebaseApp);

// تفعيل التخزين المحلي عند دعم المتصفح
enableIndexedDbPersistence(db).catch(error => {
  console.warn("التخزين المحلي:", error.code);
});

/* =====================================
   2. المتغيرات الأساسية
===================================== */

const $ = id => document.getElementById(id);

let currentUser = null;
let currentProfile = null;
let equipmentRecords = [];
let planRecords = [];
let faultRecords = [];
let dailyRecords = [];
let stockRecords = [];

const HIDDEN_EQUIPMENT_IDS = new Set([
  "FREEZER-01-B",
  "FhB7Ke8id50dAhFQWecx",
  "freezer_1_A",
  "freezer_1_B"
]);

const POSSIBLE_DUPLICATE_IDS = new Set([
  "FREEZER-02",
  "freezer_2"
]);

const COLLECTIONS = {
  equipment: "equipment",
  plans: "maintenancePlans",
  faults: "faultReports",
  daily: "freezerDailyLogs",
  stock: "spareParts",
  transactions: "stockTransactions",
  audit: "auditLogs",
  users: "users"
};

const ROLE_NAMES = {
  admin: "مدير النظام",
  manager: "مدير",
  supervisor: "مشرف الصيانة",
  technician: "فني",
  storekeeper: "أمين المخزن",
  management: "الإدارة"
};

function role() {
  return currentProfile?.role || "";
}

function isAdmin() {
  return role() === "admin";
}

function isTechnician() {
  return role() === "technician";
}

function canManage() {
  return isAdmin();
}

function canReport() {
  return ["admin", "manager", "supervisor", "technician"].includes(role());
}

function canDailyLog() {
  return ["admin", "manager", "supervisor", "technician"].includes(role());
}

function canUseStores() {
  return ["admin", "storekeeper"].includes(role());
}

/* =====================================
   3. أدوات عامة
===================================== */

function showMessage(message) {
  const target = $("loginMessage");
  if (target) target.textContent = message;

  console.log(message);
}

function showPage(id) {
  document.querySelectorAll(".page").forEach(page => {
    page.classList.remove("active");
  });

  const page = $(id);
  if (page) page.classList.add("active");

  document.querySelectorAll(".nav-button").forEach(button => {
    button.classList.toggle(
      "active",
      button.dataset.page === id
    );
  });

  document.getElementById("sidebar")?.classList.remove("open");
  document.getElementById("overlay")?.classList.remove("show");
}

function safeText(value) {
  return String(value ?? "");
}

function createElement(tag, text = "", className = "") {
  const element = document.createElement(tag);
  element.textContent = safeText(text);
  if (className) element.className = className;
  return element;
}

function makeButton(text, callback, className = "btn") {
  const button = createElement("button", text, className);
  button.type = "button";
  button.addEventListener("click", callback);
  return button;
}

function createInput(label, value = "", type = "text") {
  const wrapper = createElement("div", "", "field");
  const caption = createElement("label", label);
  const input = document.createElement("input");

  input.type = type;
  input.value = safeText(value);

  wrapper.append(caption, input);
  return { wrapper, input };
}

function createSelect(label, options) {
  const wrapper = createElement("div", "", "field");
  const caption = createElement("label", label);
  const select = document.createElement("select");

  options.forEach(item => {
    const option = document.createElement("option");
    option.value = item.value;
    option.textContent = item.label;
    select.appendChild(option);
  });

  wrapper.append(caption, select);
  return { wrapper, input: select };
}

function createTextarea(label, value = "") {
  const wrapper = createElement("div", "", "field");
  const caption = createElement("label", label);
  const input = document.createElement("textarea");

  input.value = safeText(value);
  wrapper.append(caption, input);

  return { wrapper, input };
}

function showCard(container, title) {
  container.replaceChildren();
  if (title) container.appendChild(createElement("h3", title));
}

function formatDate(value) {
  if (!value) return "غير محدد";

  if (value.toDate) {
    return value.toDate().toLocaleString("ar");
  }

  return safeText(value);
}

function showError(error) {
  console.error(error);
  alert("حدث خطأ: " + (error.message || error));
}

/* =====================================
   4. قراءة البيانات
===================================== */

async function readCollection(name) {
  const snapshot = await getDocs(collection(db, name));

  return snapshot.docs.map(item => ({
    id: item.id,
    ...item.data()
  }));
}

async function loadAllData() {
  const results = await Promise.allSettled([
    readCollection(COLLECTIONS.equipment),
    readCollection(COLLECTIONS.plans),
    readCollection(COLLECTIONS.faults),
    readCollection(COLLECTIONS.daily),
    readCollection(COLLECTIONS.stock)
  ]);

  equipmentRecords =
    results[0].status === "fulfilled" ? results[0].value : [];

  planRecords =
    results[1].status === "fulfilled" ? results[1].value : [];

  faultRecords =
    results[2].status === "fulfilled" ? results[2].value : [];

  dailyRecords =
    results[3].status === "fulfilled" ? results[3].value : [];

  stockRecords =
    results[4].status === "fulfilled" ? results[4].value : [];

  updateDashboard();
}

/* =====================================
   5. سجل العمليات
===================================== */

async function recordAudit(action, details) {
  try {
    await addDoc(collection(db, COLLECTIONS.audit), {
      action,
      details,
      userId: currentUser.uid,
      userEmail: currentUser.email,
      userRole: role(),
      createdAt: serverTimestamp()
    });
  } catch (error) {
    console.error("تعذر تسجيل العملية:", error);
  }
}

/* =====================================
   6. لوحة التحكم
===================================== */

function updateDashboard() {
  if ($("equipmentCount")) {
    $("equipmentCount").textContent =
      equipmentRecords.filter(item => !isHidden(item)).length;
  }

  if ($("plansCount")) {
    $("plansCount").textContent = planRecords.length;
  }

  if ($("faultsCount")) {
    $("faultsCount").textContent =
      faultRecords.filter(item => item.status !== "closed").length;
  }

  if ($("tasksCount")) {
    $("tasksCount").textContent = "—";
  }
}

/* =====================================
   7. أسماء المعدات
===================================== */

function isHidden(item) {
  return HIDDEN_EQUIPMENT_IDS.has(item.id) ||
    HIDDEN_EQUIPMENT_IDS.has(item.equipment_number) ||
    HIDDEN_EQUIPMENT_IDS.has(item.equipmentNumber);
}

function equipmentName(item) {
  return item.equipment_name ||
    item.equipmentName ||
    item.name ||
    item.planName ||
    item.id ||
    "معدة غير مسماة";
}

function equipmentOptions() {
  return equipmentRecords
    .filter(item => !isHidden(item))
    .map(item => ({
      value: item.id,
      label: equipmentName(item)
    }));
}

/* =====================================
   8. قسم المعدات
===================================== */

function renderEquipment() {
  const target = $("equipmentContent");
  showCard(target, "قائمة معدات الشركة");

  const visible = equipmentRecords.filter(item => !isHidden(item));

  if (canManage()) {
    target.appendChild(
      makeButton("+ إضافة معدة", openEquipmentForm)
    );
  }

  visible.forEach(item => {
    const card = createElement("div", "", "card");

    card.appendChild(
      createElement("h3", equipmentName(item))
    );

    card.appendChild(
      createElement("p", "رقم المعدة: " + item.id)
    );

    card.appendChild(
      createElement(
        "p",
        "الموديل: " +
        (item.compressor_model || item.compressorModel || item.model || "غير محدد")
      )
    );

    if (POSSIBLE_DUPLICATE_IDS.has(item.id)) {
      card.appendChild(
        createElement(
          "p",
          "سجل محتمل التكرار - يحتاج مراجعة، ولم يتم حذفه."
        )
      );
    }

    target.appendChild(card);
  });
}

function openEquipmentForm() {
  if (!canManage()) {
    alert("هذه العملية لمدير النظام فقط.");
    return;
  }

  const target = $("equipmentContent");
  showCard(target, "إضافة معدة جديدة");

  const name = createInput("اسم المعدة");
  const number = createInput("رقم المعدة");
  const model = createInput("الموديل");
  const refrigerant = createInput("غاز التبريد");

  [name, number, model, refrigerant].forEach(item => {
    target.appendChild(item.wrapper);
  });

  target.appendChild(makeButton("حفظ المعدة", async () => {
    if (!name.input.value.trim() || !number.input.value.trim()) {
      alert("اسم المعدة ورقمها مطلوبان.");
      return;
    }

    try {
      await addDoc(collection(db, COLLECTIONS.equipment), {
        equipment_name: name.input.value.trim(),
        equipment_number: number.input.value.trim(),
        compressor_model: model.input.value.trim(),
        refrigerant: refrigerant.input.value.trim(),
        createdAt: serverTimestamp(),
        createdBy: currentUser.uid
      });

      await recordAudit("إضافة معدة", name.input.value);
      await loadAllData();
      renderEquipment();
      alert("تمت إضافة المعدة.");
    } catch (error) {
      showError(error);
    }
  }));

  target.appendChild(makeButton("إلغاء", renderEquipment, "btn gray"));
}

/* =====================================
   9. خطط الصيانة
===================================== */

function renderPlans() {
  const target = $("plansContent");
  showCard(target, "خطط الصيانة الوقائية");

  if (canManage()) {
    target.appendChild(
      makeButton("+ إضافة خطة صيانة", openPlanForm)
    );
  }

  planRecords.forEach(plan => {
    const card = createElement("div", "", "card");

    card.appendChild(
      createElement("h3", plan.planName || plan.equipmentName || plan.id)
    );

    card.appendChild(
      createElement("p", "المعدة: " + (plan.equipmentName || plan.equipmentNumber || plan.equipmentId || "غير محددة"))
    );

    card.appendChild(
      createElement("p", "الفترة: " + (plan.intervalDays || 30) + " يوماً")
    );

    card.appendChild(
      createElement("p", "التكرار: " + (plan.frequency || plan.maintenanceFrequency || "غير محدد"))
    );

    if (Array.isArray(plan.tasks)) {
      const list = document.createElement("ol");

      plan.tasks.forEach(task => {
        const value = typeof task === "string"
          ? task
          : task.description || task.tasks || "";

        if (value) list.appendChild(createElement("li", value));
      });

      card.appendChild(list);
    }

    target.appendChild(card);
  });
}

function openPlanForm() {
  if (!canManage()) {
    alert("إضافة الخطط لمدير النظام فقط حالياً.");
    return;
  }

  const target = $("plansContent");
  showCard(target, "إضافة خطة صيانة");

  const equipment = createSelect("المعدة", equipmentOptions());
  const name = createInput("اسم الخطة");
  const interval = createInput("الفترة بالأيام", "30", "number");

  const frequency = createSelect("التكرار", [
    { value: "monthly", label: "شهري" },
    { value: "weekly", label: "أسبوعي" },
    { value: "quarterly", label: "كل ثلاثة أشهر" },
    { value: "yearly", label: "سنوي" }
  ]);

  const tasks = createTextarea("بنود الصيانة - كل بند في سطر");

  [equipment, name, interval, frequency, tasks].forEach(item => {
    target.appendChild(item.wrapper);
  });

  target.appendChild(makeButton("حفظ الخطة", async () => {
    const taskList = tasks.input.value
      .split("\n")
      .map(value => value.trim())
      .filter(Boolean);

    if (!equipment.input.value || !name.input.value.trim() || !taskList.length) {
      alert("أكمل بيانات الخطة وبنود الصيانة.");
      return;
    }

    try {
      const selected = equipmentRecords.find(
        item => item.id === equipment.input.value
      );

      const batch = writeBatch(db);
      const taskRef = doc(collection(db, COLLECTIONS.plans));
      const planRef = doc(collection(db, COLLECTIONS.plans));

      batch.set(taskRef, {
        equipmentId: equipment.input.value,
        equipmentName: selected ? equipmentName(selected) : "",
        tasks: taskList,
        createdAt: serverTimestamp()
      });

      batch.set(planRef, {
        planName: name.input.value.trim(),
        equipmentId: equipment.input.value,
        equipmentNumber: equipment.input.value,
        equipmentName: selected ? equipmentName(selected) : "",
        tasksDocumentId: taskRef.id,
        intervalDays: Number(interval.input.value) || 30,
        frequency: frequency.input.value,
        maintenanceFrequency: frequency.input.value,
        planStatus: "active",
        assignedTo: currentUser.email,
        createdAt: serverTimestamp()
      });

      await batch.commit();

      await recordAudit("إضافة خطة صيانة", name.input.value);
      await loadAllData();
      renderPlans();

      alert("تم حفظ الخطة.");
    } catch (error) {
      showError(error);
    }
  }));

  target.appendChild(makeButton("إلغاء", renderPlans, "btn gray"));
}

/* =====================================
   10. الأعطال المفاجئة
===================================== */

function renderFaults() {
  const target = $("faultsContent");
  showCard(target, "سجل الأعطال والمشكلات");

  if (canReport()) {
    target.appendChild(
      makeButton("+ تسجيل عطل جديد", openFaultForm)
    );
  }

  faultRecords.forEach(fault => {
    const card = createElement("div", "", "card");

    card.appendChild(
      createElement("h3", fault.equipmentName || fault.equipmentId)
    );

    card.appendChild(
      createElement("p", "نوع العطل: " + (fault.type || "غير محدد"))
    );

    card.appendChild(
      createElement("p", "الوصف: " + (fault.description || ""))
    );

    card.appendChild(
      createElement("p", "درجة الخطورة: " + (fault.severity || "عادية"))
    );

    card.appendChild(
      createElement("p", "الحالة: " + (fault.status || "مفتوح"))
    );

    card.appendChild(
      createElement("p", "الفني: " + (fault.technicianName || fault.reportedBy || ""))
    );

    card.appendChild(
      createElement("p", "الإجراءات: " + (fault.actionsTaken || "لم تسجل بعد"))
    );

    card.appendChild(
      createElement("p", "التاريخ: " + formatDate(fault.createdAt))
    );

    if (isAdmin() && fault.status !== "closed") {
      card.appendChild(
        makeButton("إغلاق العطل", () => closeFault(fault))
      );
    }

    target.appendChild(card);
  });
}

function openFaultForm() {
  if (!canReport()) {
    alert("ليس لديك صلاحية تسجيل الأعطال.");
    return;
  }

  const target = $("faultsContent");
  showCard(target, "تسجيل عطل مفاجئ");

  const equipment = createSelect("المعدة", equipmentOptions());

  const type = createInput("نوع العطل");
  const severity = createSelect("درجة الخطورة", [
    { value: "low", label: "منخفضة" },
    { value: "medium", label: "متوسطة" },
    { value: "high", label: "عالية" },
    { value: "critical", label: "حرجة" }
  ]);

  const description = createTextarea("وصف المشكلة");
  const technician = createInput("الفني المسؤول");
  const actions = createTextarea("الإجراءات المتخذة");
  const notes = createTextarea("ملاحظات إضافية");

  [equipment, type, severity, description, technician, actions, notes]
    .forEach(item => target.appendChild(item.wrapper));

  target.appendChild(makeButton("حفظ البلاغ", async () => {
    const selected = equipmentRecords.find(
      item => item.id === equipment.input.value
    );

    if (!equipment.input.value || !description.input.value.trim()) {
      alert("اختر المعدة واكتب وصف العطل.");
      return;
    }

    try {
      await addDoc(collection(db, COLLECTIONS.faults), {
        equipmentId: equipment.input.value,
        equipmentName: selected ? equipmentName(selected) : "",
        type: type.input.value.trim(),
        severity: severity.input.value,
        description: description.input.value.trim(),
        technicianName: technician.input.value.trim(),
        actionsTaken: actions.input.value.trim(),
        notes: notes.input.value.trim(),
        reportedBy: currentUser.email,
        reportedByUid: currentUser.uid,
        status: "open",
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });

      await recordAudit("تسجيل عطل", description.input.value);
      await loadAllData();
      renderFaults();

      alert("تم تسجيل العطل.");
    } catch (error) {
      showError(error);
    }
  }));

  target.appendChild(makeButton("إلغاء", renderFaults, "btn gray"));
}

async function closeFault(fault) {
  if (!isAdmin()) {
    alert("إغلاق الأعطال لمدير النظام فقط.");
    return;
  }

  if (!confirm("هل تريد إغلاق هذا العطل؟")) return;

  try {
    await updateDoc(doc(db, COLLECTIONS.faults, fault.id), {
      status: "closed",
      updatedAt: serverTimestamp(),
      closedBy: currentUser.uid
    });

    await recordAudit("إغلاق عطل", fault.id);
    await loadAllData();
    renderFaults();
  } catch (error) {
    showError(error);
  }
}

/* =====================================
   11. السجل اليومي للمجمدات
===================================== */

function renderDailyLogs() {
  const target = $("dailyLogContent");
  showCard(target, "السجل اليومي للمجمدات");

  if (canDailyLog()) {
    target.appendChild(
      makeButton("+ إضافة سجل وردية", openDailyForm)
    );
  }

  const records = [...dailyRecords].sort((a, b) => {
    return safeText(b.date).localeCompare(safeText(a.date));
  });

  records.forEach(record => {
    const card = createElement("div", "", "card");

    card.appendChild(
      createElement("h3", record.equipmentName || record.equipmentId)
    );

    card.appendChild(
      createElement("p", "التاريخ: " + (record.date || ""))
    );

    card.appendChild(
      createElement("p", "الوردية: " + (record.shift || ""))
    );

    card.appendChild(
      createElement("p", "وقت التشغيل: " + (record.startTime || ""))
    );

    card.appendChild(
      createElement("p", "وقت الإيقاف: " + (record.stopTime || ""))
    );

    card.appendChild(
      createElement("p", "كمية الإنتاج: " + (record.productionQuantity ?? "") + " " + (record.productionUnit || ""))
    );

    card.appendChild(
      createElement("p", "اكتمال التجميد: " + (record.freezeCompletedAt || ""))
    );

    card.appendChild(
      createElement("p", "الفني: " + (record.technicianName || ""))
    );

    card.appendChild(
      createElement("p", "الملاحظات: " + (record.notes || ""))
    );

    target.appendChild(card);
  });
}

function openDailyForm() {
  if (!canDailyLog()) {
    alert("ليس لديك صلاحية تسجيل الوردية.");
    return;
  }

  const target = $("dailyLogContent");
  showCard(target, "إضافة سجل يومي جديد");

  const freezerOptions = equipmentOptions().filter(item => {
    const value = item.value.toLowerCase();
    const label = item.label.toLowerCase();

    return (
      value.includes("freezer") ||
      value.includes("مجمد") ||
      value.includes("freez") ||
      label.includes("مجمد")
    );
  });

  const equipment = createSelect(
    "المجمدة",
    freezerOptions.length
      ? freezerOptions
      : [
          { value: "FREEZER-01", label: "المجمدة رقم 1" },
          { value: "FREEZER-02", label: "المجمدة رقم 2" }
        ]
  );

  const date = createInput("التاريخ", new Date().toISOString().slice(0, 10), "date");

  const shift = createSelect("الوردية", [
    { value: "الأولى", label: "الوردية الأولى" },
    { value: "الثانية", label: "الوردية الثانية" },
    { value: "الثالثة", label: "الوردية الثالثة" }
  ]);

  const start = createInput("وقت التشغيل", "", "time");
  const stop = createInput("وقت الإيقاف", "", "time");
  const quantity = createInput("كمية الإنتاج", "", "number");
  const unit = createSelect("وحدة الإنتاج", [
    { value: "طن", label: "طن" },
    { value: "كجم", label: "كيلوجرام" },
    { value: "صندوق", label: "صندوق" },
    { value: "أخرى", label: "أخرى" }
  ]);

  const completion = createInput("ساعة اكتمال التجميد", "", "time");
  const technician = createInput("اسم الفني");
  const notes = createTextarea("الملاحظات");

  [
    equipment, date, shift, start, stop,
    quantity, unit, completion, technician, notes
  ].forEach(item => target.appendChild(item.wrapper));

  target.appendChild(makeButton("حفظ سجل الوردية", async () => {
    if (!equipment.input.value || !date.input.value || !technician.input.value.trim()) {
      alert("اختر المجمدة والتاريخ واكتب اسم الفني.");
      return;
    }

    if (quantity.input.value && Number(quantity.input.value) < 0) {
      alert("كمية الإنتاج لا يمكن أن تكون سالبة.");
      return;
    }

    const selected = equipmentRecords.find(
      item => item.id === equipment.input.value
    );

    try {
      await addDoc(collection(db, COLLECTIONS.daily), {
        equipmentId: equipment.input.value,
        equipmentName: selected
          ? equipmentName(selected)
          : equipment.input.selectedOptions[0].textContent,
        date: date.input.value,
        shift: shift.input.value,
        startTime: start.input.value,
        stopTime: stop.input.value,
        productionQuantity: quantity.input.value === ""
          ? null
          : Number(quantity.input.value),
        productionUnit: unit.input.value,
        freezeCompletedAt: completion.input.value,
        technicianName: technician.input.value.trim(),
        notes: notes.input.value.trim(),
        createdBy: currentUser.uid,
        createdByEmail: currentUser.email,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });

      await recordAudit(
        "إضافة سجل وردية",
        equipment.input.value + " - " + shift.input.value
      );

      await loadAllData();
      renderDailyLogs();

      alert("تم حفظ سجل الوردية.");
    } catch (error) {
      showError(error);
    }
  }));

  target.appendChild(makeButton("إلغاء", renderDailyLogs, "btn gray"));
}

/* =====================================
   12. المخازن وقطع الغيار
===================================== */

function renderStores() {
  const target = $("storesContent");
  showCard(target, "المخزن المركزي لقطع الغيار");

  if (canUseStores()) {
    target.append(
      makeButton("+ إضافة صنف", openStockForm),
      makeButton("استلام مخزني", () => openStockTransaction("receive")),
      makeButton("صرف مخزني", () => openStockTransaction("issue")),
      makeButton("تحديث القائمة", loadStores)
    );
  } else {
    target.appendChild(
      createElement("p", "ليس لديك صلاحية إدارة حركات المخزون.")
    );
  }

  const table = document.createElement("div");
  table.className = "table-wrap";

  const tableElement = document.createElement("table");
  const header = document.createElement("tr");

  ["الصنف", "رقم الصنف", "الوحدة", "الرصيد"].forEach(value => {
    header.appendChild(createElement("th", value));
  });

  tableElement.appendChild(header);

  stockRecords.forEach(item => {
    const row = document.createElement("tr");

    [
      item.name,
      item.code,
      item.unit,
      item.quantity ?? 0
    ].forEach(value => {
      row.appendChild(createElement("td", value));
    });

    tableElement.appendChild(row);
  });

  table.appendChild(tableElement);
  target.appendChild(table);
}

async function loadStores() {
  try {
    stockRecords = await readCollection(COLLECTIONS.stock);
    renderStores();
  } catch (error) {
    showError(error);
  }
}

function openStockForm() {
  if (!canManage()) {
    alert("إضافة الأصناف لمدير النظام فقط حالياً.");
    return;
  }

  const target = $("storesContent");
  showCard(target, "إضافة صنف مخزني");

  const name = createInput("اسم الصنف");
  const code = createInput("رقم الصنف");
  const unit = createInput("وحدة القياس");
  const quantity = createInput("الرصيد الافتتاحي", "0", "number");
  const minimum = createInput("حد إعادة الطلب", "0", "number");

  [name, code, unit, quantity, minimum].forEach(item => {
    target.appendChild(item.wrapper);
  });

  target.appendChild(makeButton("حفظ الصنف", async () => {
    if (!name.input.value.trim() || !code.input.value.trim()) {
      alert("اسم الصنف ورقمه مطلوبان.");
      return;
    }

    if (Number(quantity.input.value) < 0 || Number(minimum.input.value) < 0) {
      alert("لا يمكن إدخال رصيد أو حد سالب.");
      return;
    }

    try {
      await addDoc(collection(db, COLLECTIONS.stock), {
        name: name.input.value.trim(),
        code: code.input.value.trim(),
        unit: unit.input.value.trim(),
        quantity: Number(quantity.input.value || 0),
        minimumQuantity: Number(minimum.input.value || 0),
        createdAt: serverTimestamp(),
        createdBy: currentUser.uid
      });

      await recordAudit("إضافة صنف مخزني", name.input.value);
      await loadAllData();
      renderStores();

      alert("تمت إضافة الصنف.");
    } catch (error) {
      showError(error);
    }
  }));

  target.appendChild(makeButton("إلغاء", renderStores, "btn gray"));
}

function openStockTransaction(type) {
  if (!canUseStores()) {
    alert("ليس لديك صلاحية حركة المخزون.");
    return;
  }

  if (!stockRecords.length) {
    alert("لا توجد أصناف في المخزن.");
    return;
  }

  const target = $("storesContent");
  showCard(target, type === "receive" ? "استلام مخزني" : "صرف مخزني");

  const itemSelect = createSelect(
    "الصنف",
    stockRecords.map(item => ({
      value: item.id,
      label: item.name + " - الرصيد: " + (item.quantity ?? 0)
    }))
  );

  const quantity = createInput("الكمية", "1", "number");
  const reference = createInput("رقم المستند أو الجهة");
  const notes = createTextarea("ملاحظات");

  [itemSelect, quantity, reference, notes].forEach(item => {
    target.appendChild(item.wrapper);
  });

  target.appendChild(makeButton("تأكيد الحركة", async () => {
    const item = stockRecords.find(
      value => value.id === itemSelect.input.value
    );

    const amount = Number(quantity.input.value);

    if (!item || !Number.isFinite(amount) || amount <= 0) {
      alert("أدخل كمية صحيحة.");
      return;
    }

    const oldQuantity = Number(item.quantity || 0);
    const newQuantity = type === "receive"
      ? oldQuantity + amount
      : oldQuantity - amount;

    if (newQuantity < 0) {
      alert("الرصيد غير كافٍ للصرف.");
      return;
    }

    try {
      const batch = writeBatch(db);

      batch.update(doc(db, COLLECTIONS.stock, item.id), {
        quantity: newQuantity,
        updatedAt: serverTimestamp()
      });

      const transactionRef = doc(collection(db, COLLECTIONS.transactions));

      batch.set(transactionRef, {
        itemId: item.id,
        itemName: item.name,
        type,
        quantity: amount,
        previousBalance: oldQuantity,
        newBalance: newQuantity,
        reference: reference.input.value.trim(),
        notes: notes.input.value.trim(),
        createdBy: currentUser.uid,
        createdByEmail: currentUser.email,
        createdAt: serverTimestamp()
      });

      await batch.commit();

      await recordAudit(
        type === "receive" ? "استلام مخزني" : "صرف مخزني",
        item.name + " - " + amount
      );

      await loadAllData();
      renderStores();

      alert("تم تسجيل الحركة وتحديث الرصيد.");
    } catch (error) {
      showError(error);
    }
  }));

  target.appendChild(makeButton("إلغاء", renderStores, "btn gray"));
}

/* =====================================
   13. المستخدمون والصلاحيات
===================================== */

async function renderUsers() {
  const target = $("usersContent");
  showCard(target, "المستخدمون والصلاحيات");

  if (!isAdmin()) {
    target.appendChild(
      createElement("p", "عرض المستخدمين وإدارة صلاحياتهم متاح لمدير النظام فقط.")
    );
    return;
  }

  try {
    const users = await readCollection(COLLECTIONS.users);

    users.forEach(user => {
      const card = createElement("div", "", "card");

      card.appendChild(
        createElement("p", "البريد: " + (user.email || user.id))
      );

      card.appendChild(
        createElement("p", "اسم المستخدم: " + (user.username || "غير محدد"))
      );

      card.appendChild(
        createElement("p", "الدور: " + (ROLE_NAMES[user.role] || user.role))
      );

      card.appendChild(
        createElement("p", "الحالة: " + (user.status || "غير محدد"))
      );

      target.appendChild(card);
    });

    target.appendChild(
      createElement(
        "p",
        "تغيير الأدوار والتفويض الكامل يحتاج إلى إعداد آمن في Firebase وقواعد الصلاحيات."
      )
    );
  } catch (error) {
    target.appendChild(
      createElement("p", "تعذر تحميل المستخدمين: " + error.message)
    );
  }
}

/* =====================================
   14. التقارير
===================================== */

function renderReports() {
  const target = $("reportsContent");
  showCard(target, "التقارير والإحصائيات");

  const summary = [
    ["المعدات المسجلة", equipmentRecords.length],
    ["خطط الصيانة", planRecords.length],
    ["الأعطال المسجلة", faultRecords.length],
    ["الأعطال المفتوحة", faultRecords.filter(item => item.status !== "closed").length],
    ["سجلات الورديات", dailyRecords.length],
    ["أصناف المخزن", stockRecords.length]
  ];

  summary.forEach(([label, value]) => {
    const card = createElement("div", "", "card");
    card.appendChild(createElement("strong", label));
    card.appendChild(createElement("h2", value));
    target.appendChild(card);
  });

  target.appendChild(
    makeButton("تحديث التقارير", async () => {
      await loadAllData();
      renderReports();
    })
  );
}

/* =====================================
   15. سجل العمليات
===================================== */

async function renderAudit() {
  const target = $("auditContent");
  showCard(target, "سجل العمليات");

  if (!isAdmin()) {
    target.appendChild(
      createElement("p", "عرض سجل العمليات لمدير النظام فقط.")
    );
    return;
  }

  try {
    const records = await readCollection(COLLECTIONS.audit);

    records.sort((a, b) => {
      const first = a.createdAt?.seconds || 0;
      const second = b.createdAt?.seconds || 0;
      return second - first;
    });

    records.forEach(record => {
      const card = createElement("div", "", "card");

      card.appendChild(
        createElement("p", "العملية: " + (record.action || ""))
      );

      card.appendChild(
        createElement("p", "التفاصيل: " + (record.details || ""))
      );

      card.appendChild(
        createElement("p", "المستخدم: " + (record.userEmail || ""))
      );

      card.appendChild(
        createElement("p", "التاريخ: " + formatDate(record.createdAt))
      );

      target.appendChild(card);
    });
  } catch (error) {
    target.appendChild(
      createElement("p", "تعذر قراءة سجل العمليات: " + error.message)
    );
  }
}

/* =====================================
   16. ربط أزرار الواجهة
===================================== */

function connectNavigation() {
  document.querySelectorAll(".nav-button").forEach(button => {
    button.addEventListener("click", async () => {
      const page = button.dataset.page;
      showPage(page);

      if (page === "equipment") renderEquipment();
      if (page === "plans") renderPlans();
      if (page === "faults") renderFaults();
      if (page === "dailylog") renderDailyLogs();
      if (page === "stores") renderStores();
      if (page === "reports") renderReports();
      if (page === "users") await renderUsers();
      if (page === "audit") await renderAudit();
    });
  });
}

function connectButtons() {
  $("addEquipmentButton")?.addEventListener("click", openEquipmentForm);
  $("addPlanButton")?.addEventListener("click", openPlanForm);
  $("addFaultButton")?.addEventListener("click", openFaultForm);
  $("addDailyLogButton")?.addEventListener("click", openDailyForm);
  $("addItemButton")?.addEventListener("click", openStockForm);
  $("receiveButton")?.addEventListener("click", () => openStockTransaction("receive"));
  $("issueButton")?.addEventListener("click", () => openStockTransaction("issue"));
  $("inventoryButton")?.addEventListener("click", loadStores);
}

/* =====================================
   17. تسجيل الدخول والخروج
===================================== */

$("loginButton")?.addEventListener("click", async () => {
  const email = $("email").value.trim();
  const password = $("password").value;

  if (!email || !password) {
    showMessage("أدخل البريد الإلكتروني وكلمة المرور.");
    return;
  }

  $("loginButton").disabled = true;
  showMessage("جاري تسجيل الدخول...");

  try {
    await signInWithEmailAndPassword(auth, email, password);
  } catch (error) {
    showMessage("تعذر تسجيل الدخول. تحقق من البيانات والاتصال.");
    console.error(error);
  } finally {
    $("loginButton").disabled = false;
  }
});

function showLogin() {
  $("loginPage")?.classList.remove("hidden");
  $("appContent")?.classList.add("hidden");
  if ($("userLabel")) $("userLabel").textContent = "غير مسجل الدخول";
}

function showApplication() {
  $("loginPage")?.classList.add("hidden");
  $("appContent")?.classList.remove("hidden");

  if ($("userLabel")) {
    $("userLabel").textContent =
      currentProfile.username ||
      currentProfile.email ||
      currentUser.email ||
      "مستخدم";
  }
}

async function createLogoutButton() {
  if ($("logoutDynamicButton")) return;

  const button = makeButton("تسجيل الخروج", async () => {
    await signOut(auth);
  }, "btn gray");

  button.id = "logoutDynamicButton";
  document.querySelector(".header")?.appendChild(button);
}

/* =====================================
   18. التحقق من الصلاحيات عند الدخول
===================================== */

onAuthStateChanged(auth, async user => {
  currentUser = user;
  currentProfile = null;

  if (!user) {
    showLogin();
    return;
  }

  showMessage("جاري التحقق من حساب المستخدم...");

  try {
    const profileRef = doc(db, COLLECTIONS.users, user.uid);
    const profileSnapshot = await getDoc(profileRef);

    if (!profileSnapshot.exists()) {
      throw new Error("ملف المستخدم غير موجود في قاعدة البيانات.");
    }

    currentProfile = profileSnapshot.data();

    const allowedRoles = [
      "admin",
      "manager",
      "supervisor",
      "technician",
      "storekeeper",
      "management"
    ];

    if (currentProfile.status !== "active") {
      throw new Error("الحساب غير مفعل.");
    }

    if (!allowedRoles.includes(currentProfile.role)) {
      throw new Error("هذا الحساب لا يملك صلاحية الدخول.");
    }

    showApplication();
    await createLogoutButton();

    connectNavigation();
    connectButtons();

    await loadAllData();

    renderEquipment();

    showPage("dashboard");

    console.log(
      "تم تسجيل الدخول:",
      currentProfile.role
    );

  } catch (error) {
    console.error(error);
    alert("تعذر الدخول: " + error.message);
    await signOut(auth);
  }
});

/* =====================================
   19. حالة الاتصال
===================================== */

window.addEventListener("online", () => {
  console.log("عاد الاتصال بالإنترنت.");
  if (currentUser) loadAllData();
});

window.addEventListener("offline", () => {
  console.log("انقطع الاتصال بالإنترنت.");
});
