import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { createServer } from "vite";
import React from "react";
const dom = new JSDOM("<body></body>", { url: "http://localhost/" });
for (const k of ["document", "window", "FormData", "HTMLElement", "Node"])
  globalThis[k] = dom.window[k];
const { render, fireEvent, cleanup, waitFor } =
  await import("@testing-library/react");
const vite = await createServer({
  root: "frontend",
  server: { middlewareMode: true, watch: null },
  optimizeDeps: { noDiscovery: true },
  configFile: false,
});
test.after(() => vite.close());
test.afterEach(cleanup);
test("registration switches to mandatory driver fields", async () => {
  const Auth = (await vite.ssrLoadModule("/src/Auth.jsx")).default;
  const r = render(React.createElement(Auth));
  fireEvent.click(r.getByText("Create an account"));
  fireEvent.change(r.getByRole("combobox"), { target: { value: "driver" } });
  assert.ok(r.getByLabelText("Load capacity (kg)").required);
  assert.equal(r.queryByText("Company name"), null);
});
test("customer adds product at minimum and sees total", async () => {
  const { Market } = await vite.ssrLoadModule("/src/Market.jsx");
  const r = render(
    React.createElement(Market, {
      user: { role: "customer" },
      page: "products",
      rows: [{ id: 1, name: "Rice", minimum: 5, price: 10, available: 7 }],
      params: {},
      extra: {},
    }),
  );
  fireEvent.click(r.getByText("Add to order"));
  fireEvent.click(r.getAllByText("Add to order").at(-1));
  fireEvent.click(await r.findByText("Review order (1)"));
  assert.ok(r.getByText("Listed total ₹50"));
});

test("driver contact is a phone link and agreed charge starts empty", async () => {
  const { Drivers } = await vite.ssrLoadModule("/src/Transport.jsx");
  const r = render(
    React.createElement(Drivers, {
      user: { role: "customer" },
      params: {},
      rows: [
        {
          id: 1,
          name: "Driver",
          rates: [],
          history: [],
          phone: "9876543210",
          estimate: 250,
        },
      ],
    }),
  );
  assert.equal(
    r.getByText("Contact driver").getAttribute("href"),
    "tel:9876543210",
  );
  assert.ok(r.getByText("ESTIMATE · ₹250"));
  fireEvent.click(r.getByText("Request delivery"));
  assert.equal(r.getByLabelText("Agreed charge (₹)").value, "");
});

test("all seven dashboards have role-specific navigation", async () => {
  const { Workspace, links } = await vite.ssrLoadModule("/src/App.jsx");
  const { MemoryRouter } = await import("react-router-dom");
  assert.equal(Object.keys(links).length, 7);
  for (const role of Object.keys(links)) {
    const r = render(
      React.createElement(
        MemoryRouter,
        { initialEntries: ["/profile"] },
        React.createElement(Workspace, {
          user: { role, name: "Test", email: "test@example.org" },
        }),
      ),
    );
    await r.findByText("test@example.org");
    assert.equal(!!r.queryByText("Driver applications"), role === "admin");
    assert.equal(
      !!r.queryByText("Company team"),
      ["warehouse_owner", "fleet_owner", "fleet_manager"].includes(role),
    );
    cleanup();
  }
});
