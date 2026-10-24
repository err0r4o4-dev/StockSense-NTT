-- Check both login and effective roles: SET ROLE must not conceal a privileged
-- session, and NOINHERIT membership still permits SET ROLE to a privileged role.
SELECT has_schema_privilege(current_user, 'public', 'CREATE')
    OR has_schema_privilege(session_user, 'public', 'CREATE')
    OR EXISTS (
      SELECT 1 FROM pg_roles r
      WHERE (r.rolsuper OR r.rolbypassrls OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication
        OR EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
                   WHERE c.relowner=r.oid AND n.nspname='public')
        OR EXISTS (SELECT 1 FROM pg_namespace n WHERE n.nspowner=r.oid AND n.nspname='public'))
        AND (r.rolname=current_user OR r.rolname=session_user
             OR pg_has_role(current_user, r.oid, 'MEMBER')
             OR pg_has_role(session_user, r.oid, 'MEMBER'))
    );
