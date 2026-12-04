-- 0030 role access: doctors get the queue (they see only their own patients there and can call the next one to the chair),
-- Accounts can send messages (payment reminders from the dues list). Adds the permission to every clinic's doctor and
-- accountant role and leaves the rest of each role as it is. Safe to run more than once.
update public.roles set permissions = array_append(permissions, 'queue.manage'), updated_at = now()
 where key = 'doctor' and not ('queue.manage' = any(permissions));
update public.roles set permissions = array_append(permissions, 'comms.send'), updated_at = now()
 where key = 'accountant' and not ('comms.send' = any(permissions));
