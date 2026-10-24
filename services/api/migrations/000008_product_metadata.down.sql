DROP TABLE product_units;
DROP TABLE product_barcodes;
DROP INDEX products_category;
ALTER TABLE products DROP CONSTRAINT products_category_tenant_fk;
ALTER TABLE products DROP COLUMN category_id;
DROP TABLE product_categories;
