
import { supabase } from "./supabase.js";

// ==========================================
// CONFIGURATION
// ==========================================

const form = document.getElementById("add-property-form");
const message = document.getElementById("form-message");
const submitButton = document.getElementById("next-btn");

const PHOTO_BUCKET = "property-unit-photos";
const COVER_BUCKET = "property-unit-photos";
const OWNERSHIP_BUCKET = "property-ownership-documents";

const MAX_PHOTO_SIZE = 5 * 1024 * 1024;
const MAX_DOCUMENT_SIZE = 5 * 1024 * 1024;

const EDITABLE_STATUSES = [
    "draft",
    "more_information_required"
];

let submissionState = null;
let isSubmitting = false;
let isEditMode = false;
let editPropertyId = null;
let existingCover = null;
let existingOwnershipRecord = null;

const originalUnitIds = new Set();

// ==========================================
// GENERAL HELPERS
// ==========================================

function showSubmissionMessage(text, isError = false) {
    if (!message) return;

    message.textContent = text;
    message.style.display = "block";
    message.style.color = isError ? "#dc2626" : "#15803d";

    message.scrollIntoView({
        behavior: "smooth",
        block: "nearest"
    });
}

function getStorageKey(userId) {
    return `livio_property_submission_${userId}`;
}

function persistSubmissionState(userId) {
    if (!submissionState) return;

    localStorage.setItem(
        getStorageKey(userId),
        JSON.stringify(submissionState)
    );
}

function loadSubmissionState(userId) {
    try {
        const saved = localStorage.getItem(getStorageKey(userId));

        if (saved) {
            const parsed = JSON.parse(saved);

            if (
                parsed.propertyId &&
                parsed.unitIds &&
                typeof parsed.unitIds === "object"
            ) {
                submissionState = parsed;
                return;
            }
        }
    } catch (error) {
        console.warn("Could not restore property submission:", error);
    }

    submissionState = {
        propertyId: crypto.randomUUID(),
        unitIds: {}
    };

    persistSubmissionState(userId);
}

function clearSubmissionState(userId) {
    localStorage.removeItem(getStorageKey(userId));
    submissionState = null;
}

function getEditId() {
    return new URLSearchParams(window.location.search).get("id");
}

function setFieldValue(id, value) {
    const field = document.getElementById(id);

    if (field && value !== null && value !== undefined) {
        field.value = value;
    }
}

function setUnitField(card, name, value) {
    const field = card.querySelector(`[name="${name}"]`);

    if (field && value !== null && value !== undefined) {
        field.value = value;
    }
}

function getFieldValue(id) {
    return document.getElementById(id)?.value.trim() || "";
}

function getFile(id) {
    return document.getElementById(id)?.files?.[0] || null;
}

// ==========================================
// PHOTO VALIDATION
// ==========================================

function validatePhoto(photo) {
    if (!photo) return;

    const allowedTypes = [
        "image/jpeg",
        "image/png",
        "image/webp"
    ];

    if (!allowedTypes.includes(photo.type)) {
        throw new Error(
            `${photo.name} must be JPEG, PNG or WEBP.`
        );
    }

    if (photo.size > MAX_PHOTO_SIZE) {
        throw new Error(
            `${photo.name} exceeds the 5MB photo limit.`
        );
    }
}

function validateUnitPhotos(cards) {
    for (const card of cards) {
        const input = card.querySelector(
            'input[name="unit_photos[]"]'
        );

        for (const photo of Array.from(input?.files || [])) {
            validatePhoto(photo);
        }
    }
}

// ==========================================
// OWNERSHIP DOCUMENT VALIDATION
// ==========================================

function validateOwnershipDocument(file, label) {
    if (!file) return;

    const allowedTypes = [
        "application/pdf",
        "image/jpeg",
        "image/png"
    ];

    if (!allowedTypes.includes(file.type)) {
        throw new Error(
            `${label} must be a PDF, JPG or PNG file.`
        );
    }

    if (file.size > MAX_DOCUMENT_SIZE) {
        throw new Error(
            `${label} exceeds the 5MB document limit.`
        );
    }
}

// ==========================================
// COLLECT OWNERSHIP DETAILS
// ==========================================

