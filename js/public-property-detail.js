import { supabase } from "./supabase.js";
import { isPropertySaved, toggleSavedProperty } from "./saved-properties.js";

const PHOTO_BUCKET = "property-unit-photos";

function setText(id, value, fallback = "Not provided") {
    const element = document.getElementById(id);
    if (element) element.textContent = value === null || value === undefined || value === "" ? fallback : value;
}

function safeHttpUrl(value) {
    try {
        const url = new URL(value);
        return ["http:", "https:"].includes(url.protocol) ? url.href : null;
    } catch {
        return null;
    }
}

function showMessage(message) {
    const element = document.getElementById("public-property-message");
    element.textContent = message;
    element.hidden = false;
}

function formatRent(amount) {
    return new Intl.NumberFormat("en-KE", { maximumFractionDigits: 0 })
        .format(Number(amount || 0));
}

async function loadPublicProperty() {
    const propertyId = new URLSearchParams(window.location.search).get("id");

    if (!propertyId) {
        showMessage("This property link is missing its listing ID.");
        return;
    }

    const { data: property, error } = await supabase
        .from("properties")
        .select("id, property_name, property_type, property_category, total_floors, total_units, map_link, nearby_facilities, description, address, county, town, location_details, rent_payment_channel, rent_payment_account_name, rent_payment_account_number, rent_payment_instructions, status, verification_status")
        .eq("id", propertyId)
        .eq("status", "published")
        .eq("verification_status", "verified")
        .maybeSingle();

    if (error) throw error;
    if (!property) {
        showMessage("This verified property listing is unavailable.");
        return;
    }

    const { data: units, error: unitsError } = await supabase
        .from("property_units")
        .select("id, unit_number, unit_address, unit_type, rent_amount, bedrooms, bathrooms, description")
        .eq("property_id", property.id)
        .eq("availability_status", "available")
        .order("unit_number", { ascending: true });

    if (unitsError) throw unitsError;

    const { data: cover, error: coverError } = await supabase
        .from("property_images")
        .select("storage_path")
        .eq("property_id", property.id)
        .eq("is_cover", true)
        .maybeSingle();

    if (coverError) throw coverError;

    const content = document.getElementById("public-property-content");
    const message = document.getElementById("public-property-message");
    content.hidden = false;
    message.hidden = true;

    setText("public-property-name", property.property_name, "Rental property");
    setText("public-property-category", property.property_category || property.property_type, "Verified property");
    setText("public-property-type", property.property_type);
    setText("public-property-floors", property.total_floors);
    setText("public-property-total-units", property.total_units);
    setText("public-property-available-units", units?.length || 0, "0");
    setText("public-property-description", property.description);
    setText("public-property-nearby", property.nearby_facilities);
    setText("public-property-location", [property.address || property.location_details, property.town, property.county].filter(Boolean).join(" · "), "Location not provided");
    const paymentLabels = { mpesa_paybill: "M-Pesa Paybill", mpesa_till: "M-Pesa Till", bank_transfer: "Bank transfer" };
    const paymentSummary = document.getElementById("public-rent-payment-account");
    paymentSummary.textContent = property.rent_payment_channel && property.rent_payment_account_name && property.rent_payment_account_number
        ? `${paymentLabels[property.rent_payment_channel] || property.rent_payment_channel} · ${property.rent_payment_account_name} · ${property.rent_payment_account_number}`
        : "The property owner has not added public payment details yet.";
    const paymentInstructions = document.getElementById("public-rent-payment-instructions");
    paymentInstructions.textContent = property.rent_payment_instructions || "Use the unique LIVIO code on your tenancy page as the payment reference.";
    const displayName = property.property_name || "Verified Home";
    document.title = `${displayName} | LIVIO Residences`;
    document.getElementById("public-property-cover").setAttribute(
        "aria-label",
        `${displayName} cover photo`
    );

    const availableUnits = units || [];
    const unitCount = availableUnits.length;
    setText(
        "public-property-unit-count",
        `${unitCount} ${unitCount === 1 ? "unit" : "units"} available`,
        "0 units available"
    );
    setText(
        "public-property-availability-label",
        unitCount ? `${unitCount} ${unitCount === 1 ? "home" : "homes"} available` : "No homes available right now",
        "No homes available right now"
    );
    const startingRent = unitCount
        ? Math.min(...availableUnits.map(unit => Number(unit.rent_amount)).filter(Number.isFinite))
        : null;
    setText(
        "public-property-starting-rent",
        startingRent === null || !Number.isFinite(startingRent)
            ? "Not listed"
            : `KSh ${formatRent(startingRent)} / month`,
        "Not listed"
    );

    const saveButton = document.getElementById("save-public-property");
    const updateSaveButton = () => {
        const saved = isPropertySaved(property.id);
        saveButton.setAttribute("aria-pressed", String(saved));
        saveButton.setAttribute(
            "aria-label",
            saved
                ? `Remove ${displayName} from saved homes`
                : `Save ${displayName}`
        );
        saveButton.textContent = saved ? "♥ Saved" : "♡ Save home";
    };

    updateSaveButton();
    saveButton.addEventListener("click", () => {
        toggleSavedProperty(property.id);
    });
    window.addEventListener("livio:saved-properties-changed", updateSaveButton);
    window.addEventListener("storage", updateSaveButton);

    const shareButton = document.getElementById("share-public-property");
    shareButton.addEventListener("click", async () => {
        const shareData = {
            title: property.property_name || "Verified home on LIVIO",
            text: "Take a look at this LIVIO verified home.",
            url: window.location.href
        };

        try {
            if (navigator.share) {
                await navigator.share(shareData);
            } else if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(shareData.url);
                shareButton.textContent = "✓ Link copied";
                window.setTimeout(() => {
                    shareButton.textContent = "↗ Share";
                }, 1800);
            } else {
                shareButton.textContent = "Copy link from address bar";
            }
        } catch (error) {
            if (error?.name !== "AbortError") {
                console.error("Property sharing failed:", error);
            }
        }
    });

    const mapUrl = safeHttpUrl(property.map_link);
    const mapLink = document.getElementById("public-property-map");
    if (mapUrl) {
        mapLink.href = mapUrl;
        mapLink.hidden = false;
    }

    const planMoveLink = document.getElementById("plan-move-link");
    planMoveLink.href = `../tenant/relocation.html?property_id=${encodeURIComponent(property.id)}`;
    planMoveLink.hidden = false;

    if (cover?.storage_path) {
        const { data: signed, error: signedError } = await supabase.storage
            .from(PHOTO_BUCKET)
            .createSignedUrl(cover.storage_path, 3600);
        if (!signedError && signed?.signedUrl) {
            document.getElementById("public-property-cover").style.backgroundImage = `url(${JSON.stringify(signed.signedUrl)})`;
        }
    }

    const unitContainer = document.getElementById("public-property-units");
    if (!availableUnits.length) {
        unitContainer.textContent = "There are no homes available here right now. Please check back soon.";
        return;
    }

    availableUnits.forEach(unit => {
        const card = document.createElement("article");
        card.className = "public-unit";
        const title = document.createElement("h3");
        title.textContent = unit.unit_number ? `Unit ${unit.unit_number}` : (unit.unit_type || "Available unit");
        const details = document.createElement("p");
        details.textContent = [
            unit.unit_type,
            unit.bedrooms === null || unit.bedrooms === undefined ? null : `${unit.bedrooms} bedrooms`,
            unit.bathrooms === null || unit.bathrooms === undefined ? null : `${unit.bathrooms} bathrooms`,
            unit.description
        ].filter(Boolean).join(" · ");
        const address = document.createElement("p");
        address.className = "public-unit-address";
        address.textContent = unit.unit_address || "Unit address not provided";
        const rent = document.createElement("strong");
        rent.textContent = `KSh ${formatRent(unit.rent_amount)} / month`;
        const actions = document.createElement("div");
        actions.className = "unit-request-actions";
        for (const [kind, label] of [["viewing", "Request a viewing"], ["application", "Apply for this home"]]) {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "unit-request-button";
            button.textContent = label;
            button.addEventListener("click", () => openHousingRequest(kind, property.id, unit));
            actions.appendChild(button);
        }
        card.append(title, details, address, rent, actions);
        unitContainer.appendChild(card);
    });
}

