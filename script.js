const drawer = document.getElementById("bookingDrawer");
const overlay = document.getElementById("overlay");
const form = document.getElementById("bookingForm");
const toast = document.getElementById("toast");
const sidebar = document.getElementById("sidebar");
const content = document.querySelector(".content");
const authScreen = document.getElementById("authScreen");

const PAYMENT_STORAGE_KEY = "maydonband_payments";
const BOOKING_STORAGE_KEY = "maydonband_bookings";
const CUSTOMER_STORAGE_KEY = "maydonband_customers";
const SETTINGS_STORAGE_KEY = "maydonband_settings";
const FIELD_STORAGE_KEY = "maydonband_fields";
const ACCOUNT_STORAGE_KEY = "maydonband_account";
const AUTH_SESSION_KEY = "maydonband_auth_session";
const OTP_STORAGE_KEY = "maydonband_demo_otp";
const REMINDER_STORAGE_KEY = "maydonband_reminders";
const FEEDBACK_STORAGE_KEY = "maydonband_feedback";
const demoPaymentIds = Array.from({ length: 20 }, (_, index) =>
  `MB-${String(index + 1001).padStart(4, "0")}`
);

function localDateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function loadPayments() {
  try {
    const saved = JSON.parse(localStorage.getItem(PAYMENT_STORAGE_KEY));
    if (Array.isArray(saved)) {
      const demoIds = new Set(demoPaymentIds);
      const realPayments = saved.filter((payment) => !demoIds.has(payment.id));
      if (realPayments.length !== saved.length) {
        localStorage.setItem(PAYMENT_STORAGE_KEY, JSON.stringify(realPayments));
      }
      return realPayments;
    }
  } catch (_) {}
  return [];
}

let paymentRecords = loadPayments();

function loadJson(key, fallback = []) {
  try {
    const value = JSON.parse(localStorage.getItem(key));
    return Array.isArray(value) ? value : fallback;
  } catch (_) {
    return fallback;
  }
}

let bookingRecords = loadJson(BOOKING_STORAGE_KEY);
let customerRecords = loadJson(CUSTOMER_STORAGE_KEY);
let reminderRecords = loadJson(REMINDER_STORAGE_KEY);
let feedbackRecords = loadJson(FEEDBACK_STORAGE_KEY);
let publicAccount = (() => {
  try {
    return JSON.parse(localStorage.getItem(ACCOUNT_STORAGE_KEY)) || null;
  } catch (_) {
    return null;
  }
})();
let isLoggedIn = Boolean(publicAccount) && localStorage.getItem(AUTH_SESSION_KEY) === "true";
let fieldRecords = loadJson(FIELD_STORAGE_KEY, [
  { name: "Maydon 1", type: "Ochiq maydon", dayPrice: 250000, nightPrice: 350000, amenities: ["Ichimlik suvi", "Dush", "Kiyinish xonasi"] },
  { name: "Maydon 2", type: "Qoplangan maydon", dayPrice: 300000, nightPrice: 400000, amenities: ["Ichimlik suvi", "Dush", "Kiyinish xonasi", "Konditsioner"] },
  { name: "Maydon 3", type: "Ochiq maydon", dayPrice: 280000, nightPrice: 380000, amenities: ["Ichimlik suvi", "Dush", "Kiyinish xonasi"] }
]);
let appSettings = (() => {
  try {
    return JSON.parse(localStorage.getItem(SETTINGS_STORAGE_KEY)) || {
      sms: true,
      telegram: true,
      deposit: true
    };
  } catch (_) {
    return { sms: true, telegram: true, deposit: true };
  }
})();

function formatSum(amount) {
  return Math.max(0, Number(amount) || 0).toLocaleString("uz-UZ").replace(/\u00a0/g, " ");
}

async function hashPassword(password, existingSalt) {
  if (!globalThis.crypto?.subtle) {
    throw new Error("Parolni xavfsiz xeshlash uchun brauzeringiz Web Crypto API’ni qo‘llashi kerak.");
  }
  const salt = existingSalt
    ? Uint8Array.from(existingSalt.match(/.{2}/g), (byte) => parseInt(byte, 16))
    : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations: 120000, hash: "SHA-256" },
    key,
    256
  );
  const hash = Array.from(new Uint8Array(bits), (byte) => byte.toString(16).padStart(2, "0")).join("");
  return { salt: Array.from(salt, (byte) => byte.toString(16).padStart(2, "0")).join(""), hash };
}

function nextBookingReference() {
  const maxNumber = paymentRecords.reduce((max, payment) => {
    const match = String(payment.booking || "").match(/MB-(\d+)/);
    return match ? Math.max(max, Number(match[1])) : max;
  }, 1000);
  return `#MB-${maxNumber + 1}`;
}

function calculatePayments() {
  const todayKey = localDateKey(new Date());
  const weekStartDate = new Date();
  weekStartDate.setHours(0, 0, 0, 0);
  const daysSinceMonday = (weekStartDate.getDay() + 6) % 7;
  weekStartDate.setDate(weekStartDate.getDate() - daysSinceMonday);
  const weekStart = localDateKey(weekStartDate);
  const todayRevenue = paymentRecords
    .filter((payment) => payment.date === todayKey && ["paid", "advance", "refunded"].includes(payment.type))
    .reduce((sum, payment) => sum + (payment.type === "paid" ? Number(payment.amount) - Number(payment.refunded || 0) : 0), 0);
  const pendingAdvance = paymentRecords
    .filter((payment) => payment.date === todayKey && payment.type === "advance")
    .reduce((sum, payment) => sum + Number(payment.amount), 0);
  const weeklyRevenue = paymentRecords
    .filter((payment) => payment.date >= weekStart && payment.date <= todayKey)
    .reduce((sum, payment) => sum + (payment.type === "refunded" ? 0 : Number(payment.amount) - Number(payment.refunded || 0)), 0);
  return { todayRevenue, pendingAdvance, weeklyRevenue };
}

function openDrawer(field, time) {
  if (!isLoggedIn) {
    pendingBookingField = field || "";
    pendingBookingTime = time || "";
    showAuthScreen("login");
    return;
  }
  drawer.classList.add("open");
  overlay.classList.add("show");
  drawer.setAttribute("aria-hidden", "false");
  document.getElementById("customerName").value = publicAccount.name || "";
  document.getElementById("phoneNumber").value = publicAccount.phone || "";
  document.getElementById("teamName").value = publicAccount.team || "";
  document.getElementById("backupPhoneNumber").value = publicAccount.backupPhone || "";
  if (field) document.getElementById("fieldSelect").value = field;
  if (time) {
    const timeSelect = document.getElementById("timeSelect");
    for (const option of timeSelect.options) {
      if (option.text.startsWith(time)) timeSelect.value = option.value;
    }
  }
  updateBookingTotal();
  updateBookingAmenities();
}

function closeDrawer() {
  drawer.classList.remove("open");
  document.getElementById("paymentDrawer")?.classList.remove("open");
  document.getElementById("refundDrawer")?.classList.remove("open");
  document.getElementById("genericDrawer")?.classList.remove("open");
  document.getElementById("feedbackDrawer")?.classList.remove("open");
  overlay.classList.remove("show");
  drawer.setAttribute("aria-hidden", "true");
  document.getElementById("paymentDrawer")?.setAttribute("aria-hidden", "true");
  document.getElementById("refundDrawer")?.setAttribute("aria-hidden", "true");
  document.getElementById("genericDrawer")?.setAttribute("aria-hidden", "true");
  document.getElementById("feedbackDrawer")?.setAttribute("aria-hidden", "true");
  sidebar.classList.remove("open");
}

function closePromo(showOverlay = false) {
  const promoModal = document.getElementById("promoModal");
  promoModal?.classList.remove("open");
  promoModal?.setAttribute("aria-hidden", "true");
  if (!showOverlay) overlay.classList.remove("show");
  sessionStorage.setItem("maydonband_promo_seen", "true");
}

let pendingBookingField = "";
let pendingBookingTime = "";

function openRegisterDrawer(field = "", time = "") {
  pendingBookingField = field;
  pendingBookingTime = time;
  showAuthScreen("register");
  document.getElementById("registerName")?.focus();
}

function openLoginDrawer() {
  showAuthScreen("login");
  document.getElementById("loginPhone")?.focus();
}

function showAuthScreen(mode) {
  authScreen.hidden = false;
  document.body.classList.add("auth-open");
  const isRegister = mode === "register";
  document.getElementById("registerForm").hidden = !isRegister;
  document.getElementById("loginForm").hidden = isRegister;
  document.getElementById("showRegister").classList.toggle("active", isRegister);
  document.getElementById("showLogin").classList.toggle("active", !isRegister);
  document.getElementById("showRegister").setAttribute("aria-selected", String(isRegister));
  document.getElementById("showLogin").setAttribute("aria-selected", String(!isRegister));
  document.getElementById("authTitle").textContent = isRegister ? "Hisob yarating" : "Xush kelibsiz";
  document.getElementById("authDescription").textContent = isRegister
    ? "Ro‘yxatdan o‘ting va maydoningizni bron qilishni boshlang."
    : "Bronlaringizni ko‘rish uchun telefon raqamingiz va parolingiz bilan kiring.";
}

function hideAuthScreen() {
  authScreen.hidden = true;
  document.body.classList.remove("auth-open");
}