function collectOwnershipData() {
    const relationship = getFieldValue("relationship");

    if (![
        "registered_owner",
        "authorised_representative"
    ].includes(relationship)) {
        throw new Error(
            "Select Registered Property Owner or Authorised Representative."
        );
    }

    const ownerFullName = getFieldValue("owner-name");
    const ownerPhone = getFieldValue("owner-phone");
    const ownerEmail = getFieldValue("owner-email");
    const identificationType = getFieldValue("id-type");

    const ownerNumberInput =
        document.getElementById("owner-id-number") ||
        document.getElementById("id-number");

    const representativeNumberInput =
        document.getElementById("representative-id-number");

    const ownerNumber = ownerNumberInput?.value.trim() || "";
    const representativeNumber =
        representativeNumberInput?.value.trim() || "";

    const data = {
        relationship,
        owner_full_name: ownerFullName,
        owner_phone: ownerPhone,
        owner_email: ownerEmail,
        identification_type: identificationType,

        ownerIdentityFile: getFile("owner-identity-document"),
        ownershipProofFile: getFile("ownership-document"),

        representative_full_name: null,
        representative_phone: null,
        representative_email: null,
        representative_identification_type: null,

        representativeIdentityFile: null,
        authorizationFile: null
    };

    try {
        if (
            !ownerFullName ||
            !ownerPhone ||
            !ownerEmail ||
            !identificationType
        ) {
            throw new Error(
                "Complete the registered owner's name, phone, email and identification type."
            );
        }

        if (!["National ID", "Passport"].includes(identificationType)) {
            throw new Error(
                "Select National ID or Passport for the registered owner."
            );
        }

        if (!existingOwnershipRecord && !ownerNumber) {
            throw new Error(
                "Enter the registered owner's identification number."
            );
        }

        if (relationship === "authorised_representative") {
            const representativeFullName =
                getFieldValue("representative-name");

            const representativePhone =
                getFieldValue("representative-phone");

            const representativeEmail =
                getFieldValue("representative-email");

            const representativeIdentificationType =
                getFieldValue("representative-id-type");

            if (
                !representativeFullName ||
                !representativePhone ||
                !representativeEmail ||
                !representativeIdentificationType
            ) {
                throw new Error(
                    "Complete all authorised representative details."
                );
            }

            if (![
                "National ID",
                "Passport"
            ].includes(representativeIdentificationType)) {
                throw new Error(
                    "Select National ID or Passport for the representative."
                );
            }

            if (
                !existingOwnershipRecord &&
                !representativeNumber
            ) {
                throw new Error(
                    "Enter the representative's identification number."
                );
            }

            data.representative_full_name = representativeFullName;
            data.representative_phone = representativePhone;
            data.representative_email = representativeEmail;

            data.representative_identification_type =
                representativeIdentificationType;

            data.representativeIdentityFile =
                getFile("representative-identity-document");

            data.authorizationFile =
                getFile("authorization-document");
        }

        validateOwnershipDocument(
            data.ownerIdentityFile,
            "Owner identity document"
        );

        validateOwnershipDocument(
            data.ownershipProofFile,
            "Proof of ownership"
        );

        if (relationship === "authorised_representative") {
            validateOwnershipDocument(
                data.representativeIdentityFile,
                "Representative identity document"
            );

            validateOwnershipDocument(
                data.authorizationFile,
                "Owner authorisation letter"
            );
        }

        return data;

    } finally {
        // Identification numbers are never sent to Supabase,
        // localStorage, or the ownership record.
        if (ownerNumberInput) {
            ownerNumberInput.value = "";
        }

        if (representativeNumberInput) {
            representativeNumberInput.value = "";
        }
    }
}

// ==========================================
// UPLOAD OWNERSHIP DOCUMENT
// ==========================================

async function uploadOwnershipDocument(
    userId,
    propertyId,
    file,
    label
) {
    if (!file) return null;

    validateOwnershipDocument(file, label);

    const extensions = {
        "application/pdf": "pdf",
        "image/jpeg": "jpg",
        "image/png": "png"
    };

    const extension = extensions[file.type];

    if (!extension) {
        throw new Error(`Unsupported file type for ${label}.`);
    }

    const fileName =
        `${crypto.randomUUID()}.${extension}`;

    const path =
        `${userId}/${propertyId}/${fileName}`;

    const { error } = await supabase.storage
        .from(OWNERSHIP_BUCKET)
        .upload(path, file, {
            contentType: file.type,
            upsert: false
        });

    if (error) {
        throw new Error(
            `Could not upload ${label}: ${error.message}`
        );
    }

    return path;
}

// ==========================================
// LOAD EXISTING OWNERSHIP RECORD
// ==========================================

async function loadExistingOwnershipRecord(propertyId) {
    const { data, error } = await supabase
        .from("property_ownership_records")
        .select(`
    id,
    property_id,
    submitted_by,
    relationship,
    owner_full_name,
    owner_phone,
    owner_email,
    identification_type,
    ownership_document_path,
    owner_identity_document_path,
    authorization_document_path,
    representative_full_name,
    representative_phone,
    representative_email,
    representative_identification_type,
    representative_identity_document_path,
    verification_status
`)
        .eq("property_id", propertyId)
        .maybeSingle();

    if (error) {
        throw new Error(
            "Could not load ownership information: " + error.message
        );
    }

    existingOwnershipRecord = data || null;

    if (!data) return;

    setFieldValue("owner-name", data.owner_full_name);
    setFieldValue("owner-phone", data.owner_phone);
    setFieldValue("owner-email", data.owner_email);
    setFieldValue("id-type", data.identification_type);
    setFieldValue("relationship", data.relationship);

    setFieldValue(
        "representative-name",
        data.representative_full_name
    );

    setFieldValue(
        "representative-phone",
        data.representative_phone
    );

    setFieldValue(
        "representative-email",
        data.representative_email
    );

    setFieldValue(
        "representative-id-type",
        data.representative_identification_type
    );

    const ownerNumberInput =
        document.getElementById("owner-id-number") ||
        document.getElementById("id-number");

    const representativeNumberInput =
        document.getElementById("representative-id-number");

    if (ownerNumberInput) {
        ownerNumberInput.required = false;
        ownerNumberInput.value = "";
    }

    if (representativeNumberInput) {
        representativeNumberInput.required = false;
        representativeNumberInput.value = "";
    }

    // Existing documents do not need to be uploaded again.
    const documentRequirements = [
        {
            id: "owner-identity-document",
            path: data.owner_identity_document_path
        },
        {
            id: "ownership-document",
            path: data.ownership_document_path
        },
        {
            id: "representative-identity-document",
            path: data.representative_identity_document_path
        },
        {
            id: "authorization-document",
            path: data.authorization_document_path
        }
    ];

    documentRequirements.forEach(item => {
        const input = document.getElementById(item.id);

        if (input) {
            input.required = !item.path;
        }
    });

    const relationshipSelect =
        document.getElementById("relationship");

    if (relationshipSelect) {
        relationshipSelect.dispatchEvent(
            new Event("change", { bubbles: true })
        );
    }

    await showExistingOwnershipDocuments(data);
}