async function openHousingRequest(kind, propertyId, unit) {
    const dialog = document.getElementById("housing-request-dialog");
    const form = document.getElementById("housing-request-form");
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
        const next = `${window.location.pathname}${window.location.search}`;
        window.location.href = `../login.html?next=${encodeURIComponent(next)}`;
        return;
    }
    const { data: profile, error } = await supabase.from("profiles").select("role, account_status").eq("id", user.id).single();
    if (error) throw error;
    if (profile.account_status !== "active" || !["user", "tenant"].includes(profile.role)) {
        showMessage("An active user account is required to request a viewing or apply.");
        return;
    }
    document.getElementById("housing-request-type").value = kind;
    document.getElementById("housing-request-property").value = propertyId;
    document.getElementById("housing-request-unit").value = unit.id;
    document.getElementById("housing-request-title").textContent = kind === "viewing" ? "Request a viewing" : "Apply for this home";
    document.getElementById("housing-request-date-field").hidden = kind !== "viewing";
    document.getElementById("housing-request-date").min = new Date().toISOString().slice(0, 10);
    document.getElementById("housing-request-message-label").textContent = kind === "viewing" ? "Note (optional)" : "Message to the landlord (optional)";
    document.getElementById("housing-request-result").textContent = "";
    dialog.showModal();
    form.onsubmit = async event => {
        event.preventDefault();
        const submit = form.querySelector("[type=submit]");
        submit.disabled = true;
        try {
            const message = document.getElementById("housing-request-message").value.trim() || null;
            const isViewing = kind === "viewing";
            const payload = isViewing
                ? { requester_id: user.id, property_id: propertyId, unit_id: unit.id, preferred_date: document.getElementById("housing-request-date").value, note: message }
                : { applicant_id: user.id, property_id: propertyId, unit_id: unit.id, applicant_message: message };
            const { error: insertError } = await supabase.from(isViewing ? "tenant_viewing_requests" : "rental_applications").insert(payload);
            if (insertError) throw insertError;
            document.getElementById("housing-request-result").textContent = isViewing ? "Viewing request sent. You can follow its status from My Viewings." : "Application sent. You can follow its status from My Applications.";
            form.reset();
        } catch (error) {
            console.error("Housing request failed:", error);
            document.getElementById("housing-request-result").textContent = error.code === "23505" ? "You already have an open application for this unit." : "We could not send this request. Please try again.";
        } finally {
            submit.disabled = false;
        }
    };
}

loadPublicProperty().catch(error => {
    console.error("Public property details loading failed:", error);
    showMessage("We could not load this property right now. Please try again later.");
});
