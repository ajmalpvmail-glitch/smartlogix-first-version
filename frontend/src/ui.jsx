import React, { useState, useEffect } from "react";
import axios from "axios";
import { Box, X, Search, CheckCircle2 } from "lucide-react";
export const api = axios.create({ baseURL: "/api" });

// Duplicate tabs can inherit sessionStorage. Reuse the ID only on refresh.
const tabKey = "logitrack_tab";
const reload =
  window.performance.getEntriesByType?.("navigation")[0]?.type === "reload";
const tabId =
  (reload && window.sessionStorage.getItem(tabKey)) ||
  window.crypto.randomUUID();
window.sessionStorage.setItem(tabKey, tabId);
api.defaults.headers.common["X-Tab-Id"] = tabId;
export const label = (s) =>
  s.replaceAll("_", " ").replace(/^./, (x) => x.toUpperCase());
export const money = (n) =>
  "₹" + Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 });
export const date = (n) => new Date(n).toLocaleString("en-IN");
export const error = (e) => e.response?.data?.error || e.message;
export const get = async (path, params) =>
  (await api.get(path, { params })).data.data;
export function Logo() {
  return (
    <div className="logo">
      <Box size={30} />
      SmartLogix
    </div>
  );
}
export function Badge({ value }) {
  return <span className={"badge " + value}>{label(value.toLowerCase())}</span>;
}
export function Dialog({ title, close, children }) {
  return (
    <div className="overlay">
      <section role="dialog" aria-label={title}>
        <header>
          <h2>{title}</h2>
          <button className="plain" aria-label="Close" onClick={close}>
            <X />
          </button>
        </header>
        {children}
      </section>
    </div>
  );
}
export function Form({
  fields = [],
  save,
  initial = {},
  submit = "Save changes",
  children,
}) {
  const [busy, set] = useState(false),
    [err, fail] = useState("");
  async function send(e) {
    e.preventDefault();
    if (busy) return;
    const form = e.currentTarget,
      data = new FormData(form),
      out = {};
    set(true);
    fail("");
    try {
      for (const [key, value] of data) {
        const input = form.elements.namedItem(key);
        if (input.type === "file") {
          if (!value.size) {
            if (initial[key]) out[key] = initial[key];
            continue;
          }
          if (value.size > 510000) throw Error("Choose an image up to 510 KB");
          out[key] = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(Error("Cannot read file"));
            reader.readAsDataURL(value);
          });
        } else if (input.type === "number") {
          if (value !== "") out[key] = Number(value);
        } else if (value !== "" || input.tagName === "TEXTAREA")
          out[key] = value;
      }
      await save(out, form);
    } catch (e) {
      fail(error(e));
    } finally {
      set(false);
    }
  }
  return (
    <form onSubmit={send}>
      {fields.map(([key, title, type = "text", optional = false, min]) => {
        const common = {
          name: key,
          required: !optional,
          defaultValue: initial[key] ?? "",
        };
        return (
          <label key={key}>
            {title}
            {optional && <small> Optional</small>}
            {Array.isArray(type) ? (
              <select {...common}>
                <option value="">Choose…</option>
                {type.map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            ) : type === "textarea" ? (
              <textarea {...common} />
            ) : type === "file" ? (
              <input
                type="file"
                name={key}
                accept="image/png,image/jpeg,image/webp"
                required={!initial[key] && !optional}
              />
            ) : (
              <input
                {...common}
                type={type}
                minLength={type === "password" ? 10 : undefined}
                min={
                  type === "date"
                    ? new Date(Date.now() + 19800000).toISOString().slice(0, 10)
                    : type === "number"
                      ? (min ?? 1)
                      : undefined
                }
                step={
                  type === "number" && (min === 0.01 || key === "packing")
                    ? "0.01"
                    : undefined
                }
              />
            )}
          </label>
        );
      })}
      {children}
      {err && <p role="alert">{err}</p>}
      <button disabled={busy}>{busy ? "Working…" : submit}</button>
    </form>
  );
}
export function Summary({ data }) {
  return (
    <div className="summary">
      {Object.entries(data).map(([name, n]) => (
        <article key={name}>
          <small>{label(name)}</small>
          <strong>{n}</strong>
        </article>
      ))}
    </div>
  );
}
export function Records({ rows, render, focus }) {
  const [q, set] = useState(focus || ""),
    [status, filter] = useState(""),
    [page, go] = useState(0);
  useEffect(() => {
    set(focus || "");
    filter("");
    go(0);
  }, [focus]);
  const statuses = [...new Set(rows.map((r) => r.status).filter(Boolean))];
  const matches = rows.filter(
    (r) =>
      (!status || status === r.status) &&
      (/^(ORD|TRP)-[0-9]+$/i.test(q)
        ? r.reference === q.toUpperCase()
        : Object.entries(r).some(
            ([k, v]) =>
              k !== "photo" &&
              String(v).toLowerCase().includes(q.toLowerCase()),
          )),
  );
  const current = Math.min(
    page,
    Math.max(0, Math.ceil(matches.length / 12) - 1),
  );
  return (
    <>
      <div className="toolbar">
        <Search size={18} />
        <input
          placeholder="Search records"
          aria-label="Search"
          value={q}
          onChange={(e) => {
            set(e.target.value);
            go(0);
          }}
        />
        {statuses.length > 0 && (
          <select
            aria-label="Status"
            value={status}
            onChange={(e) => {
              filter(e.target.value);
              go(0);
            }}
          >
            <option value="">All statuses</option>
            {statuses.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        )}
      </div>
      {!matches.length ? (
        <article className="empty">No matching records</article>
      ) : (
        render(matches.slice(current * 12, current * 12 + 12))
      )}
      {matches.length > 12 && (
        <Pager
          {...{ page: current, go, more: (current + 1) * 12 < matches.length }}
        />
      )}
    </>
  );
}
export function Pager({ page, go, more }) {
  return (
    <footer>
      <button disabled={!page} onClick={() => go(page - 1)}>
        Previous
      </button>{" "}
      Page {page + 1}{" "}
      <button disabled={!more} onClick={() => go(page + 1)}>
        Next
      </button>
    </footer>
  );
}
export function Table({ rows, columns, actions }) {
  return (
    <div className="table">
      <table>
        <thead>
          <tr>
            {columns.map((k) => (
              <th key={k}>{label(k)}</th>
            ))}
            {actions && <th>Actions</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              {columns.map((k) => (
                <td key={k}>
                  {k === "status" ? (
                    <Badge value={r[k]} />
                  ) : k === "photo" ? (
                    r[k] && <img className="avatar" src={r[k]} />
                  ) : (
                    (r[k] ?? "—")
                  )}
                </td>
              ))}
              {actions && <td>{actions(r)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export const photo = [
  "photo",
  "Photo · PNG, JPEG or WebP up to 510 KB",
  "file",
];
export const price = (key, title, optional = false) => [
  key,
  title,
  "number",
  optional,
  0.01,
];
export const driverFields = [
  ["phone", "Phone number", "tel"],
  photo,
  ["location", "Registered city"],
  ["vehicle", "Vehicle type"],
  ["plate", "Registration number"],
  ["capacity", "Load capacity (kg)", "number"],
];
export const account = [
  ["name", "Full name"],
  ["email", "Email address", "email"],
  ["password", "Password (10+ characters)", "password"],
];
export function registration(data, role) {
  const { name, email, password, ...driver } = data;
  return role === "driver"
    ? { name, email, password, role, driver }
    : { ...data, role };
}
