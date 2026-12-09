import type { Catalog, MerchantKind } from "@/agent/types";

// Demo shops for the Taguig pilot. All names, places and prices are made up.

export interface SeedMerchant {
  slug: string;
  name: string;
  kind: MerchantKind;
  aliases: string[];
  address: string;
  lat: number;
  lng: number;
  phone: string;
  items: { name: string; aliases: string[]; unit: string; price: number }[];
}

export const SEED_MERCHANTS: SeedMerchant[] = [
  {
    slug: "aling-nena",
    name: "Lutong Bahay ni Aling Nena",
    kind: "restaurant",
    aliases: ["aling nena", "nena", "carinderia", "lutong bahay"],
    address: "M. L. Quezon St, Ususan, Taguig",
    lat: 14.5355,
    lng: 121.0685,
    phone: "09170000001",
    items: [
      { name: "Chicken Adobo with rice", aliases: ["adobo", "chicken adobo", "adobong manok"], unit: "meal", price: 120 },
      { name: "Pork Sinigang with rice", aliases: ["sinigang", "sinigang na baboy", "pork sinigang"], unit: "meal", price: 140 },
      { name: "Beef Kare-Kare with rice", aliases: ["kare kare", "karekare", "kare-kare"], unit: "meal", price: 180 },
      { name: "Pancit Canton (good for 3)", aliases: ["pancit", "canton", "pansit", "pancit canton"], unit: "tray", price: 220 },
      { name: "Lumpiang Shanghai (10 pcs)", aliases: ["lumpia", "shanghai", "lumpiang shanghai"], unit: "order", price: 110 },
      { name: "Extra rice", aliases: ["rice", "kanin", "extra kanin", "plain rice"], unit: "cup", price: 20 },
      { name: "Leche Flan", aliases: ["leche flan", "flan", "dessert"], unit: "llanera", price: 90 },
    ],
  },
  {
    slug: "mang-jun",
    name: "Mang Jun's Lechon Manok",
    kind: "restaurant",
    aliases: ["mang jun", "mang juns", "mang jun lechon"],
    address: "Gen. Luna St, Wawa, Taguig",
    lat: 14.5305,
    lng: 121.0725,
    phone: "09170000002",
    items: [
      { name: "Lechon Manok (whole)", aliases: ["whole lechon manok", "whole chicken", "roast chicken whole", "isang buong manok", "buong lechon manok"], unit: "whole", price: 330 },
      { name: "Lechon Manok (half)", aliases: ["half lechon manok", "half chicken", "roast chicken half", "kalahating manok"], unit: "half", price: 175 },
      { name: "Liempo (1/2 kg)", aliases: ["liempo", "lechon liempo", "inihaw na liempo", "pork belly"], unit: "1/2 kg", price: 260 },
      { name: "Java Rice", aliases: ["java rice", "java"], unit: "cup", price: 35 },
      { name: "Atchara", aliases: ["atsara", "atchara", "pickled papaya"], unit: "pack", price: 25 },
    ],
  },
  {
    slug: "kape-tinapay",
    name: "Kape't Tinapay Bakery",
    kind: "restaurant",
    aliases: ["kape t tinapay", "kapet tinapay", "kape tinapay", "bakery", "panaderya", "bakeshop"],
    address: "C-5 Road, Pinagsama, Taguig",
    lat: 14.5288,
    lng: 121.0562,
    phone: "09170000003",
    items: [
      { name: "Pandesal", aliases: ["pandesal", "pan de sal", "tinapay", "bread"], unit: "pc", price: 5 },
      { name: "Ensaymada", aliases: ["ensaymada", "ensaimada"], unit: "pc", price: 35 },
      { name: "Spanish Bread (6 pcs)", aliases: ["spanish bread"], unit: "pack", price: 60 },
      { name: "Brewed Coffee", aliases: ["coffee", "kape", "brewed coffee", "hot coffee"], unit: "cup", price: 70 },
      { name: "Iced Coffee", aliases: ["iced coffee", "iced kape", "cold coffee"], unit: "cup", price: 90 },
    ],
  },
  {
    slug: "aling-rosa",
    name: "Tindahan ni Aling Rosa",
    kind: "grocery",
    aliases: ["aling rosa", "rosa", "sari sari", "sari-sari", "tindahan"],
    address: "Purok 2, Tuktukan, Taguig",
    lat: 14.5285,
    lng: 121.0775,
    phone: "09170000004",
    items: [
      { name: "Coke 1.5L", aliases: ["coke", "coca cola", "softdrinks", "soft drinks", "coke 1.5", "1.5 coke", "1.5l coke", "softdrink"], unit: "bottle", price: 85 },
      { name: "Sardines (155g)", aliases: ["sardinas", "sardines", "sardine"], unit: "can", price: 28 },
      { name: "Instant Pancit Canton", aliases: ["instant canton", "lucky me canton", "instant pancit", "noodles"], unit: "pack", price: 18 },
      { name: "3-in-1 Coffee (10 sachets)", aliases: ["3 in 1", "3in1", "coffee sachet", "kape sachet", "coffee mix"], unit: "pack", price: 75 },
      { name: "Shampoo sachet (6 pcs)", aliases: ["shampoo", "shampoo sachet"], unit: "strip", price: 42 },
      { name: "Ice (1 bag)", aliases: ["yelo", "ice", "tube ice"], unit: "bag", price: 20 },
    ],
  },
  {
    slug: "freshpick",
    name: "FreshPick Grocery",
    kind: "grocery",
    aliases: ["freshpick", "fresh pick", "grocery", "supermarket"],
    address: "Ballecer St, Signal Village, Taguig",
    lat: 14.5115,
    lng: 121.0565,
    phone: "09170000005",
    items: [
      { name: "Rice (1 kg)", aliases: ["bigas", "rice", "kilo bigas", "kilo rice", "kilo ng bigas", "1 kilo rice", "kg rice"], unit: "kg", price: 52 },
      { name: "Rice (5 kg)", aliases: ["5 kilo bigas", "5 kilo rice", "5kg rice", "limang kilo bigas", "sako bigas"], unit: "bag", price: 255 },
      { name: "Eggs (1 dozen)", aliases: ["eggs", "itlog", "dozen eggs", "dosenang itlog", "dozen itlog", "12 eggs"], unit: "dozen", price: 105 },
      { name: "Eggs (tray of 30)", aliases: ["tray eggs", "tray itlog", "tray ng itlog", "30 eggs"], unit: "tray", price: 250 },
      { name: "Cooking Oil (1L)", aliases: ["mantika", "cooking oil", "oil", "1l oil"], unit: "bottle", price: 110 },
      { name: "Soy Sauce (1L)", aliases: ["toyo", "soy sauce"], unit: "bottle", price: 55 },
      { name: "Vinegar (1L)", aliases: ["suka", "vinegar"], unit: "bottle", price: 40 },
      { name: "White Sugar (1 kg)", aliases: ["asukal", "sugar", "kilo asukal"], unit: "kg", price: 85 },
      { name: "Fresh Milk (1L)", aliases: ["milk", "gatas", "fresh milk"], unit: "carton", price: 115 },
      { name: "Bananas (lakatan, 1 kg)", aliases: ["saging", "banana", "bananas", "lakatan"], unit: "kg", price: 90 },
    ],
  },
  {
    slug: "tibay-hardware",
    name: "Tibay Hardware & Home",
    kind: "retail",
    aliases: ["tibay", "tibay hardware", "hardware"],
    address: "A. Bonifacio St, Hagonoy, Taguig",
    lat: 14.5142,
    lng: 121.0742,
    phone: "09170000006",
    items: [
      { name: "LED Bulb 9W", aliases: ["bulb", "led bulb", "bumbilya", "ilaw", "light bulb"], unit: "pc", price: 95 },
      { name: "AA Batteries (4 pcs)", aliases: ["battery", "batteries", "aa battery", "baterya", "double a"], unit: "pack", price: 120 },
      { name: "Extension Cord (3 m)", aliases: ["extension", "extension cord", "extension wire"], unit: "pc", price: 280 },
      { name: "Electrical Tape", aliases: ["electrical tape", "tape"], unit: "roll", price: 35 },
      { name: "Dishwashing Liquid (500 ml)", aliases: ["dishwashing", "dishwashing liquid", "sabon panghugas", "joy"], unit: "bottle", price: 75 },
      { name: "Trash Bags (10 pcs, large)", aliases: ["garbage bag", "trash bag", "trash bags", "basurahan bag", "plastic bag"], unit: "pack", price: 65 },
    ],
  },
];

/** An in-memory catalog from the seed data, with stable ids (used by tests). */
export function seedCatalog(): Catalog {
  let itemId = 0;
  const merchants = SEED_MERCHANTS.map((m, i) => ({
    id: i + 1,
    slug: m.slug,
    name: m.name,
    kind: m.kind,
    aliases: m.aliases,
    address: m.address,
    lat: m.lat,
    lng: m.lng,
    isOpen: true,
  }));
  const items = SEED_MERCHANTS.flatMap((m, i) =>
    m.items.map((it) => ({
      id: ++itemId,
      merchantId: i + 1,
      name: it.name,
      aliases: it.aliases,
      unit: it.unit,
      priceCentavos: Math.round(it.price * 100),
      inStock: true,
    })),
  );
  return { merchants, items };
}