// ==========================================
// EXISTING OWNERSHIP DOCUMENT PREVIEW
// ==========================================

async function showExistingOwnershipDocuments(record) {
    const anchor =
        document.getElementById("ownership-document");

    if (!anchor?.parentElement) return;

    let preview = document.getElementById(
        "existing-ownership-documents"
    );

    if (!preview) {
        preview = document.createElement("div");
        preview.id = "existing-ownership-documents";
        preview.style.marginTop = "12px";
        anchor.parentElement.appendChild(preview);
    }

    preview.replaceChildren();

    const heading = document.createElement("p");
    heading.textContent =
        `Existing ownership documents (${record.verification_status})`;
    heading.style.fontWeight = "600";

    preview.appendChild(heading);

    const documents = [
        {
            label: "Owner identity document",
            path: record.owner_identity_document_path
        },
        {
            label: "Proof of ownership",
            path: record.ownership_document_path
        },
        {
            label: "Representative identity document",
            path: record.representative_identity_document_path
        },
        {
            label: "Owner authorisation letter",
            path: record.authorization_document_path
        }
    ];

    for (const item of documents) {
        if (!item.path) continue;

        const { data, error } = await supabase.storage
            .from(OWNERSHIP_BUCKET)
            .createSignedUrl(item.path, 3600);

        if (error || !data?.signedUrl) {
            const unavailable = document.createElement("p");
            unavailable.textContent =
                `${item.label}: saved document (preview unavailable)`;
            preview.appendChild(unavailable);
            continue;
        }

        const link = document.createElement("a");
        link.href = data.signedUrl;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = `View ${item.label}`;
        link.style.display = "block";
        link.style.marginTop = "6px";

        preview.appendChild(link);
    }
}

// ==========================================
// SAVE OR UPDATE OWNERSHIP RECORD
// ==========================================

async function saveOwnershipRecord(
    propertyId,
    userId,
    ownershipData
) {
    // Recover an existing record if a previous attempt saved it.
    if (!existingOwnershipRecord) {
        await loadExistingOwnershipRecord(propertyId);
    }

    const existing = existingOwnershipRecord;

    const submittedValues = {
        relationship: ownershipData.relationship,
        owner_full_name: ownershipData.owner_full_name,
        owner_phone: ownershipData.owner_phone,
        owner_email: ownershipData.owner_email,
        identification_type: ownershipData.identification_type,
        representative_full_name:
            ownershipData.representative_full_name,
        representative_phone:
            ownershipData.representative_phone,
        representative_email:
            ownershipData.representative_email,
        representative_identification_type:
            ownershipData.representative_identification_type
    };

    const textFields = Object.keys(submittedValues);

    // A verified ownership record cannot be changed by a landlord.
    if (existing?.verification_status === "verified") {
        const changed = textFields.some(field =>
            (existing[field] || null) !==
            (submittedValues[field] || null)
        );

        const replacementSelected = Boolean(
            ownershipData.ownerIdentityFile ||
            ownershipData.ownershipProofFile ||
            ownershipData.representativeIdentityFile ||
            ownershipData.authorizationFile
        );

        if (changed || replacementSelected) {
            throw new Error(
                "This ownership record is already verified and cannot be changed through this form. Contact LIVIO administration if a correction is required."
            );
        }

        return;
    }

    if (
        existing &&
        !["pending", "more_information_required"].includes(
            existing.verification_status
        )
    ) {
        throw new Error(
            "This ownership record cannot currently be edited. Its status is: " +
            existing.verification_status
        );
    }

    if (existing && existing.submitted_by !== userId) {
        throw new Error(
            "You are not authorised to update this ownership record."
        );
    }

    // Upload new documents or retain existing paths.
    const ownerIdentityPath =
        ownershipData.ownerIdentityFile
            ? await uploadOwnershipDocument(
                userId,
                propertyId,
                ownershipData.ownerIdentityFile,
                "Owner identity document"
            )
            : existing?.owner_identity_document_path || null;

    const ownershipProofPath =
        ownershipData.ownershipProofFile
            ? await uploadOwnershipDocument(
                userId,
                propertyId,
                ownershipData.ownershipProofFile,
                "Proof of ownership"
            )
            : existing?.ownership_document_path || null;

    let representativeIdentityPath = null;
    let authorizationPath = null;

    if (
        ownershipData.relationship ===
        "authorised_representative"
    ) {
        representativeIdentityPath =
            ownershipData.representativeIdentityFile
                ? await uploadOwnershipDocument(
                    userId,
                    propertyId,
                    ownershipData.representativeIdentityFile,
                    "Representative identity document"
                )
                : existing?.representative_identity_document_path || null;

        authorizationPath =
            ownershipData.authorizationFile
                ? await uploadOwnershipDocument(
                    userId,
                    propertyId,
                    ownershipData.authorizationFile,
                    "Owner authorisation letter"
                )
                : existing?.authorization_document_path || null;
    }

    if (!ownerIdentityPath || !ownershipProofPath) {
        throw new Error(
            "The owner's identity document and proof of ownership are required."
        );
    }

    if (
        ownershipData.relationship ===
            "authorised_representative" &&
        (!representativeIdentityPath || !authorizationPath)
    ) {
        throw new Error(
            "The representative's identity document and the owner's signed authorisation letter are required."
        );
    }

    const record = {
        property_id: propertyId,
        submitted_by: userId,

        relationship: ownershipData.relationship,

        owner_full_name: ownershipData.owner_full_name,
        owner_phone: ownershipData.owner_phone,
        owner_email: ownershipData.owner_email,
        identification_type: ownershipData.identification_type,

        owner_identity_document_path: ownerIdentityPath,
        ownership_document_path: ownershipProofPath,

        authorization_document_path: authorizationPath,

        representative_full_name:
            ownershipData.representative_full_name,

        representative_phone:
            ownershipData.representative_phone,

        representative_email:
            ownershipData.representative_email,

        representative_identification_type:
            ownershipData.representative_identification_type,

        representative_identity_document_path:
            representativeIdentityPath
    };

    if (existing) {
        // Keep property_id and submitted_by unchanged.
        // Do not include them in the UPDATE payload.
        const {
            property_id,
            submitted_by,
            ...updateRecord
        } = record;

        const { data, error } = await supabase
            .from("property_ownership_records")
            .update(updateRecord)
            .eq("id", existing.id)
            .eq("property_id", propertyId)
            .select("id, verification_status")
            .single();

        if (error || !data) {
            throw new Error(
                "Could not update the existing ownership record: " +
                (error?.message || "No confirmation received.")
            );
        }

        existingOwnershipRecord = {
            ...existing,
            ...updateRecord,
            verification_status: data.verification_status
        };

    } else {
        const { data, error } = await supabase
            .from("property_ownership_records")
            .insert(record)
            .select("id, verification_status")
            .single();

        if (error || !data) {
            throw new Error(
                "Could not create the ownership record: " +
                (error?.message || "No confirmation received.")
            );
        }

        existingOwnershipRecord = {
            id: data.id,
            ...record,
            verification_status: data.verification_status
        };
    }
}

