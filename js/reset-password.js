import { supabase } from "./supabase.js";

const form = document.getElementById("reset-password-form");
const linkStatus = document.getElementById("reset-link-status");
const message = document.getElementById("reset-password-message");
const button = document.getElementById("reset-password-button");
let recoverySessionReady = false;

function showResetForm() {
    recoverySessionReady = true;
    form.hidden = false;
    linkStatus.textContent = "Your reset link is valid. Choose a new password.";
}

const { data: { session }, error: sessionError } = await supabase.auth.getSession();
if (session) {
    showResetForm();
} else {
    linkStatus.textContent = sessionError
        ? "We could not verify this reset link. Request a new one and try again."
        : "This reset link is invalid or has expired. Request a new link to continue.";
}

supabase.auth.onAuthStateChange(event => {
    if (event === "PASSWORD_RECOVERY") showResetForm();
});

form.addEventListener("submit", async event => {
    event.preventDefault();
    if (!recoverySessionReady) return;
    const password = document.getElementById("new-password").value;
    const confirmation = document.getElementById("confirm-password").value;
    if (password.length < 8) {
        message.textContent = "Use at least 8 characters for your password.";
        return;
    }
    if (password !== confirmation) {
        message.textContent = "The passwords do not match.";
        return;
    }

    button.disabled = true;
    button.textContent = "Updating…";
    const { error } = await supabase.auth.updateUser({ password });
    if (error) {
        console.error("Password update failed:", error);
        message.textContent = "We could not update your password. The reset link may have expired; request another one and try again.";
        button.disabled = false;
        button.textContent = "Update password";
        return;
    }

    message.textContent = "Password updated. Taking you to sign in…";
    await supabase.auth.signOut();
    window.setTimeout(() => { window.location.href = "login.html"; }, 1200);
});
