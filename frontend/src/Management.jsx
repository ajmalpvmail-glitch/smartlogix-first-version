import React, { useState } from "react";
import {
  Form,
  Table,
  Records,
  Dialog,
  account,
  registration,
  driverFields,
  api,
} from "./ui";
const columns = {
  users: ["name", "role", "email", "company", "status"],
  applications: [
    "photo",
    "name",
    "phone",
    "company",
    "location",
    "vehicle",
    "plate",
    "capacity",
    "status",
  ],
  companies: ["name", "kind", "status"],
  warehouses: ["photo", "name", "company_id", "location", "details", "status"],
  products: ["photo", "name", "warehouse_id", "price", "available", "status"],
  categories: ["name", "status"],
  reviews: ["trip_id", "stars", "feedback", "status"],
  complaints: ["customer_id", "message", "status"],
  team: ["name", "email", "role", "status"],
};
export function Management({ user, page, rows, act, load }) {
  const admin = user.role === "admin",
    warehouse = user.role === "warehouse_owner";
  const [adding, set] = useState(false),
    [role, choose] = useState(warehouse ? "warehouse_staff" : "fleet_manager");
  const table = page === "applications" ? "users" : page;
  const choices =
    page === "complaints"
      ? ["OPEN", "RESOLVED"]
      : ["APPROVED", "REJECTED", "SUSPENDED"];
  return (
    <>
      {page === "team" && user.role !== "fleet_manager" && (
        <button onClick={() => set(true)}>+ Add member</button>
      )}
      {adding && (
        <Dialog title="Add company member" close={() => set(false)}>
          {!warehouse && (
            <label>
              Role
              <select value={role} onChange={(e) => choose(e.target.value)}>
                <option value="fleet_manager">Fleet manager</option>
                <option value="driver">Driver</option>
              </select>
            </label>
          )}
          <Form
            fields={role === "driver" ? [...account, ...driverFields] : account}
            submit="Create member"
            save={async (data) => {
              await api.post("/companies/members", registration(data, role));
              set(false);
              load();
            }}
          />
        </Dialog>
      )}
      {page === "categories" && (
        <Form
          fields={[["name", "Category name"]]}
          submit="Add category"
          save={async (data, f) => {
            await api.post("/categories", data);
            f.reset();
            load();
          }}
        />
      )}
      {page === "complaints" && !admin && (
        <Form
          fields={[["message", "Describe the issue", "textarea"]]}
          submit="Submit complaint"
          save={async (data, f) => {
            await api.post("/complaints", data);
            f.reset();
            load();
          }}
        />
      )}
      <Records
        rows={rows}
        render={(list) => (
          <Table
            rows={list}
            columns={["id", ...columns[page]]}
            actions={
              admin
                ? (r) =>
                    r.role === "admin" ? null : (
                      <select
                        aria-label={"Change status for " + r.id}
                        value=""
                        onChange={(e) => {
                          const status = e.target.value;
                          if (
                            status &&
                            confirm("Change #" + r.id + " to " + status + "?")
                          )
                            act(() =>
                              api.patch("/admin/" + table + "/" + r.id, {
                                status,
                              }),
                            );
                        }}
                      >
                        <option value="">Manage</option>
                        {choices
                          .filter((s) => s !== r.status)
                          .map((s) => (
                            <option key={s}>{s}</option>
                          ))}
                      </select>
                    )
                : null
            }
          />
        )}
      />
    </>
  );
}
