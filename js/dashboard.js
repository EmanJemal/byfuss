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
const resultsContainer = document.getElementById("salesResults");
const searchNote = document.getElementById("searchNote");

let allSales = [];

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
   SEARCH RESULTS
============================== */

function renderResults(records) {
  resultsContainer.innerHTML = "";

  if (records.length === 0) {
    resultsContainer.innerHTML = `
      <div class="empty-sales">
        <h3>No records found</h3>
        <p>Try another Ethiopian date.</p>
      </div>
    `;
    return;
  }

  records.forEach(({ id, sale }) => {
    const payment = getPaymentValues(sale);
    const statusClass = payment.isPaid ? "paid" : "unpaid";
    const statusText = payment.isPaid ? "FULLY PAID" : "UNPAID";

    const card = document.createElement("a");
    card.className = `sales-result-card ${statusClass}`;
    card.href = `details.html?id=${encodeURIComponent(id)}`;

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

    // textContent keeps customer names safe from HTML injection
    card.querySelector(".result-customer").textContent =
      sale.customer?.name || "Unnamed customer";
    card.querySelector(".result-date").textContent = sale.date || "No date";

    resultsContainer.appendChild(card);
  });
}

function searchSales() {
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

async function loadSales(user) {
  searchNote.textContent = "Loading sales records...";
  resultsContainer.innerHTML = "";

  try {
    const snapshot = await get(ref(db, `sales/${user.uid}`));

    allSales = snapshot.exists()
      ? Object.entries(snapshot.val()).map(([id, sale]) => ({ id, sale }))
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
   START
============================== */

onAuthStateChanged(auth, (user) => {
  if (!user) {
    window.location.replace("login.html");
    return;
  }

  showProfile(user);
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