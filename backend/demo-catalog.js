export const catalog = [
  {
    name: "Periyar Building Supplies",
    location: "Aluva",
    items: [
      ["Cement • 50 kg bag", "Construction", 345, 500, 10, "Layers"],
      ["TMT steel • 12 mm bar", "Construction", 650, 350, 10, "Columns3"],
      ["Red clay bricks • 100 pcs", "Construction", 920, 90, 2, "BrickWall"],
      ["Tile adhesive • 20 kg bag", "Construction", 410, 180, 5, "PaintBucket"],
    ],
  },
  {
    name: "Malabar Grain Depot",
    location: "Kochi",
    items: [
      ["Matta rice • 25 kg bag", "Food grains", 1275, 320, 4, "Wheat"],
      ["Basmati rice • 10 kg bag", "Food grains", 1120, 240, 5, "Sprout"],
      ["Whole wheat • 25 kg bag", "Food grains", 1050, 200, 4, "Wheat"],
      ["Coconut oil • 5 L can", "General goods", 1340, 140, 3, "Droplets"],
    ],
  },
  {
    name: "Sakthan Packaging Centre",
    location: "Thrissur",
    items: [
      ["Carton boxes • 50 pcs", "Packaging", 850, 250, 2, "Package"],
      ["Stretch film • 1 kg roll", "Packaging", 225, 600, 6, "Scroll"],
      ["Packing tape • 12 rolls", "Packaging", 390, 450, 4, "Disc3"],
      ["Storage crates • 40 L", "General goods", 485, 120, 5, "Container"],
    ],
  },
];
export const accounts = [
  ["owner", "Demo Wholesale", "warehouse_owner"],
  ["customer1", "Demo Kochi Retail", "customer"],
  ["customer2", "Demo Thrissur Traders", "customer"],
  ["customer3", "Demo Malabar Stores", "customer"],
].map(([key, name, role]) => ({
  key,
  name,
  role,
  email: key + "@demo.logitrack.local",
}));