authScreen.hidden = isLoggedIn;
document.body.classList.toggle("auth-open", !isLoggedIn);
showAuthScreen(publicAccount ? "login" : "register");
if (isLoggedIn) hideAuthScreen();

function openGenericDrawer(type) {
  const genericDrawer = document.getElementById("genericDrawer");
  const form = document.getElementById("genericForm");
  const title = document.getElementById("genericTitle");
  const eyebrow = document.getElementById("genericEyebrow");
  form.dataset.type = type;

  if (type === "field") {
    eyebrow.textContent = "Yangi maydon";
    title.textContent = "Maydon qo‘shish";
    form.innerHTML = `
      <label>Maydon nomi<input name="name" type="text" placeholder="Masalan: Maydon 4" required /></label>
      <label>Turi<select name="fieldType" required><option>Ochiq maydon</option><option>Qoplangan maydon</option></select></label>
      <label>Kunduzi narxi (so‘m)<input name="dayPrice" type="number" min="1000" step="1000" value="250000" required /></label>
      <label>Kecha narxi (so‘m)<input name="nightPrice" type="number" min="1000" step="1000" value="350000" required /></label>
      <button class="primary-button wide" type="submit">Maydonni qo‘shish</button>`;
  } else {
    eyebrow.textContent = "Yangi mijoz";
    title.textContent = "Mijoz qo‘shish";
    form.innerHTML = `
      <label>Mijoz yoki jamoa nomi<input name="name" type="text" placeholder="Masalan: Yulduzlar FC" required /></label>
      <label>Telefon raqami<input name="phone" type="tel" placeholder="+998 90 000 00 00" required /></label>
      <button class="primary-button wide" type="submit">Mijozni qo‘shish</button>`;
  }

  genericDrawer.classList.add("open");
  genericDrawer.setAttribute("aria-hidden", "false");
  overlay.classList.add("show");
  form.querySelector("input")?.focus();
}

document.getElementById("openBooking").addEventListener("click", () => openDrawer());
document.addEventListener("click", (event) => {
  const bookingButton = event.target.closest(
    "#openBooking, #moduleBooking, #roleBooking, [data-open-booking]"
  );
  if (bookingButton) openDrawer();
});
document.getElementById("closeDrawer").addEventListener("click", closeDrawer);
document.getElementById("closePaymentDrawer").addEventListener("click", closeDrawer);
document.getElementById("closeRefundDrawer").addEventListener("click", closeDrawer);
document.getElementById("closeGenericDrawer").addEventListener("click", closeDrawer);
document.getElementById("closeFeedbackDrawer").addEventListener("click", closeDrawer);
document.getElementById("openFeedback").addEventListener("click", () => {
  openFeedbackDrawer();
});
document.getElementById("closePromo").addEventListener("click", () => closePromo());
document.getElementById("promoBooking").addEventListener("click", () => {
  closePromo(true);
  openDrawer();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && document.getElementById("promoModal")?.classList.contains("open")) {
    closePromo();
  }
});
overlay.addEventListener("click", closeDrawer);
document.getElementById("menuButton").addEventListener("click", () => {
  sidebar.classList.toggle("open");
  overlay.classList.toggle("show");
});

document.querySelectorAll(".slot.available").forEach((slot) => {
  slot.addEventListener("click", () => openDrawer(slot.dataset.field, slot.dataset.time));
});

document.querySelectorAll('input[name="paymentMethod"]').forEach((radio) => {
  radio.addEventListener("change", () => {
    document.getElementById("onlineCardFields").hidden = radio.value !== "online";
  });
});

document.getElementById("cardNumber")?.addEventListener("input", (event) => {
  event.target.value = event.target.value.replace(/\D/g, "").slice(0, 16).replace(/(.{4})/g, "$1 ").trim();
});
document.getElementById("cardExpiry")?.addEventListener("input", (event) => {
  const digits = event.target.value.replace(/\D/g, "").slice(0, 4);
  event.target.value = digits.length > 2 ? `${digits.slice(0, 2)}/${digits.slice(2)}` : digits;
});

function updateBookingAmenities() {
  const fieldName = document.getElementById("fieldSelect")?.value;
  const field = fieldRecords.find((item) => item.name === fieldName);
  const amenities = field?.amenities || ["Ichimlik suvi", "Dush", "Kiyinish xonasi"];
  const list = document.getElementById("bookingAmenities");
  if (list) list.innerHTML = amenities.map((item) => `<b>${item}</b>`).join("");
}

document.getElementById("fieldSelect")?.addEventListener("change", updateBookingAmenities);

function updateBookingTotal() {
  const paymentType = document.querySelector('input[name="payment"]:checked')?.value || "full";
  const baseAmount = paymentType === "advance" ? 175000 : 350000;
  const premium = document.getElementById("premiumPackage")?.checked;
  const packageAmount = premium ? 550000 : baseAmount;
  const hasFirstDiscount = publicAccount && publicAccount.firstBookingUsed !== true;
  const isRegularCustomer = publicAccount && publicAccount.firstBookingUsed === true;
  const discountPercent = hasFirstDiscount ? 35 : isRegularCustomer ? 10 : 0;
  const amount = discountPercent ? Math.round(packageAmount * (100 - discountPercent) / 100) : packageAmount;
  const total = document.querySelector(".drawer-total strong");
  if (total) total.textContent = `${formatSum(amount)} so‘m${discountPercent ? ` · ${discountPercent}% chegirma` : ""}`;
}

document.querySelectorAll('input[name="payment"]').forEach((radio) =>
  radio.addEventListener("change", updateBookingTotal)
);
document.getElementById("premiumPackage")?.addEventListener("change", updateBookingTotal);


form.addEventListener("submit", (event) => {
  event.preventDefault();
  const field = document.getElementById("fieldSelect").value;
  const time = document.getElementById("timeSelect").value;
  const recurring = document.getElementById("recurringBooking").checked;
  const paymentMethod = document.querySelector('input[name="paymentMethod"]:checked')?.value || "offline";
  if (paymentMethod === "online") {
    const cardNumber = document.getElementById("cardNumber").value.replace(/\s/g, "");
    const expiry = document.getElementById("cardExpiry").value;
    const smsCode = document.getElementById("cardSmsCode").value;
    if (!/^\d{16}$/.test(cardNumber) || !/^\d{2}\/\d{2}$/.test(expiry) || !/^\d{6}$/.test(smsCode)) {
      showToast("Onlayn karta ma’lumotlarini to‘ldiring");
      return;
    }
  }
  if (recurring) {
    document.getElementById("timeSelect").value = "20:00–21:00";
  }
  const startTime = (recurring ? "20:00" : time).slice(0, 5);
  let conflict = false;
  document.querySelectorAll(".schedule-row").forEach((row) => {
    if (row.querySelector(".time")?.textContent.trim() === startTime) {
      const fieldIndex = ["Maydon 1", "Maydon 2", "Maydon 3"].indexOf(field);
      const slot = row.querySelectorAll(".slot")[fieldIndex];
      if (slot && !slot.classList.contains("available")) conflict = true;
    }
  });
  if (conflict) {
    showToast("Bu maydon va soat band");
    return;
  }
  const paymentType = document.querySelector('input[name="payment"]:checked')?.value || "full";
  const baseAmount = paymentType === "advance" ? 175000 : 350000;
  const premium = document.getElementById("premiumPackage")?.checked;
  const packageAmount = premium ? 550000 : baseAmount;
  const hasFirstBookingDiscount = publicAccount && publicAccount.firstBookingUsed !== true;
  const isRegularCustomer = publicAccount && publicAccount.firstBookingUsed === true;
  const discountPercent = hasFirstBookingDiscount ? 35 : isRegularCustomer ? 10 : 0;
  const paidAmount = discountPercent ? Math.round(packageAmount * (100 - discountPercent) / 100) : packageAmount;
  const bookingReference = `#MB-${Date.now().toString().slice(-6)}`;
  const customerName = document.getElementById("customerName").value || "Yangi mijoz";
  const phoneNumber = document.getElementById("phoneNumber").value;
  const backupPhone = document.getElementById("backupPhoneNumber").value.trim();
  if (publicAccount) {
    publicAccount.backupPhone = backupPhone;
    publicAccount.firstBookingUsed = true;
    publicAccount.lastBookingDiscount = discountPercent;
    localStorage.setItem(ACCOUNT_STORAGE_KEY, JSON.stringify(publicAccount));
  }
  paymentRecords.push({
    id: `MB-${Date.now()}`,
    customer: customerName,
    booking: bookingReference,
    amount: paidAmount,
    type: paymentType === "advance" ? "advance" : "paid",
    date: localDateKey(new Date()),
    method: paymentMethod,
    package: premium ? "Premyer paket" : "Standart"
  });
  bookingRecords.push({
    id: bookingReference,
    customer: customerName,
    phone: phoneNumber,
    backupPhone,
    team: document.getElementById("teamName").value,
    field,
    time,
    date: document.getElementById("bookingDate").value,
    status: paymentType === "advance" ? "advance" : "paid",
    recurring,
    premium
  });
  const bookingStart = String(time || "20:00–21:00").slice(0, 5);
  const reminderDate = new Date(`${document.getElementById("bookingDate").value}T${bookingStart}:00`);
  reminderDate.setHours(reminderDate.getHours() - 2);
  reminderRecords.push({
    booking: bookingReference,
    customer: customerName,
    phone: phoneNumber,
    backupPhone,
    field,
    time,
    date: document.getElementById("bookingDate").value,
    reminderAt: Number.isNaN(reminderDate.getTime()) ? "" : reminderDate.toISOString(),
    sent: false
  });
  const existingCustomer = customerRecords.find((customer) => customer.phone === phoneNumber);
  if (existingCustomer) {
    existingCustomer.bookings = (existingCustomer.bookings || 0) + 1;
    existingCustomer.backupPhone = backupPhone;
  } else {
    customerRecords.push({ name: customerName, phone: phoneNumber, backupPhone, bookings: 1, misses: 0, blocked: false });
  }
  localStorage.setItem(PAYMENT_STORAGE_KEY, JSON.stringify(paymentRecords));
  localStorage.setItem(BOOKING_STORAGE_KEY, JSON.stringify(bookingRecords));
  localStorage.setItem(CUSTOMER_STORAGE_KEY, JSON.stringify(customerRecords));
  localStorage.setItem(REMINDER_STORAGE_KEY, JSON.stringify(reminderRecords));
  document.querySelectorAll(".schedule-row").forEach((row) => {
    if (row.querySelector(".time")?.textContent.trim() === startTime) {
      const fieldIndex = ["Maydon 1", "Maydon 2", "Maydon 3"].indexOf(field);
      const slot = row.querySelectorAll(".slot")[fieldIndex];
      if (slot) {
        slot.className = "slot booked";
        slot.innerHTML = `${customerName}<small>${paymentType === "advance" ? "Avans to‘langan" : "To‘liq to‘langan"}</small>`;
      }
    }
  });
  closeDrawer();
  const notificationText = appSettings.telegram
    ? "Telegramga bron cheki yuborildi"
    : appSettings.sms
      ? "SMS orqali bron tasdiqlovchisi yuborildi"
      : "Bron muvaffaqiyatli yaratildi";
  showToast(notificationText);
  const todayCount = document.getElementById("todayCount");
  if (todayCount) todayCount.textContent =
    String(Number(todayCount.textContent) + 1);
  form.reset();
  setTimeout(() => toast.classList.remove("show"), 3000);
});

