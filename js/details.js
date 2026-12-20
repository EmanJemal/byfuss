import { auth, db } from "./firebase.js";

import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

import {
  ref,
  get,
  update
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";

/* ==============================
   PAGE ELEMENTS
============================== */

const params = new URLSearchParams(window.location.search);
const recordId = params.get("id");
const ownerParam = params.get("owner"); // added by the admin's dashboard links

const detailsContent = document.getElementById("detailsContent");
const detailsStatus = document.getElementById("detailsStatus");
const detailsDate = document.getElementById("detailsDate");

const paymentForm = document.getElementById("paymentUpdateForm");
const paymentDateInput = document.getElementById("paymentDate");
const remainingPaidInput = document.getElementById("remainingPaid");
const paymentMessage = document.getElementById("paymentMessage");
const updateButton = document.getElementById("updatePaymentButton");

let currentUser = null;
let currentSale = null;
let ownerUid = null; // the account that registered this sale

/* ==============================
   HELPERS
============================== */

function money(value) {
  return (Number(value) || 0).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

function paymentValues(sale) {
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

function showMessage(message, success = false) {
  paymentMessage.textContent = message;
  paymentMessage.className = success
    ? "sales-message success"
    : "sales-message";
}

/* ==============================
   IMAGE HELPERS
============================== */

// Only accept real image data URLs before putting them in the page.
function safeImage(src) {
  return typeof src === "string" && src.startsWith("data:image/") ? src : "";
}

// If your saved field names are different, change them here.
function productImage(product) {
  return safeImage(
    product.image || product.imageBase64 || product.photo
  );
}

function paymentScreenshot(sale) {
  return safeImage(
    sale.paymentScreenshot ||
    sale.payment?.screenshot ||
    sale.payment?.paymentScreenshot
  );
}

// Full-size image viewer
function openLightbox(src) {
  const overlay = document.createElement("div");
  overlay.className = "lightbox";

  const img = document.createElement("img");
  img.src = src;
  img.alt = "Full size image";
  overlay.appendChild(img);

  const onKey = (event) => {
    if (event.key === "Escape") close();
  };

  function close() {
    overlay.remove();
    document.removeEventListener("keydown", onKey);
  }

  overlay.addEventListener("click", close);
  document.addEventListener("keydown", onKey);
  document.body.appendChild(overlay);
}

// One listener works for every image, even after re-rendering.
detailsContent.addEventListener("click", (event) => {
  const img = event.target.closest("[data-full]");
  if (img) openLightbox(img.src);
});

/* ==============================
   RENDER
============================== */

function renderSale(sale) {
  const payment = paymentValues(sale);
  const customer = sale.customer || {};
  const products = Array.isArray(sale.products) ? sale.products : [];
  const screenshot = paymentScreenshot(sale);

  detailsDate.textContent = sale.date || "No sales date";

  detailsStatus.textContent = payment.isPaid ? "FULLY PAID" : "UNPAID";
  detailsStatus.className = `payment-badge ${
    payment.isPaid ? "paid" : "unpaid"
  }`;

  const productRows = products.length
    ? products.map((product, index) => {
        const img = productImage(product);

        return `
          <tr>
            <td>${index + 1}</td>
            <td>${escapeHTML(product.name)}</td>
            <td>${escapeHTML(product.code)}</td>
            <td>${escapeHTML(product.quantity)}</td>
            <td>${money(product.totalPrice)}</td>
            <td>${
              img
                ? `<img class="details-thumb" src="${img}" alt="Product ${index + 1} photo" data-full>`
                : `<span class="no-photo">No photo</span>`
            }</td>
          </tr>
        `;
      }).join("")
    : `<tr><td colspan="6">No products recorded.</td></tr>`;

  detailsContent.innerHTML = `
    <section class="details-customer">
      <p class="eyebrow">CUSTOMER</p>
      <h2>${escapeHTML(customer.name || "Unnamed customer")}</h2>
      <p>${escapeHTML(customer.phone || "No phone number")}</p>
      <p>Reference: ${escapeHTML(sale.referenceNumber || "—")}</p>
    </section>

    <section class="form-section">
      <div class="section-title">
        <span>01</span>
        <h2>Products sold</h2>
      </div>

      <div class="details-table-wrap">
        <table class="details-table">
          <thead>
            <tr>
              <th>#</th>
              <th>Product</th>
              <th>Code</th>
              <th>Quantity</th>
              <th>Total price</th>
              <th>Photo</th>
            </tr>
          </thead>
          <tbody>${productRows}</tbody>
        </table>
      </div>
    </section>

    <section class="form-section">
      <div class="section-title">
        <span>02</span>
        <h2>Payment summary</h2>
      </div>

      <div class="details-summary">
        <div>
          <span>Total sales</span>
          <strong>${money(payment.total)} Birr</strong>
        </div>

        <div>
          <span>Added price</span>
          <strong>${money(sale.payment?.addedPrice)} Birr</strong>
        </div>

        <div>
          <span>Original amount paid</span>
          <strong>${money(payment.pricePaid)} Birr</strong>
        </div>

        <div>
          <span>Remaining amount paid</span>
          <strong>${money(payment.remainingPaid)} Birr</strong>
        </div>

        <div class="details-outstanding ${payment.isPaid ? "paid" : "unpaid"}">
          <span>Outstanding balance</span>
          <strong>${money(payment.outstanding)} Birr</strong>
        </div>
      </div>
    </section>

    <section class="form-section">
      <div class="section-title">
        <span>03</span>
        <h2>Payment screenshot</h2>
      </div>

      ${
        screenshot
          ? `<img class="details-screenshot" src="${screenshot}" alt="Payment screenshot" data-full>`
          : `<p class="details-note">No payment screenshot was uploaded.</p>`
      }
    </section>

    <section class="form-section">
      <div class="section-title">
        <span>04</span>
        <h2>Additional note</h2>
      </div>

      <p class="details-note">${escapeHTML(sale.note || "No additional note.")}</p>
    </section>
  `;

  paymentDateInput.value = sale.payment?.paymentDate || "";
  remainingPaidInput.value = payment.remainingPaid;
}

/* ==============================
   LOAD SALE
============================== */

async function loadSale(user) {
  if (!recordId) {
    detailsContent.textContent = "No sales record was selected.";
    paymentForm.hidden = true;
    return;
  }

  try {
    // Admin links include ?owner=<uid>. Normal users always use their own uid.
    // (The database rules stop anyone else from reading another account.)
    ownerUid = ownerParam || user.uid;

    const saleRef = ref(db, `sales/${ownerUid}/${recordId}`);
    const snapshot = await get(saleRef);

    if (!snapshot.exists()) {
      detailsContent.textContent = "Sales record not found.";
      paymentForm.hidden = true;
      return;
    }

    currentSale = snapshot.val();
    renderSale(currentSale);

  } catch (error) {
    console.error("Loading details error:", error);
    detailsContent.textContent = "Unable to load this sales record: " + error.message;
    paymentForm.hidden = true;
  }
}

onAuthStateChanged(auth, (user) => {
  if (!user) {
    window.location.replace("login.html");
    return;
  }

  currentUser = user;
  loadSale(user);
});

/* ==============================
   UPDATE PAYMENT
============================== */

paymentForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  if (!currentUser || !recordId || !currentSale || !ownerUid) {
    showMessage("Sales record is not ready.");
    return;
  }

  const paymentDate = paymentDateInput.value.trim();
  const remainingPaid = Number(remainingPaidInput.value);

  if (!Number.isFinite(remainingPaid) || remainingPaid < 0) {
    showMessage("Enter a valid remaining payment amount.");
    return;
  }

  const total = Number(currentSale.payment?.total) || 0;
  const originalPaid = Number(currentSale.payment?.pricePaid) || 0;

  if (originalPaid + remainingPaid > total + 0.001) {
    showMessage("Total payments cannot exceed the total sales amount.");
    return;
  }

  updateButton.disabled = true;
  updateButton.textContent = "Updating...";

  try {
    const saleRef = ref(db, `sales/${ownerUid}/${recordId}`);

    // Only these two database fields are updated.
    await update(saleRef, {
      "payment/paymentDate": paymentDate,
      "payment/remainingPaid": remainingPaid
    });

    currentSale.payment = {
      ...currentSale.payment,
      paymentDate,
      remainingPaid
    };

    renderSale(currentSale);
    showMessage("Payment information updated successfully.", true);

  } catch (error) {
    console.error("Payment update error:", error);
    showMessage("Unable to update payment: " + error.message);
  } finally {
    updateButton.disabled = false;
    updateButton.textContent = "Update payment →";
  }
});