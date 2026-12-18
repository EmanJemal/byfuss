import { auth } from "./firebase.js";

import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  updateProfile,
  sendPasswordResetEmail,
  onAuthStateChanged,
  signOut
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

// Display messages
function showMessage(element, message, type = "error") {
  if (!element) return;

  element.textContent = message;
  element.className = `message ${type}`;
}

// Firebase error handling
function friendlyError(error) {
  const errors = {
    "auth/email-already-in-use": "This email is already registered.",
    "auth/invalid-email": "Please enter a valid email.",
    "auth/weak-password": "Your password is too weak.",
    "auth/invalid-credential": "Incorrect email or password.",
    "auth/too-many-requests": "Too many attempts. Try again later.",
    "auth/network-request-failed": "Network error. Check your connection."
  };

  return errors[error.code] || "Something went wrong. Please try again.";
}

// Registration

const registerForm = document.getElementById("registerForm");

if (registerForm) {
  console.log("Registration JavaScript loaded successfully.");

  registerForm.addEventListener("submit", async (e) => {
    e.preventDefault();

    console.log("Registration form submitted.");

    const name = document.getElementById("name").value.trim();
    const email = document.getElementById("email").value.trim();
    const password = document.getElementById("password").value;
    const confirmPassword = document.getElementById("confirmPassword").value;

    const message = document.getElementById("registerMessage");
    const button = document.getElementById("registerButton");

    message.textContent = "";

    if (!name) {
      message.textContent = "Please enter your name.";
      return;
    }

    if (password.length < 8) {
      message.textContent = "Password must be at least 8 characters.";
      return;
    }

    if (password !== confirmPassword) {
      message.textContent = "Passwords do not match.";
      return;
    }

    button.disabled = true;
    button.textContent = "Creating account...";

    try {
      console.log("Connecting to Firebase...");

      const credential = await createUserWithEmailAndPassword(
        auth,
        email,
        password
      );

      await updateProfile(credential.user, {
        displayName: name
      });

      message.className = "message success";
      message.textContent = "Account created successfully!";

      console.log("Account created:", credential.user.uid);

      setTimeout(() => {
        window.location.replace("index.html");
      }, 1000);

    } catch (error) {
      console.error("Firebase registration error:", error);
      console.error("Error code:", error.code);

      message.className = "message error";
      message.textContent =
        error.code + ": " + friendlyError(error);

      button.disabled = false;
      button.textContent = "Create account";
    }
  });
}

// Login
const loginForm = document.getElementById("loginForm");

if (loginForm) {
  loginForm.addEventListener("submit", async (e) => {
    e.preventDefault();

    const email = document.getElementById("email").value.trim();
    const password = document.getElementById("password").value;

    const message = document.getElementById("loginMessage");
    const button = document.getElementById("loginButton");

    button.disabled = true;
    button.textContent = "Signing in...";

    try {
      await signInWithEmailAndPassword(auth, email, password);

      window.location.replace("index.html");

    } catch (error) {
      showMessage(message, friendlyError(error));
      button.disabled = false;
      button.textContent = "Sign in";
    }
  });
}

// Forgot password
const forgotPassword = document.getElementById("forgotPassword");

if (forgotPassword) {
  forgotPassword.addEventListener("click", async (e) => {
    e.preventDefault();

    const email = document.getElementById("email").value.trim();
    const message = document.getElementById("loginMessage");

    if (!email) {
      return showMessage(message, "Enter your email address first.");
    }

    try {
      await sendPasswordResetEmail(auth, email);

      showMessage(
        message,
        "If an account exists for this address, a reset email will be sent.",
        "success"
      );

    } catch (error) {
      if (error.code === "auth/too-many-requests") {
        showMessage(message, friendlyError(error));
      } else {
        showMessage(
          message,
          "If an account exists for this address, a reset email will be sent.",
          "success"
        );
      }
    }
  });
}

// Protect dashboard and redirect authenticated users
onAuthStateChanged(auth, (user) => {
  const isDashboard = window.location.pathname.endsWith("/index.html") ||
                      window.location.pathname.endsWith("/");

  const isLogin = window.location.pathname.endsWith("/login.html");
  const isRegister = window.location.pathname.endsWith("/register.html");

  if (isDashboard && !user) {
    window.location.replace("login.html");
    return;
  }

  if (user && (isLogin || isRegister)) {
    window.location.replace("index.html");
    return;
  }

  if (user && isDashboard) {
    document.getElementById("userName").textContent =
      user.displayName || "User";

    document.getElementById("userEmail").textContent =
      user.email || "";

    document.getElementById("userUID").textContent =
      user.uid;
  }
});

// Logout
const logoutButton = document.getElementById("logoutButton");

if (logoutButton) {
  logoutButton.addEventListener("click", async () => {
    logoutButton.disabled = true;

    try {
      await signOut(auth);
      window.location.replace("login.html");
    } catch (error) {
      alert("Unable to sign out. Please try again.");
      logoutButton.disabled = false;
    }
  });
}



onAuthStateChanged(auth, (user) => {
  const path = window.location.pathname;

  const isDashboard =
    path.endsWith("/index.html") || path.endsWith("/");

  const isLogin = path.endsWith("/login.html");
  const isRegister = path.endsWith("/register.html");

  if (!user && isDashboard) {
    window.location.replace("login.html");
    return;
  }

  if (user && (isLogin || isRegister)) {
    window.location.replace("index.html");
    return;
  }

  if (user && isDashboard) {
    const name = user.displayName || "User";

    document.getElementById("userName").textContent = name;
    document.getElementById("userEmail").textContent = user.email || "";
    document.getElementById("userUID").textContent = user.uid;

    document.getElementById("userAvatar").textContent =
      name.charAt(0).toUpperCase();

    document.getElementById("welcomeName").textContent =
      ", " + name.split(" ")[0] + ".";

    document.getElementById("emailStatus").textContent =
      user.emailVerified ? "Verified" : "Not verified";

    document.getElementById("createdAt").textContent =
      user.metadata.creationTime
        ? new Date(user.metadata.creationTime).toLocaleDateString()
        : "Unavailable";
  }
});
