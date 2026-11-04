-- Contenance d'une fiche produit à usage multiple (migration 022).
--
-- Comme la durée après ouverture : la fiche porte l'étiquette, et chaque lot
-- reçu ensuite en garde une copie (colonnes déjà ajoutées sur lots, migration 021).
-- Les fiches et les lots déjà enregistrés restent sans contenance.
-- Rien n'est décompté : le stock continue de se compter en pièces.
--
-- content_amount : entier de 1 à 100 000, vide si pas de contenance.
-- content_unit   : ML, CL, L, G ou KG, vide avec le nombre.
-- Les deux vont ensemble, et seulement pour un usage multiple.
-- Ces règles sont vérifiées en Rust : un CHECK ajouté par ALTER
-- ne peut citer que sa propre colonne.

ALTER TABLE product_sheets ADD COLUMN content_amount INTEGER
    CHECK (content_amount IS NULL OR (content_amount >= 1 AND content_amount <= 100000));

ALTER TABLE product_sheets ADD COLUMN content_unit TEXT
    CHECK (content_unit IS NULL OR content_unit IN ('ML', 'CL', 'L', 'G', 'KG'));

-- Journal d'audit : déclencheurs recréés pour suivre les nouvelles colonnes.

DROP TRIGGER IF EXISTS audit_product_sheets_insert;
DROP TRIGGER IF EXISTS audit_product_sheets_update;
DROP TRIGGER IF EXISTS audit_product_sheets_delete;
CREATE TRIGGER audit_product_sheets_insert AFTER INSERT ON product_sheets
BEGIN
    INSERT INTO audit_log (occurred_at, action, entity, entity_id, label, client_id, session_id, lot_id, before_json, after_json)
    VALUES (strftime('%Y-%m-%dT%H:%M:%S', 'now'), 'CREATE', 'product', NEW.id,
        CASE WHEN NEW.brand IS NULL THEN NEW.name ELSE NEW.brand || ' · ' || NEW.name END,
        NULL, NULL, NULL, NULL,
        json_object('name', NEW.name, 'brand', NEW.brand, 'category_id', NEW.category_id, 'single_use', NEW.single_use, 'after_opening_months', NEW.after_opening_months, 'product_url', NEW.product_url, 'low_stock_threshold', NEW.low_stock_threshold, 'expiry_warning_days', NEW.expiry_warning_days, 'content_amount', NEW.content_amount, 'content_unit', NEW.content_unit, 'archived_at', NEW.archived_at));
END;
CREATE TRIGGER audit_product_sheets_update AFTER UPDATE ON product_sheets
WHEN NEW.name IS NOT OLD.name
    OR NEW.brand IS NOT OLD.brand
    OR NEW.category_id IS NOT OLD.category_id
    OR NEW.single_use IS NOT OLD.single_use
    OR NEW.after_opening_months IS NOT OLD.after_opening_months
    OR NEW.product_url IS NOT OLD.product_url
    OR NEW.low_stock_threshold IS NOT OLD.low_stock_threshold
    OR NEW.expiry_warning_days IS NOT OLD.expiry_warning_days
    OR NEW.content_amount IS NOT OLD.content_amount
    OR NEW.content_unit IS NOT OLD.content_unit
    OR NEW.archived_at IS NOT OLD.archived_at
BEGIN
    INSERT INTO audit_log (occurred_at, action, entity, entity_id, label, client_id, session_id, lot_id, before_json, after_json)
    VALUES (strftime('%Y-%m-%dT%H:%M:%S', 'now'), 'UPDATE', 'product', NEW.id,
        CASE WHEN NEW.brand IS NULL THEN NEW.name ELSE NEW.brand || ' · ' || NEW.name END,
        NULL, NULL, NULL,
        json_object('name', OLD.name, 'brand', OLD.brand, 'category_id', OLD.category_id, 'single_use', OLD.single_use, 'after_opening_months', OLD.after_opening_months, 'product_url', OLD.product_url, 'low_stock_threshold', OLD.low_stock_threshold, 'expiry_warning_days', OLD.expiry_warning_days, 'content_amount', OLD.content_amount, 'content_unit', OLD.content_unit, 'archived_at', OLD.archived_at),
        json_object('name', NEW.name, 'brand', NEW.brand, 'category_id', NEW.category_id, 'single_use', NEW.single_use, 'after_opening_months', NEW.after_opening_months, 'product_url', NEW.product_url, 'low_stock_threshold', NEW.low_stock_threshold, 'expiry_warning_days', NEW.expiry_warning_days, 'content_amount', NEW.content_amount, 'content_unit', NEW.content_unit, 'archived_at', NEW.archived_at));
END;
CREATE TRIGGER audit_product_sheets_delete AFTER DELETE ON product_sheets
BEGIN
    INSERT INTO audit_log (occurred_at, action, entity, entity_id, label, client_id, session_id, lot_id, before_json, after_json)
    VALUES (strftime('%Y-%m-%dT%H:%M:%S', 'now'), 'DELETE', 'product', OLD.id,
        CASE WHEN OLD.brand IS NULL THEN OLD.name ELSE OLD.brand || ' · ' || OLD.name END,
        NULL, NULL, NULL,
        json_object('name', OLD.name, 'brand', OLD.brand, 'category_id', OLD.category_id, 'single_use', OLD.single_use, 'after_opening_months', OLD.after_opening_months, 'product_url', OLD.product_url, 'low_stock_threshold', OLD.low_stock_threshold, 'expiry_warning_days', OLD.expiry_warning_days, 'content_amount', OLD.content_amount, 'content_unit', OLD.content_unit, 'archived_at', OLD.archived_at),
        NULL);
END;
