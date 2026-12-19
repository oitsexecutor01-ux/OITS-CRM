import { createElement } from "react";
import {
  Briefcase,
  Building2,
  Car,
  Coffee,
  Coins,
  CreditCard,
  Gift,
  GraduationCap,
  HeartPulse,
  Home,
  Laptop,
  Megaphone,
  Phone,
  PiggyBank,
  Plane,
  Receipt,
  ShoppingBag,
  Tag,
  TrendingUp,
  Utensils,
  Wallet,
  Wifi,
  Wrench,
  Zap,
  type LucideIcon,
} from "lucide-react";

export const FINANCE_CATEGORY_ICONS: { key: string; label: string; Icon: LucideIcon }[] = [
  { key: "tag", label: "General", Icon: Tag },
  { key: "coffee", label: "Tea / Coffee", Icon: Coffee },
  { key: "utensils", label: "Food & Dining", Icon: Utensils },
  { key: "car", label: "Travel / Fuel", Icon: Car },
  { key: "plane", label: "Flight / Trips", Icon: Plane },
  { key: "building", label: "Office / Rent", Icon: Building2 },
  { key: "home", label: "Home / Stay", Icon: Home },
  { key: "zap", label: "Electricity", Icon: Zap },
  { key: "wifi", label: "Internet", Icon: Wifi },
  { key: "phone", label: "Phone / Recharge", Icon: Phone },
  { key: "laptop", label: "Software / Tech", Icon: Laptop },
  { key: "megaphone", label: "Marketing / Ads", Icon: Megaphone },
  { key: "shopping", label: "Shopping / Supplies", Icon: ShoppingBag },
  { key: "wallet", label: "Salary / Payroll", Icon: Wallet },
  { key: "briefcase", label: "Business", Icon: Briefcase },
  { key: "card", label: "Card / EMI", Icon: CreditCard },
  { key: "receipt", label: "Bills & Taxes", Icon: Receipt },
  { key: "piggy", label: "Savings", Icon: PiggyBank },
  { key: "trending", label: "Revenue / Sales", Icon: TrendingUp },
  { key: "coins", label: "Investments", Icon: Coins },
  { key: "wrench", label: "Maintenance", Icon: Wrench },
  { key: "gift", label: "Bonus / Gifts", Icon: Gift },
  { key: "health", label: "Medical / Health", Icon: HeartPulse },
  { key: "education", label: "Training", Icon: GraduationCap },
];

const ICON_MAP = new Map(FINANCE_CATEGORY_ICONS.map((entry) => [entry.key, entry.Icon]));

export function FinanceCategoryIcon({ name, className = "h-4 w-4" }: { name?: string | null; className?: string }) {
  return createElement((name && ICON_MAP.get(name)) || Tag, { className, "aria-hidden": true });
}
