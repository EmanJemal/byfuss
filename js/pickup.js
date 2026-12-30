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