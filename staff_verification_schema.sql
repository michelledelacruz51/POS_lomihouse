ALTER TABLE public.staff
    ADD COLUMN IF NOT EXISTS staff_name text,
    ADD COLUMN IF NOT EXISTS contact_information text,
    ADD COLUMN IF NOT EXISTS employment_status text,
    ADD COLUMN IF NOT EXISTS valid_id_type text,
    ADD COLUMN IF NOT EXISTS valid_id_reference text,
    ADD COLUMN IF NOT EXISTS face_verification_status text,
    ADD COLUMN IF NOT EXISTS face_verification_date timestamptz;

UPDATE public.staff
SET staff_name = COALESCE(staff_name, name),
    contact_information = COALESCE(contact_information, email),
    employment_status = COALESCE(
        employment_status,
        CASE WHEN active IS TRUE THEN 'Active' ELSE 'Inactive' END
    )
WHERE staff_name IS NULL
   OR contact_information IS NULL
   OR employment_status IS NULL;
