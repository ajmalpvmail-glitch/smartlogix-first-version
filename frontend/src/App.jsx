import React, { useState, useEffect, useRef } from "react";
import { Inbox } from "./Fulfillment";
import {
  useLocation,
  Routes,
  Route,
  NavLink,
  Navigate,
} from "react-router-dom";
import {
  LayoutDashboard,
  Warehouse,
  Boxes,
  ClipboardList,
  Truck,
  Users,
  Route as Road,
  Building2,
  Star,
  MessageSquare,
  Tags,
  IdCard,
  Menu,
  LogOut,
  UserRound,
  RefreshCw,
} from "lucide-react";
import { Form, Logo, Summary, api, label, get, error } from "./ui";
import Auth from "./Auth";
import { Market, Orders } from "./Market";
import { Availability, Drivers, Trips } from "./Transport";
import { Management } from "./Management";
const warehouse = ["warehouses", "products", "orders"],
  fleet = ["drivers", "trips", "team"];
export const links = {
  admin: [
    "users",
    "companies",
    "applications",
    ...warehouse,
    "categories",
    "trips",
    "reviews",
    "complaints",
  ],
  customer: [
    "products",
    "warehouses",
    "orders",
    "drivers",
    "trips",
    "complaints",
  ],
  warehouse_owner: [...warehouse, "team"],
  warehouse_staff: warehouse,
  fleet_owner: fleet,
  fleet_manager: fleet,
  driver: ["drivers", "trips"],
};
const icons = {
  dashboard: LayoutDashboard,
  warehouses: Warehouse,
  products: Boxes,
  orders: ClipboardList,
  drivers: Truck,
  trips: Road,
  team: Users,
  users: Users,
  companies: Building2,
  reviews: Star,
  complaints: MessageSquare,
  categories: Tags,
  applications: IdCard,
  profile: UserRound,
};
const names = {
  trips: "Deliveries",
  applications: "Driver applications",
  team: "Company team",
};
const title = (page, role) =>
  role === "customer" && page === "trips"
    ? "My bookings"
    : role === "customer" && page === "orders"
      ? "My orders"
      : page === "drivers" && role === "driver"
        ? "Driver profile"
        : names[page] || label(page);
const overview = (role) =>
  get(role === "admin" ? "/admin/summary" : "/dashboard");