document.getElementById("feedbackForm").addEventListener("submit", (event) => {
  event.preventDefault();
  const type = document.getElementById("feedbackType").value;
  const name = document.getElementById("feedbackName").value.trim();
  const phone = document.getElementById("feedbackPhone").value.trim();
  const message = document.getElementById("feedbackMessage").value.trim();
  if (!type || !message) {
    showToast("Shikoyat yoki taklif turini va matnini kiriting");
    return;
  }
  feedbackRecords.push({
    id: `FB-${Date.now()}`,
    type,
    name,
    phone,
    message,
    date: localDateKey(new Date()),
    status: "Kutilmoqda"
  });
  localStorage.setItem(FEEDBACK_STORAGE_KEY, JSON.stringify(feedbackRecords));
  event.currentTarget.reset();
  closeDrawer();
  if (document.querySelector(".feedback-list")) renderFeedbacks();
  showToast("Xabaringiz operatorga yuborildi");
});

document.getElementById("sendRegisterOtp").addEventListener("click", () => {
  const phone = document.getElementById("registerPhone").value.trim();
  if (!/^\+?\d[\d\s()-]{7,}$/.test(phone)) {
    document.getElementById("otpMessage").textContent = "Avval to‘liq telefon raqamni kiriting.";
    showToast("Telefon raqam noto‘g‘ri");
    return;
  }
  const code = String(Math.floor(100000 + Math.random() * 900000));
  sessionStorage.setItem(OTP_STORAGE_KEY, JSON.stringify({ phone, code, expiresAt: Date.now() + 10 * 60 * 1000 }));
  document.getElementById("otpMessage").textContent = `Demo kod: ${code} (haqiqiy SMSga almashtirish kerak)`;
  showToast(`SMS kodi yuborildi: ${code}`);
});

document.getElementById("showLogin").addEventListener("click", () => openLoginDrawer());
document.getElementById("showRegister").addEventListener("click", () => {
  openRegisterDrawer(pendingBookingField, pendingBookingTime);
});

document.querySelectorAll("[data-auth-shortcut]").forEach((button) => {
  button.addEventListener("click", () => {
    const shortcut = button.dataset.authShortcut;
    const mode = shortcut === "booking-control" || publicAccount ? "login" : "register";
    showAuthScreen(mode);
    const focusTarget = mode === "login"
      ? document.getElementById("loginPhone")
      : document.getElementById(shortcut === "team-account" ? "registerTeam" : "registerName");
    focusTarget.focus({ preventScroll: true });
    focusTarget.scrollIntoView({ behavior: "smooth", block: "center" });
  });
});

document.getElementById("loginForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const submittedForm = event.currentTarget;
  const phone = document.getElementById("loginPhone").value.trim();
  const password = document.getElementById("loginPassword").value;
  if (!/^\+?\d[\d\s()-]{7,}$/.test(phone) || !password) {
    showToast("Telefon raqam yoki parolni to‘g‘ri kiriting");
    return;
  }
  if (!publicAccount || publicAccount.phone !== phone) {
    showToast("Bu raqam uchun hisob topilmadi. Avval ro‘yxatdan o‘ting.");
    return;
  }
  if (!publicAccount.passwordHash || !/^[a-f\d]{32}$/i.test(publicAccount.passwordSalt || "")) {
    showToast("Hisobda parol sozlanmagan. Qayta ro‘yxatdan o‘ting.");
    return;
  }
  try {
    const { hash } = await hashPassword(password, publicAccount.passwordSalt);
    if (hash !== publicAccount.passwordHash) {
      showToast("Telefon raqam yoki parol noto‘g‘ri");
      return;
    }
    isLoggedIn = true;
    localStorage.setItem(AUTH_SESSION_KEY, "true");
    updateAuthButton();
    profileName.textContent = publicAccount.name;
    profileRole.textContent = "Jamoa sardori";
    profileAvatar.textContent = publicAccount.name.split(/\s+/).map((word) => word[0]).join("").slice(0, 2).toUpperCase();
    submittedForm.reset();
    hideAuthScreen();
    closeDrawer();
    switchRole("captain");
    if (pendingBookingField || pendingBookingTime) openDrawer(pendingBookingField, pendingBookingTime);
    showToast("Tizimga muvaffaqiyatli kirdingiz");
  } catch (error) {
    console.error("Kirishda parolni tekshirish amalga oshmadi:", error);
    showToast(error.message || "Kirishda xatolik yuz berdi");
  }
});

document.getElementById("registerForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const submittedForm = event.currentTarget;
  const name = document.getElementById("registerName").value.trim();
  const phone = document.getElementById("registerPhone").value.trim();
  const team = document.getElementById("registerTeam").value.trim();
  const password = document.getElementById("registerPassword").value;
  const enteredOtp = document.getElementById("registerOtp").value.trim();
  let otp = null;
  try {
    otp = JSON.parse(sessionStorage.getItem(OTP_STORAGE_KEY));
  } catch (_) {}
  if (!otp || otp.phone !== phone || otp.expiresAt < Date.now() || otp.code !== enteredOtp) {
    showToast("Telefon tasdiqlash kodi noto‘g‘ri yoki eskirgan");
    document.getElementById("otpMessage").textContent = "Kodni tekshiring yoki yangisini so‘rang.";
    return;
  }
  if (!name || !phone || !team || password.length < 6) {
    showToast("Ro‘yxatdan o‘tish ma’lumotlarini to‘ldiring");
    return;
  }
  if (publicAccount?.phone === phone && publicAccount.passwordHash) {
    showToast("Bu raqam bilan hisob mavjud. Kirish bo‘limidan foydalaning.");
    return;
  }
  let credentials;
  try {
    credentials = await hashPassword(password);
  } catch (error) {
    console.error("Ro‘yxatdan o‘tishda parolni xeshlash amalga oshmadi:", error);
    showToast(error.message || "Parolni saqlashda xatolik yuz berdi");
    return;
  }
  publicAccount = {
    name,
    phone,
    team,
    phoneVerified: true,
    firstBookingUsed: false,
    passwordSalt: credentials.salt,
    passwordHash: credentials.hash,
    passwordAlgorithm: "PBKDF2-SHA-256"
  };
  isLoggedIn = true;
  localStorage.setItem(ACCOUNT_STORAGE_KEY, JSON.stringify(publicAccount));
  localStorage.setItem(AUTH_SESSION_KEY, "true");
  configureRoleMenu();
  const existingCustomer = customerRecords.find((customer) => customer.phone === phone);
  if (!existingCustomer) {
    customerRecords.push({ name, phone, team, bookings: 0, misses: 0, blocked: false });
    localStorage.setItem(CUSTOMER_STORAGE_KEY, JSON.stringify(customerRecords));
  }
  profileName.textContent = name;
  profileRole.textContent = "Jamoa sardori";
  profileAvatar.textContent = name.split(/\s+/).map((word) => word[0]).join("").slice(0, 2).toUpperCase();
  updateAuthButton();
  submittedForm.reset();
  hideAuthScreen();
  closeDrawer();
  switchRole("captain");
  if (pendingBookingField || pendingBookingTime) openDrawer(pendingBookingField, pendingBookingTime);
  showToast("Ro‘yxatdan o‘tish yakunlandi");
});

