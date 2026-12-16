CREATE TABLE IF NOT EXISTS product_units (
 product_id INT PRIMARY KEY, unit_kg DECIMAL(12,2),
 FOREIGN KEY(product_id) REFERENCES products(id)
);
CREATE TABLE IF NOT EXISTS price_tiers (
 id INT AUTO_INCREMENT PRIMARY KEY, product_id INT NOT NULL, units INT NOT NULL, price DECIMAL(12,2) NOT NULL,
 UNIQUE(product_id,units), FOREIGN KEY(product_id) REFERENCES products(id)
);
CREATE TABLE IF NOT EXISTS checkouts (
 order_id INT PRIMARY KEY, method VARCHAR(20) NOT NULL, contact VARCHAR(120) NOT NULL, phone VARCHAR(20) NOT NULL,
 destination VARCHAR(120), address VARCHAR(500), required_date VARCHAR(10) NOT NULL, pickup VARCHAR(120) NOT NULL,
 weight INT, buyer_name VARCHAR(120) NOT NULL, seller_name VARCHAR(120) NOT NULL, site_name VARCHAR(120) NOT NULL,
 FOREIGN KEY(order_id) REFERENCES orders(id)
);