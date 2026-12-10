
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
  serverTimestamp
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
    currentProfile = null;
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

    const allowedRoles = [
      "admin",
      "delegated_admin",
      "manager",
      "supervisor",
      "technician",
      "management"
    ];

    if (
      profile.status !== "active" ||
      !allowedRoles.includes(profile.role)
    ) {
      throw new Error("الحساب غير مفعل أو لا يملك صلاحية الدخول");
    }

    const roleNames = {
      admin: "مدير النظام",
      delegated_admin: "مدير مفوض",
      manager: "مدير",
      supervisor: "مشرف الصيانة",
      technician: "فني صيانة",
      management: "الإدارة"
    };

    $("welcome").textContent =
      "مرحباً " + (profile.username || user.email || "");
    $("userRole").textContent =
      "الصلاحية: " + (roleNames[profile.role] || profile.role);

    showDashboard();
    updateConnection();
    showStatus("تم تسجيل الدخول بنجاح");

    await loadSection();

  } catch (error) {
    currentProfile = null;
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

    if (currentSection === "equipment") {
      renderEquipment();
    } else {
      renderPlans();
    }

    showStatus(
      navigator.onLine
        ? "تم تحميل البيانات من قاعدة البيانات"
        : "تم عرض البيانات المحلية"
    );

  } catch (error) {
    showStatus("تعذر تحميل البيانات: " + error.message);
  }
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

    if (canDeleteRecords()) {
      card.appendChild(
        button("حذف الخطة", () => removePlan(plan), "danger")
      );
    }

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

// الحذف محصور بمدير النظام والمدير المفوض
function canDeleteRecords() {
  return ["admin", "delegated_admin"].includes(
    currentProfile?.role
  );
}

// حذف الخطة
async function removePlan(plan) {
  if (!canDeleteRecords()) {
    alert("ليس لديك صلاحية حذف السجلات.");
    return;
  }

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
$("equipmentTab").addEventListener("click", async () => {
  currentSection = "equipment";
  await loadSection();
});

$("plansTab").addEventListener("click", async () => {
  currentSection = "plans";
  await loadSection();
});

$("refreshBtn").addEventListener("click", loadSection);

$("logoutBtn").addEventListener("click", async () => {
  await signOut(auth);
  showStatus("تم تسجيل الخروج");
});

updateConnection();
