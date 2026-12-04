
import { initializeApp } from "firebase/app";

import {
  getAuth,
  signInWithEmailAndPassword,
  onAuthStateChanged,
  signOut
} from "firebase/auth";

import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  collection,
  getDocs,
  getDocsFromCache,
  doc,
  getDoc
} from "firebase/firestore";

// إعدادات Firebase لمشروع الجزيرة
const firebaseConfig = {
  apiKey: "AIzaSyBPNkMCqJ1iuDwJXpvCXpM60_xmW-PcaKw",
  authDomain: "aljazeera-maintenance.firebaseapp.com",
  projectId: "aljazeera-maintenance",
  storageBucket: "aljazeera-maintenance.firebasestorage.app",
  messagingSenderId: "632421407368",
  appId: "1:632421407368:web:53da009c84c09abde91d3d",
  measurementId: "G-B5SXD1FSWB"
};

// تشغيل Firebase
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);

// تشغيل Firestore والتخزين المحلي
let db;

try {
  db = initializeFirestore(app, {
    localCache: persistentLocalCache({
      tabManager: persistentMultipleTabManager()
    })
  });
} catch (error) {
  console.warn("تعذر تشغيل التخزين الدائم:", error);
  db = initializeFirestore(app, {});
}

const $ = id => document.getElementById(id);

const status = $("status");
const login = $("login");
const dashboard = $("dashboard");
const content = $("content");

let currentSection = "equipment";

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
    : "غير متصل - عرض البيانات المحفوظة محلياً";
}

window.addEventListener("online", updateConnection);
window.addEventListener("offline", updateConnection);

// تسجيل دخول المدير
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

// التحقق من صلاحيات المستخدم
onAuthStateChanged(auth, async user => {
  if (!user) {
    showLogin();
    showStatus("يرجى تسجيل الدخول");
    return;
  }

  showStatus("جاري التحقق من صلاحيات الحساب...");

  try {
    const profileRef = doc(db, "users", user.uid);
    const profileSnap = await getDoc(profileRef);

    if (!profileSnap.exists()) {
      throw new Error("ملف المستخدم غير موجود في users");
    }

    const profile = profileSnap.data();

    if (
      profile.status !== "active" ||
      profile.role !== "admin"
    ) {
      throw new Error("الحساب غير مفعل أو ليس مديراً");
    }

    showDashboard();
    showStatus("تم التحقق من صلاحيات المدير بنجاح");
    updateConnection();

    await loadSection();

  } catch (error) {
    showStatus("فشل التحقق: " + error.message);
    await signOut(auth);
  }
});

// قراءة مجموعة من Firestore
async function readCollection(name) {
  try {
    const result = await getDocs(collection(db, name));

    return result.docs.map(item => ({
      id: item.id,
      ...item.data()
    }));

  } catch (error) {
    console.warn("محاولة قراءة البيانات المحلية:", error);

    try {
      const cached = await getDocsFromCache(
        collection(db, name)
      );

      return cached.docs.map(item => ({
        id: item.id,
        ...item.data()
      }));

    } catch {
      throw error;
    }
  }
}

// إضافة نصوص آمنة إلى الشاشة
function addText(parent, tag, value) {
  const element = document.createElement(tag);
  element.textContent = String(value ?? "");
  parent.appendChild(element);
  return element;
}

// عرض البيانات
function renderItems(items, title) {
  content.replaceChildren();

  addText(content, "h3", title);
  addText(content, "p", `عدد السجلات: ${items.length}`);

  if (!items.length) {
    addText(
      content,
      "p",
      "لا توجد سجلات محفوظة في هذه المجموعة."
    );
    return;
  }

  items.forEach(item => {
    const card = document.createElement("div");
    card.className = "item";

    addText(
      card,
      "h3",
      item.equipment_name ||
      item.name ||
      item.planName ||
      item.equipmentNumber ||
      item.id
    );

    addText(card, "p", "رقم المستند: " + item.id);

    const details = document.createElement("pre");
    details.textContent = JSON.stringify(item, null, 2);

    card.appendChild(details);
    content.appendChild(card);
  });
}

// تحميل المعدات وخطط الصيانة
async function loadSection() {
  if (!auth.currentUser) return;

  showStatus("جاري تحميل البيانات...");

  try {
    const collectionName =
      currentSection === "equipment"
        ? "equipment"
        : "maintenancePlans";

    const items = await readCollection(collectionName);

    renderItems(
      items,
      currentSection === "equipment"
        ? "معدات الشركة"
        : "خطط الصيانة"
    );

    showStatus(
      navigator.onLine
        ? "تم تحميل البيانات من قاعدة البيانات"
        : "تم عرض البيانات المتاحة محلياً"
    );

  } catch (error) {
    showStatus("تعذر تحميل البيانات: " + error.message);
    content.replaceChildren();
  }
}

// أزرار التنقل
$("equipmentTab").addEventListener("click", async () => {
  currentSection = "equipment";
  await loadSection();
});

$("plansTab").addEventListener("click", async () => {
  currentSection = "plans";
  await loadSection();
});

$("refreshBtn").addEventListener("click", loadSection);

// تسجيل الخروج
$("logoutBtn").addEventListener("click", async () => {
  await signOut(auth);
  showStatus("تم تسجيل الخروج");
});

updateConnection();
