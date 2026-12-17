-- Audit log is append-only (spec §7.2.4, D24). UPDATE and DELETE are refused at the database level.
-- In production the application role must also lack TRUNCATE on audit_logs and settings_history.
CREATE OR REPLACE FUNCTION fasily_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'table % is append-only', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER audit_logs_append_only BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION fasily_append_only();
--> statement-breakpoint
CREATE TRIGGER settings_history_append_only BEFORE UPDATE OR DELETE ON settings_history
  FOR EACH ROW EXECUTE FUNCTION fasily_append_only();
--> statement-breakpoint
CREATE TRIGGER status_history_append_only BEFORE UPDATE OR DELETE ON status_history
  FOR EACH ROW EXECUTE FUNCTION fasily_append_only();
--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS customer_no_seq START 1;
