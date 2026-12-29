
import { supabase } from "./supabase.js";
import {
    getSavedPropertyIds,
    isPropertySaved,
    toggleSavedProperty
} from "./saved-properties.js";

// ========================================
// CONFIGURATION
// ========================================

const COVER_BUCKET = "property-unit-photos";
const PHOTO_EXPIRY = 3600;

let allProperties = [];
let showSavedOnly = false;

// ========================================
// HELPERS
// ========================================

function getElement(id) {
    return document.getElementById(id);
}

function formatRent(amount) {
    return new Intl.NumberFormat("en-KE", {
        maximumFractionDigits: 0
    }).format(Number(amount || 0));
}

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[character]);
}

function updateSaveButton(button) {
    const saved = isPropertySaved(button.dataset.propertyId);
    const propertyName = button.dataset.propertyName || "this home";
    button.setAttribute("aria-pressed", String(saved));
    button.textContent = saved ? "♥ Saved" : "♡ Save home";
    button.setAttribute(
        "aria-label",
        saved
            ? `Remove ${propertyName} from saved homes`
            : `Save ${propertyName}`
    );
}

function updateSavedPropertyControls() {
    const count = getSavedPropertyIds().length;
    const countElement = getElement("saved-property-count");
    const toggle = getElement("toggle-saved-properties");

    if (countElement) countElement.textContent = `(${count})`;
    if (toggle) {
        toggle.setAttribute("aria-pressed", String(showSavedOnly));
        toggle.firstChild.textContent = showSavedOnly
            ? "Show all homes "
            : "Show saved homes ";
    }

    document.querySelectorAll(".save-property-button").forEach(updateSaveButton);
}

// ========================================
// LOAD PRIVATE PROPERTY COVER PHOTOGRAPHS
// ========================================

async function loadCoverPhotos(propertyIds) {
    if (!propertyIds || propertyIds.length === 0) {
        return {};
    }

    const { data, error } = await supabase
        .from("property_images")
        .select("property_id, storage_path, is_cover")
        .in("property_id", propertyIds)
        .eq("is_cover", true);

    if (error) {
        console.error(
            "Property cover database error:",
            error.message
        );
        return {};
    }

    const photos = {};

    await Promise.all(
        (data || []).map(async photo => {

            if (!photo.storage_path) {
                return;
            }

            const { data: signedData, error: signedError } =
                await supabase.storage
                    .from(COVER_BUCKET)
                    .createSignedUrl(
                        photo.storage_path,
                        PHOTO_EXPIRY
                    );

            if (signedError) {
                console.error(
                    `Cover image error for property ${photo.property_id}:`,
                    signedError.message
                );
                return;
            }

            if (signedData?.signedUrl) {
                photos[photo.property_id] = signedData.signedUrl;
            }
        })
    );

    return photos;
}

// ========================================
// LOAD AVAILABLE RENTAL UNITS
// ========================================

async function loadPropertyUnits(propertyIds) {
    if (!propertyIds || propertyIds.length === 0) {
        return {};
    }

    const { data, error } = await supabase
        .from("property_units")
        .select(`
            id,
            property_id,
            unit_number,
            unit_type,
            rent_amount,
            bedrooms,
            bathrooms,
            description,
            availability_status
        `)
        .in("property_id", propertyIds)
        .eq("availability_status", "available");

    if (error) {
        throw new Error(
            "Unable to load available rental units: " + error.message
        );
    }

    const unitsByProperty = {};

    (data || []).forEach(unit => {
        if (!unitsByProperty[unit.property_id]) {
            unitsByProperty[unit.property_id] = [];
        }

        unitsByProperty[unit.property_id].push(unit);
    });

    return unitsByProperty;
}

// ========================================
// LOAD PUBLIC PROPERTIES
// ========================================