// ==========================================
// PROPERTY COVER PREVIEW
// ==========================================

function showExistingCoverPreview(url) {
    const input = document.getElementById("property-cover-image");

    if (!input || !url) return;

    let preview = document.getElementById(
        "existing-property-cover-preview"
    );

    if (!preview) {
        preview = document.createElement("div");
        preview.id = "existing-property-cover-preview";
        preview.style.marginTop = "12px";
        input.parentElement.appendChild(preview);
    }

    preview.replaceChildren();

    const heading = document.createElement("p");
    heading.textContent = "Current property cover photograph";
    heading.style.fontWeight = "600";

    const image = document.createElement("img");
    image.src = url;
    image.alt = "Existing property cover";
    image.style.width = "180px";
    image.style.height = "120px";
    image.style.objectFit = "cover";
    image.style.borderRadius = "10px";

    const note = document.createElement("p");
    note.textContent =
        "Your existing cover will be retained if you do not upload another.";
    note.style.fontSize = "12px";
    note.style.color = "#666";

    preview.append(heading, image, note);
}

// ==========================================
// LOAD EXISTING PROPERTY COVER
// ==========================================

async function loadExistingCover(propertyId) {
    const { data, error } = await supabase
        .from("property_images")
        .select("id, storage_path, is_cover")
        .eq("property_id", propertyId)
        .eq("is_cover", true)
        .maybeSingle();

    if (error) {
        throw new Error(
            "Could not load the existing cover photograph: " +
            error.message
        );
    }

    existingCover = data || null;

    const input = document.getElementById("property-cover-image");

    if (!existingCover) return;

    if (input) {
        input.required = false;
    }

    const { data: signed, error: signedError } =
        await supabase.storage
            .from(COVER_BUCKET)
            .createSignedUrl(existingCover.storage_path, 3600);

    if (!signedError && signed?.signedUrl) {
        showExistingCoverPreview(signed.signedUrl);
    }
}

// ==========================================
// RENTAL UNIT HELPERS
// ==========================================

function getUnitCards() {
    return Array.from(
        document.querySelectorAll(".unit-card")
    );
}

function addExistingUnitCard(unit) {
    const container = document.getElementById("units-container");
    const firstCard = container?.querySelector(".unit-card");

    if (!container || !firstCard) {
        throw new Error("The rental-unit form could not be found.");
    }

    const card = firstCard.cloneNode(true);

    card.querySelectorAll("input, select, textarea").forEach(field => {
        if (field.type === "file") {
            field.value = "";
        } else {
            field.value = "";
        }
    });

    container.appendChild(card);

    card.dataset.unitId = unit.id;
    card.dataset.originalUnitId = unit.id;

    setUnitField(card, "unit_number[]", unit.unit_number);
    setUnitField(card, "unit_type[]", unit.unit_type);
    setUnitField(card, "unit_rent[]", unit.rent_amount);
    setUnitField(card, "unit_bedrooms[]", unit.bedrooms);
    setUnitField(card, "unit_bathrooms[]", unit.bathrooms);
    setUnitField(
        card,
        "unit_description[]",
        unit.description || ""
    );

    const availabilityMap = {
        available: "Available",
        occupied: "Occupied",
        unavailable: "Coming Soon"
    };

    setUnitField(
        card,
        "unit_availability[]",
        availabilityMap[unit.availability_status] || "Available"
    );

    const removeButton = card.querySelector(".remove-unit");

    if (removeButton) {
        removeButton.disabled = true;
        removeButton.title =
            "Existing units cannot be removed during this editing step.";
    }

    originalUnitIds.add(unit.id);

    return card;
}

// ==========================================
// LOAD EXISTING PROPERTY
// ==========================================

