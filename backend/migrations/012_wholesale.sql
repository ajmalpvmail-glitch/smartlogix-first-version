CREATE TABLE IF NOT EXISTS product_packs (
 product_id INT PRIMARY KEY, unit_type VARCHAR(32) NOT NULL, FOREIGN KEY(product_id) REFERENCES products(id)
);
CREATE TABLE IF NOT EXISTS delivery_targets (
 order_id INT PRIMARY KEY, required_at VARCHAR(16) NOT NULL, FOREIGN KEY(order_id) REFERENCES orders(id)
);
CREATE TABLE IF NOT EXISTS vehicle_clearance (
 driver_id INT PRIMARY KEY, insurance_until VARCHAR(10) NOT NULL, fitness_until VARCHAR(10) NOT NULL, maintenance INT NOT NULL,
 FOREIGN KEY(driver_id) REFERENCES drivers(id)
);
CREATE TABLE IF NOT EXISTS driver_shifts (
 id INT AUTO_INCREMENT PRIMARY KEY, driver_id INT NOT NULL, begins VARCHAR(16) NOT NULL, ends VARCHAR(16) NOT NULL,
 FOREIGN KEY(driver_id) REFERENCES drivers(id), INDEX by_driver(driver_id)
);
CREATE TABLE IF NOT EXISTS pickup_fixes (
 driver_id INT PRIMARY KEY, lat DOUBLE NOT NULL, lon DOUBLE NOT NULL, measured BIGINT NOT NULL,
 FOREIGN KEY(driver_id) REFERENCES drivers(id)
);
CREATE TABLE IF NOT EXISTS trip_fixes (
 trip_id INT PRIMARY KEY, lat DOUBLE NOT NULL, lon DOUBLE NOT NULL, measured BIGINT NOT NULL,
 FOREIGN KEY(trip_id) REFERENCES trips(id)
);
CREATE TABLE IF NOT EXISTS dispatch_alerts (
 trip_id INT PRIMARY KEY, expires BIGINT, reminder INT NOT NULL DEFAULT 0, confirmed INT NOT NULL DEFAULT 0,
 FOREIGN KEY(trip_id) REFERENCES trips(id)
);
