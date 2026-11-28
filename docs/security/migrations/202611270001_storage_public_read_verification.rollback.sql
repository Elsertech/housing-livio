-- LIVIO Phase 1 rollback: restore the exact audited public Storage policies.
--
-- WARNING: this reopens public reads of published-but-unverified files.
-- It is intended only for recovery from a confirmed deployment failure.
--
-- The precondition requires the exact seven-policy post-migration inventory,
-- including all non-target owner/admin definitions. It refuses to overwrite
-- any unexpected policy change. The postcondition verifies the exact original
-- seven-policy baseline. Only the two target policies are recreated.

BEGIN;

DO $rollback_precondition$
BEGIN
    IF EXISTS (
        WITH expected(policyname, permissive, cmd, roles, qual, with_check) AS (
            VALUES
            ('Active administrators can view all unit photo files', 'PERMISSIVE', 'SELECT', ARRAY['authenticated']::name[], $q$((bucket_id='property-unit-photos'::text)AND(array_length(storage.foldername(name),1)=3)AND(EXISTS(SELECT1FROMadmin_usersauWHERE((au.user_id=(SELECTauth.uid()ASuid))AND(au.status='active'::text))))AND(EXISTS(SELECT1FROM(propertiespJOINproperty_unitsuON((u.property_id=p.id)))WHERE(((p.id)::text=(storage.foldername(objects.name))[2])AND((u.id)::text=(storage.foldername(objects.name))[3])AND((p.landlord_id)::text=(storage.foldername(objects.name))[1])))))$q$, NULL::text),
            ('Active administrators can view property cover files', 'PERMISSIVE', 'SELECT', ARRAY['authenticated']::name[], $q$((bucket_id='property-unit-photos'::text)AND((storage.foldername(name))[1]='property-covers'::text)AND(EXISTS(SELECT1FROMadmin_usersauWHERE((au.user_id=(SELECTauth.uid()ASuid))AND(au.status='active'::text)))))$q$, NULL::text),
            ('Landlords can view own ownership documents', 'PERMISSIVE', 'SELECT', ARRAY['authenticated']::name[], $q$((bucket_id='property-ownership-documents'::text)AND(array_length(storage.foldername(name),1)=2)AND((storage.foldername(name))[1]=(auth.uid())::text)AND(EXISTS(SELECT1FROM(property_ownership_recordsrJOINpropertiespON((p.id=r.property_id)))WHERE(((r.property_id)::text=(storage.foldername(objects.name))[2])AND(r.submitted_by=auth.uid())AND(p.landlord_id=auth.uid())AND((r.ownership_document_path=objects.name)OR(r.authorization_document_path=objects.name)OR(r.owner_identity_document_path=objects.name)OR(r.representative_identity_document_path=objects.name))))))$q$, NULL::text),
            ('Landlords can view own property cover files', 'PERMISSIVE', 'SELECT', ARRAY['authenticated']::name[], $q$((bucket_id='property-unit-photos'::text)AND((storage.foldername(name))[1]='property-covers'::text)AND(EXISTS(SELECT1FROMpropertiespWHERE(((p.id)::text=(storage.foldername(objects.name))[2])AND(p.landlord_id=(SELECTauth.uid()ASuid))))))$q$, NULL::text),
            ('Public can view published property cover files', 'PERMISSIVE', 'SELECT', ARRAY['anon','authenticated']::name[], $q$((bucket_id='property-unit-photos'::text)AND((storage.foldername(name))[1]='property-covers'::text)AND(EXISTS(SELECT1FROMpropertiespWHERE(((p.id)::text=(storage.foldername(objects.name))[2])AND(p.status='published'::text)AND(p.verification_status='verified'::text)))))$q$, NULL::text),
            ('Verification administrators can view ownership documents', 'PERMISSIVE', 'SELECT', ARRAY['authenticated']::name[], $q$((bucket_id='property-ownership-documents'::text)AND(array_length(storage.foldername(name),1)=2)AND(EXISTS(SELECT1FROMadmin_usersauWHERE((au.user_id=auth.uid())AND(au.status='active'::text)AND(au.role=ANY(ARRAY['super_admin'::text,'verification_officer'::text])))))AND(EXISTS(SELECT1FROMproperty_ownership_recordsrWHERE(((r.property_id)::text=(storage.foldername(objects.name))[2])AND((r.ownership_document_path=objects.name)OR(r.authorization_document_path=objects.name)OR(r.owner_identity_document_path=objects.name)OR(r.representative_identity_document_path=objects.name))))))$q$, NULL::text),
            ('View permitted unit photos', 'PERMISSIVE', 'SELECT', ARRAY['anon','authenticated']::name[], $q$((bucket_id='property-unit-photos'::text)AND(array_length(storage.foldername(name),1)=3)AND(EXISTS(SELECT1FROM(propertiespJOINproperty_unitsuON((u.property_id=p.id)))WHERE(((p.id)::text=(storage.foldername(objects.name))[2])AND((u.id)::text=(storage.foldername(objects.name))[3])AND(((p.landlord_id=auth.uid())AND((p.landlord_id)::text=(storage.foldername(objects.name))[1]))OR((p.status='published'::text)AND(p.verification_status='verified'::text)))))))$q$, NULL::text)
        ),
        actual AS (
            SELECT policyname, permissive, cmd, roles, qual, with_check
            FROM pg_policies
            WHERE schemaname = 'storage'
              AND tablename = 'objects'
              AND cmd IN ('SELECT', 'ALL')
        ),
        differences AS (
            SELECT e.policyname
            FROM expected e
            LEFT JOIN actual a USING (policyname)
            WHERE a.policyname IS NULL
               OR a.permissive IS DISTINCT FROM e.permissive
               OR a.cmd IS DISTINCT FROM e.cmd
               OR a.roles IS DISTINCT FROM e.roles
               OR regexp_replace(coalesce(a.qual, ''), '[[:space:]]+', '', 'g')
                    IS DISTINCT FROM regexp_replace(e.qual, '[[:space:]]+', '', 'g')
               OR a.with_check IS DISTINCT FROM e.with_check
            UNION ALL
            SELECT a.policyname
            FROM actual a
            LEFT JOIN expected e USING (policyname)
            WHERE e.policyname IS NULL
        )
        SELECT 1 FROM differences
    ) THEN
        RAISE EXCEPTION
            'Rollback stopped: current Storage read-policy inventory is not the exact expected post-migration state.';
    END IF;
