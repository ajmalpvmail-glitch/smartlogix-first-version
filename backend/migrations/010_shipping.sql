CREATE TABLE IF NOT EXISTS cargo_specs (
 product_id INT PRIMARY KEY, sku VARCHAR(80) NOT NULL, length_cm INT NOT NULL, width_cm INT NOT NULL, height_cm INT NOT NULL, material VARCHAR(32) NOT NULL, pack_days INT NOT NULL,
 FOREIGN KEY(product_id) REFERENCES products(id), INDEX equivalent(sku)
);
CREATE TABLE IF NOT EXISTS load_spaces (
 driver_id INT PRIMARY KEY, length_cm INT NOT NULL, width_cm INT NOT NULL, height_cm INT NOT NULL, materials VARCHAR(200) NOT NULL,
 FOREIGN KEY(driver_id) REFERENCES drivers(id)
);
CREATE TABLE IF NOT EXISTS procurements (
 id INT AUTO_INCREMENT PRIMARY KEY, buyer INT NOT NULL, delivery_mode VARCHAR(20) NOT NULL, FOREIGN KEY(buyer) REFERENCES users(id)
);
CREATE TABLE IF NOT EXISTS shipment_plans (
 id INT PRIMARY KEY, batch_id INT NOT NULL, phase VARCHAR(32) NOT NULL, revision INT NOT NULL DEFAULT 0, manifest MEDIUMTEXT NOT NULL, proposal MEDIUMTEXT, note VARCHAR(500), actual_kg DECIMAL(12,2), ready_at VARCHAR(16), distance_km DECIMAL(12,2), reminded INT NOT NULL DEFAULT 0,
 FOREIGN KEY(id) REFERENCES orders(id), FOREIGN KEY(batch_id) REFERENCES procurements(id)
);
CREATE TABLE IF NOT EXISTS dispatch_slots (
 trip_id INT PRIMARY KEY, driver_id INT NOT NULL, slot_day VARCHAR(10), start_at VARCHAR(16) NOT NULL, load_minutes INT NOT NULL, manifest MEDIUMTEXT NOT NULL, checked_kg DECIMAL(12,2),
 UNIQUE(driver_id,slot_day), FOREIGN KEY(trip_id) REFERENCES trips(id), FOREIGN KEY(driver_id) REFERENCES drivers(id)
);
CREATE TABLE IF NOT EXISTS packing_evidence (
 order_id INT PRIMARY KEY, photo MEDIUMTEXT NOT NULL, FOREIGN KEY(order_id) REFERENCES orders(id)
);