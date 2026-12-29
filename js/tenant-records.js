import { supabase } from "./supabase.js";

const view = document.querySelector("[data-tenant-view]")?.dataset.tenantView;
const status = document.getElementById("account-page-message");
const list = document.getElementById("account-record-list");

function showStatus(text, error = false) {
    status.textContent = text;
    status.style.background = error ? "#fff0ed" : "#f5f8f5";
    status.style.color = error ? "#902f21" : "#53615a";
    status.hidden = false;
}

function getFirstValue(record, keys, fallback = "Not provided") {
    for (const key of keys) {
        if (record[key] !== undefined && record[key] !== null && String(record[key]).trim()) {
            return String(record[key]);
        }
    }
    return fallback;
}

function formatLabel(value) {
    return String(value || "Not specified")
        .replaceAll("_", " ")
        .replace(/\b\w/g, letter => letter.toUpperCase());
}

async function loadAssociatedRecords(records) {
    const propertyIds = [...new Set(records.map(record => record.property_id).filter(Boolean))];
    const unitIds = [...new Set(records.map(record => record.unit_id).filter(Boolean))];
    const [propertyResult, unitResult] = await Promise.all([
        propertyIds.length
            ? supabase.from("properties").select("id, property_name, address, town, county, rent_payment_channel, rent_payment_account_name, rent_payment_account_number, rent_payment_instructions").in("id", propertyIds)
            : Promise.resolve({ data: [], error: null }),
        unitIds.length
            ? supabase.from("property_units").select("id, unit_number, unit_address").in("id", unitIds)
            : Promise.resolve({ data: [], error: null })
    ]);

    if (propertyResult.error) throw propertyResult.error;
    if (unitResult.error) throw unitResult.error;

    return {
        properties: new Map((propertyResult.data || []).map(property => [property.id, property])),
        units: new Map((unitResult.data || []).map(unit => [unit.id, unit]))
    };
}

function renderRecords(records, entities) {
    list.replaceChildren();
    if (!records.length) {
        showStatus(view === "tenancy"
            ? "No active tenancy was found for this account."
            : view === "maintenance"
                ? "No maintenance requests are linked to your account."
                : `No ${view} found yet.`);
        return;
    }

    showStatus(`${records.length} ${records.length === 1 ? "record" : "records"}`);
    records.forEach(record => {
        const property = entities.properties.get(record.property_id);
        const unit = entities.units.get(record.unit_id);
        const card = document.createElement("article");
        card.className = "record-card";

        const title = document.createElement("h2");
        title.textContent = property?.property_name ||
            getFirstValue(record, ["title", "subject", "request_title", "issue_title"], formatLabel(view));

        const facts = [];
        if (property) facts.push([property.address, property.town, property.county].filter(Boolean).join(", "));
        if (unit) facts.push(unit.unit_address || `Unit ${unit.unit_number || ""}`.trim());
        facts.push(`Status: ${formatLabel(record.application_status || record.booking_status || record.tenancy_status || record.request_status)}`);
        facts.push(`Date: ${getFirstValue(record, ["preferred_date", "viewing_date", "move_in_date", "start_date", "created_at"])}`);
        if (record.payment_reference) facts.push(`Rent payment code: ${record.payment_reference}`);

        const details = document.createElement("p");
        details.textContent = facts.filter(Boolean).join(" · ");
        card.append(title, details);

        const descriptionText = getFirstValue(record, ["description", "details", "request_description", "issue_description"], "");
        if (descriptionText) {
            const description = document.createElement("p");
            description.textContent = descriptionText;
            card.appendChild(description);
        }
        if (view === "tenancy") {
            const payment = document.createElement("p");
            payment.className = "record-payment-details";
            const channels = { mpesa_paybill: "M-Pesa Paybill", mpesa_till: "M-Pesa Till", bank_transfer: "Bank transfer" };
            payment.textContent = property?.rent_payment_account_number
                ? `Pay to: ${channels[property.rent_payment_channel] || property.rent_payment_channel} · ${property.rent_payment_account_name} · ${property.rent_payment_account_number}. ${property.rent_payment_instructions || "Include your LIVIO payment code as the payment reference."}`
                : "This property has not added its public rent payment account yet.";
            card.appendChild(payment);
        }
        list.appendChild(card);
    });
}

async function loadPage() {
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError) throw authError;
    if (!user) {
        window.location.href = "../login.html";
        return;
    }

    const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("role, account_status")
        .eq("id", user.id)
        .single();
    if (profileError) throw profileError;
    if (profile.account_status !== "active" || ["landlord", "property_manager", "admin"].includes(profile.role)) {
        window.location.href = "../login.html";
        return;
    }

    if (["tenancy", "maintenance"].includes(view)) {
        const { data: hasActiveTenancy, error } = await supabase.rpc("current_user_has_active_tenancy");
        if (error || !hasActiveTenancy) {
            showStatus("This page is available to active LIVIO tenants.", true);
            return;
        }
    }

    const tableByView = {
        applications: ["rental_applications", "applicant_id", "application_status"],
        bookings: ["tenant_viewing_requests", "requester_id", "request_status"],
        tenancy: "tenancies",
        maintenance: ["tenant_maintenance_requests", "tenant_id", "request_status"]
    };
    const config = tableByView[view];
    if (!config) throw new Error("This account page is not configured.");
    const [table, ownerColumn, statusColumn] = typeof config === "string" ? [config, "tenant_id", "tenancy_status"] : config;

    let query = supabase.from(table).select("*").eq(ownerColumn, user.id);
    if (view === "tenancy") query = query.eq("tenancy_status", "active");
    const { data: records, error } = await query.order(view === "bookings" ? "preferred_date" : "created_at", { ascending: false });
    if (error) throw error;

    const entities = await loadAssociatedRecords(records || []);
    renderRecords(records || [], entities);
    if (view === "maintenance") setupMaintenanceForm(user.id);
    if (view === "tenancy") setupTenantPayments(records || [], entities);
}