document.getElementById("genericForm").addEventListener("submit", (event) => {
  event.preventDefault();
  const formData = new FormData(event.currentTarget);
  if (event.currentTarget.dataset.type === "field") {
    const name = String(formData.get("name") || "").trim();
    if (!name) return;
    fieldRecords.push({
      name,
      type: String(formData.get("fieldType")),
      dayPrice: Number(formData.get("dayPrice")),
      nightPrice: Number(formData.get("nightPrice")),
      amenities: ["Ichimlik suvi", "Dush", "Kiyinish xonasi"]
    });
    localStorage.setItem(FIELD_STORAGE_KEY, JSON.stringify(fieldRecords));
    closeDrawer();
    renderFields();
    showToast("Yangi maydon qo‘shildi");
  } else {
    const name = String(formData.get("name") || "").trim();
    const phone = String(formData.get("phone") || "").trim();
    if (!name || !phone) return;
    const exists = customerRecords.some((customer) =>
      customer.phone.replace(/\s/g, "") === phone.replace(/\s/g, "")
    );
    if (exists) {
      showToast("Bu mijoz allaqachon mavjud");
      return;
    }
    customerRecords.push({ name, phone, bookings: 0, misses: 0, blocked: false });
    localStorage.setItem(CUSTOMER_STORAGE_KEY, JSON.stringify(customerRecords));
    closeDrawer();
    renderCustomers();
    showToast("Yangi mijoz qo‘shildi");
  }
});

document.getElementById("refundForm").addEventListener("submit", (event) => {
  event.preventDefault();
  const booking = document.getElementById("refundBooking").value;
  const amount = Number(document.getElementById("refundAmount").value);
  const reason = document.getElementById("refundReason").value;
  const payment = paymentRecords.find((item) => item.booking === booking);
  if (!payment || !reason || !Number.isFinite(amount) || amount <= 0 || amount > payment.amount) {
    showToast("Qaytarish ma’lumotlarini tekshiring");
    return;
  }
  payment.refunded = (payment.refunded || 0) + amount;
  payment.refundReason = reason;
  payment.refundDate = localDateKey(new Date());
  if (payment.refunded >= payment.amount) payment.type = "refunded";
  localStorage.setItem(PAYMENT_STORAGE_KEY, JSON.stringify(paymentRecords));
  closeDrawer();
  renderPayments();
  showToast(`${formatSum(amount)} so‘m qaytarildi`);
});

document.getElementById("paymentForm").addEventListener("submit", (event) => {
  event.preventDefault();
  const customer = document.getElementById("paymentCustomer").value.trim();
  const booking = document.getElementById("paymentBooking").value.trim();
  const amount = Number(document.getElementById("paymentAmount").value);
  const date = document.getElementById("paymentDate").value;
  const type = document.querySelector('input[name="paymentType"]:checked')?.value || "paid";
  const method = document.querySelector('input[name="drawerPaymentMethod"]:checked')?.value || "offline";
  if (!customer || !booking || !Number.isFinite(amount) || amount <= 0) {
    showToast("To‘lov ma’lumotlarini to‘ldiring");
    return;
  }
  paymentRecords.push({
    id: `MB-${Date.now()}`,
    customer,
    booking,
    amount,
    type,
    date,
    method
  });
  localStorage.setItem(PAYMENT_STORAGE_KEY, JSON.stringify(paymentRecords));
  event.currentTarget.reset();
  closeDrawer();
  renderPayments();
  showToast(type === "paid" ? "To‘liq to‘lov saqlandi" : "Avans saqlandi");
});

const dashboardTemplate = content.innerHTML;

function renderFields() {
  content.innerHTML = `
    <section class="page-heading"><div><p class="eyebrow">Maydonlar boshqaruvi</p><h1>Maydonlar</h1></div><button class="primary-button" id="addField">Maydon qo‘shish</button></section>
    <section class="field-extra-info">
      <article class="premium-card">
        <span class="premium-badge">Premium paket</span>
        <div><h2>Premyer o‘yin tajribasi</h2><p>1 oylik emas — har bron uchun qulay va chiroyli xizmatlar to‘plami.</p></div>
        <ul><li>Sport suvi</li><li>2 ta rasmiy to‘p</li><li>Jamoa formasi</li><li>Birinchi yordam</li><li>Qisqa videoyozuv</li><li>Operator xizmati</li></ul>
        <strong>550 000 so‘m</strong>
      </article>
      <article class="operator-card">
        <span class="support-icon">☎</span>
        <div><h2>Batafsil ma’lumot kerakmi?</h2><p>Maydonlar va qo‘shimcha xizmatlar haqida operatorimizga murojaat qiling.</p></div>
        <a class="primary-button" href="tel:+998901234567">Bog‘lanish</a>
      </article>
    </section>
    <section class="module-grid field-grid">
      ${fieldRecords.map((field, i) => `
        <article class="panel field-card" data-search-row>
          <div class="field-preview"><span>${i + 1}</span><small>${field.type}</small></div>
          <div class="field-card-body"><div><h2>${field.name}</h2><p>08:00–23:00 · ${formatSum(field.nightPrice)} so‘m/kecha</p></div><span class="status paid">Faol</span></div>
          <div class="field-amenities">${(field.amenities || ["Ichimlik suvi", "Dush", "Kiyinish xonasi"]).map((item) => `<span>${item}</span>`).join("")}</div>
          <div class="field-actions"><button class="secondary-button" data-edit-field>Sozlash</button><button class="text-button" data-open-field>Bandlik</button></div>
        </article>`).join("")}
    </section>`;
  bindModuleActions();
}

function renderBookings() {
  content.innerHTML = `
    <section class="page-heading"><div><p class="eyebrow">Bron boshqaruvi</p><h1>Bronlar</h1></div><button class="primary-button" id="moduleBooking">Yangi bron</button></section>
    <section class="panel module-panel">
      <div class="module-toolbar"><div class="module-tabs"><button class="active" data-filter="all">Barchasi</button><button data-filter="advance">Kutilmoqda</button><button data-filter="paid">Tasdiqlangan</button></div><select id="bookingStatusFilter"><option value="all">Barcha holatlar</option><option value="advance">Avans</option><option value="paid">To‘liq to‘langan</option></select></div>
      <div class="data-table">
        <div class="table-head"><span>Jamoa</span><span>Maydon</span><span>Sana va vaqt</span><span>To‘lov</span><span>Holat</span><span></span></div>
        ${[
          ["Yulduzlar FC", "Maydon 3", "23 noyabr · 08:00", "350 000", "paid", "Tasdiqlangan"],
          ["Akmal Jo‘rayev", "Maydon 1", "23 noyabr · 09:00", "250 000", "paid", "Tasdiqlangan"],
          ["Azizbek Rahimov", "Maydon 2", "23 noyabr · 10:00", "175 000", "advance", "Kutilmoqda"],
          ["Vortex team", "Maydon 3", "23 noyabr · 14:00", "—", "advance", "Avans kutilmoqda"]
        ].map(row => `<div class="table-row" data-status="${row[4]}" data-search-row><strong>${row[0]}</strong><span>${row[1]}</span><span>${row[2]}</span><span>${row[3]} so‘m</span><span class="status ${row[4]}">${row[5]}</span><button class="text-button" data-view-booking>Ochish</button></div>`).join("")}
      </div>
    </section>`;
  bindModuleActions();
}

function renderCustomers() {
  content.innerHTML = `
    <section class="page-heading"><div><p class="eyebrow">Mijozlar bazasi</p><h1>Mijozlar</h1></div><button class="primary-button" id="addCustomer">Mijoz qo‘shish</button></section>
    <section class="stats customer-stats">
      <article class="stat-card"><div class="stat-icon green"><svg viewBox="0 0 24 24"><path d="M16 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM8 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm8 1c-3.7 0-6 1.9-6 4v3h12v-3c0-2.1-2.3-4-6-4ZM8 14c-3.3 0-6 1.7-6 4v2h6v-3c0-1.1.4-2.1 1-3Z"/></svg></div><div><p>Jami mijozlar</p><strong>148</strong><small>bu oy +12</small></div></article>
      <article class="stat-card"><div class="stat-icon blue"><svg viewBox="0 0 24 24"><path d="M12 2 2 7l10 5 10-5-10-5Zm-8 8v6l8 4 8-4v-6l-8 4-8-4Z"/></svg></div><div><p>Faol jamoalar</p><strong>36</strong><small>5 ta bloklangan</small></div></article>
      <article class="stat-card"><div class="stat-icon orange"><svg viewBox="0 0 24 24"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm1 11h5v-2h-5V6h-2v7H7v2h6v-2Z"/></svg></div><div><p>Kelmaganlar</p><strong>9</strong><small>bu hafta</small></div></article>
    </section>
    <section class="panel module-panel"><div class="module-toolbar"><div><h2>Jamoalar va mijozlar</h2></div><select id="customerFilter"><option value="all">Barchasi</option><option value="blocked">Bloklangan</option><option value="active">Faol</option></select></div>
      <div class="data-table customer-table">
        <div class="table-head"><span>Mijoz</span><span>Telefon</span><span>Bronlar</span><span>Kelmagan</span><span>Holat</span><span></span></div>
        ${[
          ["Yulduzlar FC", "+998 90 123 45 67", "12", "0", "active", "Faol"],
          ["Olmos jamoasi", "+998 93 555 22 11", "8", "1", "active", "Faol"],
          ["Vortex team", "+998 99 100 20 30", "6", "3", "blocked", "Bloklangan"],
          ["Akmal Jo‘rayev", "+998 91 444 33 22", "4", "0", "active", "Faol"]
          ,
          ...customerRecords.map((customer) => [
            customer.name,
            customer.phone,
            String(customer.bookings || 0),
            String(customer.misses || 0),
            customer.blocked ? "blocked" : "active",
            customer.blocked ? "Bloklangan" : "Faol"
          ])
        ].map(row => `<div class="table-row" data-status="${row[4]}" data-search-row><strong>${row[0]}</strong><span>${row[1]}</span><span>${row[2]}</span><span class="${row[3] === "3" ? "miss-count" : ""}">${row[3]} marta</span><span class="status ${row[4] === "blocked" ? "absent-status" : "paid"}">${row[5]}</span><button class="text-button" data-view-customer data-phone="${row[1]}">Profil</button></div>`).join("")}
      </div>
    </section>`;
  bindModuleActions();
}

