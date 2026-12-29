import { supabase } from "./supabase.js";
import { requireAdmin } from "./admin-guard.js";

const admin = await requireAdmin();
if (admin) loadApprovedApplications().catch(showError);

function setState(message, error = false) {
    const state = document.getElementById("onboarding-state");
    state.textContent = message;
    state.style.background = error ? "#fff0ed" : "#f5f8f5";
    state.style.color = error ? "#902f21" : "#52625a";
}

function showError(error) {
    console.error("Tenant onboarding failed:", error);
    setState("Could not load approved applications. Check database access and the tenancy onboarding migration.", true);
}

async function loadApprovedApplications() {
    const { data: applications, error } = await supabase.from("rental_applications")
        .select("id, applicant_id, property_id, unit_id, created_at")
        .eq("application_status", "approved").order("created_at", { ascending: true });
    if (error) throw error;
    const candidates = applications || [];
    const userIds = [...new Set(candidates.map(item => item.applicant_id))];
    const propertyIds = [...new Set(candidates.map(item => item.property_id))];
    const unitIds = [...new Set(candidates.map(item => item.unit_id))];
    const [profilesResult, propertiesResult, unitsResult] = await Promise.all([
        userIds.length ? supabase.from("profiles").select("id, full_name, role, account_status").in("id", userIds) : Promise.resolve({ data: [], error: null }),
        propertyIds.length ? supabase.from("properties").select("id, property_name, status, verification_status, rent_payment_account_number").in("id", propertyIds) : Promise.resolve({ data: [], error: null }),
        unitIds.length ? supabase.from("property_units").select("id, property_id, unit_number, unit_address, rent_amount, availability_status").in("id", unitIds) : Promise.resolve({ data: [], error: null })
    ]);
    for (const result of [profilesResult, propertiesResult, unitsResult]) if (result.error) throw result.error;
    const profiles = new Map((profilesResult.data || []).map(item => [item.id, item]));
    const properties = new Map((propertiesResult.data || []).map(item => [item.id, item]));
    const units = new Map((unitsResult.data || []).map(item => [item.id, item]));
    const available = candidates.filter(application => {
        const profile = profiles.get(application.applicant_id);
        const property = properties.get(application.property_id);
        const unit = units.get(application.unit_id);
        return profile?.account_status === "active" && ["user", "tenant"].includes(profile.role)
            && property?.status === "published" && property?.verification_status === "verified"
            && Boolean(property?.rent_payment_account_number)
            && unit?.availability_status === "available" && unit?.property_id === application.property_id;
    });
    renderApplications(available, profiles, properties, units);
    setState(`${available.length} approved ${available.length === 1 ? "application is" : "applications are"} ready for tenancy activation.`);
    if (candidates.length > available.length) {
        const note = document.createElement("p");
        note.className = "onboard-note";
        note.textContent = `${candidates.length - available.length} approved application(s) need an active user account, an available unit, or property payment account details before activation.`;
        document.getElementById("approved-application-list").before(note);
    }
}

function renderApplications(applications, profiles, properties, units) {
    const list = document.getElementById("approved-application-list");
    list.replaceChildren();
    if (!applications.length) { list.textContent = "No approved applications are ready to activate. Approve an application in Housing Requests after the applicant has registered."; return; }
    for (const application of applications) {
        const profile = profiles.get(application.applicant_id);
        const property = properties.get(application.property_id);
        const unit = units.get(application.unit_id);
        const card = document.createElement("article"); card.className = "application-card";
        const title = document.createElement("h2"); title.textContent = `${profile.full_name || "LIVIO user"} · ${property.property_name || "Property"}`;
        const details = document.createElement("p"); details.textContent = `${unit.unit_address || `Unit ${unit.unit_number}`} · KSh ${Number(unit.rent_amount).toLocaleString("en-KE")} per month`;
        const account = document.createElement("p"); account.textContent = `Public property payment account: ${property.rent_payment_account_number}`;
        const form = document.createElement("form"); form.className = "tenancy-form";
        const startLabel = document.createElement("label"); startLabel.textContent = "Tenancy starts";
        const start = document.createElement("input"); start.type = "date"; start.required = true; start.value = new Date().toISOString().slice(0, 10); startLabel.appendChild(start);
        const depositLabel = document.createElement("label"); depositLabel.textContent = "Security deposit (KSh)";
        const deposit = document.createElement("input"); deposit.type = "number"; deposit.min = "0"; deposit.step = "0.01"; deposit.value = "0"; deposit.required = true; depositLabel.appendChild(deposit);
        const dueLabel = document.createElement("label"); dueLabel.textContent = "Rent due day";
        const due = document.createElement("input"); due.type = "number"; due.min = "1"; due.max = "28"; due.value = "1"; due.required = true; dueLabel.appendChild(due);
        const submit = document.createElement("button"); submit.type = "submit"; submit.textContent = "Activate tenancy";
        const result = document.createElement("p"); result.className = "activation-result"; result.setAttribute("role", "status"); result.setAttribute("aria-live", "polite");
        form.append(startLabel, depositLabel, dueLabel, submit);
        form.addEventListener("submit", async event => {
            event.preventDefault(); submit.disabled = true;
            try {
                const { data, error } = await supabase.rpc("admin_activate_approved_tenancy", {
                    p_applicant_id: application.applicant_id,
                    p_property_id: application.property_id,
                    p_unit_id: application.unit_id,
                    p_start_date: start.value,
                    p_security_deposit: Number(deposit.value),
                    p_rent_due_day: Number(due.value)
                });
                if (error) throw error;
                result.textContent = `Tenancy active. Tenant payment code: ${data.payment_reference}`;
                submit.textContent = "Activated";
                form.querySelectorAll("input").forEach(input => { input.disabled = true; });
                submit.disabled = true;
            } catch (error) {
                console.error("Tenancy activation failed:", error);
                result.textContent = error.message || "Could not activate this tenancy.";
                submit.disabled = false;
            }
        });
        card.append(title, details, account, form, result); list.appendChild(card);
    }
}
