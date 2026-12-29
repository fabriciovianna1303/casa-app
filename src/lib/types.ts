export type Role = "owner" | "member";

export type Household = {
  id: string;
  name: string;
  city: string | null;
  state: string | null;
  cep: string | null;
  created_at: string;
  alert_threshold?: number;
};

export type Membership = { role: Role; household: Household };

export type Store = {
  id: string;
  name: string;
  website: string | null;
  platform: string | null;
  cities: string[];
  status: "active" | "planned" | "broken";
  locations: StoreLocation[];
  auto_collect: boolean;
  /** Lojas VTEX cadastradas pelo app: endereço do site e do carrinho */
  config?: { base?: string; checkout?: string; sc?: string } | null;
};

export type StoreLocation = { id: string; city: string; label: string; address?: string };

export type StoreProduct = {
  id: string;
  household_id: string;
  item_id: string;
  store_id: string;
  location: string;
  external_id: string;
  name: string;
  brand: string | null;
  url: string | null;
  image_url: string | null;
  pack_qty: number | null;
  pack_unit: "g" | "ml" | "un" | null;
  /** Código de barras, quando a loja informa. */
  ean?: string | null;
  is_similar: boolean;
  /** A casa aceitou este similar ("Serve para nós"). */
  accepted?: boolean;
  auto?: boolean;
  last_price: number | null;
  last_list_price: number | null;
  last_available: boolean | null;
  last_checked_at: string | null;
  last_error: string | null;
  last_error_at: string | null;
  created_at: string;
};

export type PriceSnapshot = {
  id: number;
  store_product_id: string;
  price: number | null;
  list_price: number | null;
  on_sale: boolean;
  unit_price: number | null;
  available: boolean;
  source: "auto" | "manual";
  collected_at: string;
};

export type PriceCandidate = {
  externalId: string;
  name: string;
  brand: string | null;
  url: string | null;
  imageUrl: string | null;
  price: number | null;
  listPrice: number | null;
  onSale: boolean;
  available: boolean;
  pack: { qty: number; unit: "g" | "ml" | "un" } | null;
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
  monitored?: boolean;
  preferred_brand?: string | null;
  /** Tipo do produto (ex.: parboilizado, integral): entra na busca nas lojas. */
  variety?: string | null;
  /** Peso da embalagem que a casa compra. */
  pack_qty?: number | null;
  pack_unit?: "g" | "ml" | "un" | null;
  /** Marca de confiança: procurada primeiro em todos os mercados. */
  brand_trusted?: boolean;
  accepted_brands?: string[];
  auto_price?: boolean;
  price_query?: string | null;
  auto_checked_at?: string | null;
  /** Mercado escolhido na lista aberta (vem de grocery_list_items). */
  store_id?: string | null;
};

export type Invite = {
  id: string;
  household_id: string;
  token: string;
  expires_at: string;
  revoked_at: string | null;
  created_at: string;
};

export type Room = { id: string; household_id: string; name: string; icon: string | null; position: number };

export type HomePriority = "precisa" | "quero" | "um_dia";

export type HomeItem = {
  id: string;
  household_id: string;
  room_id: string | null;
  name: string;
  priority: HomePriority;
  estimated_price: number | null;
  store_url: string | null;
  photo_path: string | null;
  note: string | null;
  status: "a_comprar" | "comprado";
  bought_at: string | null;
  store_name?: string | null;
  /** Marca (ex.: Brastemp); o nome guarda o modelo. */
  brand?: string | null;
  /** Conferência diária do preço no link: quando, o preço anterior (se mudou) e o motivo quando não leu. */
  price_checked_at?: string | null;
  previous_price?: number | null;
  price_error?: string | null;
  /** Quando o preço foi lido no link da loja. */
  price_read_at?: string | null;
  updated_at: string;
  created_at: string;
};

export type Pet = {
  id: string;
  household_id: string;
  name: string;
  species: string;
  breed: string | null;
  sex: "macho" | "femea" | null;
  birth_date: string | null;
  microchip: string | null;
  neutered: boolean | null;
  vet_name: string | null;
  vet_phone: string | null;
  vet_notes: string | null;
  photo_path: string | null;
};

