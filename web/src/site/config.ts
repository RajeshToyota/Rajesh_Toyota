// Contact details shown on the public website. Fill these in; anything left blank is simply not shown
// (no made-up numbers). Showroom names and addresses come live from the outlets master.
export const SITE = {
  brand: "Rajesh Toyota",
  legalName: "Rajesh Motors",
  tagline: "Authorised Toyota dealer in Rajasthan",
  salesPhone: "+91 91191 99900",
  servicePhone: "+91 91191 99911",
  whatsapp: "", // digits only with country code, e.g. "9198xxxxxxxx"
  email: "tkm.crsales@rajeshmotors.com", // sales
  serviceEmail: "tkm.crservice@rajeshmotors.com",
  facebook: "",
  instagram: "",
  youtube: "",
};

export const telHref = (p: string) => `tel:${p.replace(/[^\d+]/g, "")}`;