async function loadProperties() {
    const loading = getElement("properties-loading");
    const errorBox = getElement("properties-error");
    const results = getElement("property-results");
    const empty = getElement("no-properties");

    if (!loading || !errorBox || !results || !empty) {
        console.error(
            "LIVIO marketplace: One or more required HTML elements are missing."
        );
        return;
    }

    loading.hidden = false;
    errorBox.hidden = true;
    empty.hidden = true;
    results.innerHTML = "";

    try {

        // Only retrieve approved public listings
        const { data, error } = await supabase
            .from("properties")
            .select(`
                id,
                property_name,
                property_type,
                property_category,
                total_floors,
                total_units,
                description,
                county,
                town,
                location_details,
                address,
                created_at,
                status,
                verification_status
            `)
            .eq("status", "published")
            .eq("verification_status", "verified")
            .order("created_at", { ascending: false });

        if (error) {
            throw error;
        }

        const properties = data || [];

        if (properties.length === 0) {
            allProperties = [];

            updatePropertyCount(0);

            loading.hidden = true;
            empty.hidden = false;

            return;
        }

        const propertyIds = properties.map(property => property.id);

        // Load units and private cover photographs together
        const [unitsByProperty, coverPhotos] = await Promise.all([
            loadPropertyUnits(propertyIds),
            loadCoverPhotos(propertyIds)
        ]);

        allProperties = properties
            .map(property => ({
                ...property,
                units: unitsByProperty[property.id] || [],
                coverPhoto: coverPhotos[property.id] || null
            }))
            .filter(property => property.units.length > 0);

        loading.hidden = true;

        updatePropertyCount(allProperties.length);

        if (allProperties.length === 0) {
            empty.hidden = false;
            return;
        }

        renderProperties(allProperties);

    } catch (error) {

        console.error(
            "LIVIO property loading error:",
            error
        );

        loading.hidden = true;
        errorBox.hidden = false;

        updatePropertyCount(0);
    }
}

// ========================================
// PROPERTY COUNT
// ========================================

function updatePropertyCount(count) {
    const element = getElement("property-count");

    if (element) {
        element.textContent =
            `${count} ${count === 1 ? "property" : "properties"} found`;
    }
}

// ========================================
// RENDER PROPERTY CARDS
// ========================================

function renderProperties(properties) {
    const container = getElement("property-results");
    const empty = getElement("no-properties");

    if (!container || !empty) {
        return;
    }

    container.innerHTML = "";

    if (!properties || properties.length === 0) {
        empty.hidden = false;
        updatePropertyCount(0);
        return;
    }

    empty.hidden = true;
    updatePropertyCount(properties.length);

    properties.forEach(property => {

        const availableRents = property.units
            .map(unit => Number(unit.rent_amount))
            .filter(Number.isFinite);

        const lowestRent = availableRents.length
            ? Math.min(...availableRents)
            : 0;

        const bedrooms = [
            ...new Set(
                property.units
                    .map(unit => unit.bedrooms)
                    .filter(value => value !== null)
            )
        ];

        const location = [
            property.town,
            property.county
        ].filter(Boolean).join(", ");

        // Property cover image or fallback placeholder
        const image = property.coverPhoto
            ? `<img
                    src="${escapeHTML(property.coverPhoto)}"
                    alt="${escapeHTML(property.property_name || "Property cover")}"
                    loading="lazy"
                    onerror="this.onerror=null;this.parentElement.innerHTML='<div class=&quot;property-image-placeholder&quot;><i class=&quot;fas fa-house&quot;></i></div>';"
                >`
            : `<div class="property-image-placeholder">
                    <i class="fas fa-house"></i>
               </div>`;

        const card = document.createElement("article");

        card.className = "public-property-card";

        card.innerHTML = `
            <div class="public-property-image">

                ${image}

                <span class="verified-label">
                    <i class="fas fa-circle-check"></i>
                    LIVIO Verified
                </span>

            </div>

            <div class="public-property-content">

                <span class="public-property-type">
                    ${escapeHTML(property.property_category || property.property_type || "Rental property")}
                </span>

                <h3>
                    ${escapeHTML(property.property_name || "Unnamed Property")}
                </h3>

                <p class="public-property-location">
                    <i class="fas fa-location-dot"></i>
                    ${escapeHTML(
                        location ||
                        property.location_details ||
                        "Location not provided"
                    )}
                </p>

                <div class="public-property-features">

                    <span>
                        <i class="fas fa-door-open"></i>
                        ${property.total_units ?? property.units.length}
                        total ${Number(property.total_units ?? property.units.length) === 1 ? "unit" : "units"}
                    </span>

                    ${property.total_floors !== null && property.total_floors !== undefined ? `
                    <span>
                        <i class="fas fa-building"></i>
                        ${escapeHTML(property.total_floors)} floors
                    </span>` : ""}

                    <span>
                        <i class="fas fa-bed"></i>
                        ${
                            bedrooms.length
                                ? escapeHTML(bedrooms.join(", ")) + " bedroom options"
                                : "Bedrooms vary"
                        }
                    </span>

                </div>

                <button
                    type="button"
                    class="save-property-button"
                    data-property-id="${escapeHTML(property.id)}"
                    data-property-name="${escapeHTML(property.property_name || "this home") }"
                    aria-pressed="false"
                >
                    ♡ Save home
                </button>

                <div class="public-property-bottom">

                    <div class="property-price">

                        <small>Starting from</small>

                        <strong>
                            KSh ${formatRent(lowestRent)}
                        </strong>

                        <small>/ month</small>

                    </div>

                    <button
                        type="button"
                        class="view-property-button"
                        data-property-id="${escapeHTML(property.id)}"
                    >
                        View property
                        <i class="fas fa-arrow-right"></i>
                    </button>

                </div>

            </div>
        `;

        container.appendChild(card);

        const saveButton = card.querySelector(".save-property-button");
        updateSaveButton(saveButton);
        saveButton.addEventListener("click", () => {
            toggleSavedProperty(saveButton.dataset.propertyId);
        });
    });

    // Property details navigation
    container
        .querySelectorAll(".view-property-button")
        .forEach(button => {

            button.addEventListener("click", () => {

                const propertyId = button.dataset.propertyId;

                if (!propertyId) {
                    return;
                }

                window.location.href =
                    `properties/view-property.html?id=${encodeURIComponent(propertyId)}`;
            });
        });
}

