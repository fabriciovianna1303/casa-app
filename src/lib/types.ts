export type Role = "owner" | "member";

export type Household = {
  id: string;
  name: string;
  city: string | null;
  state: string | null;
  cep: string | null;
  created_at: string;
};

export type Membership = { role: Role; household: Household };

export type Store = {
  id: string;
  name: string;
  website: string | null;
  platform: string | null;
  cities: string[];
  status: "active" | "planned" | "broken";
};

export type GrocerySection = {
  id: string;
  household_id: string;
  name: string;
  icon: string | null;
  color: string | null;
  position: number;
};

export type GroceryItem = {
  id: string;
  household_id: string;
  section_id: string | null;
  name: string;
  quantity: number | null;
  unit: string | null;
  note: string | null;
  on_list: boolean;
  checked: boolean;
  checked_at: string | null;
  is_staple: boolean;
  times_added: number;
  last_added_at: string;
  updated_at: string;
};

export type Invite = {
  id: string;
  household_id: string;
  token: string;
  expires_at: string;
  revoked_at: string | null;
  created_at: string;
};
