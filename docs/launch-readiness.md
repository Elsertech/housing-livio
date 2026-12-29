# LIVIO launch readiness

## Local launch work completed

- Public verified unit pages provide viewing and rental application forms. Submissions are restricted by row level security to active user accounts and currently available units.
- Active tenants can file maintenance requests against units in their tenancy.
- Administrators can review and update viewing, rental application, and maintenance request statuses at `admin/housing-requests.html`.
- Administrators can assign properties to active property managers at `admin/property-managers.html`. Assigned managers can see property and unit addresses in their portfolio dashboard.
- Each tenancy gets a unique LIVIO payment reference. Tenants can report payment details; admins verify receipt in the rent payment ledger, and landlords can view records for their properties.
- Each property registration requires a public payment channel, account name, and account number. All units in that property use the same recipient account; the tenancy's LIVIO code identifies the unit payment.
- An admin can activate a tenancy only from an approved application for that exact available unit; activation marks the unit occupied, updates the tenant role, and issues the payment code.

## Production database steps

The new workflows depend on the migrations below, applied in order. Run each read-only preflight first, inspect its results, and apply a migration only after its preflight is clean:

1. `202612010001_stage1_property_details.preflight.sql`, then `202612010001_stage1_property_details.sql`.
2. `202612020001_relocation_unit_addresses.preflight.sql`, then `202612020001_relocation_unit_addresses.sql`.
3. `202612030001_home_request_workflows.preflight.sql`, then `202612030001_home_request_workflows.sql`.
4. `202612040001_property_manager_assignments.preflight.sql`, then `202612040001_property_manager_assignments.sql`.
5. `202612050001_rent_payment_tracking.preflight.sql`, then `202612050001_rent_payment_tracking.sql`.
6. `202612060001_property_public_payment_accounts.preflight.sql`, then `202612060001_property_public_payment_accounts.sql`.
7. `202612060002_landlord_public_payment_account_updates.preflight.sql`, then `202612060002_landlord_public_payment_account_updates.sql`.
8. `202612070001_admin_tenant_activation.preflight.sql`, then `202612070001_admin_tenant_activation.sql`.

All four migrations above were applied to the linked production Supabase project after preflight. The preflight found zero duplicate property addresses, unit numbers, or generated unit addresses, and no properties missing an address. It found zero active tenancy rows and no `tenancies.unit_id` column, so the relocation migration added the unit link and requires a unit before any tenancy can be marked active. No existing tenant-to-unit assignment was inferred.

Postflight confirmed the unit address column and tenancy unit link exist, all five workflow tables have row level security enabled, all three eligibility helpers and the key unique indexes exist, and all generated unit addresses are populated. There are currently no active property-manager profiles to assign; create/activate manager accounts before assigning portfolios.

The rent ledger migration is also applied. It added a unique `LIV-…` code for each tenancy and a row-level-secured rent payment ledger. Postflight confirmed the tenancy code trigger and unique index, payment table policies, and no invalid existing codes. Payment reports stay submitted until an administrator verifies receipt.

Property-level public rent accounts are now supported and required for new registrations and publication. The landlord account-update RPC is installed, and each landlord can fill in the public account on their property card. The five properties that were already verified had no account details before this change; their owners still need to enter the public recipient details before tenants can use those account instructions.

Approved application to active tenancy is now supported through the admin onboarding page. The activation function checks the approved application, account, exact unit, property verification, availability, and public payment account before it issues tenant access.

## Payments and release

Property accounts can now be entered by each landlord. Tenants can see the verified property's public recipient details, use their tenancy-specific payment code, and submit a report. Payment reports still need manual verification. Automatic payment prompts and confirmation need a selected provider's merchant setup, webhook credentials, and a server-side integration.

No hosting target or deployment credentials are configured here, so the code changes still need to be deployed to the selected production host.
