CREATE TABLE IF NOT EXISTS orders (
id INT AUTO_INCREMENT PRIMARY KEY, customer_id INT NOT NULL, warehouse_id INT NOT NULL, status VARCHAR(30) NOT NULL DEFAULT 'PENDING', total DECIMAL(16,2) NOT NULL, proposer INT NOT NULL,
FOREIGN KEY(customer_id) REFERENCES users(id), FOREIGN KEY(warehouse_id) REFERENCES warehouses(id), FOREIGN KEY(proposer) REFERENCES users(id)
);
CREATE TABLE IF NOT EXISTS order_items (
id INT AUTO_INCREMENT PRIMARY KEY, order_id INT NOT NULL, product_id INT NOT NULL, name VARCHAR(120) NOT NULL, quantity INT NOT NULL, price DECIMAL(12,2) NOT NULL,
FOREIGN KEY(order_id) REFERENCES orders(id), FOREIGN KEY(product_id) REFERENCES products(id), UNIQUE(order_id,product_id)
);
CREATE TABLE IF NOT EXISTS offers (
id INT AUTO_INCREMENT PRIMARY KEY, order_id INT NOT NULL, actor INT NOT NULL, total DECIMAL(16,2) NOT NULL, message TEXT,
FOREIGN KEY(order_id) REFERENCES orders(id), FOREIGN KEY(actor) REFERENCES users(id)
);