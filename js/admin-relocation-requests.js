import { supabase } from "./supabase.js";

const rows = document.getElementById("relocation-request-rows");
const message = document.getElementById("relocation-admin-message");
const statuses = ["requested", "quoted", "confirmed", "in_progress", "completed", "cancelled"];

function cell(text) {
    const element = document.createElement("td");
    element.textContent = text || "Not provided";
    return element;
}

function label(value) {
    return String(value || "").replaceAll("_", " ").replace(/\b\w/g, letter => letter.toUpperCase());
}

async function saveStatus(requestId, status, button) {
    button.disabled = true;
    button.textContent = "Saving…";

    let error = null;
    try {
        ({ error } = await supabase
            .from("relocation_requests")
            .update({ request_status: status })
            .eq("id", requestId));
    } catch (requestError) {
        error = requestError;
    }

    button.disabled = false;
    button.textContent = "Update";

    if (error) {
        message.textContent = `Could not update request: ${error.message}`;
        return;
    }

    message.textContent = "Moving request status updated.";
}

export async function loadRelocationRequests() {
    const { data: requests, error } = await supabase
        .from("relocation_requests")
        .select("id, tenant_id, service_type, from_address, destination_address, preferred_move_date, contact_phone, item_summary, request_status, created_at")
        .order("created_at", { ascending: false });

    if (error) {
        message.textContent = `Could not load moving requests: ${error.message}`;
        return;
    }

    if (!requests?.length) {
        message.textContent = "There are no moving requests yet.";
        return;
    }

    const tenantIds = [...new Set(requests.map(request => request.tenant_id))];
    const { data: profiles, error: profilesError } = await supabase
        .from("profiles")
        .select("id, full_name, phone")
        .in("id", tenantIds);

    if (profilesError) {
        message.textContent = `Could not load tenant contact details: ${profilesError.message}`;
        return;
    }

    const profileById = new Map((profiles || []).map(profile => [profile.id, profile]));
    rows.replaceChildren();

    requests.forEach(request => {
        const profile = profileById.get(request.tenant_id);
        const row = document.createElement("tr");

        const tenantCell = document.createElement("td");
        tenantCell.textContent = profile?.full_name || "LIVIO tenant";
        const phone = document.createElement("p");
        phone.textContent = request.contact_phone || profile?.phone || "No phone provided";
        tenantCell.appendChild(phone);

        const moveCell = document.createElement("td");
        moveCell.textContent = label(request.service_type);
        if (request.item_summary) {
            const summary = document.createElement("p");
            summary.textContent = request.item_summary;
            moveCell.appendChild(summary);
        }

        const dateCell = cell(request.preferred_move_date);
        const fromCell = cell(request.from_address);
        const toCell = cell(request.destination_address);

        const progressCell = document.createElement("td");
        const control = document.createElement("div");
        control.className = "relocation-admin-control";
        const select = document.createElement("select");
        select.setAttribute("aria-label", `Status for ${profile?.full_name || "tenant"} moving request`);
        statuses.forEach(status => {
            const option = document.createElement("option");
            option.value = status;
            option.textContent = label(status);
            select.appendChild(option);
        });
        select.value = request.request_status;
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = "Update";
        button.addEventListener("click", () => saveStatus(request.id, select.value, button));
        control.append(select, button);
        progressCell.appendChild(control);

        row.append(tenantCell, moveCell, fromCell, toCell, dateCell, progressCell);
        rows.appendChild(row);
    });

    message.textContent = `${requests.length} moving ${requests.length === 1 ? "request" : "requests"}.`;
}
