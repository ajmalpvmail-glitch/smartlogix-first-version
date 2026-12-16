CREATE TABLE IF NOT EXISTS order_trips (
 trip_id INT PRIMARY KEY, order_id INT NOT NULL, pickup_date VARCHAR(10) NOT NULL,
 FOREIGN KEY(trip_id) REFERENCES trips(id), FOREIGN KEY(order_id) REFERENCES orders(id)
);
CREATE TABLE IF NOT EXISTS order_events (
 id INT AUTO_INCREMENT PRIMARY KEY, order_id INT NOT NULL, trip_id INT, activity VARCHAR(70) NOT NULL,
 FOREIGN KEY(order_id) REFERENCES orders(id), FOREIGN KEY(trip_id) REFERENCES trips(id)
);
CREATE TABLE IF NOT EXISTS notifications (
 id INT AUTO_INCREMENT PRIMARY KEY, user_id INT NOT NULL, order_id INT, trip_id INT, activity VARCHAR(70) NOT NULL, seen INT NOT NULL DEFAULT 0,
 FOREIGN KEY(user_id) REFERENCES users(id), FOREIGN KEY(order_id) REFERENCES orders(id), FOREIGN KEY(trip_id) REFERENCES trips(id), INDEX inbox(user_id,seen)
);