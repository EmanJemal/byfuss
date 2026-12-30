import { auth, db } from "./firebase.js";
import { saveCache, readCache, clearCache } from "./cache.js";
import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { ref, get } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";

// Admin email(s), lowercase
const ADMIN_EMAILS = ["arafatmohdev@gmail.com"];
const isAdminUser = (user) => ADMIN_EMAILS.includes((user.email || "").toLowerCase());

const $ = (id) => document.getElementById(id);
const logoutButton = $("logoutButton");
const searchInput = $("databaseSearch");
const searchButton = $("searchButton");
const resultsContainer = $("salesResults");
const searchNote = $("searchNote");

let allSales = [];
let isAdmin = false;

/* HELPERS */
function money(value) {
  return (Number(value) || 0).toLocaleString("en-US", {
    minimumFractionDigits: 2, maximumFractionDigits: 2
  });
}

function getPaymentValues(sale) {
  const payment = sale.payment || {};
  const total = Number(payment.total) || 0;
  const pricePaid = Number(payment.pricePaid) || 0;
  const remainingPaid = Number(payment.remainingPaid) || 0;
  const outstanding = Math.max(0, total - pricePaid - remainingPaid);
  return { total, pricePaid, remainingPaid, outstanding, isPaid: outstanding <= 0.001 };
}

// 05/04/2019, 5/4/2019 and "5/4/2019 E.C." are the same date
function normalizeDate(value) {
  return String(value || "").trim()
    .replace(/\s*E\.C\.?$/i, "").replace(/\s+/g, "")
    .split("/").map((p) => p.replace(/^0+(?=\d)/, "")).join("/");
}

function getOwnerName(items, ownerUid) {
  for (const { sale } of items) {
    const name = sale.createdBy?.name || sale.createdByName;
    if (name) return name;
  }

  return `${String(ownerUid).slice(0, 6)}…`;
}
/* CARDS */
function createSaleCard({ id, sale, ownerUid, type }) {
  const payment = getPaymentValues(sale);
  const statusClass = payment.isPaid ? "paid" : "unpaid";
  const card = document.createElement("a");
  card.className = `sales-result-card ${statusClass}`;
  card.href = `details.html?id=${encodeURIComponent(id)}` +
    (isAdmin ? `&owner=${encodeURIComponent(ownerUid)}` : "") +
    (type === "rol" ? "&type=rol" : "");

  card.innerHTML = `
    <div class="sales-result-top">
      <div><h3 class="result-customer"></h3><p class="result-date"></p></div>
      <span class="payment-badge ${statusClass}">${payment.isPaid ? "FULLY PAID" : "UNPAID"}</span>
    </div>
    <div class="sales-result-bottom">
      <div><span>Total sales</span><strong>${money(payment.total)} Birr</strong></div>
      <div><span>Paid</span><strong>${money(payment.pricePaid + payment.remainingPaid)} Birr</strong></div>
      <div><span>Outstanding</span><strong class="outstanding-value">${money(payment.outstanding)} Birr</strong></div>
    </div>
    <div class="result-open">View details →</div>`;

  card.querySelector(".result-customer").textContent = sale.customer?.name || "Unnamed customer";
  card.querySelector(".result-date").textContent = sale.date || "No date";
  if (isAdmin && sale.notTaken) {
    card.classList.add("not-taken-sale");

    const label = document.createElement("div");
    label.className = "not-taken-label";
    label.textContent = "አልተወሰደም";
    card.querySelector(".result-date").after(label);
  }
  return card;
}

