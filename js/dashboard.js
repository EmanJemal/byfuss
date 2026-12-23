import { auth, db } from "./firebase.js";

import {
  onAuthStateChanged,
  signOut
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

import {
  ref,
  get
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";

/* ==============================
   ADMIN SETTINGS
============================== */

// Put the real admin email(s) here (lowercase)
const ADMIN_EMAILS = ["arafatmohdevvv@gmail.com"];

function isAdminUser(user) {
  return ADMIN_EMAILS.includes((user.email || "").toLowerCase());
}

/* ==============================
   PAGE ELEMENTS
============================== */

const logoutButton = document.getElementById("logoutButton");

const welcomeName = document.getElementById("welcomeName");
const userAvatar = document.getElementById("userAvatar");
const userName = document.getElementById("userName");
const userEmail = document.getElementById("userEmail");
const userUID = document.getElementById("userUID");
const emailStatus = document.getElementById("emailStatus");
const createdAt = document.getElementById("createdAt");

const searchInput = document.getElementById("databaseSearch");
const searchButton = document.getElementById("searchButton");
const searchContainer = document.querySelector(".search-container");
const searchHeading = document.querySelector(".search-section h2");
const searchSubtitle = document.querySelector(".search-section .subtitle");
const resultsContainer = document.getElementById("salesResults");
const searchNote = document.getElementById("searchNote");
const adminCreateSection = document.getElementById("adminCreateSection");

let allSales = [];
let isAdmin = false;

/* ==============================
   HELPERS
============================== */

function money(value) {
  return (Number(value) || 0).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

function getPaymentValues(sale) {
  const payment = sale.payment || {};

  const total = Number(payment.total) || 0;
  const pricePaid = Number(payment.pricePaid) || 0;
  const remainingPaid = Number(payment.remainingPaid) || 0;

  const outstanding = Math.max(0, total - pricePaid - remainingPaid);

  return {
    total,
    pricePaid,
    remainingPaid,
    outstanding,
    isPaid: outstanding <= 0.001
  };
}

// 05/04/2019, 5/4/2019 and "5/4/2019 E.C." all count as the same date
function normalizeDate(value) {
  return String(value || "")
    .trim()
    .replace(/\s*E\.C\.?$/i, "")
    .replace(/\s+/g, "")
    .split("/")
    .map((part) => part.replace(/^0+(?=\d)/, ""))
    .join("/");
}

// Name shown for an account (admin view)
function getOwnerName(items, ownerUid) {
  for (const { sale } of items) {
    const name =
      sale.createdBy?.name ||
      sale.createdByName ||
      sale.createdBy?.email?.split("@")[0] ||
      sale.createdByEmail?.split("@")[0];
    if (name) return name;
  }
  return `${String(ownerUid).slice(0, 6)}…`;
}

/* ==============================
   SALE CARD + RESULTS
============================== */

function createSaleCard({ id, sale, ownerUid, type }) {
  const payment = getPaymentValues(sale);
  const statusClass = payment.isPaid ? "paid" : "unpaid";
  const statusText = payment.isPaid ? "FULLY PAID" : "UNPAID";

  const card = document.createElement("a");
  card.className = `sales-result-card ${statusClass}`;

  // Admin needs the owner's uid so details.html opens the right record
  card.href = isAdmin
    ? `details.html?id=${encodeURIComponent(id)}&owner=${encodeURIComponent(ownerUid)}`
    : `details.html?id=${encodeURIComponent(id)}`;

    if (type === "rol") card.href += "&type=rol";
  card.innerHTML = `
    <div class="sales-result-top">
      <div>
        <h3 class="result-customer"></h3>
        <p class="result-date"></p>
      </div>
      <span class="payment-badge ${statusClass}">${statusText}</span>
    </div>

    <div class="sales-result-bottom">
      <div>
        <span>Total sales</span>
        <strong>${money(payment.total)} Birr</strong>
      </div>
      <div>
        <span>Paid</span>
        <strong>${money(payment.pricePaid + payment.remainingPaid)} Birr</strong>
      </div>
      <div>
        <span>Outstanding</span>
        <strong class="outstanding-value">${money(payment.outstanding)} Birr</strong>
      </div>
    </div>

    <div class="result-open">View details →</div>
  `;

  // textContent keeps names safe from HTML injection
  card.querySelector(".result-customer").textContent =
    sale.customer?.name || "Unnamed customer";
  card.querySelector(".result-date").textContent = sale.date || "No date";

  return card;
}

function renderResults(records, container = resultsContainer) {
  container.innerHTML = "";

  if (records.length === 0) {
    container.innerHTML = `
      <div class="empty-sales">
        <h3>No records found</h3>
        <p>${isAdmin ? "No records have been registered yet." : "Try another Ethiopian date."}</p>
      </div>
    `;
    return;
  }

  // Normal user: simple list
  if (!isAdmin) {
    records.forEach((record) => container.appendChild(createSaleCard(record)));
    return;
  }

  // Admin: one collapsible group per account
  const groups = new Map();
  records.forEach((record) => {
    if (!groups.has(record.ownerUid)) groups.set(record.ownerUid, []);
    groups.get(record.ownerUid).push(record);
  });

  groups.forEach((items, ownerUid) => {
    const group = document.createElement("details");
    group.className = "owner-group";

    group.innerHTML = `
      <summary class="owner-summary">
        <span class="owner-name"></span>
        <span class="owner-count"></span>
      </summary>
      <div class="owner-grid"></div>
    `;

    group.querySelector(".owner-name").textContent = getOwnerName(items, ownerUid);
    group.querySelector(".owner-count").textContent =
      `${items.length} record${items.length === 1 ? "" : "s"}`;

    const grid = group.querySelector(".owner-grid");
    items.forEach((record) => grid.appendChild(createSaleCard(record)));

    container.appendChild(group);
  });
}

/* ==============================
   PROFILE
============================== */

function showProfile(user) {
  const name = user.displayName || user.email?.split("@")[0] || "User";

  welcomeName.textContent = `, ${name}.`;
  userAvatar.textContent = name.charAt(0).toUpperCase();
  userName.textContent = name;
  userEmail.textContent = user.email || "No email";
  userUID.textContent = user.uid;
  emailStatus.textContent = user.emailVerified ? "Verified" : "Not verified";

  createdAt.textContent = user.metadata?.creationTime
    ? new Date(user.metadata.creationTime).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric"
      })
    : "Unknown";
}

/* ==============================
   SEARCH (normal users)
============================== */

function searchSales() {
  if (isAdmin) return; // admin always sees everything

  const searchDate = normalizeDate(searchInput.value);

  if (!searchDate) {
    resultsContainer.innerHTML = "";
    searchNote.textContent = "Enter an Ethiopian date to search.";
    return;
  }

  const matchingRecords = allSales.filter(
    ({ sale }) => normalizeDate(sale.date) === searchDate
  );

  searchNote.textContent =
    `${matchingRecords.length} matching record(s) found.`;

  renderResults(matchingRecords);
}

/* ==============================
   LOAD SALES
============================== */

async function loadSales(user) {
  searchNote.textContent = "Loading sales records...";
  resultsContainer.innerHTML = "";

  try {
    if (isAdmin) {
      // Admin: read every account's sales
      const snapshot = await get(ref(db, "sales"));
      allSales = [];

      if (snapshot.exists()) {
        Object.entries(snapshot.val()).forEach(([ownerUid, userSales]) => {
          Object.entries(userSales || {}).forEach(([id, sale]) => {
            allSales.push({ id, sale, ownerUid });
          });
        });
      }

      // newest first (uses createdAt if the sale has it)
      allSales.sort(
        (a, b) => (Number(b.sale.createdAt) || 0) - (Number(a.sale.createdAt) || 0)
      );

      searchNote.textContent =
        `${allSales.length} sales record(s) from all accounts.`;

      renderResults(allSales);
      return;
    }

    // Normal user: only their own sales
    const snapshot = await get(ref(db, `sales/${user.uid}`));

    allSales = snapshot.exists()
      ? Object.entries(snapshot.val()).map(([id, sale]) => ({
          id,
          sale,
          ownerUid: user.uid
        }))
      : [];

    searchNote.textContent =
      `${allSales.length} sales record(s) available. Enter a date to search.`;

    if (searchInput.value.trim()) searchSales();

  } catch (error) {
    console.error("Loading sales error:", error);
    searchNote.textContent = "Unable to load sales records: " + error.message;
  }
}

/* ==============================
   ADMIN VIEW
============================== */

function setupAdminView() {
  searchContainer.hidden = true;
  searchHeading.textContent = "All sales records";
  searchSubtitle.textContent = "Every sale registered by all accounts.";
  adminCreateSection.hidden = false;
}

/* ==============================
   START
============================== */

onAuthStateChanged(auth, async (user) => {
  if (!user) {
    window.location.replace("login.html");
    return;
  }

  // Refresh the account so the latest "verified" status is used
  try {
    await user.reload();
    await user.getIdToken(true);
  } catch (error) {
    console.error("Token refresh error:", error);
  }

  isAdmin = isAdminUser(user);

  showProfile(user);
  if (isAdmin) {
    setupAdminView();
    document.getElementById("rolSection").hidden = false;
    loadRol();
  }
  loadSales(user);
});

searchButton.addEventListener("click", searchSales);

searchInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") searchSales();
});

logoutButton.addEventListener("click", async () => {
  try {
    await signOut(auth);
    window.location.replace("login.html");
  } catch (error) {
    console.error("Sign out error:", error);
  }
});

async function loadRol() {
  const note = document.getElementById("rolNote");
  note.textContent = "Loading rol records...";

  try {
    const snapshot = await get(ref(db, "rol"));
    const records = Object.entries(snapshot.val() || {})
      .flatMap(([ownerUid, items]) =>
        Object.entries(items || {}).map(([id, sale]) =>
          ({ id, sale, ownerUid, type: "rol" })))
      .sort((a, b) => (b.sale.createdAt || 0) - (a.sale.createdAt || 0));

    note.textContent = `${records.length} rol record(s) from all accounts.`;
    renderResults(records, document.getElementById("rolResults"));
  } catch (error) {
    console.error("Loading rol error:", error);
    note.textContent = "Unable to load rol records: " + error.message;
  }
}