async function loadExistingProperty(user) {
    const { data: property, error } = await supabase
        .from("properties")
        .select(`
            id,
            landlord_id,
            property_name,
            property_type,
            property_category,
            total_floors,
            total_units,
            map_link,
            nearby_facilities,
            rent_payment_channel,
            rent_payment_account_name,
            rent_payment_account_number,
            rent_payment_instructions,
            county,
            town,
            address,
            location_details,
            description,
            status,
            verification_status
        `)
        .eq("id", editPropertyId)
        .eq("landlord_id", user.id)
        .maybeSingle();

    if (error) {
        throw new Error(
            "Could not load the property: " + error.message
        );
    }

    if (!property) {
        throw new Error(
            "Property not found or you do not have permission to edit it."
        );
    }

    if (!EDITABLE_STATUSES.includes(property.status)) {
        throw new Error(
            "This property cannot currently be edited. Only draft properties and properties returned for corrections can be edited."
        );
    }

    isEditMode = true;

    submissionState = {
        propertyId: property.id,
        unitIds: {}
    };

    setFieldValue("property-name", property.property_name);
    setFieldValue("property-type", property.property_type);
    setFieldValue("property-category", property.property_category);
    setFieldValue("floors", property.total_floors);
    setFieldValue("total-units", property.total_units);
    setFieldValue("map-link", property.map_link);
    setFieldValue("nearby", property.nearby_facilities);
    setFieldValue("rent-payment-channel", property.rent_payment_channel);
    setFieldValue("rent-payment-account-name", property.rent_payment_account_name);
    setFieldValue("rent-payment-account-number", property.rent_payment_account_number);
    setFieldValue("rent-payment-instructions", property.rent_payment_instructions);
    setFieldValue("county", property.county);
    setFieldValue("town", property.town);
    setFieldValue("property-address", property.address);
    setFieldValue("description", property.description || "");

    const locationDetails = property.location_details || "";
    const locationParts = locationDetails.split(" — ");

    setFieldValue("estate", locationParts[0] || "");

    setFieldValue(
        "location",
        locationParts.slice(1).join(" — ") || ""
    );

    await loadExistingOwnershipRecord(property.id);

    const { data: units, error: unitsError } = await supabase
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
        .eq("property_id", property.id)
        .order("created_at");

    if (unitsError) {
        throw new Error(
            "Could not load rental units: " + unitsError.message
        );
    }

    if (!units?.length) {
        throw new Error(
            "This property has no saved rental units."
        );
    }

    originalUnitIds.clear();

    const container = document.getElementById("units-container");
    const firstCard = container?.querySelector(".unit-card");

    if (!container || !firstCard) {
        throw new Error("The rental-unit form could not be found.");
    }

    container.querySelectorAll(".unit-card").forEach((card, index) => {
        if (index > 0) card.remove();
    });

    const availabilityMap = {
        available: "Available",
        occupied: "Occupied",
        unavailable: "Coming Soon"
    };

    units.forEach((unit, index) => {
        const card = index === 0
            ? firstCard
            : addExistingUnitCard(unit);

        card.dataset.unitId = unit.id;
        card.dataset.originalUnitId = unit.id;

        setUnitField(card, "unit_number[]", unit.unit_number);
        setUnitField(card, "unit_type[]", unit.unit_type);
        setUnitField(card, "unit_rent[]", unit.rent_amount);
        setUnitField(card, "unit_bedrooms[]", unit.bedrooms);
        setUnitField(card, "unit_bathrooms[]", unit.bathrooms);
        setUnitField(
            card,
            "unit_description[]",
            unit.description || ""
        );

        setUnitField(
            card,
            "unit_availability[]",
            availabilityMap[unit.availability_status] || "Available"
        );

        originalUnitIds.add(unit.id);
    });

    await loadExistingCover(property.id);

    const heading = document.querySelector("h1");

    if (heading) {
        heading.textContent = "Edit Property";
    }

    showSubmissionMessage(
        "Existing property loaded. Review the information and continue through the steps."
    );
}

// ==========================================
// SAVE PROPERTY DETAILS
// ==========================================

function describeAddressConflict(error, fallback) {
    const errorText = String(error?.message || "");

    if (error?.code === "23505" && errorText.includes("properties_canonical_address_unique")) {
        return "This property address is already registered. Check the address or contact LIVIO support.";
    }

    if (error?.code === "23505" && errorText.includes("property_units_property_unit_number_unique")) {
        return "This unit number is already in use at this property. Give each unit a different identifier.";
    }

    return `${fallback}: ${errorText || "Unknown error."}`;
}

async function saveProperty(user, propertyData) {
    const propertyId = submissionState.propertyId;

    const { data: existingProperty, error: lookupError } =
        await supabase
            .from("properties")
            .select("id")
            .eq("id", propertyId)
            .eq("landlord_id", user.id)
            .maybeSingle();

    if (lookupError) {
        throw new Error(
            "Could not check the existing property: " +
            lookupError.message
        );
    }

    if (existingProperty) {
        const { error } = await supabase
            .from("properties")
            .update(propertyData)
            .eq("id", propertyId)
            .eq("landlord_id", user.id);

        if (error) {
            throw new Error(describeAddressConflict(
                error,
                "Could not update property details"
            ));
        }

        return existingProperty;
    }

    const { data: property, error } = await supabase
        .from("properties")
        .insert({
            id: propertyId,
            landlord_id: user.id,
            ...propertyData
        })
        .select("id")
        .single();

    if (!error && property) {
        return property;
    }

    // Recover if the insert succeeded but the response was interrupted.
    const { data: recovered, error: recoveryError } =
        await supabase
            .from("properties")
            .select("id")
            .eq("id", propertyId)
            .eq("landlord_id", user.id)
            .maybeSingle();

    if (recovered) return recovered;

    throw new Error(
        describeAddressConflict(
            error || recoveryError,
            "Property could not be saved"
        )
    );
}

// ==========================================
// SAVE RENTAL UNIT
// ==========================================