function exportCsv() {
  const rows = [
    ["Bron", "Mijoz", "Summa", "To‘lov turi", "Holat", "Usul", "Sana", "Qaytarilgan"],
    ...paymentRecords.map((payment) => [
      payment.booking,
      payment.customer,
      payment.amount,
      payment.type === "paid" ? "To‘liq" : "Avans",
      payment.type === "refunded" ? "Qaytarilgan" : "To‘langan",
      payment.method === "online" ? "Onlayn karta" : "Naqd/kassa",
      payment.date,
      payment.refunded || 0
    ])
  ];
  const csv = rows.map((row) =>
    row.map((value) => `"${String(value ?? "").replace(/"/g, '""')}"`).join(",")
  ).join("\n");
  const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `maydonband-to-lovlar-${localDateKey(new Date())}.csv`;
  link.click();
  URL.revokeObjectURL(url);
  showToast("Excel uchun CSV yuklab olindi");
}

function printReceipt(payment) {
  const receiptWindow = window.open("", "_blank", "width=520,height=700");
  if (!receiptWindow) {
    showToast("Brauzer yangi oynani blokladi");
    return;
  }
  receiptWindow.document.write(`
    <!doctype html><html><head><title>${payment.booking} cheki</title><style>
      body{font-family:Arial,sans-serif;color:#182231;padding:32px}.receipt{max-width:420px;margin:auto;border:1px solid #ddd;border-radius:12px;padding:24px}
      h1{color:#11833b;font-size:22px}.row{display:flex;justify-content:space-between;border-bottom:1px dashed #ddd;padding:10px 0}
      .total{font-size:20px;font-weight:800}.footer{text-align:center;color:#777;font-size:11px;margin-top:24px}
    </style></head><body><div class="receipt"><h1>Maydonband</h1><p>To‘lov cheki</p>
    <div class="row"><span>Bron raqami</span><strong>${payment.booking}</strong></div>
    <div class="row"><span>Mijoz</span><strong>${payment.customer}</strong></div>
    <div class="row"><span>Summa</span><strong class="total">${formatSum(payment.amount)} so‘m</strong></div>
    <div class="row"><span>To‘lov turi</span><strong>${payment.type === "paid" ? "To‘liq" : "Avans"}</strong></div>
    <div class="row"><span>Usul</span><strong>${payment.method === "online" ? "Onlayn karta" : "Naqd/kassa"}</strong></div>
    <div class="row"><span>Sana</span><strong>${payment.date}</strong></div>
    <div class="footer">Maydonband · Tasdiqlangan chek<br>PDF sifatida saqlash uchun brauzer chop etish oynasidan “Save as PDF” tanlang.</div></div>
    <script>window.onload=()=>window.print()<\/script></body></html>`);
  receiptWindow.document.close();
}

function renderFeedbacks() {
  content.innerHTML = `
    <section class="page-heading">
      <div><p class="eyebrow">Mijozlar fikri</p><h1>Shikoyat va takliflar</h1></div>
      <button class="primary-button" id="createFeedback">Yangi xabar</button>
    </section>
    <section class="stats">
      <article class="stat-card"><div class="stat-icon orange"><svg viewBox="0 0 24 24"><path d="M20 2H4a2 2 0 0 0-2 2v16l4-4h14a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2Z"/></svg></div><div><p>Jami xabarlar</p><strong>${feedbackRecords.length}</strong><small>shikoyat va taklif</small></div></article>
      <article class="stat-card"><div class="stat-icon blue"><svg viewBox="0 0 24 24"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm1 11h5v-2h-5V6h-2v7H7v2h6v-2Z"/></svg></div><div><p>Kutilmoqda</p><strong>${feedbackRecords.filter((item) => item.status !== "Ko‘rib chiqildi").length}</strong><small>javob kutilmoqda</small></div></article>
      <article class="stat-card"><div class="stat-icon green"><svg viewBox="0 0 24 24"><path d="m9 16.2-4.2-4.2-1.4 1.4L9 19 21 7l-1.4-1.4L9 16.2Z"/></svg></div><div><p>Ko‘rib chiqilgan</p><strong>${feedbackRecords.filter((item) => item.status === "Ko‘rib chiqildi").length}</strong><small>yopilgan holatlar</small></div></article>
    </section>
    <section class="panel module-panel">
      <div class="module-toolbar"><div><h2>Xabarlar ro‘yxati</h2></div><select id="feedbackFilter"><option value="all">Barchasi</option><option value="Shikoyat">Shikoyatlar</option><option value="Taklif">Takliflar</option><option value="Rahmat">Rahmatlar</option></select></div>
      <div class="feedback-list">
        ${[...feedbackRecords].reverse().map((item) => `
          <article class="feedback-row" data-feedback-type="${item.type}" data-feedback-row>
            <div class="feedback-icon ${item.type === "Shikoyat" ? "complaint" : item.type === "Taklif" ? "suggestion" : "thanks"}">${item.type === "Shikoyat" ? "!" : item.type === "Taklif" ? "+" : "✓"}</div>
            <div class="feedback-copy"><div><strong>${item.name || "Noma’lum mijoz"}</strong><span>${item.type}</span></div><p>${item.message}</p><small>${item.phone || "Telefon ko‘rsatilmagan"} · ${item.date}</small></div>
            <button class="secondary-button" data-close-feedback="${item.id}">${item.status === "Ko‘rib chiqildi" ? "Yopilgan" : "Ko‘rib chiqildi"}</button>
          </article>`).join("") || `<div class="feedback-empty"><strong>Hali xabar yo‘q</strong><p>Birinchi shikoyat yoki taklifni yuboring.</p></div>`}
      </div>
    </section>`;
  bindFeedbackActions();
}

function bindFeedbackActions() {
  document.getElementById("createFeedback")?.addEventListener("click", openFeedbackDrawer);
  document.querySelectorAll("[data-close-feedback]").forEach((button) => {
    button.addEventListener("click", () => {
      const record = feedbackRecords.find((item) => item.id === button.dataset.closeFeedback);
      if (record) record.status = "Ko‘rib chiqildi";
      localStorage.setItem(FEEDBACK_STORAGE_KEY, JSON.stringify(feedbackRecords));
      renderFeedbacks();
      showToast("Xabar ko‘rib chiqildi deb belgilandi");
    });
  });
  document.getElementById("feedbackFilter")?.addEventListener("change", (event) => {
    document.querySelectorAll("[data-feedback-row]").forEach((row) => {
      row.style.display = event.target.value === "all" || row.dataset.feedbackType === event.target.value ? "" : "none";
    });
  });
}

function openFeedbackDrawer() {
  const feedbackDrawer = document.getElementById("feedbackDrawer");
  closeDrawer();
  feedbackDrawer.classList.add("open");
  feedbackDrawer.setAttribute("aria-hidden", "false");
  overlay.classList.add("show");
  if (publicAccount) {
    document.getElementById("feedbackName").value = publicAccount.name || "";
    document.getElementById("feedbackPhone").value = publicAccount.phone || "";
  }
}