export type PetEventKind = "vacina" | "vermifugo" | "antipulgas" | "exame" | "consulta" | "peso" | "outro";

export type PetEvent = {
  id: string;
  household_id: string;
  pet_id: string;
  kind: PetEventKind;
  title: string | null;
  dose: string | null;
  vet: string | null;
  weight_kg: number | null;
  notes: string | null;
  attachment_path: string | null;
  event_date: string;
  next_date: string | null;
  remind_days: number;
  created_at: string;
};

export type PetReminder = {
  event_id: string;
  household_id: string;
  pet_id: string;
  pet_name: string;
  kind: PetEventKind;
  title: string | null;
  event_date: string;
  next_date: string;
  remind_days: number;
  remind_on: string;
  due: boolean;
  overdue: boolean;
};

export type PetPurchaseCategory = "racao" | "areia" | "petisco" | "remedio" | "outro";

export type PetPurchase = {
  id: string;
  household_id: string;
  pet_id: string | null;
  category: PetPurchaseCategory;
  item_name: string;
  quantity: number | null;
  unit: string | null;
  price_paid: number | null;
  store_name: string | null;
  purchased_at: string;
  lasts_days: number | null;
  created_at: string;
};

export type RecipePeriod = "cafe" | "almoco" | "lanche" | "jantar" | "especial";

export type Recipe = {
  id: string;
  household_id: string;
  title: string;
  source_url: string | null;
  source_platform: "instagram" | "tiktok" | "youtube" | "outro" | "manual" | null;
  source_author: string | null;
  source_text: string | null;
  photo_path: string | null;
  servings: number | null;
  total_minutes: number | null;
  steps: string[];
  tips: string[];
  tags: string[];
  category: string | null;
  /** Quando servir (café, almoço, lanche, jantar, data especial). Vazio: ainda sem período. */
  periods: RecipePeriod[];
  favorite: boolean;
  /** Link do vídeo da receita (player ou arquivo no site de origem) */
  video_url: string | null;
  /** Nota da casa, de 0 a 5 em passos de 0,5; nula = sem avaliação */
  rating: number | null;
  created_at: string;
  updated_at: string;
};

export type RecipeIngredient = {
  id: string;
  recipe_id: string;
  household_id: string;
  position: number;
  quantity: number | null;
  unit: string | null;
  item: string;
  note: string | null;
  /** Parte da receita ("Massa"); nula = a receita não separa */
  section: string | null;
  /** Passos em que esta linha entra, a partir de 1; vazio = a receita não diz */
  used_in: number[];
};

export type Meal = "cafe" | "almoco" | "lanche" | "jantar";
export type MealPlan = {
  id: string;
  household_id: string;
  /** AAAA-MM-DD */
  day: string;
  meal: Meal;
  recipe_id: string;
  servings: number | null;
  /** Quando os ingredientes foram para uma lista do mercado */
  listed_at: string | null;
};

export type AlertKind = "price_down" | "price_up" | "basket_down" | "basket_up" | "pet_due" | "pet_overdue" | "home_price_down";
export type Alert = {
  id: string;
  household_id: string;
  kind: AlertKind;
  title: string;
  body: string;
  url: string;
  pct: number | null;
  created_at: string;
};
export type AlertPrefs = { user_id: string; household_id: string; price: boolean; pet: boolean };

export type GroceryList = {
  id: string;
  household_id: string;
  name: string;
  is_default: boolean;
  position: number;
  created_at: string;
  /** Mercado onde todos os itens começam; nulo = o que tem mais itens com preço. */
  base_store_id?: string | null;
  /** Data da compra (AAAA-MM-DD). */
  shop_on?: string | null;
};

/** Quem está em cada lista, com quantidade, unidade e marcação daquela lista. */
export type GroceryListItem = {
  list_id: string;
  item_id: string;
  household_id: string;
  on_list: boolean;
  checked: boolean;
  checked_at: string | null;
  quantity: number | null;
  unit: string | null;
  /** Mercado escolhido para este item; nulo = o mercado base da lista. */
  store_id?: string | null;
};
