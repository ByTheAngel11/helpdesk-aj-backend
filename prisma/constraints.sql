-- Ejecutar después de generar/aplicar la migración base de Prisma.
-- Debe versionarse dentro de una migración SQL, NO ejecutarse a mano en producción.
CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_unique ON users (lower(email));
CREATE UNIQUE INDEX IF NOT EXISTS categories_name_lower_unique ON ticket_categories (lower(name));
ALTER TABLE conversations ADD CONSTRAINT conversation_exactly_one_owner CHECK (((user_id IS NOT NULL)::int + (guest_session_id IS NOT NULL)::int) = 1);
ALTER TABLE agents ADD CONSTRAINT agents_capacity_five CHECK (capacity = 5);
ALTER TABLE email_verifications ADD CONSTRAINT attempts_nonnegative CHECK (attempt_count >= 0);
ALTER TABLE tickets ADD CONSTRAINT resolved_requires_solution CHECK (
    (status <> 'RESOLVED') OR (resolution_text IS NOT NULL AND length(btrim(resolution_text)) > 0 AND resolved_at IS NOT NULL));
ALTER TABLE attachments ADD CONSTRAINT attachments_exactly_one_parent CHECK (((message_id IS NOT NULL)::int + (ticket_id IS NOT NULL)::int) = 1);
ALTER TABLE attachments ADD CONSTRAINT attachments_mime_check CHECK (mime_type IN ('image/jpeg','image/png','application/pdf'));
ALTER TABLE attachments ADD CONSTRAINT attachments_size_check CHECK (size_bytes BETWEEN 1 AND 5242880);
ALTER TABLE sla_policies ADD CONSTRAINT sla_target_positive CHECK (first_response_minutes > 0 AND resolution_minutes > 0);
ALTER TABLE business_hours ADD CONSTRAINT business_weekday_check CHECK (weekday BETWEEN 1 AND 7);
ALTER TABLE business_hours ADD CONSTRAINT business_time_check CHECK (start_time < end_time);
ALTER TABLE order_items ADD CONSTRAINT item_quantity_positive CHECK (quantity > 0 AND unit_price >= 0);
ALTER TABLE bot_sessions ADD CONSTRAINT invalid_attempts_nonnegative CHECK (invalid_attempts >= 0);
ALTER TABLE bot_flow_versions ADD CONSTRAINT flow_version_positive CHECK (version_number >= 1);
ALTER TABLE sla_cycles ADD CONSTRAINT cycle_number_positive CHECK (cycle_number >= 1);
CREATE UNIQUE INDEX IF NOT EXISTS single_bot_start_per_version ON bot_nodes(version_id) WHERE is_start = TRUE;
ALTER TABLE assignment_rotation ADD CONSTRAINT rotation_singleton CHECK (id = 1);
ALTER TABLE system_settings ADD CONSTRAINT settings_singleton CHECK (id = 1);
-- Transiciones de estado, titularidad de pedidos, limitación de capacidad concurrente y
-- publicación/compatibilidad de nodos son invariantes de CASOS DE USO y TRANSACTORES;
-- no basta una restricción CHECK estática para esos escenarios.