async function saveUnit(propertyId, unitData, card, userId, propertyData) {
    let unitId = card.dataset.unitId;
    const unitRecord = {
        ...unitData,
        unit_address: [
            `Unit ${unitData.unit_number}`,
            propertyData.address,
            propertyData.town,
            propertyData.county,
            "Kenya"
        ].filter(Boolean).join(", ")
    };

    if (!unitId) {
        const unitKey = unitData.unit_number.toLowerCase();

        unitId = submissionState.unitIds[unitKey];

        if (!unitId) {
            unitId = crypto.randomUUID();

            submissionState.unitIds[unitKey] = unitId;
            persistSubmissionState(userId);
        }
    }

    const { data: existingUnit, error: lookupError } =
        await supabase
            .from("property_units")
            .select("id")
            .eq("id", unitId)
            .eq("property_id", propertyId)
            .maybeSingle();

    if (lookupError) {
        throw new Error(
            "Could not check rental unit: " + lookupError.message
        );
    }

    if (existingUnit) {
        const { error } = await supabase
            .from("property_units")
            .update(unitRecord)
            .eq("id", unitId)
            .eq("property_id", propertyId);

        if (error) {
            throw new Error(describeAddressConflict(
                error,
                "Could not update rental unit"
            ));
        }

        card.dataset.unitId = unitId;
        return { id: unitId };
    }

    const { data, error } = await supabase
        .from("property_units")
        .insert({
            id: unitId,
            property_id: propertyId,
            ...unitRecord
        })
        .select("id")
        .single();

    if (error || !data) {
        const { data: recovered } = await supabase
            .from("property_units")
            .select("id")
            .eq("id", unitId)
            .eq("property_id", propertyId)
            .maybeSingle();

        if (recovered) {
            card.dataset.unitId = recovered.id;
            return recovered;
        }

        throw new Error(
            describeAddressConflict(
                error,
                "Could not save rental unit"
            )
        );
    }

    card.dataset.unitId = data.id;

    return data;
}

// ==========================================
// PHOTO HASHING
// ==========================================

async function getPhotoHash(photo) {
    const buffer = await photo.arrayBuffer();

    const digest = await crypto.subtle.digest(
        "SHA-256",
        buffer
    );

    return Array.from(new Uint8Array(digest))
        .map(byte => byte.toString(16).padStart(2, "0"))
        .join("");
}

// ==========================================
// UPLOAD RENTAL UNIT PHOTOS
// ==========================================

async function uploadUnitPhotos(
    userId,
    unitId,
    propertyId,
    photos
) {
    const extensions = {
        "image/jpeg": "jpg",
        "image/png": "png",
        "image/webp": "webp"
    };

    const folder = `${userId}/${propertyId}/${unitId}`;

    for (const photo of photos) {
        validatePhoto(photo);

        const extension = extensions[photo.type];
        const hash = await getPhotoHash(photo);

        const fileName = `${hash}.${extension}`;
        const path = `${folder}/${fileName}`;

        const { data: existingFiles, error: listError } =
            await supabase.storage
                .from(PHOTO_BUCKET)
                .list(folder, { search: fileName });

        if (listError) {
            throw new Error(
                "Could not check existing unit photographs: " +
                listError.message
            );
        }

        const alreadyUploaded = (existingFiles || []).some(
            file => file.name === fileName
        );

        if (!alreadyUploaded) {
            const { error } = await supabase.storage
                .from(PHOTO_BUCKET)
                .upload(path, photo, {
                    contentType: photo.type,
                    upsert: false
                });

            if (error) {
                throw new Error(
                    `Could not upload ${photo.name}: ${error.message}`
                );
            }
        }

        const { data: existingRecord, error: recordLookupError } =
            await supabase
                .from("property_unit_images")
                .select("id")
                .eq("unit_id", unitId)
                .eq("storage_path", path)
                .maybeSingle();

        if (recordLookupError) {
            throw new Error(
                "Could not check the unit photograph record: " +
                recordLookupError.message
            );
        }

        if (!existingRecord) {
            const { error } = await supabase
                .from("property_unit_images")
                .insert({
                    unit_id: unitId,
                    storage_path: path
                });

            if (error) {
                throw new Error(
                    "Photograph uploaded but its database record failed: " +
                    error.message
                );
            }
        }
    }
}

// ==========================================
// UPLOAD PROPERTY COVER PHOTO
// ==========================================

async function uploadPropertyCoverPhoto(
    propertyId,
    userId,
    photo
) {
    if (!photo) {
        if (existingCover) return;

        throw new Error(
            "Please upload a main property cover photograph."
        );
    }

    validatePhoto(photo);

    if (existingCover) {
        throw new Error(
            "This property already has a registered cover photograph. Cover replacement is not enabled yet. Continue without selecting another cover."
        );
    }

    const extensions = {
        "image/jpeg": "jpg",
        "image/png": "png",
        "image/webp": "webp"
    };

    const hash = await getPhotoHash(photo);
    const fileName = `${hash}.${extensions[photo.type]}`;

    const folder = `property-covers/${propertyId}`;
    const path = `${folder}/${fileName}`;

    const { data: existingFiles, error: listError } =
        await supabase.storage
            .from(COVER_BUCKET)
            .list(folder, { search: fileName });

    if (listError) {
        throw new Error(
            "Could not check the cover photograph: " +
            listError.message
        );
    }

    const alreadyUploaded = (existingFiles || []).some(
        file => file.name === fileName
    );

    if (!alreadyUploaded) {
        const { error } = await supabase.storage
            .from(COVER_BUCKET)
            .upload(path, photo, {
                contentType: photo.type,
                upsert: false
            });

        if (error) {
            throw new Error(
                "Could not upload property cover: " + error.message
            );
        }
    }

    const { error: insertError } = await supabase
        .from("property_images")
        .insert({
            property_id: propertyId,
            storage_path: path,
            is_cover: true
        });

    if (insertError) {
        // Avoid silently accepting an unrelated database failure.
        const { data: recovered } = await supabase
            .from("property_images")
            .select("id")
            .eq("property_id", propertyId)
            .eq("storage_path", path)
            .maybeSingle();

        if (!recovered) {
            throw new Error(
                "Cover uploaded but its database record failed: " +
                insertError.message
            );
        }
    }

    existingCover = {
        storage_path: path,
        is_cover: true
    };
}

