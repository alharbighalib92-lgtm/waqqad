-- Staff management is the owner's alone (spec §3, D11); the delegable permission no longer exists.
DELETE FROM "staff_permissions" WHERE "permission" = 'staff.manage';
