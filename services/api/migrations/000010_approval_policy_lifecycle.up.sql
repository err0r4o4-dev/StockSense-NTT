ALTER TABLE approval_policies
 ADD COLUMN version integer NOT NULL DEFAULT 1 CHECK(version>0),
 ADD COLUMN active boolean NOT NULL DEFAULT true;