// ==========================================
// COLLECT AND VALIDATE PROPERTY DATA
// ==========================================

function collectPropertyData() {
    const propertyName = getFieldValue("property-name");
    const propertyType = getFieldValue("property-type");
    const propertyCategory = getFieldValue("property-category");
    const floorsValue = getFieldValue("floors");
    const totalUnitsValue = getFieldValue("total-units");
    const mapLink = getFieldValue("map-link");
    const nearbyFacilities = getFieldValue("nearby");
    const rentPaymentChannel = getFieldValue("rent-payment-channel");
    const rentPaymentAccountName = getFieldValue("rent-payment-account-name");
    const rentPaymentAccountNumber = getFieldValue("rent-payment-account-number");
    const rentPaymentInstructions = getFieldValue("rent-payment-instructions");
    const county = getFieldValue("county");
    const town = getFieldValue("town");
    const propertyAddress = getFieldValue("property-address");
    const estate = getFieldValue("estate");
    const directions = getFieldValue("location");
    const description = getFieldValue("description");

    if (
        !propertyName ||
        !propertyType ||
        !county ||
        !town ||
        !propertyAddress ||
        !estate ||
        !directions ||
        !description ||
        !rentPaymentChannel ||
        !rentPaymentAccountName ||
        !rentPaymentAccountNumber
    ) {
        throw new Error(
            "Complete all required property details before submitting."
        );
    }

    if (!floorsValue || !totalUnitsValue) {
        throw new Error(
            "Enter the total number of floors and declared rental units."
        );
    }

    const totalFloors = Number(floorsValue);
    const totalUnits = Number(totalUnitsValue);

    if (
        !Number.isInteger(totalFloors) ||
        totalFloors < 0
    ) {
        throw new Error(
            "The number of floors must be a whole number starting from zero."
        );
    }

    if (
        !Number.isInteger(totalUnits) ||
        totalUnits < 1
    ) {
        throw new Error(
            "The declared total rental units must be a whole number of at least one."
        );
    }

    if (mapLink) {
        try {
            const parsedMapLink = new URL(mapLink);

            if (
                parsedMapLink.protocol !== "https:" &&
                parsedMapLink.protocol !== "http:"
            ) {
                throw new Error();
            }
        } catch {
            throw new Error(
                "Enter a valid Google Maps link or leave the field blank."
            );
        }
    }

    return {
        property_name: propertyName,
        property_type: propertyType,
        address: propertyAddress,
        property_category: propertyCategory || null,
        total_floors: totalFloors,
        total_units: totalUnits,
        map_link: mapLink || null,
        nearby_facilities: nearbyFacilities || null,
        rent_payment_channel: rentPaymentChannel,
        rent_payment_account_name: rentPaymentAccountName,
        rent_payment_account_number: rentPaymentAccountNumber,
        rent_payment_instructions: rentPaymentInstructions || null,
        county,
        town,
        location_details: [
            estate,
            directions
        ].filter(Boolean).join(" — "),
        description
    };
}

// ==========================================
// COLLECT AND VALIDATE RENTAL UNITS
// ==========================================

function collectRentalUnits() {
    const cards = getUnitCards();

    if (!cards.length) {
        throw new Error("Add at least one rental unit.");
    }

    const declaredTotal = Number(getFieldValue("total-units"));

    if (
        !Number.isInteger(declaredTotal) ||
        declaredTotal < 1
    ) {
        throw new Error(
            "Enter a valid declared total of rental units in Stage 1."
        );
    }

    if (cards.length > declaredTotal) {
        throw new Error(
            `You declared ${declaredTotal} total rental units, but entered ${cards.length}. You cannot register more units than the declared total.`
        );
    }

    validateUnitPhotos(cards);

    const availabilityMap = {
        Available: "available",
        Occupied: "occupied",
        "Coming Soon": "unavailable",
        Reserved: "unavailable",
        "Under Maintenance": "unavailable"
    };

    const units = cards.map(card => {
        const get = name =>
            card.querySelector(`[name="${name}"]`);

        const number = get("unit_number[]");
        const type = get("unit_type[]");
        const rent = get("unit_rent[]");
        const bedrooms = get("unit_bedrooms[]");
        const bathrooms = get("unit_bathrooms[]");
        const description = get("unit_description[]");
        const availability = get("unit_availability[]");

        if (
            !number?.value.trim() ||
            !type?.value ||
            !rent?.value ||
            !availability?.value
        ) {
            throw new Error(
                "Complete the unit number, unit type, rent and availability for every rental unit."
            );
        }

        const rentAmount = Number(rent.value);
        const bedroomCount = Number(bedrooms?.value || 0);
        const bathroomCount = Number(bathrooms?.value || 0);

        if (!Number.isFinite(rentAmount) || rentAmount <= 0) {
            throw new Error(
                "Each rental unit must have a valid monthly rent greater than zero."
            );
        }

        if (
            !Number.isInteger(bedroomCount) ||
            bedroomCount < 0 ||
            !Number.isInteger(bathroomCount) ||
            bathroomCount < 0
        ) {
            throw new Error(
                "Bedrooms and bathrooms must be valid whole numbers."
            );
        }

        return {
            card,
            data: {
                unit_number: number.value.trim(),
                unit_type: type.value,
                rent_amount: rentAmount,
                bedrooms: bedroomCount,
                bathrooms: bathroomCount,
                description: description?.value.trim() || null,
                availability_status:
                    availabilityMap[availability.value] ||
                    availability.value.toLowerCase()
            }
        };
    });

    const numbers = units.map(
        unit => unit.data.unit_number.toLowerCase()
    );

    if (new Set(numbers).size !== numbers.length) {
        throw new Error(
            "Each rental unit must have a unique unit number."
        );
    }

    const submittedExistingIds = new Set(
        units.map(unit =>
            unit.card.dataset.originalUnitId
        ).filter(Boolean)
    );

    for (const originalId of originalUnitIds) {
        if (!submittedExistingIds.has(originalId)) {
            throw new Error(
                "An existing rental unit is missing. Existing units must remain on the form during this editing step."
            );
        }
    }

    return units;
}

