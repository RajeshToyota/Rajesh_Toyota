// The Toyota range on the website. Kept in the code (not read from the catalog) so the public site
// needs no access to staff data. Prices come from the database on the price page (src/site/price.tsx),
// after the customer gives a mobile number.
export type BodyType = "Hatchback" | "SUV" | "MPV" | "Sedan" | "Pickup";
export type CarModel = {
  slug: string;
  name: string;
  body: BodyType;
  fuels: string[];
  seats: string;
  tagline: string;
  highlights: string[];
  luxury?: boolean;
};

export const MODELS: CarModel[] = [
  {
    slug: "glanza", name: "Glanza", body: "Hatchback", fuels: ["Petrol", "CNG"], seats: "5",
    tagline: "The premium hatchback for every day in the city.",
    highlights: ["Petrol and factory-fitted CNG", "Manual and automatic", "Easy to park, light to drive", "Low running cost"],
  },
  {
    slug: "urban-cruiser-taisor", name: "Urban Cruiser Taisor", body: "SUV", fuels: ["Petrol", "Turbo Petrol", "CNG"], seats: "5",
    tagline: "A compact SUV with bold looks and a turbo option.",
    highlights: ["Turbo petrol, petrol and CNG", "Manual and automatic", "SUV stance, city-friendly size", "Connected car features"],
  },
  {
    slug: "urban-cruiser-hyryder", name: "Urban Cruiser Hyryder", body: "SUV", fuels: ["Strong Hybrid", "Petrol", "CNG"], seats: "5",
    tagline: "Toyota self-charging hybrid in a mid-size SUV.",
    highlights: ["Self-charging strong hybrid", "Neo Drive petrol and CNG", "All-wheel drive option", "Panoramic sunroof on top grades"],
  },
  {
    slug: "urban-cruiser-ebella", name: "Urban Cruiser Ebella", body: "SUV", fuels: ["Electric"], seats: "5",
    tagline: "Toyota's all-electric SUV.",
    highlights: ["Battery electric", "Zero tailpipe emissions", "Home and fast charging", "Toyota service and support"],
  },
  {
    slug: "rumion", name: "Rumion", body: "MPV", fuels: ["Petrol", "CNG"], seats: "7",
    tagline: "A 7-seater for the whole family, with CNG.",
    highlights: ["Seven seats", "Petrol and CNG", "Manual and automatic", "Flexible seating and luggage space"],
  },
  {
    slug: "innova-crysta", name: "Innova Crysta", body: "MPV", fuels: ["Diesel"], seats: "7 / 8",
    tagline: "The trusted diesel MPV, built to go the distance.",
    highlights: ["Diesel power", "7 and 8 seat options", "Rugged ladder-frame build", "Famous Innova reliability"],
  },
  {
    slug: "innova-hycross", name: "Innova Hycross", body: "MPV", fuels: ["Strong Hybrid", "Petrol"], seats: "7 / 8",
    tagline: "The Innova, reinvented with self-charging hybrid.",
    highlights: ["Self-charging strong hybrid", "7 and 8 seat options", "Premium cabin comfort", "Toyota Safety Sense on top grades"],
  },
  {
    slug: "fortuner", name: "Fortuner", body: "SUV", fuels: ["Diesel", "Petrol"], seats: "7",
    tagline: "The full-size SUV that rules every road.",
    highlights: ["Diesel and petrol", "4x4 on diesel grades", "Seven seats", "Legender styling available"],
  },
  {
    slug: "hilux", name: "Hilux", body: "Pickup", fuels: ["Diesel"], seats: "5",
    tagline: "The lifestyle pickup, tough as they come.",
    highlights: ["Diesel 4x4", "Load bed for work and adventure", "Five seats", "Legendary Hilux toughness"],
  },
  {
    slug: "camry-hybrid", name: "Camry Hybrid", body: "Sedan", fuels: ["Strong Hybrid"], seats: "5", luxury: true,
    tagline: "The executive hybrid sedan.",
    highlights: ["Self-charging strong hybrid", "Rear-seat comfort", "Quiet, refined drive", "Toyota Safety Sense"],
  },
  {
    slug: "vellfire", name: "Vellfire Hybrid", body: "MPV", fuels: ["Strong Hybrid"], seats: "7", luxury: true,
    tagline: "First-class travel on the road.",
    highlights: ["Executive lounge seats", "Self-charging strong hybrid", "Chauffeur-driven luxury", "Toyota Safety Sense"],
  },
  {
    slug: "land-cruiser-300", name: "Land Cruiser 300", body: "SUV", fuels: ["Diesel"], seats: "5", luxury: true,
    tagline: "The legend, for every terrain.",
    highlights: ["Twin-turbo V6 diesel", "Full-time 4WD", "Flagship luxury", "Built for any terrain"],
  },
];

export const BODY_TYPES: BodyType[] = ["Hatchback", "SUV", "MPV", "Sedan", "Pickup"];
export const modelBySlug = (slug: string | undefined) => MODELS.find((m) => m.slug === slug);
export const MODEL_NAMES = MODELS.map((m) => m.name);
