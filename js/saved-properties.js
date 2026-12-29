const STORAGE_KEY = "livio:saved-property-ids";
let memorySavedIds = [];

export function getSavedPropertyIds() {
    try {
        const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
        if (Array.isArray(parsed)) {
            memorySavedIds = parsed.filter(id => typeof id === "string");
        }
    } catch {
        // Keep the shortlist usable for this page if storage is unavailable.
    }

    return [...new Set(memorySavedIds)];
}

export function isPropertySaved(propertyId) {
    return getSavedPropertyIds().includes(String(propertyId));
}

export function toggleSavedProperty(propertyId) {
    const id = String(propertyId);
    const savedIds = getSavedPropertyIds();
    memorySavedIds = savedIds.includes(id)
        ? savedIds.filter(savedId => savedId !== id)
        : [...savedIds, id];

    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(memorySavedIds));
    } catch {
        // Memory fallback keeps the button functional for this visit.
    }

    window.dispatchEvent(new CustomEvent("livio:saved-properties-changed", {
        detail: { propertyId: id, saved: memorySavedIds.includes(id) }
    }));

    return memorySavedIds.includes(id);
}