async function setupTenantPayments(tenancies, entities) {
    const form = document.getElementById("rent-payment-form");
    const history = document.getElementById("rent-payment-history");
    if (!form || !history || !tenancies.length) return;
    const tenancySelect = document.getElementById("rent-payment-tenancy");
    for (const tenancy of tenancies) {
        const property = entities.properties.get(tenancy.property_id);
        const unit = entities.units.get(tenancy.unit_id);
        const unitLabel = unit?.unit_address || `Unit ${unit?.unit_number || ""}`.trim();
        const option = new Option(`${property?.property_name || "Home"} · ${unitLabel} · ${tenancy.payment_reference || "Payment code pending"}`, tenancy.id);
        tenancySelect.add(option);
    }
    document.getElementById("rent-payment-month").value = new Date().toISOString().slice(0, 7);
    form.hidden = false;
    const ids = tenancies.map(item => item.id);
    const { data: payments, error } = await supabase.from("rent_payment_records")
        .select("id, tenancy_id, billing_period, amount, payment_channel, transaction_reference, payment_status, created_at")
        .in("tenancy_id", ids).order("created_at", { ascending: false });
    if (error) throw error;
    history.replaceChildren();
    if (!payments?.length) history.textContent = "No payment reports yet.";
    for (const payment of payments || []) {
        const card = document.createElement("article"); card.className = "record-card";
        const title = document.createElement("h2");
        title.textContent = `${new Intl.DateTimeFormat("en-KE", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${payment.billing_period}T00:00:00Z`))} · KSh ${Number(payment.amount).toLocaleString("en-KE")}`;
        const details = document.createElement("p");
        details.textContent = `${formatLabel(payment.payment_status)} · ${formatLabel(payment.payment_channel)}${payment.transaction_reference ? ` · Receipt ${payment.transaction_reference}` : ""}`;
        card.append(title, details); history.appendChild(card);
    }
    form.addEventListener("submit", async event => {
        event.preventDefault();
        const button = form.querySelector("button[type=submit]");
        const result = document.getElementById("rent-payment-result");
        button.disabled = true;
        try {
            const { error: insertError } = await supabase.from("rent_payment_records").insert({
                tenancy_id: tenancySelect.value,
                billing_period: `${document.getElementById("rent-payment-month").value}-01`,
                amount: Number(document.getElementById("rent-payment-amount").value),
                payment_channel: document.getElementById("rent-payment-channel").value,
                transaction_reference: document.getElementById("rent-payment-reference").value.trim() || null,
                tenant_note: document.getElementById("rent-payment-note").value.trim() || null
            });
            if (insertError) throw insertError;
            result.textContent = "Payment report submitted. It remains unverified until LIVIO confirms the transaction.";
            form.reset();
            window.setTimeout(() => window.location.reload(), 1000);
        } catch (error) {
            console.error("Rent payment report failed:", error);
            result.textContent = "We could not submit this payment report. Check the amount and receipt reference, then try again.";
        } finally { button.disabled = false; }
    });
}

async function setupMaintenanceForm(userId) {
    const form = document.getElementById("maintenance-request-form");
    if (!form) return;
    const { data: tenancies, error } = await supabase.from("tenancies")
        .select("property_id, unit_id, properties(property_name), property_units(unit_number, unit_address)")
        .eq("tenant_id", userId).eq("tenancy_status", "active");
    if (error) throw error;
    const select = document.getElementById("maintenance-unit");
    (tenancies || []).forEach(tenancy => {
        const option = document.createElement("option");
        option.value = JSON.stringify({ propertyId: tenancy.property_id, unitId: tenancy.unit_id });
        option.textContent = `${tenancy.properties?.property_name || "Property"} · ${tenancy.property_units?.unit_address || `Unit ${tenancy.property_units?.unit_number || ""}`}`;
        select.appendChild(option);
    });
    form.hidden = !(tenancies || []).length;
    form.addEventListener("submit", async event => {
        event.preventDefault();
        const result = document.getElementById("maintenance-form-result");
        const button = form.querySelector("button[type=submit]");
        button.disabled = true;
        try {
            const { propertyId, unitId } = JSON.parse(select.value);
            const { error: insertError } = await supabase.from("tenant_maintenance_requests").insert({
                tenant_id: userId, property_id: propertyId, unit_id: unitId,
                title: document.getElementById("maintenance-title").value.trim(),
                description: document.getElementById("maintenance-description").value.trim(),
                urgency: document.getElementById("maintenance-urgency").value
            });
            if (insertError) throw insertError;
            result.textContent = "Maintenance request sent.";
            form.reset();
            window.setTimeout(() => window.location.reload(), 700);
        } catch (error) {
            console.error("Maintenance request failed:", error);
            result.textContent = "We could not submit this request. Please try again.";
        } finally { button.disabled = false; }
    });
}

loadPage().catch(error => {
    console.error("Tenant account page loading failed:", error);
    showStatus("We could not load this page right now. Please try again later.", true);
});
