import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getDatabase } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";
import { forceWebSockets } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";

const firebaseConfig = {
  apiKey: "AIzaSyBg0CwnjSimN517qJrtqytJZP-0rJk987U",
  authDomain: "byfuform.firebaseapp.com",
  databaseURL: "https://byfuform-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "byfuform",
  storageBucket: "byfuform.firebasestorage.app",
  messagingSenderId: "864589674643",
  appId: "1:864589674643:web:6ad89d06f9335384c0f566",
  measurementId: "G-TFP62X55PY"
};

const app = initializeApp(firebaseConfig);
forceWebSockets();
export const auth = getAuth(app);
export const db = getDatabase(app);