function renderResults(records, container = resultsContainer) {
  // remember which groups are open so a refresh doesn't close them
  const open = new Set([...container.querySelectorAll(".owner-group[open]")]
    .map((g) => g.dataset.owner));
  container.innerHTML = "";

  if (!records.length) {
    container.innerHTML = `<div class="empty-sales"><h3>No records found</h3>
      <p>${isAdmin ? "No records have been registered yet." : "Try another Ethiopian date."}</p></div>`;
    return;
  }

  if (!isAdmin) {
    records.forEach((r) => container.appendChild(createSaleCard(r)));
    return;
  }

  const groups = new Map();
  records.forEach((r) => {
    if (!groups.has(r.ownerUid)) groups.set(r.ownerUid, []);
    groups.get(r.ownerUid).push(r);
  });

  groups.forEach((items, ownerUid) => {
    const group = document.createElement("details");
    group.className = "owner-group";
    group.dataset.owner = ownerUid;
    group.open = open.has(ownerUid);
    group.innerHTML = `<summary class="owner-summary">
      <span class="owner-name"></span><span class="owner-count"></span>
      </summary><div class="owner-grid"></div>`;
    group.querySelector(".owner-name").textContent = getOwnerName(items, ownerUid);
    group.querySelector(".owner-count").textContent =
      `${items.length} record${items.length === 1 ? "" : "s"}`;
    const grid = group.querySelector(".owner-grid");
    items.forEach((r) => grid.appendChild(createSaleCard(r)));
    container.appendChild(group);
  });
}

/* PROFILE */
function showProfile(user) {
  const name = user.displayName || user.email?.split("@")[0] || "User";
  $("welcomeName").textContent = `, ${name}.`;
  $("userAvatar").textContent = name.charAt(0).toUpperCase();
  $("userName").textContent = name;
  $("userEmail").textContent = user.email || "No email";
  $("userUID").textContent = user.uid;
  $("emailStatus").textContent = user.emailVerified ? "Verified" : "Not verified";
  $("createdAt").textContent = user.metadata?.creationTime
    ? new Date(user.metadata.creationTime).toLocaleDateString("en-GB",
        { day: "numeric", month: "short", year: "numeric" })
    : "Unknown";
}

/* SALES */
function showSales() {
  if (isAdmin) {
    searchNote.textContent = `${allSales.length} sales record(s) from all accounts.`;
    renderResults(allSales);
  } else if (searchInput.value.trim()) {
    searchSales();
  } else {
    showRecent();
  }
}

// salesmen see their newest sales without searching
function showRecent() {
  const newest = [...allSales]
    .sort((a, b) => (Number(b.sale.createdAt) || 0) - (Number(a.sale.createdAt) || 0))
    .slice(0, 12);
  searchNote.textContent = `Latest ${newest.length} of ${allSales.length} sales. Search a date for more.`;
  renderResults(newest);
}

function searchSales() {
  if (isAdmin) return;
  const date = normalizeDate(searchInput.value);
  if (!date) {
    showRecent();
    return;
  }
  const matches = allSales.filter(({ sale }) => normalizeDate(sale.date) === date);
  searchNote.textContent = `${matches.length} matching record(s) found.`;
  renderResults(matches);
}

const flatten = (all, type) =>
  Object.entries(all || {})
    .flatMap(([ownerUid, items]) => Object.entries(items || {})
      .map(([id, sale]) => ({ id, sale, ownerUid, ...(type && { type }) })))
    .sort((a, b) => (Number(b.sale.createdAt) || 0) - (Number(a.sale.createdAt) || 0));

async function loadSales(user) {
  try {
    if (isAdmin) {
      const snapshot = await get(ref(db, "sales"));
      allSales = flatten(snapshot.val());
    } else {
      const snapshot = await get(ref(db, `sales/${user.uid}`));
      allSales = Object.entries(snapshot.val() || {})
        .map(([id, sale]) => ({ id, sale, ownerUid: user.uid }));
    }
    showSales();
    await saveCache(`sales:${user.uid}`, allSales);
  } catch (error) {
    console.error("Loading sales error:", error);
    searchNote.textContent = "Unable to refresh sales records: " + error.message;
  }
}

