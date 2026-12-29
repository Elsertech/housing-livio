import { supabase } from "./supabase.js";

const form = document.getElementById("relocation-form");
const destinationSelect = document.getElementById("destination-unit");
const manualDestinationField = document.getElementById("manual-destination-field");
const manualDestinationInput = document.getElementById("manual-destination");
const destinationPreview = document.getElementById("destination-address-preview");
const message = document.getElementById("move-message");
const submitButton = document.getElementById("move-submit");
const historyMessage = document.getElementById("move-history-message");
const requestList = document.getElementById("move-request-list");

function showMessage(text, isError = false) {
    message.textContent = text;
    message.classList.toggle("error", isError);
    message.hidden = false;
}

function getSelectedDestination() {
    const option = destinationSelect.selectedOptions[0];
    if (!option || !option.value) return null;

    if (option.value === "manual") {
        const address = manualDestinationInput.value.trim();
        return address
            ? { address, propertyId: null, unitId: null }
            : null;
    }

    return {
        address: option.dataset.address || option.textContent,
        propertyId: option.dataset.propertyId || null,
        unitId: option.value
    };
}

function updateDestination() {
    const isManual = destinationSelect.value === "manual";
    manualDestinationField.hidden = !isManual;
    manualDestinationInput.required = isManual;

    const destination = getSelectedDestination();
    destinationPreview.textContent = destination
        ? `Unit address: ${destination.address}`
        : isManual
            ? "Enter the full address for your destination."
            : "Choose a listed home to see its unique unit address.";
}

function makeOption(value, label, attributes = {}) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    Object.entries(attributes).forEach(([name, value]) => {
        option.dataset[name] = value;
    });
    return option;
}

async function loadMyRequests(tenantId) {
    const { data: requests, error } = await supabase
        .from("relocation_requests")
        .select("service_type, from_address, destination_address, preferred_move_date, request_status, created_at")
        .eq("tenant_id", tenantId)
        .order("created_at", { ascending: false });

    requestList.replaceChildren();

    if (error) {
        historyMessage.textContent = "Your requests could not be loaded right now.";
        return;
    }

    if (!requests?.length) {
        historyMessage.textContent = "You have not sent a moving request yet.";
        return;
    }

    historyMessage.textContent = `${requests.length} ${requests.length === 1 ? "request" : "requests"}`;
    requests.forEach(request => {
        const item = document.createElement("article");
        item.className = "move-request-item";
        const heading = document.createElement("strong");
        heading.textContent = `${request.service_type.replaceAll("_", " ")} · ${request.request_status.replaceAll("_", " ")}`;
        const route = document.createElement("p");
        route.textContent = `From: ${request.from_address} → To: ${request.destination_address}`;
        const date = document.createElement("p");
        date.textContent = `Preferred date: ${request.preferred_move_date}`;
        item.append(heading, route, date);
        requestList.appendChild(item);
    });
}

async function loadDestinations() {
    const { data: properties, error: propertiesError } = await supabase
        .from("properties")
        .select("id, property_name, address, town, county")
        .eq("status", "published")
        .eq("verification_status", "verified");

    if (propertiesError) throw propertiesError;

    const propertyById = new Map((properties || []).map(property => [property.id, property]));
    const propertyIds = [...propertyById.keys()];
    let units = [];

    if (propertyIds.length) {
        const { data, error } = await supabase
            .from("property_units")
            .select("id, property_id, unit_number, unit_type, unit_address")
            .in("property_id", propertyIds)
            .eq("availability_status", "available")
            .order("unit_number", { ascending: true });

        if (error) throw error;
        units = data || [];
    }

    destinationSelect.replaceChildren(
        makeOption("", "Choose a verified available home")
    );

    units.forEach(unit => {
        const property = propertyById.get(unit.property_id);
        if (!property) return;

        const fallbackAddress = [
            `Unit ${unit.unit_number || ""}`,
            property.address,
            property.town,
            property.county,
            "Kenya"
        ].filter(Boolean).join(", ");
        const address = unit.unit_address || fallbackAddress;
        const label = `${property.property_name || "Verified home"} — ${address}`;

        destinationSelect.appendChild(makeOption(unit.id, label, {
            address,
            propertyId: unit.property_id
        }));
    });

    destinationSelect.appendChild(
        makeOption("manual", "I have another destination address")
    );

    const propertyId = new URLSearchParams(window.location.search).get("property_id");
    if (propertyId) {
        const matchingUnit = units.find(unit => unit.property_id === propertyId);
        if (matchingUnit) destinationSelect.value = matchingUnit.id;
    }

    updateDestination();
}

async function initializeRelocation() {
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
    if (profile.account_status !== "active") {
        window.location.href = "../login.html";
        return;
    }

    const { data: hasActiveTenancy, error: tenancyError } =
        await supabase.rpc("current_user_has_active_tenancy");

    if (tenancyError || !hasActiveTenancy) {
        window.location.href = "../login.html";
        return;
    }

    const today = new Date();
    const localDate = new Date(today.getTime() - today.getTimezoneOffset() * 60000)
        .toISOString().slice(0, 10);
    document.getElementById("move-date").min = localDate;

    await loadDestinations();
    await loadMyRequests(user.id);

    form.addEventListener("submit", async event => {
        event.preventDefault();
        message.hidden = true;

        if (!form.reportValidity()) return;

        const destination = getSelectedDestination();
        if (!destination) {
            showMessage("Enter or select a destination address to continue.", true);
            return;
        }

        const serviceType = form.querySelector('input[name="service-type"]:checked')?.value;
        submitButton.disabled = true;
        submitButton.textContent = "Sending your request…";

        let requestError = null;

        try {
            const { error } = await supabase
                .from("relocation_requests")
                .insert({
                    tenant_id: user.id,
                    service_type: serviceType,
                    from_address: document.getElementById("from-address").value.trim(),
                    destination_property_id: destination.propertyId,
                    destination_unit_id: destination.unitId,
                    destination_address: destination.address,
                    preferred_move_date: document.getElementById("move-date").value,
                    contact_phone: document.getElementById("contact-phone").value.trim(),
                    item_summary: document.getElementById("item-summary").value.trim() || null
                });
            requestError = error;
        } catch (error) {
            requestError = error;
        }

        submitButton.disabled = false;
        submitButton.innerHTML = '<i class="fa-solid fa-paper-plane" aria-hidden="true"></i> Request a moving quote';

        if (requestError) {
            console.error("Moving service request failed:", requestError);
            showMessage("We could not send your moving request. Please try again.", true);
            return;
        }

        form.reset();
        destinationSelect.value = "";
        updateDestination();
        await loadMyRequests(user.id);
        showMessage("Your moving quote request was sent. The LIVIO team will follow up to discuss availability and pricing.");
    });

    destinationSelect.addEventListener("change", updateDestination);
    manualDestinationInput.addEventListener("input", updateDestination);
}

initializeRelocation().catch(error => {
    console.error("Moving services could not load:", error);
    showMessage("Moving services are temporarily unavailable. Please try again later.", true);
});
