-- Contenance informative d'un lot à usage multiple (migration 021).
--
-- Les lots déjà reçus restent sans contenance. Rien n'est converti :
-- le stock continue de se compter en pièces, et aucune séance n'est modifiée.
--
-- content_amount : entier de 1 à 100 000, vide si pas de contenance.
-- content_unit   : ML, CL, L, G ou KG, vide avec le nombre.
-- Les deux vont ensemble, et seulement pour un usage multiple.
-- Ces règles sont vérifiées en Rust : un CHECK ajouté par ALTER
-- ne peut citer que sa propre colonne.

ALTER TABLE lots ADD COLUMN content_amount INTEGER
    CHECK (content_amount IS NULL OR (content_amount >= 1 AND content_amount <= 100000));

ALTER TABLE lots ADD COLUMN content_unit TEXT
    CHECK (content_unit IS NULL OR content_unit IN ('ML', 'CL', 'L', 'G', 'KG'));

-- Journal d'audit : déclencheurs recréés pour suivre les nouvelles colonnes.

DROP TRIGGER IF EXISTS audit_lots_insert;
DROP TRIGGER IF EXISTS audit_lots_update;
DROP TRIGGER IF EXISTS audit_lots_delete;
CREATE TRIGGER audit_lots_insert AFTER INSERT ON lots
BEGIN
    INSERT INTO audit_log (occurred_at, action, entity, entity_id, label, client_id, session_id, lot_id, before_json, after_json)
    VALUES (strftime('%Y-%m-%dT%H:%M:%S', 'now'), 'CREATE', 'lot', NEW.id,
        NEW.name || ' · lot ' || NEW.lot_number,
        NULL, NULL, NEW.id, NULL,
        json_object('name', NEW.name, 'lot_number', NEW.lot_number, 'creation_date', NEW.creation_date, 'expiration_date', NEW.expiration_date, 'single_use', NEW.single_use, 'after_opening_months', NEW.after_opening_months, 'product_url', NEW.product_url, 'category_id', NEW.category_id, 'product_id', NEW.product_id, 'content_amount', NEW.content_amount, 'content_unit', NEW.content_unit, 'archived_at', NEW.archived_at));
END;
CREATE TRIGGER audit_lots_update AFTER UPDATE ON lots
WHEN NEW.name IS NOT OLD.name
    OR NEW.lot_number IS NOT OLD.lot_number
    OR NEW.creation_date IS NOT OLD.creation_date
    OR NEW.expiration_date IS NOT OLD.expiration_date
    OR NEW.single_use IS NOT OLD.single_use
    OR NEW.after_opening_months IS NOT OLD.after_opening_months
    OR NEW.product_url IS NOT OLD.product_url
    OR NEW.category_id IS NOT OLD.category_id
    OR NEW.product_id IS NOT OLD.product_id
    OR NEW.content_amount IS NOT OLD.content_amount
    OR NEW.content_unit IS NOT OLD.content_unit
    OR NEW.archived_at IS NOT OLD.archived_at
BEGIN
    INSERT INTO audit_log (occurred_at, action, entity, entity_id, label, client_id, session_id, lot_id, before_json, after_json)
    VALUES (strftime('%Y-%m-%dT%H:%M:%S', 'now'), 'UPDATE', 'lot', NEW.id,
        NEW.name || ' · lot ' || NEW.lot_number,
        NULL, NULL, NEW.id,
        json_object('name', OLD.name, 'lot_number', OLD.lot_number, 'creation_date', OLD.creation_date, 'expiration_date', OLD.expiration_date, 'single_use', OLD.single_use, 'after_opening_months', OLD.after_opening_months, 'product_url', OLD.product_url, 'category_id', OLD.category_id, 'product_id', OLD.product_id, 'content_amount', OLD.content_amount, 'content_unit', OLD.content_unit, 'archived_at', OLD.archived_at),
        json_object('name', NEW.name, 'lot_number', NEW.lot_number, 'creation_date', NEW.creation_date, 'expiration_date', NEW.expiration_date, 'single_use', NEW.single_use, 'after_opening_months', NEW.after_opening_months, 'product_url', NEW.product_url, 'category_id', NEW.category_id, 'product_id', NEW.product_id, 'content_amount', NEW.content_amount, 'content_unit', NEW.content_unit, 'archived_at', NEW.archived_at));
END;
CREATE TRIGGER audit_lots_delete AFTER DELETE ON lots
BEGIN
    INSERT INTO audit_log (occurred_at, action, entity, entity_id, label, client_id, session_id, lot_id, before_json, after_json)
    VALUES (strftime('%Y-%m-%dT%H:%M:%S', 'now'), 'DELETE', 'lot', OLD.id,
        OLD.name || ' · lot ' || OLD.lot_number,
        NULL, NULL, OLD.id,
        json_object('name', OLD.name, 'lot_number', OLD.lot_number, 'creation_date', OLD.creation_date, 'expiration_date', OLD.expiration_date, 'single_use', OLD.single_use, 'after_opening_months', OLD.after_opening_months, 'product_url', OLD.product_url, 'category_id', OLD.category_id, 'product_id', OLD.product_id, 'content_amount', OLD.content_amount, 'content_unit', OLD.content_unit, 'archived_at', OLD.archived_at),
        NULL);
END;
