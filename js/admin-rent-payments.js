import { supabase } from "./supabase.js";
import { requireAdmin } from "./admin-guard.js";

const admin = await requireAdmin();
if (admin) loadLedger().catch(showError);

function setState(text, error = false) {
    const state = document.getElementById("rent-ledger-state");
    state.textContent = text;
    state.style.background = error ? "#fff0ed" : "#f5f8f5";
    state.style.color = error ? "#902f21" : "#52625a";
}

function showError(error) {
    console.error("Rent ledger failed:", error);
    setState("Could not load the ledger. Check that the rent payment migration is applied.", true);
}

async function loadLedger() {
    const { data: payments, error } = await supabase.from("rent_payment_records").select("*").order("created_at", { ascending: false });
    if (error) throw error;
    const tenancyIds = [...new Set((payments || []).map(item => item.tenancy_id))];
    const { data: tenancies, error: tenancyError } = tenancyIds.length
        ? await supabase.from("tenancies").select("id, tenant_id, property_id, unit_id, payment_reference").in("id", tenancyIds)
        : { data: [], error: null };
    if (tenancyError) throw tenancyError;
    const propertyIds = [...new Set((tenancies || []).map(item => item.property_id).filter(Boolean))];
    const unitIds = [...new Set((tenancies || []).map(item => item.unit_id).filter(Boolean))];
    const [propertyResult, unitResult] = await Promise.all([
        propertyIds.length ? supabase.from("properties").select("id, property_name").in("id", propertyIds) : Promise.resolve({ data: [], error: null }),
        unitIds.length ? supabase.from("property_units").select("id, unit_number, unit_address").in("id", unitIds) : Promise.resolve({ data: [], error: null })
    ]);
    if (propertyResult.error) throw propertyResult.error;
    if (unitResult.error) throw unitResult.error;
    renderLedger(payments || [], new Map((tenancies || []).map(item => [item.id, item])), new Map((propertyResult.data || []).map(item => [item.id, item])), new Map((unitResult.data || []).map(item => [item.id, item])));
    setState(`${payments?.length || 0} payment ${payments?.length === 1 ? "record" : "records"}`);
}

function renderLedger(payments, tenancies, properties, units) {
    const list = document.getElementById("rent-ledger-list");
    list.replaceChildren();
    if (!payments.length) { list.textContent = "No rent payment reports yet."; return; }
    for (const payment of payments) {
        const tenancy = tenancies.get(payment.tenancy_id);
        const property = tenancy && properties.get(tenancy.property_id);
        const unit = tenancy && units.get(tenancy.unit_id);
        const card = document.createElement("article"); card.className = "ledger-card";
        const info = document.createElement("div");
        const title = document.createElement("h2"); title.textContent = `${property?.property_name || "Property"} · Unit ${unit?.unit_number || "—"}`;
        const period = document.createElement("p"); period.textContent = `Period: ${new Intl.DateTimeFormat("en-KE", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${payment.billing_period}T00:00:00Z`))}`;
        const amount = document.createElement("p"); amount.textContent = `Amount: KSh ${Number(payment.amount).toLocaleString("en-KE")} · Status: ${payment.payment_status}`;
        const reference = document.createElement("p"); reference.textContent = `LIVIO code: ${tenancy?.payment_reference || "Unavailable"}${payment.transaction_reference ? ` · Receipt: ${payment.transaction_reference}` : ""}`;
        const method = document.createElement("p"); method.textContent = `Method: ${payment.payment_channel}${payment.tenant_note ? ` · Note: ${payment.tenant_note}` : ""}`;
        info.append(title, period, amount, reference, method);
        const controls = document.createElement("div"); controls.className = "ledger-actions";
        const status = document.createElement("select"); status.setAttribute("aria-label", "Payment verification status");
        for (const value of ["submitted", "verified", "rejected", "refunded"]) status.add(new Option(value, value, value === payment.payment_status, value === payment.payment_status));
        const note = document.createElement("input"); note.maxLength = 1000; note.placeholder = "Review note"; note.value = payment.review_note || "";
        const save = document.createElement("button"); save.type = "button"; save.textContent = "Save review";
        save.addEventListener("click", async () => {
            save.disabled = true;
            const nextStatus = status.value;
            const { error } = await supabase.from("rent_payment_records").update({
                payment_status: nextStatus,
                verified_by: nextStatus === "verified" ? admin.user.id : null,
                verified_at: nextStatus === "verified" ? new Date().toISOString() : null,
                review_note: note.value.trim() || null
            }).eq("id", payment.id);
            save.disabled = false;
            if (error) return showError(error);
            payment.payment_status = nextStatus;
            payment.review_note = note.value.trim() || null;
            setState("Payment review saved.");
        });
        controls.append(status, note, save); card.append(info, controls); list.appendChild(card);
    }
}
