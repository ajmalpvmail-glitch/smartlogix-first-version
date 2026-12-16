import React, { useState } from "react";
import { Logo, Form, account, driverFields, api, registration } from "./ui";
import { ArrowRight } from "lucide-react";
export default function Auth({ refresh }) {
  const [join, toggle] = useState(false),
    [role, choose] = useState("customer"),
    [notice, set] = useState("");
  return (
    <main className="auth">
      <aside>
        <Logo />
        <div>
          <h1>
            From warehouse
            <br />
            to <em>destination.</em>
          </h1>
          <p>
            Source goods in bulk, manage inventory and connect with drivers
            across your supply chain.
          </p>
        </div>
        <img alt="Warehouse loading dock and delivery truck" src="/dock.svg" />
      </aside>
      <section>
        <div>
          <Logo />
          <h1>{join ? "Create your account" : "Welcome back"}</h1>
          <p>
            {join
              ? "Registrations are reviewed by a platform admin."
              : "Sign in to your SmartLogix workspace."}
          </p>
          {notice && <p className="notice">{notice}</p>}
          {join && (
            <label>
              Account type
              <select value={role} onChange={(e) => choose(e.target.value)}>
                <option value="customer">Business customer</option>
                <option value="warehouse_owner">Warehouse owner</option>
                <option value="fleet_owner">Fleet owner</option>
                <option value="driver">Driver</option>
              </select>
            </label>
          )}
          <Form
            key={join + role}
            fields={
              join
                ? [
                    ...account,
                    ...(role === "driver"
                      ? driverFields
                      : [["company", "Company name"]]),
                  ]
                : [account[1], ["password", "Password", "password"]]
            }
            submit={
              join ? (
                "Submit registration"
              ) : (
                <>
                  Sign in <ArrowRight size={18} />
                </>
              )
            }
            save={async (data) => {
              if (join) {
                await api.post("/auth/register", registration(data, role));
                toggle(false);
                set("Submitted for review. Sign in after approval.");
              } else {
                await api.post("/auth/login", data);
                await refresh();
              }
            }}
          />
          <p>
            {join ? "Already registered?" : "New to LogiTrack?"}{" "}
            <button
              className="link"
              onClick={() => {
                toggle(!join);
                set("");
              }}
            >
              {join ? "Sign in" : "Create an account"}
            </button>
          </p>
        </div>
      </section>
    </main>
  );
}
