
import { supabase } from "./supabase.js";

// ========================================
// LIVIO VERIFICATION CENTRE
// SUMMARY CARDS ONLY
// ========================================

const COVER_BUCKET = "property-unit-photos";
const SIGNED_URL_EXPIRY = 3600;

const message = document.getElementById("verification-message");
const propertyList = document.getElementById("verification-list");

// ========================================
// HELPERS
// ========================================

function createElement(tag, className = "", text = "") {
    const element = document.createElement(tag);

    if (className) {
        element.className = className;
    }

    if (text !== null && text !== undefined) {
        element.textContent = String(text);
    }

    return element;
}

function formatStatus(value) {
    return String(value || "pending")
        .replaceAll("_", " ")
        .replace(/\b\w/g, letter => letter.toUpperCase());
}

function formatDate(value) {
    if (!value) return "Not available";

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
        return "Not available";
    }

    return date.toLocaleDateString("en-KE", {
        day: "numeric",
        month: "short",
        year: "numeric"
    });
}

function addSummaryField(container, label, value) {
    const field = createElement(
        "div",
        "verification-field"
    );

    field.append(
        createElement("strong", "", label),
        createElement("p", "", value || "Not provided")
    );

    container.appendChild(field);
}

function addStatus(container, label, value) {
    const row = createElement(
        "div",
        "verification-status-row"
    );

    const status = String(value || "pending").toLowerCase();

    row.append(
        createElement("strong", "", `${label}:`),
        createElement(
            "span",
            `verification-status status-${status}`,
            formatStatus(value)
        )
    );

    container.appendChild(row);
}

// ========================================
// PROPERTY COVER IMAGE
// ========================================

async function createCoverElement(propertyId) {
    const wrapper = createElement(
        "div",
        "verification-property-cover"
    );

    try {
        const { data: photos, error } = await supabase
            .from("property_images")
            .select("storage_path")
            .eq("property_id", propertyId)
            .eq("is_cover", true)
            .limit(1);

        if (error) throw error;

        const storagePath = photos?.[0]?.storage_path;

        if (!storagePath) {
            wrapper.textContent = "No cover photograph available";
            return wrapper;
        }

        const { data, error: signedError } = await supabase.storage
            .from(COVER_BUCKET)
            .createSignedUrl(storagePath, SIGNED_URL_EXPIRY);

        if (signedError) throw signedError;

        if (!data?.signedUrl) {
            throw new Error("Could not generate photograph URL.");
        }

        const image = document.createElement("img");

        image.src = data.signedUrl;
        image.alt = "Property cover photograph";
        image.loading = "lazy";

        image.onerror = () => {
            image.remove();
            wrapper.textContent = "Photograph unavailable";
        };

        wrapper.appendChild(image);

    } catch (error) {
        console.error("Property cover error:", error);
        wrapper.textContent = "Photograph unavailable";
    }

    return wrapper;
}

// ========================================
// VIEW HOUSE LINK
// ========================================

function createViewHouseButton(propertyId) {
    const button = createElement(
        "a",
        "verification-view-house",
        "View House →"
    );

    button.href =
        `../properties/property-details.html?id=${encodeURIComponent(propertyId)}`;

    return button;
}

// ========================================
// PROPERTY SUMMARY CARD
// No ownership documents or detailed
// property information displayed here.
// ========================================

async function renderPropertyCard(property) {
    const card = createElement(
        "article",
        "verification-property-card"
    );

    // Property name
    card.appendChild(
        createElement(
            "h3",
            "verification-property-title",
            property.property_name || "Unnamed Property"
        )
    );

    // Cover photograph
    card.appendChild(
        await createCoverElement(property.id)
    );

    // Short property summary
    const summary = createElement(
        "div",
        "verification-card-summary"
    );

    const location = [
        property.town,
        property.county
    ].filter(Boolean).join(", ");

    addSummaryField(
        summary,
        "Location",
        location || "Not provided"
    );

    addSummaryField(
        summary,
        "Property Type",
        formatStatus(property.property_type)
    );

    addSummaryField(
        summary,
        "Submitted",
        formatDate(property.created_at)
    );

    card.appendChild(summary);

    // Verification status
    const statuses = createElement(
        "div",
        "verification-card-statuses"
    );

    addStatus(
        statuses,
        "Submission",
        property.status
    );

    addStatus(
        statuses,
        "Verification",
        property.verification_status
    );

    card.appendChild(statuses);

    // View full property details
    card.appendChild(
        createViewHouseButton(property.id)
    );

    return card;
}

// ========================================
// VERIFICATION STATISTICS
// ========================================

function updateStatistics(properties) {
    const counts = {
        pending: 0,
        under_review: 0,
        verified: 0,
        rejected: 0
    };

    properties.forEach(property => {
        const status = property.verification_status;

        if (Object.prototype.hasOwnProperty.call(counts, status)) {
            counts[status]++;
        }
    });

    const elements = {
        "pending-count": counts.pending,
        "review-count": counts.under_review,
        "verified-count": counts.verified,
        "rejected-count": counts.rejected
    };

    Object.entries(elements).forEach(([id, value]) => {
        const element = document.getElementById(id);

        if (element) {
            element.textContent = value;
        }
    });
}

// ========================================
// LOAD PROPERTY SUBMISSIONS
// ========================================

async function loadVerificationProperties() {
    if (!message || !propertyList) {
        console.error(
            "Verification Centre HTML elements are missing."
        );
        return;
    }

    try {
        message.textContent = "Loading property submissions...";
        propertyList.innerHTML = "";

        const { data: properties, error } = await supabase
            .from("properties")
            .select(`
                id,
                property_name,
                property_type,
                county,
                town,
                status,
                verification_status,
                created_at
            `)
            .order("created_at", { ascending: false });

        if (error) throw error;

        const records = properties || [];

        updateStatistics(records);

        if (!records.length) {
            message.textContent = "No property submissions found.";
            return;
        }

        let rendered = 0;

        for (const property of records) {
            const card = await renderPropertyCard(property);

            propertyList.appendChild(card);
            rendered++;
        }

        message.textContent =
            `${rendered} property submission(s) available for review.`;

    } catch (error) {
        console.error(
            "LIVIO Verification Centre error:",
            error
        );

        message.textContent =
            `Unable to load property submissions: ${error.message}`;
    }
}

// ========================================
// EXPORT
// ========================================

export { loadVerificationProperties };