function renderPayments() {
  const totals = calculatePayments();
  content.innerHTML = `
    <section class="page-heading"><div><p class="eyebrow">Moliyaviy nazorat</p><h1>To‘lovlar</h1></div><button class="primary-button" id="recordPayment">To‘lov qo‘shish</button></section>
    <section class="stats">
      <article class="stat-card"><div class="stat-icon green"><svg viewBox="0 0 24 24"><path d="M21 4H3a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h18a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2Zm-18 2h18v3H3V6Zm18 12H3v-7h18v7Z"/></svg></div><div><p>Bugungi tushum</p><strong id="dynamicTodayRevenue">${formatSum(totals.todayRevenue)}</strong><small>so‘m</small></div></article>
      <article class="stat-card"><div class="stat-icon orange"><svg viewBox="0 0 24 24"><path d="M21 4H3a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h18a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2Zm-18 2h18v3H3V6Zm18 12H3v-7h18v7Z"/></svg></div><div><p>Kutilayotgan avans</p><strong id="dynamicPendingAdvance">${formatSum(totals.pendingAdvance)}</strong><small>so‘m</small></div></article>
      <article class="stat-card"><div class="stat-icon blue"><svg viewBox="0 0 24 24"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm1 11h5v-2h-5V6h-2v7H7v2h6v-2Z"/></svg></div><div><p>Haftalik tushum</p><strong id="dynamicWeeklyRevenue">${formatSum(totals.weeklyRevenue)}</strong><small>so‘m · to‘lovlardan</small></div></article>
    </section>
    <section class="panel module-panel"><div class="module-toolbar"><div><h2>Oxirgi to‘lovlar</h2></div><div class="export-actions"><button class="secondary-button" id="exportPayments">Excel/CSV</button><select id="paymentFilter"><option value="all">Barchasi</option><option value="advance">Avans</option><option value="paid">To‘liq</option></select></div></div>
      <div class="data-table payment-table">
        <div class="table-head"><span>Mijoz</span><span>Bron</span><span>Summa</span><span>To‘lov turi</span><span>Holat</span><span></span></div>
        ${[...paymentRecords].reverse().map(payment => `
          <div class="table-row" data-status="${payment.type}" data-search-row>
            <strong>${payment.customer}</strong><span>${payment.booking}</span><span>${formatSum(payment.amount)} so‘m</span>
            <span>${payment.type === "paid" ? "To‘liq" : payment.type === "advance" ? "Avans" : "Qaytarilgan"}</span>
            <span class="status ${payment.type}">${payment.type === "refunded" ? "Qaytarilgan" : "To‘langan"}</span>
            <span class="export-actions"><button class="text-button" data-view-payment>Chek</button>${payment.type !== "refunded" ? '<button class="text-button danger-text" data-refund-payment>Qaytarish</button>' : ""}</span>
          </div>`).join("")}
      </div>
    </section>`;
  bindModuleActions();
}

function bindModuleActions() {
  document.getElementById("moduleBooking")?.addEventListener("click", () => openDrawer());
  document.getElementById("addField")?.addEventListener("click", () => openGenericDrawer("field"));
  document.getElementById("addCustomer")?.addEventListener("click", () => openGenericDrawer("customer"));
  document.getElementById("exportPayments")?.addEventListener("click", exportCsv);
  document.getElementById("recordPayment")?.addEventListener("click", () => {
    const paymentDrawer = document.getElementById("paymentDrawer");
    document.getElementById("paymentBooking").value = nextBookingReference();
    document.getElementById("paymentDate").value = localDateKey(new Date());
    paymentDrawer.classList.add("open");
    paymentDrawer.setAttribute("aria-hidden", "false");
    overlay.classList.add("show");
  });
  document.querySelectorAll("[data-edit-field]").forEach(button => button.addEventListener("click", () => showToast("Maydon sozlamalari ochildi")));
  document.querySelectorAll("[data-open-field]").forEach(button => button.addEventListener("click", () => {
    document.querySelector('.nav-item[href="#fields"]').click();
  }));
  document.querySelectorAll("[data-view-booking]").forEach(button => button.addEventListener("click", () => showToast("Bron tafsiloti ochildi")));
  document.querySelectorAll("[data-view-customer]").forEach(button => button.addEventListener("click", () => showToast("Mijoz profili ochildi")));
  document.querySelectorAll("[data-view-payment]").forEach(button => button.addEventListener("click", () => {
    const booking = button.closest(".table-row")?.querySelector("span")?.textContent.trim();
    const payment = paymentRecords.find((item) => item.booking === booking);
    if (payment) printReceipt(payment);
  }));
  document.querySelectorAll("[data-refund-payment]").forEach(button => button.addEventListener("click", () => {
    const booking = button.closest(".table-row")?.querySelector("span")?.textContent.trim();
    const payment = paymentRecords.find((item) => item.booking === booking);
    if (!payment) return;
    document.getElementById("refundBooking").value = payment.booking;
    document.getElementById("refundCustomer").value = payment.customer;
    document.getElementById("refundAmount").value = Math.max(0, payment.amount - (payment.refunded || 0));
    document.getElementById("refundDrawer").classList.add("open");
    document.getElementById("refundDrawer").setAttribute("aria-hidden", "false");
    overlay.classList.add("show");
  }));

  const filter = document.querySelector("#bookingStatusFilter, #customerFilter, #paymentFilter");
  filter?.addEventListener("change", () => {
    document.querySelectorAll(".table-row").forEach(row => {
      row.style.display = filter.value === "all" || row.dataset.status === filter.value ? "" : "none";
    });
  });
  document.querySelectorAll("[data-filter]").forEach(button => button.addEventListener("click", () => {
    document.querySelectorAll("[data-filter]").forEach(item => item.classList.remove("active"));
    button.classList.add("active");
    document.querySelectorAll(".table-row").forEach(row => {
      row.style.display = button.dataset.filter === "all" || row.dataset.status === button.dataset.filter ? "" : "none";
    });
  }));
}

document.querySelectorAll(".nav-item").forEach((item) => {
  item.addEventListener("click", (event) => {
    event.preventDefault();
    document.querySelectorAll(".nav-item").forEach((link) => link.classList.remove("active"));
    item.classList.add("active");
    const target = item.getAttribute("href");
    if (target === "#dashboard") content.innerHTML = dashboardTemplate;
    if (target === "#fields") renderFields();
    if (target === "#bookings") renderBookings();
    if (target === "#customers") renderCustomers();
    if (target === "#payments") renderPayments();
    if (target === "#feedbacks") renderFeedbacks();
    if (target === "#dashboard") {
      document.querySelectorAll(".slot.available").forEach(slot =>
        slot.addEventListener("click", () => openDrawer(slot.dataset.field, slot.dataset.time))
      );
      document.getElementById("openBooking")?.addEventListener("click", () => openDrawer());
      const todayRevenue = document.getElementById("todayRevenue");
      if (todayRevenue) todayRevenue.textContent = formatSum(calculatePayments().todayRevenue);
    }
    if (window.innerWidth <= 760) closeDrawer();
  });
});

const globalSearch = document.querySelector(".search input");
globalSearch?.addEventListener("input", () => {
  const query = globalSearch.value.toLowerCase().trim();
  document.querySelectorAll("[data-search-row]").forEach((row) => {
    row.style.display = !query || row.textContent.toLowerCase().includes(query) ? "" : "none";
  });
});

const profileButton = document.getElementById("profileButton");
const roleMenu = document.getElementById("roleMenu");
const profileName = document.querySelector(".profile-copy strong");
const profileRole = document.querySelector(".profile-copy small");
const profileAvatar = document.querySelector(".avatar");
const authButton = document.getElementById("authButton");

function configureRoleMenu() {
  roleMenu.querySelectorAll("[data-role]").forEach((button) => {
    button.hidden = Boolean(publicAccount) && button.dataset.role !== "captain";
  });
  document.querySelectorAll(".nav-item").forEach((link) => {
    link.hidden = Boolean(publicAccount) && link.getAttribute("href") !== "#dashboard";
  });
}

function updateAuthButton() {
  authButton.textContent = isLoggedIn ? "Chiqish" : "Kirish";
  authButton.setAttribute("aria-label", isLoggedIn ? "Tizimdan chiqish" : "Tizimga kirish");
}

