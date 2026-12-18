CREATE TABLE IF NOT EXISTS staff (
  id BIGINT NOT NULL AUTO_INCREMENT,
  phone VARCHAR(32) NOT NULL,
  name VARCHAR(64) NOT NULL DEFAULT '',
  password_hash VARCHAR(255) NOT NULL,
  role VARCHAR(32) NOT NULL DEFAULT 'owner',                
  status VARCHAR(16) NOT NULL DEFAULT 'active',
  token_version INT NOT NULL DEFAULT 0,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_staff_phone (phone)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS store (
  id INT NOT NULL,
  name VARCHAR(64) NOT NULL DEFAULT '',
  welcome VARCHAR(160) NOT NULL DEFAULT '',
  icon_media_id CHAR(32) DEFAULT NULL,
  open_time VARCHAR(8) NOT NULL DEFAULT '08:00',
  close_time VARCHAR(8) NOT NULL DEFAULT '18:30',
  open_status TINYINT NOT NULL DEFAULT 1,                   
  address_name VARCHAR(128) NOT NULL DEFAULT '',
  address_detail VARCHAR(255) NOT NULL DEFAULT '',
  latitude DECIMAL(10,6) DEFAULT NULL,
  longitude DECIMAL(10,6) DEFAULT NULL,
  updated_at BIGINT NOT NULL,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS vehicle_brands (
  id BIGINT NOT NULL AUTO_INCREMENT,
  name VARCHAR(32) NOT NULL,
  name_en VARCHAR(32) NOT NULL DEFAULT '',
  sort INT NOT NULL DEFAULT 0,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS vehicle_models (
  id BIGINT NOT NULL AUTO_INCREMENT,
  brand_id BIGINT NOT NULL,
  name VARCHAR(64) NOT NULL,
  description VARCHAR(160) NOT NULL DEFAULT '',
  image_media_id CHAR(32) DEFAULT NULL,
  sort INT NOT NULL DEFAULT 0,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  PRIMARY KEY (id),
  KEY idx_models_brand (brand_id, sort, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS product_brands (
  id BIGINT NOT NULL AUTO_INCREMENT,
  name VARCHAR(48) NOT NULL,
  logo_media_id CHAR(32) DEFAULT NULL,
  sort INT NOT NULL DEFAULT 0,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS service_types (
  id BIGINT NOT NULL AUTO_INCREMENT,
  name VARCHAR(32) NOT NULL,
  slogan VARCHAR(32) NOT NULL DEFAULT '',                   
  intro VARCHAR(160) NOT NULL DEFAULT '',
  image_media_id CHAR(32) DEFAULT NULL,
  sort INT NOT NULL DEFAULT 0,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS service_type_brands (
  id BIGINT NOT NULL AUTO_INCREMENT,
  service_type_id BIGINT NOT NULL,
  brand_id BIGINT NOT NULL,
  recommend VARCHAR(255) NOT NULL DEFAULT '',
  sort INT NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  UNIQUE KEY uk_stb (service_type_id, brand_id),
  KEY idx_stb_type (service_type_id, sort, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS products (
  id BIGINT NOT NULL AUTO_INCREMENT,
  service_type_id BIGINT NOT NULL,
  brand_id BIGINT NOT NULL,
  name VARCHAR(128) NOT NULL,
  price INT NOT NULL DEFAULT 0,                             
  price_note VARCHAR(32) NOT NULL DEFAULT '',               
  recommend VARCHAR(255) NOT NULL DEFAULT '',
  description TEXT,
  tips TEXT,
  discounts_json TEXT,
  cases_json LONGTEXT,
  specs_json LONGTEXT,
  detail_json LONGTEXT,
  related_json LONGTEXT,
  sort INT NOT NULL DEFAULT 0,
  status TINYINT NOT NULL DEFAULT 1,                        
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  PRIMARY KEY (id),
  KEY idx_products_brand (brand_id, status, sort, id),
  KEY idx_products_type (service_type_id, status, sort, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS media (
  id CHAR(32) NOT NULL,
  mime VARCHAR(64) NOT NULL,
  ext VARCHAR(8) NOT NULL,
  size INT NOT NULL,
  width INT DEFAULT NULL,
  height INT DEFAULT NULL,
  sha256 CHAR(64) NOT NULL,
  cloud_file_id VARCHAR(512) DEFAULT NULL,
  data LONGBLOB NOT NULL,
  created_by VARCHAR(64) NOT NULL DEFAULT '',
  created_at BIGINT NOT NULL,
  PRIMARY KEY (id),
  KEY idx_media_sha (sha256)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS sales_accounts (
  id BIGINT NOT NULL AUTO_INCREMENT,
  openid VARCHAR(64) NOT NULL,
  nickname VARCHAR(64) NOT NULL DEFAULT '',
  avatar_media_id CHAR(32) DEFAULT NULL,
  vehicle_brand_id BIGINT DEFAULT NULL,
  vehicle_model_id BIGINT DEFAULT NULL,
  invite_code CHAR(8) NOT NULL,
  store_name VARCHAR(128) NOT NULL DEFAULT '',
  store_name_updated_at BIGINT DEFAULT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'active',             
  token_version INT NOT NULL DEFAULT 0,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  last_login_at BIGINT DEFAULT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_sales_openid (openid),
  UNIQUE KEY uk_sales_invite_code (invite_code),
  KEY idx_sales_status (status, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS sales_notice_dismissals (
  sales_id BIGINT NOT NULL,
  notice_version VARCHAR(64) NOT NULL,
  dismissed_at BIGINT NOT NULL,
  PRIMARY KEY (sales_id, notice_version),
  KEY idx_sales_notice_version (notice_version)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS coupons (
  id BIGINT NOT NULL AUTO_INCREMENT,
  name VARCHAR(64) NOT NULL,
  product_text VARCHAR(64) NOT NULL DEFAULT '',
  scope_type VARCHAR(16) NOT NULL DEFAULT 'product',        
  discount_type VARCHAR(16) NOT NULL DEFAULT 'text',        
  discount_value INT NOT NULL DEFAULT 0,                     
  description VARCHAR(255) NOT NULL DEFAULT '',
  status VARCHAR(16) NOT NULL DEFAULT 'active',             
  legacy_key VARCHAR(191) DEFAULT NULL,
  created_by_staff_id BIGINT DEFAULT NULL,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_coupons_legacy_key (legacy_key),
  KEY idx_coupons_status (status, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS coupon_products (
  coupon_id BIGINT NOT NULL,
  product_id BIGINT NOT NULL,
  PRIMARY KEY (coupon_id, product_id),
  KEY idx_coupon_products_product (product_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS sales_coupons (
  sales_id BIGINT NOT NULL,
  coupon_id BIGINT NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'active',             
  assigned_at BIGINT NOT NULL,
  assigned_by_staff_id BIGINT DEFAULT NULL,
  PRIMARY KEY (sales_id, coupon_id),
  KEY idx_sales_coupons_coupon (coupon_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS operation_logs (
  id BIGINT NOT NULL AUTO_INCREMENT,
  action VARCHAR(64) NOT NULL,
  actor_staff_id BIGINT DEFAULT NULL,
  sales_id BIGINT DEFAULT NULL,
  invite_code CHAR(8) DEFAULT NULL,
  coupon_id BIGINT DEFAULT NULL,
  target_type VARCHAR(32) DEFAULT NULL,
  target_id BIGINT DEFAULT NULL,
  detail_json TEXT,
  remark VARCHAR(255) NOT NULL DEFAULT '',
  created_at BIGINT NOT NULL,
  PRIMARY KEY (id),
  KEY idx_operation_logs_created (created_at),
  KEY idx_operation_logs_sales (sales_id, created_at),
  KEY idx_operation_logs_invite (invite_code, created_at),
  KEY idx_operation_logs_action (action, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS product_vehicle_models (
  product_id BIGINT NOT NULL,
  vehicle_model_id BIGINT NOT NULL,
  PRIMARY KEY (product_id, vehicle_model_id),
  KEY idx_product_vehicle_models_model (vehicle_model_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS ritual_details (
  package_key VARCHAR(16) NOT NULL,
  title VARCHAR(120) NOT NULL DEFAULT '',
  blocks_json LONGTEXT,
  status VARCHAR(16) NOT NULL DEFAULT 'draft',                
  updated_by_staff_id BIGINT DEFAULT NULL,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  published_at BIGINT DEFAULT NULL,
  PRIMARY KEY (package_key),
  KEY idx_ritual_details_status (status, updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
ALTER TABLE vehicle_models ADD CONSTRAINT fk_vehicle_models_brand FOREIGN KEY (brand_id) REFERENCES vehicle_brands(id) ON DELETE CASCADE;
ALTER TABLE service_type_brands ADD CONSTRAINT fk_service_type_brands_type FOREIGN KEY (service_type_id) REFERENCES service_types(id) ON DELETE CASCADE;
ALTER TABLE service_type_brands ADD CONSTRAINT fk_service_type_brands_brand FOREIGN KEY (brand_id) REFERENCES product_brands(id) ON DELETE CASCADE;
ALTER TABLE products ADD CONSTRAINT fk_products_service_type FOREIGN KEY (service_type_id) REFERENCES service_types(id) ON DELETE RESTRICT;
ALTER TABLE products ADD CONSTRAINT fk_products_brand FOREIGN KEY (brand_id) REFERENCES product_brands(id) ON DELETE RESTRICT;
ALTER TABLE media ADD COLUMN cloud_file_id VARCHAR(512) DEFAULT NULL;
ALTER TABLE media ADD KEY idx_media_cloud_file (cloud_file_id);
ALTER TABLE sales_accounts ADD CONSTRAINT fk_sales_avatar FOREIGN KEY (avatar_media_id) REFERENCES media(id) ON DELETE SET NULL;
ALTER TABLE sales_accounts ADD CONSTRAINT fk_sales_vehicle_brand FOREIGN KEY (vehicle_brand_id) REFERENCES vehicle_brands(id) ON DELETE SET NULL;
ALTER TABLE sales_accounts ADD CONSTRAINT fk_sales_vehicle_model FOREIGN KEY (vehicle_model_id) REFERENCES vehicle_models(id) ON DELETE SET NULL;
ALTER TABLE coupons ADD CONSTRAINT fk_coupons_created_by FOREIGN KEY (created_by_staff_id) REFERENCES staff(id) ON DELETE SET NULL;
ALTER TABLE coupon_products ADD CONSTRAINT fk_coupon_products_coupon FOREIGN KEY (coupon_id) REFERENCES coupons(id) ON DELETE CASCADE;
ALTER TABLE coupon_products ADD CONSTRAINT fk_coupon_products_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE;
ALTER TABLE sales_coupons ADD CONSTRAINT fk_sales_coupons_sales FOREIGN KEY (sales_id) REFERENCES sales_accounts(id) ON DELETE CASCADE;
ALTER TABLE sales_coupons ADD CONSTRAINT fk_sales_coupons_coupon FOREIGN KEY (coupon_id) REFERENCES coupons(id) ON DELETE CASCADE;
ALTER TABLE operation_logs ADD CONSTRAINT fk_operation_logs_staff FOREIGN KEY (actor_staff_id) REFERENCES staff(id) ON DELETE SET NULL;
ALTER TABLE operation_logs ADD CONSTRAINT fk_operation_logs_sales FOREIGN KEY (sales_id) REFERENCES sales_accounts(id) ON DELETE SET NULL;
ALTER TABLE product_vehicle_models ADD CONSTRAINT fk_pvm_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE;
ALTER TABLE product_vehicle_models ADD CONSTRAINT fk_pvm_model FOREIGN KEY (vehicle_model_id) REFERENCES vehicle_models(id) ON DELETE CASCADE;