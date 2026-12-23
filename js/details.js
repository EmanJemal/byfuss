import { auth, db } from "./firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { ref, get, update } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";

/* ===== PAGE ELEMENTS ===== */
const params = new URLSearchParams(window.location.search);
const recordId = params.get("id");
const ownerParam = params.get("owner"); // added by the admin's dashboard links
const node = params.get("type") === "rol" ? "rol" : "sales";

const detailsContent = document.getElementById("detailsContent");
const detailsStatus = document.getElementById("detailsStatus");
const detailsDate = document.getElementById("detailsDate");
const paymentForm = document.getElementById("paymentUpdateForm");
const paymentRows = document.getElementById("paymentRows");
const paymentMessage = document.getElementById("paymentMessage");
const updateButton = document.getElementById("updatePaymentButton");

let currentSale = null;
let salePath = "";

/* ===== HELPERS ===== */
function money(value) {
  return (Number(value) || 0).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  })[char]);
}

function paymentValues(sale) {
  const payment = sale.payment || {};
  const total = Number(payment.total) || 0;
  const pricePaid = Number(payment.pricePaid) || 0;
  const remainingPaid = Number(payment.remainingPaid) || 0;
  const outstanding = Math.max(0, total - pricePaid - remainingPaid);
  return { total, pricePaid, remainingPaid, outstanding, isPaid: outstanding <= 0.001 };
}

function getInstallments(payment = {}) {
  if (payment.installments) return Object.values(payment.installments);
  // Older records only have one saved remaining amount
  const amount = Number(payment.remainingPaid) || 0;
  return amount > 0 ? [{ date: payment.paymentDate || "", amount }] : [];
}

function showMessage(text, success = false) {
  paymentMessage.textContent = text;
  paymentMessage.className = success ? "sales-message success" : "sales-message";
}

/* ===== IMAGES ===== */
function safeImage(src) {
  return typeof src === "string" && src.startsWith("data:image/") ? src : "";
}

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

detailsContent.addEventListener("click", (event) => {
  const img = event.target.closest("[data-full]");
  if (img) openLightbox(img.src);
});

/* ===== RENDER ===== */
function section(number, title, body) {
  return `
    <section class="form-section">
      <div class="section-title"><span>${number}</span><h2>${title}</h2></div>
      ${body}
    </section>`;
}

function renderSale(sale) {
  const payment = paymentValues(sale);
  const customer = sale.customer || {};
  const products = Array.isArray(sale.products) ? sale.products : [];
  const screenshot = safeImage(
    sale.paymentScreenshot || sale.payment?.screenshot || sale.payment?.paymentScreenshot
  );
  const status = payment.isPaid ? "paid" : "unpaid";

  detailsDate.textContent = sale.date || "No sales date";
  detailsStatus.textContent = payment.isPaid ? "FULLY PAID" : "UNPAID";
  detailsStatus.className = `payment-badge ${status}`;

  const productRows = products.length
    ? products.map((product, index) => {
        const img = safeImage(product.image || product.imageBase64 || product.photo);
        return `
          <tr>
            <td>${index + 1}</td>
            <td>${escapeHTML(product.name)}</td>
            <td>${escapeHTML(product.code)}</td>
            <td>${escapeHTML(product.quantity)}</td>
            <td>${money(product.totalPrice)}</td>
            <td>${img
              ? `<img class="details-thumb" src="${escapeHTML(img)}" alt="Product ${index + 1} photo" data-full>`
              : `<span class="no-photo">No photo</span>`}</td>
          </tr>`;
      }).join("")
    : `<tr><td colspan="6">No products recorded.</td></tr>`;

  const summary = [
    ["Total sales", payment.total],
    ["Added price", sale.payment?.addedPrice],
    ["Original amount paid", payment.pricePaid],
    ["Remaining amount paid", payment.remainingPaid]
  ].map(([label, value]) =>
    `<div><span>${label}</span><strong>${money(value)} Birr</strong></div>`
  ).join("");

  detailsContent.innerHTML = `
    <section class="details-customer">
      <p class="eyebrow">CUSTOMER</p>
      <h2>${escapeHTML(customer.name || "Unnamed customer")}</h2>
      <p>${escapeHTML(customer.phone || "No phone number")}</p>
      <p>Reference: ${escapeHTML(sale.referenceNumber || "—")}</p>
    </section>

    ${section("01", "Products sold", `
      <div class="details-table-wrap">
        <table class="details-table">
          <thead><tr><th>#</th><th>Product</th><th>Code</th><th>Quantity</th><th>Total price</th><th>Photo</th></tr></thead>
          <tbody>${productRows}</tbody>
        </table>
      </div>`)}

    ${section("02", "Payment summary", `
      <div class="details-summary">
        ${summary}
        <div class="details-outstanding ${status}">
          <span>Outstanding balance</span>
          <strong>${money(payment.outstanding)} Birr</strong>
        </div>
      </div>`)}

    ${section("03", "Payment screenshot", screenshot
      ? `<img class="details-screenshot" src="${escapeHTML(screenshot)}" alt="Payment screenshot" data-full>`
      : `<p class="details-note">No payment screenshot was uploaded.</p>`)}

    ${section("04", "Additional note",
      `<p class="details-note">${escapeHTML(sale.note || "No additional note.")}</p>`)}
  `;

  renderPayments(sale);
}