/* ROL (admin) */
function showRol(records) {
  $("rolNote").textContent = `${records.length} rol record(s) from all accounts.`;
  renderResults(records, $("rolResults"));
}

async function loadRol(user) {
  try {
    const records = flatten((await get(ref(db, "rol"))).val(), "rol");
    showRol(records);
    await saveCache(`rol:${user.uid}`, records);
  } catch (error) {
    console.error("Loading rol error:", error);
    $("rolNote").textContent = "Unable to refresh rol records: " + error.message;
  }
}

/* SAVED COPY: shown before Firebase answers */
async function showSaved(user) {
  searchNote.textContent = "Loading sales records...";
  const sales = await readCache(`sales:${user.uid}`);
  console.log(sales ? `CACHE: ${sales.length} sales found` : "CACHE: empty, waiting for Firebase");
  if (sales) { allSales = sales; showSales(); }

  if (!isAdmin) return;
  $("rolNote").textContent = "Loading rol records...";
  const rol = await readCache(`rol:${user.uid}`);
  if (rol) showRol(rol);
}

function setupAdminView() {
  document.querySelector(".search-container").hidden = true;
  document.querySelector(".search-section h2").textContent = "All sales records";
  document.querySelector(".search-section .subtitle").textContent =
    "Every sale registered by all accounts.";
  $("adminCreateSection").hidden = false;
  $("rolSection").hidden = false;
}

/* START */
onAuthStateChanged(auth, async (user) => {
  if (!user) {
    await clearCache();
    window.location.replace("login.html");
    return;
  }

  isAdmin = isAdminUser(user);
  showProfile(user);
  if (isAdmin) setupAdminView();
  await showSaved(user);

  try {
    await user.reload();
    await user.getIdToken(true);
  } catch (error) {
    console.error("Token refresh error:", error);
  }
  showProfile(user);

  loadSales(user);
  if (isAdmin) loadRol(user);
});

searchButton.addEventListener("click", searchSales);
searchInput.addEventListener("input", () => { if (!isAdmin && !searchInput.value) showRecent(); });
searchInput.addEventListener("keydown", (e) => { if (e.key === "Enter") searchSales(); });

logoutButton.addEventListener("click", async () => {
  try {
    await clearCache();
    await signOut(auth);
    window.location.replace("login.html");
  } catch (error) {
    console.error("Sign out error:", error);
  }
});

import { auth, db } from "./firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getMessaging, getToken } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging.js";
import { ref, onValue, set, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";

// Put the pickup person's login email here, in lowercase
const SHIPPER_EMAILS = ["abdela@gmail.com"];

// Sales project: Project settings > Cloud Messaging > Web Push certificates
const VAPID_KEY = "PASTE_VAPID_KEY";

// saves this phone's address so the server can reach it
async function registerPush(user) {
  if (!user || !("Notification" in window) || Notification.permission !== "granted") return;
  try {
    await navigator.serviceWorker.register("sw.js");
    const serviceWorkerRegistration = await navigator.serviceWorker.ready;
    const token = await getToken(getMessaging(auth.app), { vapidKey: VAPID_KEY, serviceWorkerRegistration });
    await set(ref(db, `pushTokens/${user.uid}`), token);
  } catch (error) {
    console.error("Push setup error:", error);
    note.textContent = "Notifications are not set up: " + error.message;
  }
}

let stop = null;
const view = document.createElement("section");
view.className = "pickup-view";
view.hidden = true;
view.innerHTML = `
  <header class="dashboard-header">
    <span class="logo">BYD<span>Furniture</span></span>
    <button type="button" class="header-logout">Sign out</button>
  </header>
  <p class="eyebrow">PICKUP LIST</p>
  <h1>Products to receive</h1>
  <button type="button" id="pickupNotify" class="search-button" hidden>Turn on notifications</button>
  <p class="search-note" role="status"></p>
  <div class="pickup-list"></div>`;
document.body.appendChild(view);

const note = view.querySelector(".search-note");
const list = view.querySelector(".pickup-list");
const notifyButton = view.querySelector("#pickupNotify");
view.querySelector(".header-logout").onclick = () => document.getElementById("logoutButton").click();

notifyButton.onclick = async () => {
  await Notification.requestPermission();
  notifyButton.hidden = Notification.permission !== "default";
  await registerPush(auth.currentUser);
};

// remembered so a reload doesn't notify twice
function alreadyNotified(key) {
  try { return localStorage.getItem(`pickup:${key}`) === "1"; } catch { return false; }
}

async function notify(key, record) {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  if (alreadyNotified(key)) return;
  try { localStorage.setItem(`pickup:${key}`, "1"); } catch {}
  try {
    await navigator.serviceWorker.register("sw.js");
    const registration = await navigator.serviceWorker.ready;
    await registration.showNotification("New pickup", {
      body: Object.values(record.items || {})
        .map((i) => `${i.name} × ${i.quantity} from ${i.pickFromName || "?"}`).join(", "),
      tag: key
    });
  } catch (error) {
    console.error("Notification error:", error);
  }
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text) node.textContent = text;
  return node;
}