configureRoleMenu();
if (publicAccount && isLoggedIn) {
  profileName.textContent = publicAccount.name;
  profileRole.textContent = "Jamoa sardori";
  profileAvatar.textContent = publicAccount.name
    .split(/\s+/)
    .map((word) => word[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}
updateAuthButton();

authButton.addEventListener("click", () => {
  if (!isLoggedIn) {
    openLoginDrawer();
    return;
  }
  isLoggedIn = false;
  localStorage.removeItem(AUTH_SESSION_KEY);
  profileName.textContent = "Mehmon";
  profileRole.textContent = "Kirish talab qilinadi";
  profileAvatar.textContent = "M";
  updateAuthButton();
  showAuthScreen("login");
  showToast("Tizimdan chiqdingiz");
});

const today = new Date();
const todayLabel = today.toLocaleDateString("uz-UZ", { day: "numeric", month: "long", weekday: "long" });
document.querySelectorAll(".eyebrow").forEach((eyebrow) => {
  if (eyebrow.closest(".page-heading")) eyebrow.textContent = todayLabel;
});
const todayDateKey = localDateKey(today);
const bookingDateInput = document.getElementById("bookingDate");
const paymentDateInput = document.getElementById("paymentDate");
if (bookingDateInput) bookingDateInput.value = todayDateKey;
if (paymentDateInput) paymentDateInput.value = todayDateKey;
const dateControl = document.querySelector(".date-control strong");
if (dateControl) dateControl.textContent = today.toLocaleDateString("uz-UZ", { day: "numeric", month: "long" });

const promoSeen = sessionStorage.getItem("maydonband_promo_seen") === "true";
const discountEligible = !publicAccount || publicAccount.firstBookingUsed !== true;
if (isLoggedIn && !promoSeen && discountEligible) {
  const promoModal = document.getElementById("promoModal");
  promoModal.classList.add("open");
  promoModal.setAttribute("aria-hidden", "false");
}

profileButton.addEventListener("click", (event) => {
  event.stopPropagation();
  roleMenu.classList.toggle("open");
  profileButton.setAttribute("aria-expanded", roleMenu.classList.contains("open"));
});

document.addEventListener("click", () => roleMenu.classList.remove("open"));
roleMenu.addEventListener("click", (event) => event.stopPropagation());

const roleViews = {
  captain: {
    name: "Foydalanuvchi",
    avatar: "F",
    role: "Jamoa sardori",
    title: "Yulduzlar jamoasi",
    button: "Bron so‘rovini yuborish",
    html: `
      <section class="page-heading">
        <div><p class="eyebrow">23 noyabr, dushanba</p><h1 id="captainWelcome">Maydon bron qilish</h1></div>
        <button class="primary-button" id="roleBooking"><svg viewBox="0 0 24 24"><path d="M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6V5Z"/></svg>Yangi bron</button>
      </section>
      <section class="stats captain-stats">
        <article class="stat-card"><div class="stat-icon green"><svg viewBox="0 0 24 24"><path d="M19 4h-1V2h-2v2H8V2H6v2H5a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3h14a3 3 0 0 0 3-3V7a3 3 0 0 0-3-3Zm1 15H4v-9h16v9Z"/></svg></div><div><p>Jami bronlar</p><strong>12</strong><small>bu oy</small></div></article>
        <article class="stat-card"><div class="stat-icon blue"><svg viewBox="0 0 24 24"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm1 11h5v-2h-5V6h-2v7h-4v2h6v-2Z"/></svg></div><div><p>Yaqin bron</p><strong>23 noyabr</strong><small>08:00–09:00</small></div></article>
        <article class="stat-card"><div class="stat-icon orange"><svg viewBox="0 0 24 24"><path d="M12 2 2 7l10 5 10-5-10-5Zm-8 8v6l8 4 8-4v-6l-8 4-8-4Z"/></svg></div><div><p>Jamoa</p><strong class="captain-team-name">Jamoa</strong><small>Shaxsiy jamoa hisobingiz</small></div></article>
      </section>
      <div class="policy-banner"><span>!</span><div><strong>Bron qoidalari</strong><p>Avans 2 soat ichida tushmasa bron bekor bo‘ladi. 24 soatdan kam qolgan bekor qilishda avans qaytarilmaydi.</p></div></div>
      <section class="role-grid">
        <article class="panel"><div class="panel-header"><div><h2>Bo‘sh vaqtlar</h2><p>23 noyabr uchun maydon jadvali</p></div></div><div class="mini-schedule">
          <div><span>08:00</span><button data-field="Maydon 1" data-time="08:00">Maydon 1 · Bron</button></div>
          <div><span>09:00</span><button class="busy" disabled>Maydon 1 · Band</button></div>
          <div><span>10:00</span><button data-field="Maydon 2" data-time="10:00">Maydon 2 · Bron</button></div>
          <div><span>11:00</span><button data-field="Maydon 3" data-time="11:00">Maydon 3 · Bron</button></div>
        </div></article>
        <article class="panel"><div class="panel-header"><div><h2>Mening bronlarim</h2><p>So‘nggi 3 ta</p></div></div><div class="request-list">
          <div class="request-row"><div><strong>Maydon 3</strong><p>23 noyabr · 08:00–09:00</p></div><button class="cancel-button" data-cancel data-hours="13">Bekor qilish</button></div>
          <div class="request-row"><div><strong>Doimiy bron</strong><p>Har seshanba · 20:00–21:00 · Maydon 2</p></div><span class="status paid">Faol</span></div>
          <div class="request-row"><div><strong>Maydon 1</strong><p>25 noyabr · 18:00–19:00</p></div><span class="status advance">Kutilmoqda</span></div>
          <div class="request-row"><div><strong>Maydon 2</strong><p>20 noyabr · 10:00–11:00</p></div><span class="status paid">Yakunlangan</span></div>
        </div></article>
      </section>`
  },
  admin: {
    name: "Aziza A.",
    avatar: "AA",
    role: "Administrator",
    title: "Maydon administratori",
    html: `
      <section class="page-heading"><div><p class="eyebrow">23 noyabr, dushanba</p><h1>Boshqaruv paneli</h1></div><button class="primary-button" id="roleBooking"><svg viewBox="0 0 24 24"><path d="M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6V5Z"/></svg>Yangi bron</button></section>
      <section class="stats">
        <article class="stat-card"><div class="stat-icon green"><svg viewBox="0 0 24 24"><path d="M19 4h-1V2h-2v2H8V2H6v2H5a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3h14a3 3 0 0 0 3-3V7a3 3 0 0 0-3-3Zm1 15H4v-9h16v9Z"/></svg></div><div><p>Kutilayotganlar</p><strong id="pendingCount">5</strong><small class="positive">Yangi so‘rovlar</small></div></article>
        <article class="stat-card"><div class="stat-icon blue"><svg viewBox="0 0 24 24"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm1 11h5v-2h-5V6h-2v7h-4v2h6v-2Z"/></svg></div><div><p>Bugun</p><strong>24 bron</strong><small>6 tasdiqlangan</small></div></article>
        <article class="stat-card"><div class="stat-icon orange"><svg viewBox="0 0 24 24"><path d="M21 4H3a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h18a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2Zm-18 2h18v3H3V6Zm18 12H3v-7h18v7Z"/></svg></div><div><p>Avanslar</p><strong>3 250 000</strong><small>so‘m</small></div></article>
      </section>
      <section class="role-grid">
        <article class="panel"><div class="panel-header"><div><h2>Bron so‘rovlari</h2><p>Tasdiqlash uchun</p></div></div><div class="request-list">
          <div class="request-row"><div><strong>Yulduzlar FC</strong><p>Maydon 2 · 18:00–19:00 · Avans: 175 000</p></div><div class="row-actions"><button class="approve-button" data-action="approve">Tasdiqlash</button><button class="cancel-button" data-action="reject">Rad etish</button></div></div>
          <div class="request-row"><div><strong>Olmos jamoasi</strong><p>Maydon 1 · 20:00–21:00 · Avans: 200 000</p></div><div class="row-actions"><button class="approve-button" data-action="approve">Tasdiqlash</button><button class="cancel-button" data-action="reject">Rad etish</button></div></div>
          <div class="request-row" data-team-misses="2"><div><strong>Vortex team</strong><p>Maydon 3 · 14:00–15:00 · Kelmaganlar: <span class="miss-count">2</span>/3</p></div><div class="row-actions"><button class="approve-button" data-action="approve">Avans qayd</button><button class="cancel-button" data-action="no-show">Kelmadi</button></div></div>
        </div></article>
        <article class="panel"><div class="panel-header"><div><h2>Bugungi reja</h2><p>Maydonlar holati</p></div></div><div class="request-list">
          <div class="request-row"><div><strong>Maydon 1</strong><p>09:00 · Akmal Jo‘rayev</p></div><span class="status paid">Tasdiqlandi</span></div>
          <div class="request-row"><div><strong>Maydon 2</strong><p>10:00 · Azizbek Rahimov</p></div><span class="status advance">Avans</span></div>
          <div class="request-row"><div><strong>Maydon 3</strong><p>14:00 · Bo‘sh</p></div><span class="status open-status">Bo‘sh</span></div>
        </div></article>
      </section>`
  },
  owner: {
    name: "Bekzod K.",
    avatar: "BK",
    role: "Egasi",
    title: "Maydon egasi",
    html: `
      <section class="page-heading"><div><p class="eyebrow">23 noyabr, dushanba</p><h1>Statistika va sozlamalar</h1></div><button class="primary-button" id="openSettings">Sozlamalarni ochish</button></section>
      <section class="stats">
        <article class="stat-card"><div class="stat-icon green"><svg viewBox="0 0 24 24"><path d="M21 4H3a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h18a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2Zm-18 2h18v3H3V6Zm18 12H3v-7h18v7Z"/></svg></div><div><p>Haftalik tushum</p><strong>${formatSum(calculatePayments().weeklyRevenue)}</strong><small>so‘m · to‘lovlardan</small></div></article>
        <article class="stat-card"><div class="stat-icon blue"><svg viewBox="0 0 24 24"><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10 10-4.5 10-10S17.5 2 12 2Z"/></svg></div><div><p>Bandlik foizi</p><strong>78%</strong><small>Jami 3 maydonda</small></div></article>
        <article class="stat-card"><div class="stat-icon orange"><svg viewBox="0 0 24 24"><path d="M12 2 2 7l10 5 10-5-10-5Zm-8 8v6l8 4 8-4v-6l-8 4-8-4Z"/></svg></div><div><p>Eng band soat</p><strong>18:00–19:00</strong><small>haftalik ko‘rsatkich</small></div></article>
      </section>
      <section class="role-grid owner-grid">
        <article class="panel"><div class="panel-header"><div><h2>Haftalik tushum</h2><p>17–23 noyabr</p></div></div><div class="bar-chart"><div><span>90%</span><i style="height:64%"></i><small>Du</small></div><div><span>68%</span><i style="height:48%"></i><small>Se</small></div><div><span>82%</span><i style="height:58%"></i><small>Ch</small></div><div><span>76%</span><i style="height:54%"></i><small>Pa</small></div><div><span>94%</span><i style="height:70%"></i><small>Ju</small></div><div><span>100%</span><i style="height:82%"></i><small>Sh</small></div><div><span>71%</span><i style="height:50%"></i><small>Ya</small></div></div></article>
        <article class="panel"><div class="panel-header"><div><h2>Maydon sozlamalari</h2><p>Soatbay narxlar</p></div></div><div class="settings-list">
          <div><div><strong>Maydon 1</strong><p>08:00–23:00</p></div><label><small>Kunduzi</small><input value="250 000" /></label><label><small>Kecha</small><input value="350 000" /></label></div>
          <div><div><strong>Maydon 2</strong><p>08:00–23:00</p></div><label><small>Kunduzi</small><input value="300 000" /></label><label><small>Kecha</small><input value="400 000" /></label></div>
          <div><div><strong>Maydon 3</strong><p>08:00–23:00</p></div><label><small>Kunduzi</small><input value="280 000" /></label><label><small>Kecha</small><input value="380 000" /></label></div>
        </div></article>
        <article class="panel"><div class="panel-header"><div><h2>Bildirishnomalar</h2><p>SMS, Telegram va omonat sozlamalari</p></div></div><div class="notification-settings">
          <label class="notification-toggle"><span><strong>SMS xabarnomalar</strong><small>Bron tasdiqi va eslatma</small></span><input type="checkbox" data-setting="sms" ${appSettings.sms ? "checked" : ""} /></label>
          <label class="notification-toggle"><span><strong>Telegram bildirishnomasi</strong><small>Chek va bron holati</small></span><input type="checkbox" data-setting="telegram" ${appSettings.telegram ? "checked" : ""} /></label>
          <label class="notification-toggle"><span><strong>Avans/omonat nazorati</strong><small>Omonat holatini hisobotga qo‘shish</small></span><input type="checkbox" data-setting="deposit" ${appSettings.deposit ? "checked" : ""} /></label>
        </div></article>
        <article class="panel heatmap-panel"><div class="panel-header"><div><h2>Bandlik issiqlik xaritasi</h2><p>Haftalik soat va kun bo‘yicha bandlik</p></div></div><div class="heatmap">
          <div class="heat-label"></div><div class="heat-label">Du</div><div class="heat-label">Se</div><div class="heat-label">Ch</div><div class="heat-label">Pa</div><div class="heat-label">Ju</div><div class="heat-label">Sh</div><div class="heat-label">Ya</div>
          <div class="heat-label">08:00</div><div class="heat-cell heat-low">20%</div><div class="heat-cell heat-low">25%</div><div class="heat-cell heat-medium">45%</div><div class="heat-cell heat-low">30%</div><div class="heat-cell heat-medium">50%</div><div class="heat-cell heat-high">65%</div><div class="heat-cell heat-low">25%</div>
          <div class="heat-label">12:00</div><div class="heat-cell heat-medium">55%</div><div class="heat-cell heat-low">35%</div><div class="heat-cell heat-medium">48%</div><div class="heat-cell heat-medium">58%</div><div class="heat-cell heat-high">70%</div><div class="heat-cell heat-peak">92%</div><div class="heat-cell heat-medium">50%</div>
          <div class="heat-label">16:00</div><div class="heat-cell heat-medium">60%</div><div class="heat-cell heat-high">75%</div><div class="heat-cell heat-high">68%</div><div class="heat-cell heat-high">72%</div><div class="heat-cell heat-peak">88%</div><div class="heat-cell heat-peak">95%</div><div class="heat-cell heat-high">78%</div>
          <div class="heat-label">20:00</div><div class="heat-cell heat-peak">90%</div><div class="heat-cell heat-peak">100%</div><div class="heat-cell heat-peak">96%</div><div class="heat-cell heat-peak">92%</div><div class="heat-cell heat-peak">100%</div><div class="heat-cell heat-peak">98%</div><div class="heat-cell heat-high">80%</div>
        </div></article>
      </section>`
  }
};

function switchRole(role) {
  if (publicAccount && (!isLoggedIn || role !== "captain")) return;
  const view = roleViews[role];
  content.innerHTML = view.html;
  const isPersonalCaptain = role === "captain" && publicAccount;
  profileName.textContent = isPersonalCaptain ? publicAccount.name : view.name;
  profileRole.textContent = view.role;
  profileAvatar.textContent = isPersonalCaptain
    ? publicAccount.name.split(/\s+/).map((word) => word[0]).join("").slice(0, 2).toUpperCase()
    : view.avatar;
  if (isPersonalCaptain) {
    const welcome = document.getElementById("captainWelcome");
    const teamName = document.querySelector(".captain-team-name");
    if (welcome) welcome.textContent = `Xush kelibsiz, ${publicAccount.name}!`;
    if (teamName) teamName.textContent = publicAccount.team || "Jamoangiz";
  }
  roleMenu.querySelectorAll("button").forEach((button) =>
    button.classList.toggle("selected", button.dataset.role === role)
  );
  roleMenu.classList.remove("open");
  profileButton.setAttribute("aria-expanded", "false");
  bindRoleActions();
}

function bindRoleActions() {
  document.querySelectorAll("[data-setting]").forEach((input) => {
    input.addEventListener("change", () => {
      appSettings[input.dataset.setting] = input.checked;
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(appSettings));
      showToast("Bildirishnoma sozlamasi saqlandi");
    });
  });
  document.querySelectorAll(".settings-list input").forEach((input) => {
    input.addEventListener("change", () => showToast("Maydon narxi saqlandi"));
  });
  document.querySelectorAll("[data-field]").forEach((button) => {
    button.addEventListener("click", () => openDrawer(button.dataset.field, button.dataset.time));
  });
  document.querySelectorAll("[data-cancel]").forEach((button) => {
    button.addEventListener("click", () => {
      const hours = Number(button.dataset.hours || 24);
      if (hours < 24) {
        showToast("Bekor qilindi: avans 24 soat qoidasi bo‘yicha qaytarilmaydi");
      } else {
        showToast("Bron bekor qilindi");
      }
      button.closest(".request-row").remove();
    });
  });
  document.querySelectorAll("[data-action]").forEach((button) => {
    button.addEventListener("click", () => {
      const row = button.closest(".request-row");
      const action = button.dataset.action;
      row.querySelector(".row-actions")?.remove();
      if (action === "no-show") {
        const misses = Number(row.dataset.teamMisses || 0) + 1;
        row.dataset.teamMisses = String(misses);
        row.insertAdjacentHTML("beforeend", misses >= 3
          ? '<span class="status absent-status">Vaqtincha bloklandi</span>'
          : '<span class="status absent-status">Kelmadi</span>');
        showToast(misses >= 3 ? "Jamoa 3-marta kelmadi: vaqtincha bloklandi" : "Jamoa kelmadi deb belgilandi");
      } else {
        row.insertAdjacentHTML("beforeend", '<span class="status paid">Tasdiqlandi</span>');
        showToast("Bron tasdiqlandi");
      }
      const pending = document.getElementById("pendingCount");
      if (pending) pending.textContent = String(Math.max(0, Number(pending.textContent) - 1));
    });
  });
  document.getElementById("roleBooking")?.addEventListener("click", () => openDrawer());
  document.getElementById("openSettings")?.addEventListener("click", () =>
    document.querySelector(".owner-grid")?.scrollIntoView({ behavior: "smooth" })
  );
}

function showToast(message) {
  toast.querySelector("p").textContent = message;
  toast.classList.add("show");
  setTimeout(() => toast.classList.remove("show"), 3000);
}

function checkBookingReminders() {
  if (!appSettings.sms) return;
  let changed = false;
  reminderRecords.forEach((reminder) => {
    if (reminder.sent || !reminder.reminderAt) return;
    if (new Date(reminder.reminderAt).getTime() <= Date.now()) {
      reminder.sent = true;
      changed = true;
      showToast(`Eslatma: ${reminder.field} · ${reminder.time} broningiz yaqinlashmoqda`);
    }
  });
  if (changed) localStorage.setItem(REMINDER_STORAGE_KEY, JSON.stringify(reminderRecords));
}

checkBookingReminders();
setInterval(checkBookingReminders, 60 * 1000);

roleMenu.querySelectorAll("[data-role]").forEach((button) => {
  button.addEventListener("click", () => switchRole(button.dataset.role));
});

function openHashPage() {
  if (isLoggedIn && publicAccount && window.location.hash && window.location.hash !== "#dashboard") {
    window.location.hash = "#dashboard";
    return;
  }
  const routes = {
    "#dashboard": {
      render: () => {
        if (isLoggedIn && publicAccount) switchRole("captain");
        else content.innerHTML = dashboardTemplate;
      },
      label: "#dashboard"
    },
    "#fields": { render: renderFields, label: "#fields" },
    "#bookings": { render: renderBookings, label: "#bookings" },
    "#customers": { render: renderCustomers, label: "#customers" },
    "#payments": { render: renderPayments, label: "#payments" },
    "#feedbacks": { render: renderFeedbacks, label: "#feedbacks" }
  };
  const route = routes[window.location.hash] || routes["#dashboard"];
  route.render();
  if (window.location.hash === "#dashboard" || !window.location.hash) {
    const totals = calculatePayments();
    const todayRevenue = document.getElementById("todayRevenue");
    if (todayRevenue) todayRevenue.textContent = formatSum(totals.todayRevenue);
  }
  document.querySelectorAll(".nav-item").forEach((link) =>
    link.classList.toggle("active", link.getAttribute("href") === route.label)
  );
  if (window.location.hash === "#dashboard") {
    document.querySelectorAll(".slot.available").forEach((slot) =>
      slot.addEventListener("click", () => openDrawer(slot.dataset.field, slot.dataset.time))
    );
    document.getElementById("openBooking")?.addEventListener("click", () => openDrawer());
  }
}

window.addEventListener("hashchange", openHashPage);
openHashPage();