// ==========================================
// MAIN PROPERTY SUBMISSION
// ==========================================


async function submitProperty() {
    if (!form || !message || !submitButton) return;
    if (isSubmitting || submitButton.disabled) return;

    isSubmitting = true;
    submitButton.disabled = true;
    submitButton.textContent = "Saving...";

    try {
        const {
            data: { user },
            error: authError
        } = await supabase.auth.getUser();

        if (authError || !user) {
            throw new Error(
                "Your session has expired. Please log in again."
            );
        }

        const { data: profile, error: profileError } =
            await supabase
                .from("profiles")
                .select("role, account_status")
                .eq("id", user.id)
                .single();

        if (profileError || !profile) {
            throw new Error(
                "Unable to verify your LIVIO profile: " +
                (profileError?.message || "")
            );
        }

        if (
            profile.role !== "landlord" ||
            profile.account_status !== "active"
        ) {
            throw new Error(
                "Only active landlord accounts can submit properties."
            );
        }

        if (!submissionState) {
            loadSubmissionState(user.id);
        }

        if (
            isEditMode &&
            submissionState.propertyId !== editPropertyId
        ) {
            throw new Error(
                "The editing session does not match the property."
            );
        }

        const ownershipData = collectOwnershipData();
        const propertyData = collectPropertyData();
        const units = collectRentalUnits();

        const coverPhoto = getFile("property-cover-image");

        showSubmissionMessage(
            "Saving property details..."
        );

        const property = await saveProperty(
            user,
            propertyData
        );

        showSubmissionMessage(
            "Saving ownership information and uploading documents..."
        );

        await saveOwnershipRecord(
            property.id,
            user.id,
            ownershipData
        );

        await uploadPropertyCoverPhoto(
            property.id,
            user.id,
            coverPhoto
        );

        for (let index = 0; index < units.length; index++) {
            const unit = units[index];

            showSubmissionMessage(
                `Saving rental unit ${index + 1} of ${units.length}...`
            );

            const savedUnit = await saveUnit(
                property.id,
                unit.data,
                unit.card,
                user.id,
                propertyData
            );

            const photoInput = unit.card.querySelector(
                'input[name="unit_photos[]"]'
            );

            const photos = Array.from(
                photoInput?.files || []
            );

            if (photos.length) {
                showSubmissionMessage(
                    `Uploading photographs for rental unit ${index + 1}...`
                );

                await uploadUnitPhotos(
                    user.id,
                    savedUnit.id,
                    property.id,
                    photos
                );
            }
        }

        // Submit only after all property information,
        // ownership records, units and photographs are saved.
        showSubmissionMessage(
            "Saving complete. Sending property for administrator review..."
        );

        // Use the secure database submission function.
        const { data: submitted, error: submitError } =
            await supabase.rpc("submit_property_for_review", {
                p_property_id: property.id
            });

        // Confirm the database accepted the submission.
        if (submitError || !submitted) {
            throw new Error(
                "The property information was saved, but submission failed: " +
                (submitError?.message || "No confirmation received.")
            );
        }

        // Verify both returned statuses.
        if (
            submitted.status !== "submitted" ||
            submitted.verification_status !== "pending"
        ) {
            throw new Error(
                "The property submission was not confirmed."
            );
        }

        // Clear saved form state only after successful submission.
        if (!isEditMode) {
            clearSubmissionState(user.id);
        }

        showSubmissionMessage(
            "Property submitted successfully. Ownership documents have been received. The property is awaiting LIVIO administrator review."
        );

        submitButton.textContent = "Submitted";
        submitButton.disabled = true;

    } catch (error) {
        console.error(
            "LIVIO property submission error:",
            error
        );

        showSubmissionMessage(
            error.message || "Property submission failed.",
            true
        );

        submitButton.disabled = false;
        submitButton.textContent = "Retry Submission";

    } finally {
        isSubmitting = false;
    }
}

// ==========================================
// PAGE INITIALISATION
// ==========================================
async function initialisePropertyForm() {
    try {
        const {
            data: { user },
            error
        } = await supabase.auth.getUser();

        if (error || !user) {
            throw new Error(
                "Please log in before adding or editing a property."
            );
        }

        editPropertyId = getEditId();

        if (editPropertyId) {
            await loadExistingProperty(user);
        } else {
            loadSubmissionState(user.id);
        }

    } catch (error) {
        console.error(
            "Property form initialisation error:",
            error
        );

        showSubmissionMessage(
            error.message || "Could not initialise the property form.",
            true
        );

        if (submitButton) {
            submitButton.disabled = true;
        }
    }
}

// ==========================================
// EVENT LISTENER
// ==========================================

window.addEventListener(
    "livio:submit-property",
    submitProperty
);

initialisePropertyForm();
