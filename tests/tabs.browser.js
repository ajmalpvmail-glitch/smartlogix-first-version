import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright-core";
import express from "express";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { app } from "../backend/app.js";
import { setup, password } from "./helpers.js";

test("two Chrome tabs keep their own identity on refresh and logout", async (t) => {
  const { db, add } = await setup(t);
  const admin = await add("admin");
  const company = await db.insert("companies", {
    name: "Warehouse",
    kind: "warehouse_owner",
    status: "APPROVED",
  });
  const owner = await add("warehouse_owner", company);
  await db.insert("categories", { name: "Construction" });
  const site = express();
  const backend = app(db, randomUUID());
  site.use((req, res, next) =>
    req.path.startsWith("/api/") ? backend(req, res) : next(),
  );
  site.use(express.static("frontend/dist"));
  site.get("/{*page}", (_, res) =>
    res.sendFile("frontend/dist/index.html", { root: process.cwd() }),
  );
  const server = site.listen(0, "127.0.0.1");
  await once(server, "listening");
  const url = "http://127.0.0.1:" + server.address().port;
  t.after(() => server.close());
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  t.after(() => browser.close());
  const context = await browser.newContext();
  context.setDefaultTimeout(16000);
  async function login(account) {
    const page = await context.newPage();
    await page.goto(url);
    const { email } = await db.one("SELECT email FROM users WHERE id=?", [
      account.uid,
    ]);
    await page.getByLabel("Email address").fill(email);
    await page.locator("input[type=password]").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.getByText("Quick access").waitFor();
    return page;
  }
  await t.test(
    "driver can go online from dashboard and offline from profile",
    async () => {
      const driver = await login(await add("driver"));
      await driver.getByRole("button", { name: "Go online" }).click();
      await driver.getByRole("button", { name: "Go offline" }).waitFor();
      await driver.reload();
      await driver.getByRole("button", { name: "Go offline" }).waitFor();
      await driver.locator("nav").getByText("Driver profile").click();
      await driver.getByRole("button", { name: "Go offline" }).click();
      await driver.getByRole("button", { name: "Go online" }).waitFor();
      await driver.close();
    },
  );
  const first = await login(admin);
  const second = await login(owner);
  await Promise.all([first.reload(), second.reload()]);
  await first.locator("nav").getByText("Driver applications").waitFor();
  await second.locator("nav").getByText("Company team").waitFor();
  await first.getByText("Sign out").click();
  await first.getByText("Welcome back").waitFor();
  await second.reload();
  await second.locator("nav").getByText("Company team").waitFor();

  await t.test(
    "first warehouse leads directly to a product with stock",
    async () => {
      await second.locator("nav").getByText("Products").click();
      await second.getByRole("button", { name: "+ Add warehouse" }).click();
      const dialog = second.getByRole("dialog");
      const photo = {
        name: "stock.png",
        mimeType: "image/png",
        buffer: Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
          "base64",
        ),
      };
      await dialog.getByLabel("Warehouse name").fill("Depot");
      await dialog.getByLabel("City / address").fill("Kochi");
      await dialog.locator("input[type=file]").setInputFiles(photo);
      await dialog.getByText("Save warehouse").click();
      await dialog.getByLabel("Product name").fill("Cement");
      assert.equal(
        await dialog.locator("[name=warehouse_id] option:checked").innerText(),
        "Depot (Kochi)",
      );
      await dialog
        .getByLabel("Category")
        .selectOption({ label: "Construction" });
      await dialog.getByLabel("Unit price").fill("350");
      await dialog.getByLabel("Minimum units").fill("5");
      await dialog.locator("[name=unit_kg]").fill("50");
      await dialog.getByLabel("Shared SKU").fill("CEMENT50");
      await dialog.getByLabel("Material").selectOption("BUILDING");
      for (const [key, n] of Object.entries({
        length_cm: 65,
        width_cm: 40,
        height_cm: 12,
        pack_days: 0,
      }))
        await dialog.locator("[name=" + key + "]").fill(String(n));
      await dialog.getByText("+ Add price break").click();
      await dialog.getByLabel("From units").fill("10");
      await dialog
        .getByLabel("Unit price (₹)", { exact: true })
        .last()
        .fill("320");
      await dialog.getByLabel("Opening stock").fill("100");
      await dialog.locator("input[type=file]").setInputFiles(photo);
      await dialog.getByText("Save changes").click();
      await second.getByRole("heading", { name: "Cement" }).waitFor();
      assert.equal(
        (await db.one("SELECT available FROM products WHERE name='Cement'"))
          .available,
        100,
      );
    },
  );

  await t.test(
    "three roles complete a tier-priced order through delivery and invoice",
    async () => {
      await db.query("UPDATE warehouses SET status='APPROVED'");
      await db.query("UPDATE drivers SET location='Kochi'");
      const customer = await login(await add("customer"));
      const driver = await login({
        uid: (await db.one("SELECT id FROM drivers")).id,
      });
      const click = (page, name) =>
        page.getByRole("button", { name, exact: true }).click();
      const nav = (page, title) =>
        page.locator("nav").getByText(title, { exact: true }).click();
      await click(driver, "Go online");
      await driver.getByText("Go offline").waitFor();
      await nav(driver, "Driver profile");
      for (const key of ["length_cm", "width_cm", "height_cm"])
        await driver.locator("[name=" + key + "]").fill("200");
      await driver.getByText("BUILDING", { exact: true }).click();
      await click(driver, "Save load space");
      await driver.getByText("Changes saved.").waitFor();
      await nav(customer, "Products");
      await click(customer, "Add to order");
      const dialog = customer.getByRole("dialog");
      await dialog.getByLabel("Units", { exact: true }).fill("10");
      await dialog.getByText("Save ₹300").waitFor();
      await click(dialog, "Add to order");
      await click(customer, "Review order (1)");
      await dialog.getByLabel("Fulfilment").selectOption("TRANSPORT");
      await dialog.getByLabel("Destination city").fill("Thrissur");
      await click(dialog, "Compare delivery options");
      await dialog.getByLabel("Mobile number").fill("0000000000");
      assert.equal(await dialog.locator("input[type=date]").count(), 0);

      await dialog.getByLabel("Full delivery address").fill("Example address");
      await click(dialog, "Submit warehouse request");
      await customer.getByText(/SL-1 submitted/).waitFor();
      await nav(second, "Orders");
      await click(second, "Accept offer");
      await second.getByLabel("Agreed total transport charge").fill("800");
      await second
        .locator("[name=ready_at]")
        .fill(new Date(Date.now() + 19800000).toISOString().slice(0, 16));
      await click(second, "Send packing plan");
      await second.getByText("Proposed", { exact: true }).first().waitFor();
      await nav(customer, "My orders");
      await click(customer, "Accept packing plan");
      const pickupDate = customer.getByLabel("Pickup date", { exact: true });
      await pickupDate.fill(
        new Date(Date.now() + 19800000).toISOString().slice(0, 10),
      );
      await customer
        .getByLabel("Driver arrival time (IST)")
        .fill(new Date(Date.now() + 19800000).toISOString().slice(11, 16));
      await customer.getByLabel("Select vehicle", { exact: true }).check();
      await click(customer, "Approve freight & request pickup");
      await Promise.race([
        customer
          .getByText(/Pickup requested for/)
          .first()
          .waitFor(),
        customer
          .getByRole("alert")
          .waitFor()
          .then(async () => {
            throw Error(await customer.getByRole("alert").innerText());
          }),
      ]);
      await nav(driver, "Deliveries");
      await click(driver, "Accept");
      await driver.getByText("Start trip").waitFor();
      await click(second, "Refresh");
      await click(second, "Start packing");
      await click(second, "Mark packed");
      await second.getByLabel("Measured gross weight").fill("500");
      await click(second, "Verify final weight");
      await click(second, "Start loading");
      await second.getByText("Loading", { exact: true }).first().waitFor();
      await click(driver, "Refresh");
      await click(driver, "Start trip");
      await click(driver, "Complete trip");
      await driver.getByText("Completed", { exact: true }).first().waitFor();
      await nav(customer, "My bookings");
      await customer.getByText(/TRP-1/).first().waitFor();
      await customer.getByText("View order & invoice").click();
      await click(customer, "View invoice");
      await dialog.getByText("₹4,000", { exact: true }).waitFor();
      await click(dialog, "Close");
      await customer.getByRole("button", { name: /Notifications/ }).click();
      await dialog
        .getByText(/Delivered/)
        .first()
        .waitFor();
    },
  );
});