async function all(path) {
  if (!["/warehouses", "/products"].includes(path)) return get(path);
  const rows = [];
  for (let page = 1; ; page++) {
    const part = await get(path, { page, limit: 100 });
    rows.push(...part);
    if (part.length < 100) return rows;
  }
}
function Page({ page, user, refresh, show }) {
  const location = useLocation();
  const focus = new URLSearchParams(location.search).get("ref");
  const [params, setParams] = useState({}),
    [state, set] = useState(null),
    [err, fail] = useState(""),
    [note, notify] = useState("");
  const seq = useRef(0),
    admin = user.role === "admin",
    market = !admin && ["products", "warehouses"].includes(page);
  async function load(message) {
    const n = ++seq.current;
    fail("");
    notify(typeof message === "string" ? message : "");
    try {
      let rows = [],
        extra = {};
      if (page === "dashboard") extra = await overview(user.role);
      else if (page !== "profile") {
        const path =
          page === "team"
            ? "/companies/members"
            : admin && !["orders", "trips"].includes(page)
              ? "/admin/" + (page === "applications" ? "users" : page)
              : "/" + page;
        rows = await get(path, params);
        if (page === "applications")
          rows = rows.filter((r) => r.role === "driver");
        if (market && page === "products") {
          extra.categories = await get("/categories");
          if (user.role === "warehouse_owner")
            extra.warehouses = (await all("/warehouses")).filter(
              (r) => r.status !== "REMOVED",
            );
        }
      }
      if (seq.current === n) set({ rows, extra });
    } catch (e) {
      if (seq.current === n) fail(error(e));
    }
  }
  async function act(fn, reload = true) {
    try {
      await fn();
      if (reload) await load("Changes saved.");
    } catch (e) {
      fail(error(e));
    }
  }
  useEffect(() => {
    load();
  }, [params, location.key]);
  useEffect(() => {
    if (!["orders", "trips"].includes(page)) return;
    const update = () => {
      if (
        !document.hidden &&
        !document.querySelector("form :focus, [role=dialog]")
      )
        load();
    };
    const timer = setInterval(update, 12000);
    window.addEventListener("smartlogix:update", update);
    return () => {
      clearInterval(timer);
      window.removeEventListener("smartlogix:update", update);
    };
  }, [page, location.key]);
  const props = { focus, ...state, params, setParams, load, act, user, page };
  const Content = market
    ? Market
    : { orders: Orders, trips: Trips, drivers: Drivers }[page] || Management;
  return (
    <main className="page">
      <header className="top">
        <button
          className="plain mobile"
          aria-label="Open navigation"
          onClick={show}
        >
          <Menu />
        </button>
        <h2>{title(page, user.role)}</h2>
        <button className="plain" aria-label="Refresh" onClick={() => load()}>
          <RefreshCw size={18} />
        </button>
        {["customer", "driver", "warehouse_owner", "warehouse_staff"].includes(
          user.role,
        ) && <Inbox user={user} />}
        <NavLink to="/profile">{user.name}</NavLink>
      </header>
      <div className="content">
        {err && <p role="alert">{err}</p>}
        {note && <p className="notice">{note}</p>}
        {!state ? (
          !err && "Loading…"
        ) : page === "dashboard" ? (
          <>
            <div className="hero">
              <div>
                <small>{label(user.role)} workspace</small>
                <h1>Welcome, {user.name}</h1>
                <p>{user.company || "SmartLogix"} · Activity overview</p>
              </div>
              <img src="/dock.svg" alt="" />
            </div>
            {user.role === "driver" && (
              <article>
                <header>
                  <div>
                    <h2>Driver availability</h2>
                    <small>
                      {state.extra.availability === "Online"
                        ? "Customers can find you in driver search."
                        : "Go online to appear in customer searches."}
                    </small>
                  </div>
                  <Availability
                    online={state.extra.availability === "Online"}
                    act={act}
                  />
                </header>
              </article>
            )}
            <Summary data={state.extra} />
            <h2>Quick access</h2>
            <div className="grid">
              {links[user.role].map((p) => {
                const Icon = icons[p];
                return (
                  <NavLink className="shortcut" key={p} to={"/" + p}>
                    <Icon />
                    {title(p, user.role)}
                  </NavLink>
                );
              })}
            </div>
          </>
        ) : page === "profile" ? (
          <article>
            <h2>{user.email}</h2>
            <p>
              {label(user.role)} · {user.company}
            </p>
            <Form
              initial={user}
              fields={[["name", "Full name"]]}
              save={async (data) => {
                await api.patch("/me", data);
                await refresh();
                notify("Profile saved.");
              }}
            />
            <details>
              <summary>Change password</summary>
              <Form
                fields={[
                  ["current", "Current password", "password"],
                  ["password", "New password (10+ characters)", "password"],
                ]}
                submit="Change password and sign out"
                save={async (data) => {
                  await api.patch("/auth/password", data);
                  await refresh();
                }}
              />
            </details>
          </article>
        ) : (
          <Content {...props} />
        )}
      </div>
    </main>
  );
}
export function Workspace({ user, refresh }) {
  const [open, toggle] = useState(false);
  const pages = ["dashboard", ...links[user.role], "profile"];
  return (
    <div className="workspace">
      {open && <div className="shade" onClick={() => toggle(false)} />}
      <aside className={open ? "open" : ""}>
        <Logo />
        <small>{label(user.role)}</small>
        <nav>
          {pages.map((p) => {
            const Icon = icons[p];
            return (
              <NavLink onClick={() => toggle(false)} to={"/" + p} key={p}>
                <Icon size={19} />
                {title(p, user.role)}
              </NavLink>
            );
          })}
        </nav>
        <button
          className="plain"
          onClick={async () => {
            try {
              await api.post("/auth/logout");
            } finally {
              await refresh();
            }
          }}
        >
          <LogOut size={18} />
          Sign out
        </button>
      </aside>
      <Routes>
        {pages.map((page) => (
          <Route
            path={"/" + page}
            key={page}
            element={
              <Page
                key={page}
                {...{ page, user, refresh }}
                show={() => toggle(true)}
              />
            }
          />
        ))}
        <Route path="*" element={<Navigate replace to="/dashboard" />} />
      </Routes>
    </div>
  );
}
import { useLive } from "./live";
export default function App() {
  const [user, set] = useState(),
    [err, fail] = useState("");
  useLive(user?.id);
  async function refresh() {
    try {
      set(await get("/me"));
      fail("");
    } catch (e) {
      if (e.response?.status === 401 || e.response?.status === 403) set(null);
      else fail("API unavailable. Check the server and retry.");
    }
  }
  useEffect(() => {
    refresh();
    const i = api.interceptors.response.use(
      (r) => r,
      (e) => {
        if (e.response?.status === 401) set(null);
        return Promise.reject(e);
      },
    );
    return () => api.interceptors.response.eject(i);
  }, []);
  if (err)
    return (
      <article>
        {err} <button onClick={refresh}>Retry</button>
      </article>
    );
  return user === undefined ? (
    "Loading…"
  ) : user ? (
    <Workspace {...{ user, refresh }} />
  ) : (
    <Auth refresh={refresh} />
  );
}