// ========================================
// SEARCH AND FILTER
// ========================================

function filterProperties(event) {
    if (event) {
        event.preventDefault();
    }

    const locationElement = getElement("location-filter");
    const typeElement = getElement("type-filter");
    const minPriceElement = getElement("min-price");
    const maxPriceElement = getElement("max-price");
    const bedroomsElement = getElement("bedrooms-filter");

    if (
        !locationElement ||
        !typeElement ||
        !minPriceElement ||
        !maxPriceElement ||
        !bedroomsElement
    ) {
        return;
    }

    const location = locationElement.value.trim().toLowerCase();
    const type = typeElement.value.trim().toLowerCase();

    const minPrice = minPriceElement.value === ""
        ? 0
        : Number(minPriceElement.value);
    const maxPrice = maxPriceElement.value === ""
        ? Infinity
        : Number(maxPriceElement.value);

    maxPriceElement.setCustomValidity(
        maxPrice < minPrice
            ? "Maximum rent must be the same as or higher than minimum rent."
            : ""
    );

    const rangeHelp = getElement("rent-range-help");
    if (rangeHelp) {
        rangeHelp.textContent = maxPrice < minPrice
            ? "Maximum rent must be the same as or higher than minimum rent."
            : "Leave blank if you have no maximum.";
    }

    if (maxPriceElement.validationMessage) {
        return;
    }

    const bedrooms = bedroomsElement.value;

    const filtered = allProperties.filter(property => {

        const searchableLocation = [
            property.county,
            property.town,
            property.location_details,
            property.address
        ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase();

        const locationMatches =
            !location || searchableLocation.includes(location);

        const typeMatches = !type || [
            property.property_type,
            property.property_category
        ].some(value => String(value || "").toLowerCase().includes(type)) ||
            property.units.some(unit =>
                String(unit.unit_type || "").toLowerCase().includes(type)
            );

        const savedMatches = !showSavedOnly || isPropertySaved(property.id);

        const unitMatches = property.units.filter(unit => {

            const rent = Number(unit.rent_amount) || 0;

            const priceMatches =
                rent >= minPrice && rent <= maxPrice;

            let bedroomMatches = true;

            if (bedrooms === "0") {

                bedroomMatches = Number(unit.bedrooms || 0) === 0;

            } else if (bedrooms === "4") {

                bedroomMatches = Number(unit.bedrooms || 0) >= 4;

            } else if (bedrooms) {

                bedroomMatches =
                    Number(unit.bedrooms) === Number(bedrooms);
            }

            return priceMatches && bedroomMatches;
        });

        property.filteredUnits = unitMatches;

        return savedMatches &&
            locationMatches &&
            typeMatches &&
            unitMatches.length > 0;
    });

    sortAndRender(filtered);
}

// ========================================
// SORT PROPERTIES
// ========================================

function sortAndRender(properties) {
    const sortElement = getElement("sort-properties");

    const sortValue = sortElement
        ? sortElement.value
        : "newest";

    const sorted = [...properties];

    if (sortValue === "price-low") {

        sorted.sort((a, b) => {

            const priceA = Math.min(
                ...a.filteredUnits.map(unit => Number(unit.rent_amount))
            );

            const priceB = Math.min(
                ...b.filteredUnits.map(unit => Number(unit.rent_amount))
            );

            return priceA - priceB;
        });
    }

    if (sortValue === "price-high") {

        sorted.sort((a, b) => {

            const priceA = Math.min(
                ...a.filteredUnits.map(unit => Number(unit.rent_amount))
            );

            const priceB = Math.min(
                ...b.filteredUnits.map(unit => Number(unit.rent_amount))
            );

            return priceB - priceA;
        });
    }

    if (sortValue === "newest") {

        sorted.sort((a, b) =>
            new Date(b.created_at) - new Date(a.created_at)
        );
    }

    const propertiesToRender = sorted.map(property => ({
        ...property,
        units: property.filteredUnits || property.units
    }));

    renderProperties(propertiesToRender);
}

// ========================================
// CLEAR FILTERS
// ========================================

function clearFilters() {
    const form = getElement("property-filter-form");

    if (form) {
        form.reset();
    }

    allProperties.forEach(property => {
        delete property.filteredUnits;
    });

    sortAndRender(allProperties);
}

function toggleSavedFilter() {
    showSavedOnly = !showSavedOnly;
    updateSavedPropertyControls();
    filterProperties();
}

// ========================================
// MOBILE NAVIGATION
// ========================================

function setupMobileNavigation() {
    const button = getElement("properties-mobile-toggle");
    const navigation = document.querySelector(".properties-links");
    const accountNavigation = getElement("account-navigation");

    if (!button || !navigation || !accountNavigation) {
        return;
    }

    const closeNavigation = () => {
        navigation.classList.remove("mobile-open");
        accountNavigation.classList.remove("mobile-open");
        button.setAttribute("aria-expanded", "false");
        button.setAttribute("aria-label", "Open navigation");
    };

    button.addEventListener("click", () => {
        const isOpen = button.getAttribute("aria-expanded") === "true";
        navigation.classList.toggle("mobile-open", !isOpen);
        accountNavigation.classList.toggle("mobile-open", !isOpen);
        button.setAttribute("aria-expanded", String(!isOpen));
        button.setAttribute("aria-label", isOpen ? "Open navigation" : "Close navigation");
    });

    document.addEventListener("keydown", event => {
        if (event.key === "Escape") closeNavigation();
    });

    navigation.addEventListener("click", event => {
        if (event.target.closest("a")) closeNavigation();
    });

    accountNavigation.addEventListener("click", event => {
        if (event.target.closest("a")) closeNavigation();
    });
}

// ========================================
// INITIALIZE MARKETPLACE
// ========================================

document.addEventListener("DOMContentLoaded", () => {

    getElement("property-filter-form")
        ?.addEventListener("submit", filterProperties);

    ["location-filter", "min-price", "max-price"].forEach(id => {
        getElement(id)?.addEventListener("input", filterProperties);
    });

    ["type-filter", "bedrooms-filter"].forEach(id => {
        getElement(id)?.addEventListener("change", filterProperties);
    });

    getElement("sort-properties")
        ?.addEventListener("change", filterProperties);

    getElement("clear-property-filters")
        ?.addEventListener("click", clearFilters);

    getElement("toggle-saved-properties")
        ?.addEventListener("click", toggleSavedFilter);

    window.addEventListener("livio:saved-properties-changed", () => {
        updateSavedPropertyControls();
        if (showSavedOnly) filterProperties();
    });

    window.addEventListener("storage", () => {
        updateSavedPropertyControls();
        if (showSavedOnly) filterProperties();
    });

    getElement("retry-properties")
        ?.addEventListener("click", loadProperties);

    setupMobileNavigation();
    updateSavedPropertyControls();

    loadProperties();
});