END;
$rollback_precondition$;

DROP POLICY "Public can view published property cover files" ON storage.objects;
CREATE POLICY "Public can view published property cover files"
ON storage.objects
AS PERMISSIVE
FOR SELECT
TO anon, authenticated
USING (
    bucket_id = 'property-unit-photos'
    AND (storage.foldername(name))[1] = 'property-covers'
    AND EXISTS (
        SELECT 1
        FROM public.properties AS p
        WHERE p.id::text = (storage.foldername(objects.name))[2]
          AND p.status = 'published'
    )
);

DROP POLICY "View permitted unit photos" ON storage.objects;
CREATE POLICY "View permitted unit photos"
ON storage.objects
AS PERMISSIVE
FOR SELECT
TO anon, authenticated
USING (
    bucket_id = 'property-unit-photos'
    AND array_length(storage.foldername(name), 1) = 3
    AND EXISTS (
        SELECT 1
        FROM public.properties AS p
        JOIN public.property_units AS u
          ON u.property_id = p.id
        WHERE p.id::text = (storage.foldername(objects.name))[2]
          AND u.id::text = (storage.foldername(objects.name))[3]
          AND (
              (
                  p.landlord_id = auth.uid()
                  AND p.landlord_id::text = (storage.foldername(objects.name))[1]
              )
              OR p.status = 'published'
          )
    )
);