// Saved payments are locked; empty rows stay while money is still owed
function renderPayments(sale) {
  const saved = getInstallments(sale.payment);
  const open = !paymentValues(sale).isPaid;
  const empty = open ? Math.max(1, 2 - saved.length) : 0;

  paymentRows.innerHTML = [...saved, ...Array(empty).fill(null)]
    .map((item, i) => `
      <div class="payment-grid ${item ? "" : "new-payment"}" style="margin-bottom:16px">
        <div class="field">
          <label>ቀሪ የተከፈለበት ቀን ${i + 1}</label>
          <input type="text" class="pay-date" placeholder="DD/MM/YYYY"
            pattern="[0-9]{1,2}/[0-9]{1,2}/[0-9]{4}"
            value="${escapeHTML(item?.date)}" ${item ? "readonly" : ""}>
        </div>
        <div class="field">
          <label>ቀሪ የተከፈለበት ዋጋ ${i + 1}</label>
          <input type="number" class="pay-amount" min="0" step="0.01"
            value="${escapeHTML(item?.amount)}" ${item ? "readonly" : ""}>
        </div>
      </div>`)
    .join("");

  updateButton.hidden = !open;
}

/* ===== LOAD ===== */
function fail(text) {
  detailsContent.textContent = text;
  paymentForm.hidden = true;
}

async function loadSale(user) {
  if (!recordId) return fail("No sales record was selected.");
  try {
    salePath = `${node}/${ownerParam || user.uid}/${recordId}`;
    const snapshot = await get(ref(db, salePath));
    if (!snapshot.exists()) return fail("Sales record not found.");
    currentSale = snapshot.val();
    renderSale(currentSale);
  } catch (error) {
    console.error("Loading details error:", error);
    fail("Unable to load this sales record: " + error.message);
  }
}

onAuthStateChanged(auth, (user) => {
  if (!user) {
    window.location.replace("login.html");
    return;
  }
  loadSale(user);
});

/* ===== UPDATE PAYMENT ===== */
paymentForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!currentSale) return showMessage("Sales record is not ready.");

  const added = [...paymentRows.querySelectorAll(".new-payment")]
    .map((row) => ({
      date: row.querySelector(".pay-date").value.trim(),
      amount: Number(row.querySelector(".pay-amount").value) || 0
    }))
    .filter((item) => item.date || item.amount);

  if (!added.length || added.some((item) => !item.date || item.amount <= 0)) {
    return showMessage("Enter both a date and an amount.");
  }

  updateButton.disabled = true;
  updateButton.textContent = "Updating...";

  try {
    const fresh = (await get(ref(db, salePath))).val(); // latest saved payments
    const newTotal = added.reduce((sum, item) => sum + item.amount, 0);

    if (newTotal > paymentValues(fresh).outstanding + 0.001) {
      showMessage("Payment is more than the outstanding balance.");
      return;
    }

    const installments = [...getInstallments(fresh.payment), ...added];
    const changes = {
      installments,
      remainingPaid: Math.round(
        installments.reduce((sum, item) => sum + Number(item.amount), 0) * 100) / 100,
      paymentDate: added[added.length - 1].date
    };

    await update(ref(db, `${salePath}/payment`), changes);
    currentSale = { ...fresh, payment: { ...fresh.payment, ...changes } };
    renderSale(currentSale);
    showMessage("Payment saved.", true);
  } catch (error) {
    console.error("Payment update error:", error);
    showMessage("Unable to update payment: " + error.message);
  } finally {
    updateButton.disabled = false;
    updateButton.textContent = "Update payment →";
  }
});