function createCard({ key, record }) {
  const card = element("article", "pickup-card");
  card.appendChild(element("p", "pickup-date",
    record.date || new Date(record.approvedAt).toLocaleDateString("en-GB")));
  card.appendChild(element("h2", "result-customer", record.customer || "Unnamed customer"));
  for (const item of Object.values(record.items || {})) {
    const row = element("div", "pickup-item");
    if (/^(https:|data:image\/)/.test(item.image || "")) {
      const image = element("img", "pickup-photo");
      image.src = item.image;
      image.alt = item.name;
      row.appendChild(image);
    } else {
      row.appendChild(element("div", "pickup-photo", "No photo"));
    }
    const info = element("div", "pickup-info");
    info.append(
      element("strong", "", `${item.name} × ${item.quantity}`),
      element("span", "pickup-place", item.pickFromName
        ? `Pick from: ${item.pickFromName}` : "Location not set, ask the admin"));
    row.appendChild(info);
    card.appendChild(row);
  }

  const done = element("button", "search-button", "Picked up");
  done.type = "button";
  done.onclick = async () => {
    if (done.textContent === "Picked up") { // second tap confirms
      done.textContent = "Tap again to confirm";
      return;
    }
    done.disabled = true;
    try {
      await set(ref(db, `shipApprovals/${key}/pickedAt`), serverTimestamp());
    } catch (error) {
      done.disabled = false;
      note.textContent = "Not saved: " + error.message;
    }
  };
  card.appendChild(done);
  return card;
}

function render(data) {
  const waiting = Object.entries(data || {})
    .flatMap(([owner, records]) => Object.entries(records || {})
      .map(([id, record]) => ({ key: `${owner}/${id}`, record })))
    .filter(({ record }) => record.approvedAt && !record.pickedAt)
    .sort((a, b) => a.record.approvedAt - b.record.approvedAt);
  waiting.forEach(({ key, record }) => notify(key, record));
  note.textContent = waiting.length ? `${waiting.length} waiting` : "Nothing to pick up right now.";
  list.replaceChildren(...waiting.map(createCard));
}

onAuthStateChanged(auth, (user) => {
  stop?.();
  stop = null;
  const isShipper = !!user && SHIPPER_EMAILS.includes((user.email || "").toLowerCase());
  view.hidden = !isShipper;
  document.querySelector("main").hidden = isShipper;
  if (!isShipper) return;

  notifyButton.hidden = !("Notification" in window) || Notification.permission !== "default";
  note.textContent = "Loading…";
  registerPush(user);
  stop = onValue(ref(db, "shipApprovals"), (snapshot) => render(snapshot.val()),
    (error) => { note.textContent = "Unable to load pickups: " + error.message; });
});