DO $rollback_postcondition$
BEGIN
    IF EXISTS (
        WITH expected(policyname, permissive, cmd, roles, qual, with_check) AS (
            VALUES
            ('Active administrators can view all unit photo files', 'PERMISSIVE', 'SELECT', ARRAY['authenticated']::name[], $q$((bucket_id='property-unit-photos'::text)AND(array_length(storage.foldername(name),1)=3)AND(EXISTS(SELECT1FROMadmin_usersauWHERE((au.user_id=(SELECTauth.uid()ASuid))AND(au.status='active'::text))))AND(EXISTS(SELECT1FROM(propertiespJOINproperty_unitsuON((u.property_id=p.id)))WHERE(((p.id)::text=(storage.foldername(objects.name))[2])AND((u.id)::text=(storage.foldername(objects.name))[3])AND((p.landlord_id)::text=(storage.foldername(objects.name))[1])))))$q$, NULL::text),
            ('Active administrators can view property cover files', 'PERMISSIVE', 'SELECT', ARRAY['authenticated']::name[], $q$((bucket_id='property-unit-photos'::text)AND((storage.foldername(name))[1]='property-covers'::text)AND(EXISTS(SELECT1FROMadmin_usersauWHERE((au.user_id=(SELECTauth.uid()ASuid))AND(au.status='active'::text)))))$q$, NULL::text),
            ('Landlords can view own ownership documents', 'PERMISSIVE', 'SELECT', ARRAY['authenticated']::name[], $q$((bucket_id='property-ownership-documents'::text)AND(array_length(storage.foldername(name),1)=2)AND((storage.foldername(name))[1]=(auth.uid())::text)AND(EXISTS(SELECT1FROM(property_ownership_recordsrJOINpropertiespON((p.id=r.property_id)))WHERE(((r.property_id)::text=(storage.foldername(objects.name))[2])AND(r.submitted_by=auth.uid())AND(p.landlord_id=auth.uid())AND((r.ownership_document_path=objects.name)OR(r.authorization_document_path=objects.name)OR(r.owner_identity_document_path=objects.name)OR(r.representative_identity_document_path=objects.name))))))$q$, NULL::text),
            ('Landlords can view own property cover files', 'PERMISSIVE', 'SELECT', ARRAY['authenticated']::name[], $q$((bucket_id='property-unit-photos'::text)AND((storage.foldername(name))[1]='property-covers'::text)AND(EXISTS(SELECT1FROMpropertiespWHERE(((p.id)::text=(storage.foldername(objects.name))[2])AND(p.landlord_id=(SELECTauth.uid()ASuid))))))$q$, NULL::text),
            ('Public can view published property cover files', 'PERMISSIVE', 'SELECT', ARRAY['anon','authenticated']::name[], $q$((bucket_id='property-unit-photos'::text)AND((storage.foldername(name))[1]='property-covers'::text)AND(EXISTS(SELECT1FROMpropertiespWHERE(((p.id)::text=(storage.foldername(objects.name))[2])AND(p.status='published'::text)))))$q$, NULL::text),
            ('Verification administrators can view ownership documents', 'PERMISSIVE', 'SELECT', ARRAY['authenticated']::name[], $q$((bucket_id='property-ownership-documents'::text)AND(array_length(storage.foldername(name),1)=2)AND(EXISTS(SELECT1FROMadmin_usersauWHERE((au.user_id=auth.uid())AND(au.status='active'::text)AND(au.role=ANY(ARRAY['super_admin'::text,'verification_officer'::text])))))AND(EXISTS(SELECT1FROMproperty_ownership_recordsrWHERE(((r.property_id)::text=(storage.foldername(objects.name))[2])AND((r.ownership_document_path=objects.name)OR(r.authorization_document_path=objects.name)OR(r.owner_identity_document_path=objects.name)OR(r.representative_identity_document_path=objects.name))))))$q$, NULL::text),
            ('View permitted unit photos', 'PERMISSIVE', 'SELECT', ARRAY['anon','authenticated']::name[], $q$((bucket_id='property-unit-photos'::text)AND(array_length(storage.foldername(name),1)=3)AND(EXISTS(SELECT1FROM(propertiespJOINproperty_unitsuON((u.property_id=p.id)))WHERE(((p.id)::text=(storage.foldername(objects.name))[2])AND((u.id)::text=(storage.foldername(objects.name))[3])AND(((p.landlord_id=auth.uid())AND((p.landlord_id)::text=(storage.foldername(objects.name))[1]))OR(p.status='published'::text))))))$q$, NULL::text)
        ),
        actual AS (
            SELECT policyname, permissive, cmd, roles, qual, with_check
            FROM pg_policies
            WHERE schemaname = 'storage'
              AND tablename = 'objects'
              AND cmd IN ('SELECT', 'ALL')
        ),
        differences AS (
            SELECT e.policyname
            FROM expected e
            LEFT JOIN actual a USING (policyname)
            WHERE a.policyname IS NULL
               OR a.permissive IS DISTINCT FROM e.permissive
               OR a.cmd IS DISTINCT FROM e.cmd
               OR a.roles IS DISTINCT FROM e.roles
               OR regexp_replace(coalesce(a.qual, ''), '[[:space:]]+', '', 'g')
                    IS DISTINCT FROM regexp_replace(e.qual, '[[:space:]]+', '', 'g')
               OR a.with_check IS DISTINCT FROM e.with_check
            UNION ALL
            SELECT a.policyname
            FROM actual a
            LEFT JOIN expected e USING (policyname)
            WHERE e.policyname IS NULL
        )
        SELECT 1 FROM differences
    ) THEN
        RAISE EXCEPTION
            'Rollback postcondition failed: the exact original Storage policy baseline was not restored.';
    END IF;
END;
$rollback_postcondition$;

COMMIT;
