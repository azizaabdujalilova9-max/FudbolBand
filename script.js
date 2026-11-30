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

function renderPublicHome() {
  content.innerHTML = roleViews.captain.html;
  profileName.textContent = "Mehmon";
  profileRole.textContent = "Ro‘yxatdan o‘tmasdan ko‘rish";
  profileAvatar.textContent = "M";
  const welcome = document.getElementById("captainWelcome");
  if (welcome) welcome.textContent = "Maydon va bo‘sh vaqtni tanlang";
  const teamName = document.querySelector(".captain-team-name");
  if (teamName) teamName.textContent = "Ro‘yxatdan keyin";
  const ownBookings = document.getElementById("ownBookingList");
  if (ownBookings) ownBookings.innerHTML = "<p>So‘rov yuborgandan so‘ng bronlaringiz shu yerda ko‘rinadi.</p>";
  const count = document.getElementById("guestBookingCount");
  if (count) count.textContent = "—";
  const next = document.getElementById("guestNextBooking");
  if (next) next.textContent = "Kiring";
  const eyebrow = content.querySelector(".page-heading .eyebrow");
  if (eyebrow) eyebrow.textContent = formatUzCalendarDate(new Date(), true);
  bindRoleActions();
  renderPublicAvailability();
}

function formatUzCalendarDate(date, includeWeekday = false) {
  const months = ["yanvar", "fevral", "mart", "aprel", "may", "iyun", "iyul", "avgust", "sentabr", "oktabr", "noyabr", "dekabr"];
  const weekdays = ["yakshanba", "dushanba", "seshanba", "chorshanba", "payshanba", "juma", "shanba"];
  const formatted = `${date.getDate()} ${months[date.getMonth()]}`;
  return includeWeekday ? `${formatted}, ${weekdays[date.getDay()]}` : formatted;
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
let publicAccount = null;
let isLoggedIn = false;
let currentRole = null;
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
  return String(Math.round(Math.max(0, Number(amount) || 0))).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

async function apiRequest(path, options = {}) {
  const headers = new Headers(options.headers || {});
  if (options.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const response = await fetch(path, {
    ...options,
    headers,
    credentials: "same-origin"
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Server bilan bog‘lanishda xatolik yuz berdi.");
  return result;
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
    showAuthScreen("register");
    return;
  }
  drawer.classList.add("open");
  overlay.classList.add("show");
  drawer.setAttribute("aria-hidden", "false");
  document.getElementById("customerName").value = publicAccount?.name || "";
  document.getElementById("phoneNumber").value = publicAccount?.phone || "";
  document.getElementById("teamName").value = publicAccount?.team || "";
  document.getElementById("backupPhoneNumber").value = "";
  if (field) document.getElementById("fieldSelect").value = field;
  const dateInput = document.getElementById("bookingDate");
  const availabilityDate = document.getElementById("availabilityDate");
  dateInput.value = availabilityDate?.value || localDateKey(new Date());
  dateInput.min = localDateKey(new Date());
  if (time) {
    const timeSelect = document.getElementById("timeSelect");
    for (const option of timeSelect.options) {
      if (option.text.startsWith(time)) timeSelect.value = option.value;
    }
  }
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
  sidebar.inert = true;
  document.getElementById("dashboard").inert = true;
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
  sidebar.inert = false;
  document.getElementById("dashboard").inert = false;
}


function openGenericDrawer(type, existingField = null, existingCustomer = null) {
  const genericDrawer = document.getElementById("genericDrawer");
  const form = document.getElementById("genericForm");
  const title = document.getElementById("genericTitle");
  const eyebrow = document.getElementById("genericEyebrow");
  form.dataset.type = type;

  if (type === "field") {
    eyebrow.textContent = existingField ? "Maydon sozlamalari" : "Yangi maydon";
    title.textContent = existingField ? "Maydonni tahrirlash" : "Maydon qo‘shish";
    form.dataset.fieldId = existingField?.id || "";
    form.innerHTML = `
      <label>Maydon nomi<input name="name" type="text" value="${escapeHtml(existingField?.name || "")}" placeholder="Masalan: Maydon 4" required /></label>
      <label>Turi<select name="fieldType" required><option ${existingField?.type === "Ochiq maydon" ? "selected" : ""}>Ochiq maydon</option><option ${existingField?.type === "Qoplangan maydon" ? "selected" : ""}>Qoplangan maydon</option></select></label>
      <label>Kunduzi narxi (so‘m)<input name="dayPrice" type="number" min="1000" step="1000" value="${existingField?.dayPrice ?? 250000}" required /></label>
      <label>Kecha narxi (so‘m)<input name="nightPrice" type="number" min="1000" step="1000" value="${existingField?.nightPrice ?? 350000}" required /></label>
      <label>Manzil<input name="address" type="text" maxlength="160" value="${escapeHtml(existingField?.address || "")}" placeholder="Manzilni kiriting" /></label>
      <label>Maydon rasmi (https:// havola)<input name="imageUrl" type="url" value="${escapeHtml(existingField?.image_url || "")}" placeholder="https://..." /></label>
      <label class="auth-agreement"><input name="active" type="checkbox" ${existingField?.active === false ? "" : "checked"} /><span>Mehmonlar uchun ochiq (ta’mirda bo‘lsa belgini olib tashlang)</span></label>
      <button class="primary-button wide" type="submit">${existingField ? "O‘zgarishlarni saqlash" : "Maydonni qo‘shish"}</button>`;
  } else {
    eyebrow.textContent = existingCustomer ? "Mijoz ma’lumotlari" : "Yangi mijoz";
    title.textContent = existingCustomer ? "Mijozni tahrirlash" : "Mijoz qo‘shish";
    form.dataset.customerId = existingCustomer?.id || "";
    form.innerHTML = `
      <label>Mijoz ismi<input name="name" type="text" value="${escapeHtml(existingCustomer?.name || "")}" placeholder="Masalan: Sardor Bozorov" required /></label>
      <label>Jamoa nomi<input name="team" type="text" value="${escapeHtml(existingCustomer?.team || "")}" placeholder="Masalan: Yulduzlar FC" /></label>
      <label>Telefon raqami<input name="phone" type="tel" value="${escapeHtml(existingCustomer?.phone || "")}" placeholder="+998 90 000 00 00" required /></label>
      <button class="primary-button wide" type="submit">${existingCustomer ? "O‘zgarishlarni saqlash" : "Mijozni qo‘shish"}</button>`;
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

function updateBookingAmenities() {
  const fieldName = document.getElementById("fieldSelect")?.value;
  const field = fieldRecords.find((item) => item.name === fieldName);
  const amenities = field?.amenities || ["Ichimlik suvi", "Dush", "Kiyinish xonasi"];
  const list = document.getElementById("bookingAmenities");
  if (list) {
    list.replaceChildren(...amenities.map((item) => {
      const label = document.createElement("b");
      label.textContent = item;
      return label;
    }));
  }
}

document.getElementById("fieldSelect")?.addEventListener("change", updateBookingAmenities);


form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const recurring = document.getElementById("recurringBooking").checked;
  const bookingTime = recurring ? "20:00–21:00" : document.getElementById("timeSelect").value;
  try {
    const result = await apiRequest("/api/bookings", {
      method: "POST",
      body: JSON.stringify({
        name: document.getElementById("customerName").value.trim(),
        phone: document.getElementById("phoneNumber").value.trim(),
        team: document.getElementById("teamName").value.trim(),
        field: document.getElementById("fieldSelect").value,
        time: bookingTime,
        date: document.getElementById("bookingDate").value,
        recurring,
        premium: document.getElementById("premiumPackage").checked
      })
    });
    closeDrawer();
    form.reset();
    document.getElementById("bookingDate").value = localDateKey(new Date());
    showBookingReceipt(result.booking);
    await renderOwnBookings();
    await renderPublicAvailability();
    if (currentRole === "admin") await renderAdminDashboard();
    showToast(`Bron so‘rovi yuborildi · ${result.booking.reference}`);
  } catch (error) {
    showToast(error.message);
  }
});

function showBookingReceipt(booking) {
  const modal = document.getElementById("receiptModal");
  const details = document.getElementById("receiptDetails");
  const rows = [
    ["Bron kodi", booking.reference],
    ["Maydon", booking.field],
    ["Sana", booking.date],
    ["Vaqt", booking.time],
    ["Jamoa", booking.team],
    ["Mijoz", booking.customer],
    ["Telefon", booking.phone],
    ["Taxminiy summa", `${formatSum(booking.amount)} so‘m`]
  ];
  details.innerHTML = rows.map(([label, value]) => `
    <div><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>
  `).join("");
  modal.hidden = false;
  document.getElementById("closeReceipt").focus();
}

function closeBookingReceipt() {
  document.getElementById("receiptModal").hidden = true;
}

document.getElementById("closeReceipt").addEventListener("click", closeBookingReceipt);
document.getElementById("closeReceiptAction").addEventListener("click", closeBookingReceipt);
document.getElementById("printReceipt").addEventListener("click", () => window.print());

document.getElementById("feedbackForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const type = document.getElementById("feedbackType").value;
  const name = document.getElementById("feedbackName").value.trim();
  const phone = document.getElementById("feedbackPhone").value.trim();
  const message = document.getElementById("feedbackMessage").value.trim();
  if (!isLoggedIn) {
    showToast("Xabar yuborish uchun avval mehmon sifatida kiring");
    showAuthScreen("register");
    return;
  }
  if (!type || !message) {
    showToast("Shikoyat yoki taklif turini va matnini kiriting");
    return;
  }
  try {
    await apiRequest("/api/feedback", {
      method: "POST",
      body: JSON.stringify({ category: type, name, phone, message })
    });
    event.currentTarget.reset();
    closeDrawer();
    showToast("Xabaringiz operatorga yuborildi");
  } catch (error) {
    showToast(error.message);
  }
});

document.getElementById("showLogin").addEventListener("click", () => openLoginDrawer());
document.getElementById("showRegister").addEventListener("click", () => {
  openRegisterDrawer(pendingBookingField, pendingBookingTime);
});

document.querySelectorAll("[data-auth-shortcut]").forEach((button) => {
  button.addEventListener("click", () => {
    const shortcut = button.dataset.authShortcut;
    const mode = shortcut === "booking-control" ? "login" : "register";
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
  const login = document.getElementById("loginPhone").value.trim();
  const password = document.getElementById("loginPassword").value;
  if (!login || !password) {
    showToast("Login va parolni kiriting");
    return;
  }
  try {
    const result = await apiRequest("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ login, password })
    });
    submittedForm.reset();
    await applyAuthenticatedUser(result.user);
    showToast("Tizimga muvaffaqiyatli kirdingiz");
  } catch (error) {
    showToast(error.message);
  }
});

document.getElementById("registerForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const submittedForm = event.currentTarget;
  const name = document.getElementById("registerName").value.trim();
  const phone = document.getElementById("registerPhone").value.trim();
  const team = document.getElementById("registerTeam").value.trim();
  const password = document.getElementById("registerPassword").value;
  if (!name || !phone || !team || password.length < 6) {
    showToast("Ro‘yxatdan o‘tish ma’lumotlarini to‘ldiring");
    return;
  }
  try {
    const result = await apiRequest("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({ name, phone, team, password })
    });
    submittedForm.reset();
    await applyAuthenticatedUser(result.user);
    showToast("Ro‘yxatdan o‘tish yakunlandi");
  } catch (error) {
    showToast(error.message);
  }
});

document.getElementById("guestEntry").addEventListener("click", async () => {
  try {
    const result = await apiRequest("/api/auth/guest", { method: "POST" });
    await applyAuthenticatedUser(result.user);
  } catch (error) {
    showToast(error.message);
  }
});

document.getElementById("genericForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const formData = new FormData(event.currentTarget);
  if (event.currentTarget.dataset.type === "field") {
    const name = String(formData.get("name") || "").trim();
    const fieldId = event.currentTarget.dataset.fieldId;
    try {
      await apiRequest(fieldId ? `/api/admin/fields/${fieldId}` : "/api/admin/fields", {
        method: fieldId ? "PUT" : "POST",
        body: JSON.stringify({
          name,
          field_type: String(formData.get("fieldType") || ""),
          day_price: Number(formData.get("dayPrice")),
          night_price: Number(formData.get("nightPrice")),
          address: String(formData.get("address") || ""),
          image_url: String(formData.get("imageUrl") || ""),
          active: formData.get("active") === "on"
        })
      });
      await loadServerFields();
      closeDrawer();
      renderFields();
      showToast(fieldId ? "Maydon ma’lumotlari yangilandi" : "Yangi maydon qo‘shildi");
    } catch (error) {
      showToast(error.message);
    }
  } else {
    const name = String(formData.get("name") || "").trim();
    const phone = String(formData.get("phone") || "").trim();
    const customerId = event.currentTarget.dataset.customerId;
    try {
      await apiRequest(customerId ? `/api/admin/customers/${customerId}` : "/api/admin/customers", {
        method: customerId ? "PUT" : "POST",
        body: JSON.stringify({ name, phone, team: String(formData.get("team") || "") })
      });
      closeDrawer();
      await renderCustomers();
      showToast(customerId ? "Mijoz ma’lumotlari yangilandi" : "Yangi mijoz qo‘shildi");
    } catch (error) {
      showToast(error.message);
    }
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

document.getElementById("paymentForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const customer = document.getElementById("paymentCustomer").value.trim();
  const booking = document.getElementById("paymentBooking").value.trim();
  const amount = Number(document.getElementById("paymentAmount").value);
  const type = document.querySelector('input[name="paymentType"]:checked')?.value || "paid";
  const method = document.querySelector('input[name="drawerPaymentMethod"]:checked')?.value || "offline";
  if (!customer || !booking || !Number.isFinite(amount) || amount <= 0) {
    showToast("To‘lov ma’lumotlarini to‘ldiring");
    return;
  }
  try {
    await apiRequest("/api/admin/payments", {
      method: "POST",
      body: JSON.stringify({
        reference: booking,
        amount,
        payment_type: type,
        method
      })
    });
    event.currentTarget.reset();
    closeDrawer();
    await renderPayments();
    showToast(type === "paid" ? "To‘liq to‘lov saqlandi" : "Avans saqlandi");
  } catch (error) {
    showToast(error.message);
  }
});

const dashboardTemplate = content.innerHTML;

async function renderFields() {
  await loadServerFields();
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
        <article class="panel field-card" data-search-row data-field-id="${field.id}">
          <div class="field-preview">${field.image_url ? `<img src="${escapeHtml(field.image_url)}" alt="${escapeHtml(field.name)} rasmi" />` : ""}<span>${i + 1}</span><small>${escapeHtml(field.type)}</small></div>
          <div class="field-card-body"><div><h2>${escapeHtml(field.name)}</h2><p>${field.active ? `Kunduz: ${formatSum(field.dayPrice)} · Kecha: ${formatSum(field.nightPrice)} so‘m/soat` : "Ta’mirda · bron uchun yopiq"}</p><small>${escapeHtml(field.address || "Manzil kiritilmagan")}</small></div><span class="status ${field.active ? "paid" : "absent-status"}">${field.active ? "Faol" : "Ta’mirda"}</span></div>
          <div class="field-amenities">${(field.amenities || []).map((item) => `<span>${escapeHtml(item)}</span>`).join("")}</div>
          <div class="field-actions"><button class="secondary-button" data-edit-field>Sozlash</button><button class="text-button" data-delete-field>O‘chirish</button></div>
        </article>`).join("")}
    </section>`;
  bindModuleActions();
}

async function renderBookings() {
  content.innerHTML = '<section class="page-heading"><div><p class="eyebrow">Bron boshqaruvi</p><h1>Bronlar</h1></div><button class="primary-button" id="moduleBooking">Yangi bron</button></section><section class="panel module-panel"><p>Bronlar yuklanmoqda…</p></section>';
  try {
    const result = await apiRequest("/api/admin/bookings");
    const statusLabels = { pending: "Kutilmoqda", confirmed: "Tasdiqlandi", cancelled: "Bekor qilindi" };
    content.innerHTML = `
      <section class="page-heading"><div><p class="eyebrow">Bron boshqaruvi</p><h1>Bronlar</h1></div><button class="primary-button" id="moduleBooking">Yangi bron</button></section>
      <section class="panel module-panel">
        <div class="module-toolbar"><div class="module-tabs"><button class="active" data-filter="all">Barchasi</button><button data-filter="pending">Kutilmoqda</button><button data-filter="confirmed">Tasdiqlangan</button></div><select id="bookingStatusFilter"><option value="all">Barcha holatlar</option><option value="pending">Kutilmoqda</option><option value="confirmed">Tasdiqlangan</option><option value="cancelled">Bekor qilingan</option></select></div>
        <div class="data-table">
          <div class="table-head"><span>Mijoz / jamoa</span><span>Maydon</span><span>Sana va vaqt</span><span>Telefon</span><span>Holat</span><span>Amal</span></div>
          ${result.bookings.map((booking) => `
            <div class="table-row" data-status="${booking.status}" data-search-row>
              <strong>${escapeHtml(booking.team || booking.customer_name)}</strong><span>${escapeHtml(booking.field)}</span>
              <span>${escapeHtml(booking.booking_date)} · ${escapeHtml(booking.booking_time)}</span><span>${escapeHtml(booking.phone)}</span>
              <span class="status ${booking.status === "confirmed" ? "paid" : booking.status === "cancelled" ? "absent-status" : "advance"}">${statusLabels[booking.status]}</span>
              <span>${booking.status === "pending" ? `<button class="text-button" data-booking-status="confirmed" data-booking-id="${booking.id}">Tasdiqlash</button><button class="text-button danger-text" data-booking-status="cancelled" data-booking-id="${booking.id}">Rad etish</button>` : "—"}</span>
            </div>`).join("") || "<p>Hozircha bron yo‘q.</p>"}
        </div>
      </section>`;
    bindModuleActions();
    content.querySelectorAll("[data-booking-status]").forEach((button) => {
      button.addEventListener("click", async () => {
        try {
          await apiRequest(`/api/admin/bookings/${button.dataset.bookingId}`, {
            method: "PATCH",
            body: JSON.stringify({ status: button.dataset.bookingStatus })
          });
          await renderBookings();
          showToast(button.dataset.bookingStatus === "confirmed" ? "Bron tasdiqlandi" : "Bron rad etildi");
        } catch (error) {
          showToast(error.message);
        }
      });
    });
  } catch (error) {
    content.innerHTML = `<section class="page-heading"><div><h1>Bronlar</h1></div></section><section class="panel module-panel">${escapeHtml(error.message)}</section>`;
  }
}

async function renderCustomers() {
  content.innerHTML = '<section class="page-heading"><div><p class="eyebrow">Mijozlar bazasi</p><h1>Mijozlar</h1></div><button class="primary-button" id="addCustomer">Mijoz qo‘shish</button></section><section class="panel module-panel"><p>Mijozlar yuklanmoqda…</p></section>';
  try {
    const result = await apiRequest("/api/admin/customers");
    const customers = result.customers;
    content.innerHTML = `
      <section class="page-heading"><div><p class="eyebrow">Mijozlar bazasi</p><h1>Mijozlar</h1></div><button class="primary-button" id="addCustomer">Mijoz qo‘shish</button></section>
      <section class="stats customer-stats">
        <article class="stat-card"><div><p>Jami mijozlar</p><strong>${customers.length}</strong><small>server bazasida</small></div></article>
        <article class="stat-card"><div><p>Jami bronlar</p><strong>${customers.reduce((sum, customer) => sum + customer.bookings, 0)}</strong><small>barcha mijozlardan</small></div></article>
      </section>
      <section class="panel module-panel"><div class="module-toolbar"><div><h2>Mijozlar ro‘yxati</h2></div></div>
        <div class="data-table customer-table">
          <div class="table-head"><span>Mijoz</span><span>Jamoa</span><span>Telefon</span><span>Bronlar</span><span></span><span>Amal</span></div>
          ${customers.map((customer) => `
            <div class="table-row" data-search-row data-customer-id="${customer.id}">
              <strong>${escapeHtml(customer.name)}</strong><span>${escapeHtml(customer.team || "—")}</span>
              <span>${escapeHtml(customer.phone)}</span><span>${customer.bookings}</span>
              <button class="text-button" data-edit-customer>Mijozni tahrirlash</button>
              <button class="text-button danger-text" data-delete-customer>O‘chirish</button>
            </div>`).join("") || "<p>Hozircha mijoz yo‘q.</p>"}
        </div>
      </section>`;
    bindModuleActions();
    content.querySelectorAll("[data-edit-customer]").forEach((button) => {
      button.addEventListener("click", () => {
        const row = button.closest("[data-customer-id]");
        const customer = customers.find((item) => item.id === Number(row.dataset.customerId));
        if (customer) openGenericDrawer("customer", null, customer);
      });
    });
    content.querySelectorAll("[data-delete-customer]").forEach((button) => {
      button.addEventListener("click", async () => {
        const row = button.closest("[data-customer-id]");
        try {
          await apiRequest(`/api/admin/customers/${row.dataset.customerId}`, { method: "DELETE" });
          await renderCustomers();
          showToast("Mijoz o‘chirildi");
        } catch (error) {
          showToast(error.message);
        }
      });
    });
  } catch (error) {
    content.innerHTML = `<section class="page-heading"><div><h1>Mijozlar</h1></div></section><section class="panel module-panel">${escapeHtml(error.message)}</section>`;
  }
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
  const booking = escapeHtml(payment.booking);
  const customer = escapeHtml(payment.customer);
  const date = escapeHtml(payment.date);
  receiptWindow.document.write(`
    <!doctype html><html><head><title>${booking} cheki</title><style>
      body{font-family:Arial,sans-serif;color:#182231;padding:32px}.receipt{max-width:420px;margin:auto;border:1px solid #ddd;border-radius:12px;padding:24px}
      h1{color:#11833b;font-size:22px}.row{display:flex;justify-content:space-between;border-bottom:1px dashed #ddd;padding:10px 0}
      .total{font-size:20px;font-weight:800}.footer{text-align:center;color:#777;font-size:11px;margin-top:24px}
    </style></head><body><div class="receipt"><h1>Maydonband</h1><p>To‘lov cheki</p>
    <div class="row"><span>Bron raqami</span><strong>${booking}</strong></div>
    <div class="row"><span>Mijoz</span><strong>${customer}</strong></div>
    <div class="row"><span>Summa</span><strong class="total">${formatSum(payment.amount)} so‘m</strong></div>
    <div class="row"><span>To‘lov turi</span><strong>${payment.type === "paid" ? "To‘liq" : "Avans"}</strong></div>
    <div class="row"><span>Usul</span><strong>${payment.method === "online" ? "Onlayn karta" : "Naqd/kassa"}</strong></div>
    <div class="row"><span>Sana</span><strong>${date}</strong></div>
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

async function renderPayments() {
  content.innerHTML = '<section class="page-heading"><div><p class="eyebrow">Moliyaviy nazorat</p><h1>To‘lovlar</h1></div><button class="primary-button" id="recordPayment">To‘lov qo‘shish</button></section><section class="panel module-panel"><p>To‘lovlar yuklanmoqda…</p></section>';
  try {
    const [result, summary] = await Promise.all([
      apiRequest("/api/admin/payments"),
      apiRequest("/api/admin/summary")
    ]);
    paymentRecords = result.payments.map((payment) => ({
      id: payment.id,
      booking: payment.reference,
      customer: payment.customer_name,
      amount: payment.amount,
      type: payment.payment_type,
      method: payment.method,
      date: payment.created_at.slice(0, 10),
      status: payment.status
    }));
    content.innerHTML = `
      <section class="page-heading"><div><p class="eyebrow">Moliyaviy nazorat</p><h1>To‘lovlar</h1></div><button class="primary-button" id="recordPayment">To‘lov qo‘shish</button></section>
      <section class="stats">
        <article class="stat-card"><div><p>Bugungi tushum</p><strong>${formatSum(summary.today_payments)}</strong><small>so‘m · real to‘lovlar</small></div></article>
        <article class="stat-card"><div><p>Jami to‘lovlar</p><strong>${formatSum(summary.payments)}</strong><small>so‘m · tasdiqlangan</small></div></article>
        <article class="stat-card"><div><p>To‘lov yozuvlari</p><strong>${paymentRecords.length}</strong><small>server bazasida</small></div></article>
      </section>
      <section class="panel module-panel"><div class="module-toolbar"><div><h2>To‘lovlar ro‘yxati</h2></div><div class="export-actions"><button class="secondary-button" id="exportPayments">Excel/CSV</button><select id="paymentFilter"><option value="all">Barchasi</option><option value="advance">Avans</option><option value="paid">To‘liq</option></select></div></div>
        <div class="data-table payment-table">
          <div class="table-head"><span>Mijoz</span><span>Bron</span><span>Summa</span><span>To‘lov turi</span><span>Sana</span><span>Chek</span></div>
          ${paymentRecords.map((payment) => `
            <div class="table-row" data-status="${payment.type}" data-search-row>
              <strong>${escapeHtml(payment.customer)}</strong><span>${escapeHtml(payment.booking)}</span><span>${formatSum(payment.amount)} so‘m</span>
              <span>${payment.type === "paid" ? "To‘liq" : "Avans"}</span><span>${escapeHtml(payment.date)}</span>
              <button class="text-button" data-view-payment="${payment.id}">Chek / PDF</button>
            </div>`).join("") || "<p>Hozircha to‘lov yozuvi yo‘q.</p>"}
        </div>
      </section>`;
    bindModuleActions();
    content.querySelectorAll("[data-view-payment]").forEach((button) => {
      button.addEventListener("click", () => {
        const payment = paymentRecords.find((item) => item.id === Number(button.dataset.viewPayment));
        if (payment) printReceipt(payment);
      });
    });
  } catch (error) {
    content.innerHTML = `<section class="page-heading"><div><h1>To‘lovlar</h1></div></section><section class="panel module-panel">${escapeHtml(error.message)}</section>`;
  }
}

function bindModuleActions() {
  document.getElementById("moduleBooking")?.addEventListener("click", () => openDrawer());
  document.getElementById("addField")?.addEventListener("click", () => openGenericDrawer("field"));
  document.getElementById("addCustomer")?.addEventListener("click", () => openGenericDrawer("customer"));
  document.getElementById("exportPayments")?.addEventListener("click", exportCsv);
  document.getElementById("recordPayment")?.addEventListener("click", async () => {
    try {
      const { bookings } = await apiRequest("/api/admin/bookings");
      const activeBookings = bookings.filter((booking) => booking.status !== "cancelled");
      const bookingSelect = document.getElementById("paymentBooking");
      bookingSelect.innerHTML = '<option value="">Bronni tanlang</option>' +
        activeBookings.map((booking) => `<option value="${escapeHtml(booking.reference)}" data-customer="${escapeHtml(booking.customer_name)}">${escapeHtml(booking.reference)} · ${escapeHtml(booking.customer_name)}</option>`).join("");
      bookingSelect.onchange = () => {
        document.getElementById("paymentCustomer").value =
          bookingSelect.selectedOptions[0]?.dataset.customer || "";
      };
      if (!activeBookings.length) {
        showToast("To‘lov yozish uchun avval bron so‘rovi bo‘lishi kerak");
        return;
      }
      const paymentDrawer = document.getElementById("paymentDrawer");
      document.getElementById("paymentDate").value = localDateKey(new Date());
      paymentDrawer.classList.add("open");
      paymentDrawer.setAttribute("aria-hidden", "false");
      overlay.classList.add("show");
    } catch (error) {
      showToast(error.message);
    }
  });
  document.querySelectorAll("[data-edit-field]").forEach((button) => button.addEventListener("click", () => {
    const fieldId = Number(button.closest("[data-field-id]")?.dataset.fieldId);
    const field = fieldRecords.find((item) => item.id === fieldId);
    if (field) openGenericDrawer("field", field);
  }));
  document.querySelectorAll("[data-delete-field]").forEach((button) => button.addEventListener("click", async () => {
    const fieldId = Number(button.closest("[data-field-id]")?.dataset.fieldId);
    if (!fieldId || !window.confirm("Maydonni o‘chirishni tasdiqlaysizmi?")) return;
    try {
      await apiRequest(`/api/admin/fields/${fieldId}`, { method: "DELETE" });
      await loadServerFields();
      renderFields();
      showToast("Maydon o‘chirildi");
    } catch (error) {
      showToast(error.message);
    }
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
    const target = item.getAttribute("href");
    if (target !== "#dashboard" && (!isLoggedIn || currentRole !== "admin")) {
      showToast("Bu bo‘lim administrator uchun");
      return;
    }
    if (window.location.hash === target) openHashPage();
    else window.location.hash = target;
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
  roleMenu.hidden = true;
  roleMenu.querySelectorAll("[data-role]").forEach((button) => { button.hidden = true; });
  document.querySelectorAll(".nav-item").forEach((link) => {
    const route = link.getAttribute("href");
    link.hidden = currentRole !== "admin" && route !== "#dashboard";
  });
}

function updateAuthButton() {
  authButton.textContent = isLoggedIn ? "Chiqish" : "Kirish";
  authButton.setAttribute("aria-label", isLoggedIn ? "Tizimdan chiqish" : "Tizimga kirish");
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}

async function loadServerFields() {
  const result = await apiRequest(currentRole === "admin" ? "/api/admin/fields" : "/api/fields");
  fieldRecords = result.fields.map((field) => ({
    id: field.id,
    name: field.name,
    type: field.field_type,
    dayPrice: field.day_price,
    nightPrice: field.night_price,
    amenities: field.amenities,
    address: field.address,
    image_url: field.image_url,
    active: Boolean(field.active)
  }));
  const fieldSelect = document.getElementById("fieldSelect");
  if (fieldSelect) {
    const selected = fieldSelect.value;
    fieldSelect.innerHTML = '<option value="">Maydonni tanlang</option>' +
      fieldRecords.map((field) => `<option value="${escapeHtml(field.name)}">${escapeHtml(field.name)}</option>`).join("");
    if (fieldRecords.some((field) => field.name === selected)) fieldSelect.value = selected;
    updateBookingAmenities();
  }
}

async function renderPublicAvailability() {
  const grid = document.getElementById("publicFieldCards");
  if (!grid) return;
  const dateInput = document.getElementById("availabilityDate");
  if (dateInput) {
    dateInput.min = localDateKey(new Date());
    if (!dateInput.value) dateInput.value = localDateKey(new Date());
    if (dateInput.dataset.refreshBound !== "true") {
      dateInput.addEventListener("change", renderPublicAvailability);
      dateInput.dataset.refreshBound = "true";
    }
  }
  const selectedDate = dateInput?.value || localDateKey(new Date());
  try {
    const result = await apiRequest(`/api/availability?date=${encodeURIComponent(selectedDate)}`);
    const allFields = result.fields.map((field) => ({
      id: field.id,
      name: field.name,
      type: field.field_type,
      dayPrice: field.day_price,
      nightPrice: field.night_price,
      amenities: field.amenities,
      address: field.address,
      image_url: field.image_url,
      active: Boolean(field.active)
    }));
    fieldRecords = allFields;
    const select = document.getElementById("fieldSelect");
    if (select) {
      const current = select.value;
      select.innerHTML = '<option value="">Maydonni tanlang</option>' +
        allFields.map((field) => `<option value="${escapeHtml(field.name)}">${escapeHtml(field.name)}</option>`).join("");
      if (allFields.some((field) => field.name === current)) select.value = current;
    }
    grid.innerHTML = allFields.map((field) => `
      <article class="public-field-card">
        <div class="public-field-image">
          ${field.image_url ? `<img src="${escapeHtml(field.image_url)}" alt="${escapeHtml(field.name)} rasmi" />` : ""}
          <span>${escapeHtml(field.type)}</span>
        </div>
        <div class="public-field-copy">
          <div class="public-field-heading"><h3>${escapeHtml(field.name)}</h3><span>${formatSum(field.dayPrice)} / ${formatSum(field.nightPrice)} so‘m/soat</span></div>
          <p>${escapeHtml(field.address || "Manzilni operator bilan aniqlashtiring")}</p>
          <div class="field-amenities">${(field.amenities || []).map((amenity) => `<span>${escapeHtml(amenity)}</span>`).join("")}</div>
          <div class="public-slot-grid">
            ${field.slots.map((slot) => {
              const status = slot.status;
              const available = status === "available";
              const label = available ? "Bo‘sh · bron qilish" : status === "pending" ? "So‘rov bor" : "Band";
              return `<button type="button" class="public-slot ${available ? "is-available" : status === "pending" ? "is-pending" : "is-booked"}" data-public-field="${escapeHtml(field.name)}" data-public-time="${escapeHtml(slot.time)}" ${available ? "" : "disabled"}><strong>${escapeHtml(slot.time)}</strong><small>${label}</small></button>`;
            }).join("")}
          </div>
        </div>
      </article>
    `).join("") || '<p class="availability-empty">Hozircha mehmonlar uchun maydon mavjud emas.</p>';
    grid.querySelectorAll("[data-public-field]").forEach((button) =>
      button.addEventListener("click", () => openDrawer(button.dataset.publicField, button.dataset.publicTime))
    );
  } catch (error) {
    grid.innerHTML = `<p class="availability-empty">${escapeHtml(error.message)}</p>`;
  }
}

async function renderOwnBookings() {
  if (currentRole !== "guest" || !isLoggedIn) return;
  const list = document.getElementById("ownBookingList");
  const fieldsList = document.getElementById("guestFieldList");
  if (!list && !fieldsList) return;
  try {
    const result = await apiRequest("/api/bookings/mine");
    if (fieldsList) {
      fieldsList.innerHTML = fieldRecords.map((field) => `
        <div><span>${escapeHtml(field.name)}<small>Kunduz: ${formatSum(field.dayPrice)} · Kecha: ${formatSum(field.nightPrice)} so‘m/soat</small></span><button data-field="${escapeHtml(field.name)}">Bron qilish</button></div>
      `).join("") || "<p>Hozircha faol maydon yo‘q.</p>";
      fieldsList.querySelectorAll("[data-field]").forEach((button) =>
        button.addEventListener("click", () => openDrawer(button.dataset.field))
      );
    }
    if (list) {
      const bookings = result.bookings;
      const bookingCount = document.getElementById("guestBookingCount");
      if (bookingCount) bookingCount.textContent = String(bookings.length);
      const nextBooking = bookings
        .filter((booking) => booking.status !== "cancelled" && booking.booking_date >= localDateKey(new Date()))
        .sort((left, right) => left.booking_date.localeCompare(right.booking_date))[0];
      const nextBookingLabel = document.getElementById("guestNextBooking");
      if (nextBookingLabel) nextBookingLabel.textContent = nextBooking
        ? `${nextBooking.booking_date} · ${nextBooking.booking_time}`
        : "Hozircha yo‘q";
      list.innerHTML = bookings.length ? bookings.map((booking) => `
        <div class="request-row">
          <div><strong>${escapeHtml(booking.field)}</strong><p>${escapeHtml(booking.booking_date)} · ${escapeHtml(booking.booking_time)} · ${escapeHtml(booking.reference)}</p></div>
          ${booking.status === "pending"
            ? `<button class="cancel-button" data-cancel-booking="${booking.id}">Bekor qilish</button>`
            : `<span class="status ${booking.status === "confirmed" ? "paid" : "advance"}">${booking.status === "confirmed" ? "Tasdiqlandi" : "Bekor qilindi"}</span>`}
        </div>
      `).join("") : "<p>Hozircha bron so‘rovingiz yo‘q.</p>";
      list.querySelectorAll("[data-cancel-booking]").forEach((button) => {
        button.addEventListener("click", async () => {
          try {
            await apiRequest(`/api/bookings/${button.dataset.cancelBooking}/cancel`, { method: "POST" });
            await renderOwnBookings();
            await renderPublicAvailability();
            showToast("Bron so‘rovi bekor qilindi");
          } catch (error) {
            showToast(error.message);
          }
        });
      });
    }
  } catch (error) {
    if (list) list.textContent = error.message;
    showToast(error.message);
  }
}

async function renderAdminDashboard() {
  if (currentRole !== "admin" || !isLoggedIn) return;
  const requestList = document.querySelector(".role-grid .request-list");
  try {
    const [summary, bookingResult] = await Promise.all([
      apiRequest("/api/admin/summary"),
      apiRequest("/api/admin/bookings")
    ]);
    const pendingCount = document.getElementById("pendingCount");
    if (pendingCount) pendingCount.textContent = String(summary.pending);
    const todayBookings = document.getElementById("adminTodayBookings");
    if (todayBookings) todayBookings.textContent = String(summary.today_bookings);
    const todayRevenue = document.getElementById("adminTodayRevenue");
    if (todayRevenue) todayRevenue.textContent = formatSum(summary.today_estimated_revenue);
    if (requestList) {
      const pendingBookings = bookingResult.bookings.filter((booking) => booking.status === "pending");
      requestList.innerHTML = pendingBookings.length ? pendingBookings.map((booking) => `
        <div class="request-row">
          <div><strong>${escapeHtml(booking.team || booking.customer_name)}</strong><p>${escapeHtml(booking.field)} · ${escapeHtml(booking.booking_date)} · ${escapeHtml(booking.booking_time)} · ${escapeHtml(booking.phone)}</p></div>
          <div class="row-actions"><button class="approve-button" data-booking-status="confirmed" data-booking-id="${booking.id}">Tasdiqlash</button><button class="cancel-button" data-booking-status="cancelled" data-booking-id="${booking.id}">Rad etish</button></div>
        </div>
      `).join("") : "<p>Kutilayotgan bron so‘rovlari yo‘q.</p>";
      requestList.querySelectorAll("[data-booking-status]").forEach((button) => {
        button.addEventListener("click", async () => {
          try {
            await apiRequest(`/api/admin/bookings/${button.dataset.bookingId}`, {
              method: "PATCH",
              body: JSON.stringify({ status: button.dataset.bookingStatus })
            });
            await Promise.all([renderAdminDashboard(), renderPublicAvailability()]);
            showToast(button.dataset.bookingStatus === "confirmed" ? "Bron tasdiqlandi" : "Bron rad etildi");
          } catch (error) {
            showToast(error.message);
          }
        });
      });
    }
  } catch (error) {
    if (requestList) requestList.textContent = error.message;
    showToast(error.message);
  }
}

async function applyAuthenticatedUser(user) {
  publicAccount = user;
  currentRole = user.role === "admin" ? "admin" : "guest";
  isLoggedIn = true;
  configureRoleMenu();
  updateAuthButton();
  profileName.textContent = user.name || "Mehmon";
  profileRole.textContent = currentRole === "admin" ? "Administrator" : "Mehmon";
  profileAvatar.textContent = (user.name || "M").split(/\s+/).map((word) => word[0]).join("").slice(0, 2).toUpperCase();
  hideAuthScreen();
  closeDrawer();
  await loadServerFields();
  switchRole(currentRole === "admin" ? "admin" : "captain");
  if (pendingBookingField || pendingBookingTime) {
    openDrawer(pendingBookingField, pendingBookingTime);
    pendingBookingField = "";
    pendingBookingTime = "";
  }
}

async function initializeServerSession() {
  try {
    const result = await apiRequest("/api/auth/session");
    if (!result.authenticated || !result.user) {
      isLoggedIn = false;
      publicAccount = null;
      currentRole = null;
      configureRoleMenu();
      updateAuthButton();
      await loadServerFields();
      return;
    }
    await applyAuthenticatedUser(result.user);
    if (currentRole === "guest") await renderOwnBookings();
  } catch (error) {
    isLoggedIn = false;
    publicAccount = null;
    currentRole = null;
    configureRoleMenu();
    showToast(`Serverga ulanib bo‘lmadi: ${error.message}`);
  }
}

configureRoleMenu();
updateAuthButton();

authButton.addEventListener("click", () => {
  if (!isLoggedIn) {
    openLoginDrawer();
    return;
  }
  apiRequest("/api/auth/logout", { method: "POST" })
    .then(() => {
      isLoggedIn = false;
      publicAccount = null;
      currentRole = null;
      configureRoleMenu();
      updateAuthButton();
      profileName.textContent = "Mehmon";
      profileRole.textContent = "Mehmon sifatida davom eting";
      profileAvatar.textContent = "M";
      showAuthScreen("register");
      showToast("Tizimdan chiqdingiz");
    })
    .catch((error) => showToast(error.message));
});

const today = new Date();
const todayLabel = formatUzCalendarDate(today, true);
document.querySelectorAll(".eyebrow").forEach((eyebrow) => {
  if (eyebrow.closest(".page-heading")) eyebrow.textContent = todayLabel;
});
const todayDateKey = localDateKey(today);
const bookingDateInput = document.getElementById("bookingDate");
const paymentDateInput = document.getElementById("paymentDate");
if (bookingDateInput) bookingDateInput.value = todayDateKey;
if (paymentDateInput) paymentDateInput.value = todayDateKey;
const dateControl = document.querySelector(".date-control strong");
if (dateControl) dateControl.textContent = formatUzCalendarDate(today);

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
          <div><p class="eyebrow"></p><h1 id="captainWelcome">Maydon bron qilish</h1></div>
        <button class="primary-button" id="roleBooking"><svg viewBox="0 0 24 24"><path d="M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6V5Z"/></svg>Yangi bron</button>
      </section>
      <section class="stats captain-stats">
        <article class="stat-card"><div class="stat-icon green"><svg viewBox="0 0 24 24"><path d="M19 4h-1V2h-2v2H8V2H6v2H5a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3h14a3 3 0 0 0 3-3V7a3 3 0 0 0-3-3Zm1 15H4v-9h16v9Z"/></svg></div><div><p>Mening bronlarim</p><strong id="guestBookingCount">0</strong><small>jami so‘rovlar</small></div></article>
        <article class="stat-card"><div class="stat-icon blue"><svg viewBox="0 0 24 24"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm1 11h5v-2h-5V6h-2v7h-4v2h6v-2Z"/></svg></div><div><p>Yaqin bron</p><strong id="guestNextBooking">Hozircha yo‘q</strong><small>Sizning navbatdagi so‘rovingiz</small></div></article>
        <article class="stat-card"><div class="stat-icon orange"><svg viewBox="0 0 24 24"><path d="M12 2 2 7l10 5 10-5-10-5Zm-8 8v6l8 4 8-4v-6l-8 4-8-4Z"/></svg></div><div><p>Jamoa</p><strong class="captain-team-name">Jamoa nomini bron paytida kiriting</strong><small>Mehmon hisobi</small></div></article>
      </section>
      <div class="policy-banner"><span>!</span><div><strong>Bron qoidalari</strong><p>Avans 2 soat ichida tushmasa bron bekor bo‘ladi. 24 soatdan kam qolgan bekor qilishda avans qaytarilmaydi.</p></div></div>
      <section class="role-grid">
        <article class="panel public-availability-panel">
          <div class="panel-header public-availability-header">
            <div><h2>Maydonlar va bo‘sh vaqtlar</h2><p>Jadval avtomatik yangilanadi · bo‘sh vaqtni tanlang</p></div>
            <label>Sana<input id="availabilityDate" type="date" /></label>
          </div>
          <div class="slot-legend"><span><i class="legend-free"></i> Bo‘sh</span><span><i class="legend-pending"></i> So‘rov bor</span><span><i class="legend-booked"></i> Band</span></div>
          <div class="public-field-grid" id="publicFieldCards"><p class="availability-empty">Jadval yuklanmoqda…</p></div>
        </article>
        <article class="panel"><div class="panel-header"><div><h2>Mening bronlarim</h2><p>Faqat sizning so‘rovlaringiz</p></div></div><div class="request-list" id="ownBookingList"><p>Bronlar yuklanmoqda…</p></div></article>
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
        <article class="stat-card"><div class="stat-icon green"><svg viewBox="0 0 24 24"><path d="M19 4h-1V2h-2v2H8V2H6v2H5a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3h14a3 3 0 0 0 3-3V7a3 3 0 0 0-3-3Zm1 15H4v-9h16v9Z"/></svg></div><div><p>Kutilayotganlar</p><strong id="pendingCount">0</strong><small class="positive">Yangi so‘rovlar</small></div></article>
        <article class="stat-card"><div class="stat-icon blue"><svg viewBox="0 0 24 24"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm1 11h5v-2h-5V6h-2v7h-4v2h6v-2Z"/></svg></div><div><p>Bugungi bronlar</p><strong id="adminTodayBookings">0</strong><small>so‘rov va tasdiqlar</small></div></article>
        <article class="stat-card"><div class="stat-icon orange"><svg viewBox="0 0 24 24"><path d="M21 4H3a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h18a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2Zm-18 2h18v3H3V6Zm18 12H3v-7h18v7Z"/></svg></div><div><p>Taxminiy tushum</p><strong id="adminTodayRevenue">0</strong><small>so‘m · tasdiqlangan bronlar</small></div></article>
      </section>
      <section class="role-grid">
        <article class="panel"><div class="panel-header"><div><h2>Bron so‘rovlari</h2><p>Tasdiqlash uchun</p></div></div><div class="request-list">
          <div class="request-row"><div><strong>Yulduzlar FC</strong><p>Maydon 2 · 18:00–19:00 · Avans: 175 000</p></div><div class="row-actions"><button class="approve-button" data-action="approve">Tasdiqlash</button><button class="cancel-button" data-action="reject">Rad etish</button></div></div>
          <div class="request-row"><div><strong>Olmos jamoasi</strong><p>Maydon 1 · 20:00–21:00 · Avans: 200 000</p></div><div class="row-actions"><button class="approve-button" data-action="approve">Tasdiqlash</button><button class="cancel-button" data-action="reject">Rad etish</button></div></div>
          <div class="request-row" data-team-misses="2"><div><strong>Vortex team</strong><p>Maydon 3 · 14:00–15:00 · Kelmaganlar: <span class="miss-count">2</span>/3</p></div><div class="row-actions"><button class="approve-button" data-action="approve">Avans qayd</button><button class="cancel-button" data-action="no-show">Kelmadi</button></div></div>
        </div></article>
        <article class="panel public-availability-panel">
          <div class="panel-header public-availability-header"><div><h2>Jonli maydon jadvali</h2><p>Bronlar tasdiqlanganda band holatiga o‘tadi</p></div><label>Sana<input id="availabilityDate" type="date" /></label></div>
          <div class="slot-legend"><span><i class="legend-free"></i> Bo‘sh</span><span><i class="legend-pending"></i> So‘rov bor</span><span><i class="legend-booked"></i> Band</span></div>
          <div class="public-field-grid" id="publicFieldCards"><p class="availability-empty">Jadval yuklanmoqda…</p></div>
        </article>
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
  if (!isLoggedIn) return;
  if (currentRole === "admin" && role !== "admin") return;
  if (currentRole !== "admin" && role !== "captain") return;
  const view = roleViews[role];
  content.innerHTML = view.html;
  const isPersonalCaptain = role === "captain" && publicAccount;
  profileName.textContent = publicAccount?.name || view.name;
  profileRole.textContent = currentRole === "admin" ? "Administrator" : "Mehmon";
  profileAvatar.textContent = isPersonalCaptain
    ? publicAccount.name.split(/\s+/).map((word) => word[0]).join("").slice(0, 2).toUpperCase()
    : view.avatar;
  if (isPersonalCaptain) {
    const welcome = document.getElementById("captainWelcome");
    const teamName = document.querySelector(".captain-team-name");
    if (welcome) welcome.textContent = `Xush kelibsiz, ${publicAccount.name}!`;
    if (teamName) teamName.textContent = publicAccount.team || "Bron paytida kiriting";
    const eyebrow = content.querySelector(".page-heading .eyebrow");
    if (eyebrow) eyebrow.textContent = formatUzCalendarDate(new Date(), true);
  }
  roleMenu.classList.remove("open");
  profileButton.setAttribute("aria-expanded", "false");
  bindRoleActions();
  if (role === "captain") {
    renderPublicAvailability();
    renderOwnBookings();
  }
  if (role === "admin") {
    renderPublicAvailability();
    renderAdminDashboard();
  }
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

function openHashPage() {
  if (!isLoggedIn) {
    if (window.location.hash && window.location.hash !== "#dashboard") {
      window.location.hash = "#dashboard";
      return;
    }
    renderPublicHome();
    return;
  }
  if (currentRole !== "admin" && !["", "#dashboard"].includes(window.location.hash)) {
    window.location.hash = "#dashboard";
    return;
  }
  const routes = {
    "#dashboard": {
      render: () => {
        if (currentRole === "admin") switchRole("admin");
        else switchRole("captain");
      },
      label: "#dashboard"
    },
    "#fields": { render: () => renderFields(), label: "#fields" },
    "#bookings": { render: renderBookings, label: "#bookings" },
    "#customers": { render: renderCustomers, label: "#customers" },
    "#payments": { render: renderPayments, label: "#payments" },
    "#feedbacks": { render: renderFeedbacks, label: "#feedbacks" }
  };
  const route = routes[window.location.hash] || routes["#dashboard"];
  if (currentRole !== "admin" && window.location.hash !== "#dashboard") {
    window.location.hash = "#dashboard";
    return;
  }
  route.render();
  document.querySelectorAll(".nav-item").forEach((link) =>
    link.classList.toggle("active", link.getAttribute("href") === route.label)
  );
}

window.addEventListener("hashchange", openHashPage);
initializeServerSession().then(() => {
  openHashPage();
});
setInterval(() => {
  if (!document.hidden) renderPublicAvailability();
}, 15000);
