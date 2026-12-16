export function inbox(route) {
  route("get", "/notifications", "*", ({ db, user }) =>
    db.query(
      "SELECT * FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT 60",
      [user.id],
    ),
  );
  route("patch", "/notifications", "*", ({ db, user }) =>
    db.query("UPDATE notifications SET seen=1 WHERE user_id=? AND seen=0", [
      user.id,
    ]),
  );
}
