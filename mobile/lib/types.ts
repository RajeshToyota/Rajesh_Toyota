export interface Employee {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  outletId: string | null;
  outletName: string | null;
  outletState: string | null;
  roleName: string | null;
  roleRank: number | null;
  reportsToEmployeeId: string | null;
}

export interface PriceLineItem {
  type: string;
  label: string;
  amount: number;
}

export interface PricingResult {
  as_of_date: string;
  ex_showroom_price: number;
  color_extra_cost: number;
  scheme_discount_customer_facing: number;
  // Free-of-cost kits and accessories in the schemes (shown as FREE to the customer).
  foc_amount?: number;
  dealer_discount?: number;
  tcs_rate_percentage: number;
  tcs_amount: number;
  rto_amount: number;
  scrap_amount: number;
  insurance_amount: number;
  fastag_amount?: number;
  extended_warranty_amount?: number;
  on_road_listed?: number | null;
  accessories_amount: number;
  vas_amount: number;
  total_amount: number;
  dealer_margin?: number;
  line_items: PriceLineItem[];
  priced_as_of: string;
}

export type PriceListType = "private" | "commercial" | "csd";

export interface QuoteSelections {
  variant_id: string;
  color_id: string;
  interior_color_id?: string | null;
  state: string;
  rto_category_id: string;
  // TRC registration: the amount is typed in by the consultant and replaces the RTO figure.
  rto_type?: "TRC";
  trc_amount?: number;
  list_type?: PriceListType;
  insurance_option?: string | null;
  include_extended_warranty?: boolean;
  scrap?: { source: "Rajesh Toyota" | "Self"; amount: number } | null;
  insurance_plan_id?: string | null;
  insurance_addon_ids?: string[];
  accessory_ids?: string[];
  vas_product_ids?: string[];
  selected_scheme_line_item_ids?: string[];
  dealer_discount?: number;
  has_exchange?: boolean;
  has_scrap?: boolean;
  as_of_date?: string;
}
