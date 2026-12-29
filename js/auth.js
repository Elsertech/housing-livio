
import { supabase } from "./supabase.js";

// REGISTER
const registerForm = document.getElementById("register-form");

if (registerForm) {
    registerForm.addEventListener("submit", async (event) => {
        event.preventDefault();

        const fullName = document.getElementById("full_name").value.trim();
        const email = document.getElementById("email").value.trim();
        const phone = document.getElementById("phone").value.trim();
        const password = document.getElementById("password").value;
        const role = document.getElementById("role").value;

        const message = document.getElementById("auth-message");
        message.textContent = "Creating your account...";

        if (!["user", "landlord"].includes(role)) {
            message.textContent = "Invalid account type.";
            return;
        }

        const { data, error } = await supabase.auth.signUp({
            email,
            password,
            options: {
                data: {
                    full_name: fullName,
                    phone: phone,
                    role: role
                }
            }
        });

        if (error) {
            message.textContent = error.message;
            return;
        }

        message.textContent = data.session
            ? "Registration successful! Redirecting..."
            : "Account created. Check your email to confirm your account.";

        if (data.session) {
            window.location.href = "login.html";
        }
    });
}

// LOGIN
const loginForm = document.getElementById("login-form");
const forgotPasswordLink = document.getElementById("forgot-password-link");

if (loginForm && forgotPasswordLink) {
    const emailInput = document.getElementById("email");
    const updateResetLink = () => {
        const target = new URL("forgot-password.html", window.location.href);
        if (emailInput.value.trim()) target.searchParams.set("email", emailInput.value.trim());
        forgotPasswordLink.href = target.href;
    };
    emailInput.addEventListener("input", updateResetLink);
    updateResetLink();
}

// REQUEST PASSWORD RESET
const forgotPasswordForm = document.getElementById("forgot-password-form");

if (forgotPasswordForm) {
    forgotPasswordForm.addEventListener("submit", async event => {
        event.preventDefault();
        const email = document.getElementById("reset-email").value.trim();
        const message = document.getElementById("auth-message");
        const button = forgotPasswordForm.querySelector("button[type=submit]");
        button.disabled = true;
        message.textContent = "Sending reset link…";

        const redirectTo = new URL("reset-password.html", window.location.href).href;
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo });
        button.disabled = false;

        if (error) {
            console.error("Password reset request failed:", error);
            message.textContent = "We could not send a reset link right now. Check the email address and try again.";
            return;
        }

        message.textContent = "If an account exists for this email, a password reset link is on its way. Check your inbox and spam folder.";
    });
}

if (loginForm) {
    loginForm.addEventListener("submit", async (event) => {
        event.preventDefault();

        const email = document.getElementById("email").value.trim();
        const password = document.getElementById("password").value;
        const message = document.getElementById("auth-message");

        message.textContent = "Signing in...";

        const { data, error } = await supabase.auth.signInWithPassword({
            email,
            password
        });

        if (error) {
            message.textContent = error.message;
            return;
        }

        const { data: profile, error: profileError } = await supabase
            .from("profiles")
            .select("role, account_status")
            .eq("id", data.user.id)
            .single();

        if (profileError || !profile) {
            message.textContent = "Unable to load your LIVIO profile.";
            return;
        }

        if (profile.account_status !== "active") {
            await supabase.auth.signOut();
            message.textContent = "Your account is not active. Please contact LIVIO support.";
            return;
        }

        const dashboards = {
            landlord: "dashboards/landlord.html",
            property_manager: "dashboards/property-manager.html",
            admin: "dashboards/admin.html"
        };

        if (dashboards[profile.role]) {
            window.location.href = dashboards[profile.role];
            return;
        }

        const requestedNext = new URLSearchParams(window.location.search).get("next");
        if (requestedNext) {
            try {
                const safeNext = new URL(requestedNext, window.location.origin);
                if (safeNext.origin === window.location.origin && safeNext.pathname.startsWith("/")) {
                    window.location.href = `${safeNext.pathname}${safeNext.search}${safeNext.hash}`;
                    return;
                }
            } catch { /* Ignore malformed redirect values and use the role default. */ }
        }

        const { data: hasActiveTenancy, error: tenancyError } =
            await supabase.rpc("current_user_has_active_tenancy");

        if (tenancyError) {
            message.textContent =
                "We could not confirm tenant access. Please open your home listings, or try signing in again.";
            window.setTimeout(() => {
                window.location.href = "properties.html";
            }, 1200);
            return;
        }

        window.location.href = hasActiveTenancy
            ? "dashboards/tenant.html"
            : "properties.html";
    });
}
