import {
  BarChart3,
  Bell,
  Boxes,
  CreditCard,
  History,
  LayoutDashboard,
  MapPin,
  Package,
  Receipt,
  Settings,
  Shield,
  ShoppingCart,
  Tags,
  Truck,
  Undo2,
  Users,
  WifiOff,
  type LucideIcon,
} from "lucide-react";
import type { SessionSnapshot } from "../../shared/auth/access-policy";
import type { AccessContext } from "../../shared/auth/access-context";

export type DestinationGroup =
  | "Overview"
  | "Sales"
  | "Catalogue"
  | "Inventory"
  | "Purchasing"
  | "Reports"
  | "Team"
  | "Settings";

export interface DestinationDefinition {
  id: string;
  group: DestinationGroup;
  route: string;
  title: string;
  description: string;
  icon?: LucideIcon;
  requiredPermission?: string;
  allowedRoles?: readonly string[];
  planFeature?: string;
  requiredPlanLabel?: string;
  parent?: string;
}

export interface DestinationAccess {
  visible: boolean;
  state: "allowed" | "forbidden" | "planLocked" | "unknown" | "readOnly";
  canFetch: boolean;
  requiredPlanLabel?: string;
  nextAction?: "reviewUpgrade" | "contactOwner" | "resolveBilling";
}

export const DESTINATIONS: readonly DestinationDefinition[] = [
  {
    id: "dashboard",
    group: "Overview",
    route: "/dashboard",
    title: "Dashboard",
    description: "Today’s tasks and business exceptions.",
    icon: LayoutDashboard,
  },
  {
    id: "notifications",
    group: "Overview",
    route: "/notifications",
    title: "Notifications",
    description: "Alerts and messages for your work.",
    icon: Bell,
  },
  {
    id: "sell",
    group: "Sales",
    route: "/pos",
    title: "Sell",
    description: "Start or continue a sale.",
    icon: ShoppingCart,
    requiredPermission: "Sell",
  },
  {
    id: "registers",
    group: "Sales",
    route: "/registers",
    title: "Tills and shifts",
    description: "Open a till and manage its shift.",
    icon: CreditCard,
    requiredPermission: "Sell",
  },
  {
    id: "sales-history",
    group: "Sales",
    route: "/sales",
    title: "Sales history",
    description: "Find completed sales and receipts.",
    icon: History,
    requiredPermission: "Sell",
  },
  {
    id: "returns",
    group: "Sales",
    route: "/returns",
    title: "Returns",
    description: "Review eligible return and exchange actions.",
    icon: Undo2,
    requiredPermission: "Refund",
  },
  {
    id: "products",
    group: "Catalogue",
    route: "/catalogue/products",
    title: "Products",
    description: "Search and maintain the product catalogue.",
    icon: Package,
    requiredPermission: "Sell",
  },
  {
    id: "categories",
    group: "Catalogue",
    route: "/catalogue/categories",
    title: "Categories",
    description: "Organize catalogue items.",
    icon: Tags,
    requiredPermission: "ManageStock",
  },
  {
    id: "locations",
    group: "Inventory",
    route: "/locations",
    title: "Locations",
    description: "Manage business stock locations.",
    icon: MapPin,
    requiredPermission: "ManageStock",
  },
  {
    id: "inventory",
    group: "Inventory",
    route: "/inventory",
    title: "Inventory",
    description: "Stock levels, movements and operational work.",
    icon: Boxes,
    requiredPermission: "ManageStock",
  },
  {
    id: "stock-levels",
    group: "Inventory",
    route: "/inventory/stock",
    title: "Stock levels",
    description: "Review available stock by location.",
    icon: Boxes,
    requiredPermission: "Sell",
    parent: "inventory",
  },
  {
    id: "movements",
    group: "Inventory",
    route: "/inventory/movements",
    title: "Movements",
    description: "Review stock activity.",
    icon: Truck,
    requiredPermission: "ManageStock",
    parent: "inventory",
  },
  {
    id: "opening-stock",
    group: "Inventory",
    route: "/inventory/opening-stock",
    title: "Opening stock",
    description: "Record initial stock quantities.",
    icon: Truck,
    requiredPermission: "ManageStock",
    parent: "inventory",
  },
  {
    id: "adjustments",
    group: "Inventory",
    route: "/inventory/adjustments",
    title: "Adjustments",
    description: "Correct stock with a reason.",
    icon: Boxes,
    requiredPermission: "ManageStock",
    parent: "inventory",
  },
  {
    id: "transfers",
    group: "Inventory",
    route: "/inventory/transfers",
    title: "Transfers",
    description: "Move stock between locations.",
    icon: Truck,
    requiredPermission: "ManageStock",
    parent: "inventory",
  },
  {
    id: "counts",
    group: "Inventory",
    route: "/inventory/counts",
    title: "Counts",
    description: "Count stock and review variances.",
    icon: Boxes,
    requiredPermission: "ManageStock",
    parent: "inventory",
  },
  {
    id: "internal-use",
    group: "Inventory",
    route: "/inventory/consumption",
    title: "Internal use",
    description: "Record stock used by the business.",
    icon: Receipt,
    requiredPermission: "ManageStock",
    parent: "inventory",
  },
  {
    id: "batches",
    group: "Inventory",
    route: "/inventory/batches",
    title: "Batches and expiry",
    description: "Review batch stock and expiry dates.",
    icon: Package,
    requiredPermission: "ManageStock",
    planFeature: "batchExpiry",
    parent: "inventory",
  },
  {
    id: "alerts",
    group: "Inventory",
    route: "/inventory/alerts",
    title: "Alerts",
    description: "Review low-stock and expiry alerts.",
    icon: Bell,
    requiredPermission: "ManageStock",
    parent: "inventory",
  },
  {
    id: "reorder",
    group: "Inventory",
    route: "/inventory/reorder",
    title: "Reorder suggestions",
    description: "Review suggested replenishment.",
    icon: Truck,
    requiredPermission: "ManageStock",
    parent: "inventory",
  },
  {
    id: "purchasing",
    group: "Purchasing",
    route: "/purchasing",
    title: "Purchasing",
    description: "Manage suppliers and purchase orders.",
    icon: Truck,
    requiredPermission: "ManagePurchasing",
    planFeature: "purchaseOrders",
  },
  {
    id: "reports",
    group: "Reports",
    route: "/reports",
    title: "Reports",
    description: "Review business performance and activity.",
    icon: BarChart3,
    requiredPermission: "ViewReports",
  },
  {
    id: "staff",
    group: "Team",
    route: "/staff",
    title: "Staff",
    description: "Manage staff access and invitations.",
    icon: Users,
    requiredPermission: "ManageUsers",
  },
  {
    id: "business",
    group: "Settings",
    route: "/settings/business",
    title: "Business",
    description: "Business profile and operating settings.",
    icon: Settings,
    allowedRoles: ["Owner", "Administrator", "Admin"],
  },
  {
    id: "receipts",
    group: "Settings",
    route: "/settings/receipts",
    title: "Receipts",
    description: "Configure receipt details.",
    icon: Receipt,
    allowedRoles: ["Owner", "Administrator", "Admin"],
  },
  {
    id: "billing",
    group: "Settings",
    route: "/settings/billing",
    title: "Billing",
    description: "Review subscription and payment settings.",
    icon: CreditCard,
    allowedRoles: ["Owner"],
  },
  {
    id: "security",
    group: "Settings",
    route: "/settings/security",
    title: "Security",
    description: "Manage your sign-in security.",
    icon: Shield,
  },
  {
    id: "offline-review",
    group: "Overview",
    route: "/offline/review",
    title: "Offline review",
    description: "Review sales waiting to sync.",
    icon: WifiOff,
    allowedRoles: ["Owner", "Administrator", "Admin", "Manager"],
  },
];

export interface DestinationAccessInput {
  session: SessionSnapshot | null;
  accessContext: Pick<
    AccessContext,
    "accessMode" | "effectiveFeatures" | "requiredPlanLabels"
  > | null;
}

export function evaluateDestinationAccess(
  destination: DestinationDefinition,
  input: DestinationAccessInput,
): DestinationAccess {
  if (!input.session || !input.accessContext) {
    return { visible: false, state: "unknown", canFetch: false };
  }
  const roleAllowed = destination.allowedRoles
    ? destination.allowedRoles.includes(input.session.role)
    : !destination.requiredPermission ||
      input.session.permissions.includes(destination.requiredPermission);
  if (!roleAllowed) return { visible: false, state: "forbidden", canFetch: false };

  if (
    destination.planFeature &&
    typeof input.accessContext.effectiveFeatures[destination.planFeature] !== "boolean"
  ) {
    return { visible: false, state: "unknown", canFetch: false };
  }
  if (
    destination.planFeature &&
    input.accessContext.effectiveFeatures[destination.planFeature] === false
  ) {
    const owner = input.session.role === "Owner";
    const requiredPlanLabel =
      input.accessContext.requiredPlanLabels[destination.planFeature] ??
      destination.requiredPlanLabel;
    return {
      visible: true,
      state: "planLocked",
      canFetch: false,
      ...(requiredPlanLabel ? { requiredPlanLabel } : {}),
      nextAction: owner ? "reviewUpgrade" : "contactOwner",
    };
  }
  if (input.accessContext.accessMode === "unavailable") {
    return { visible: false, state: "unknown", canFetch: false };
  }
  if (input.accessContext.accessMode === "readOnly") {
    return {
      visible: true,
      state: "readOnly",
      canFetch: true,
      nextAction: input.session.role === "Owner" ? "resolveBilling" : "contactOwner",
    };
  }
  return { visible: true, state: "allowed", canFetch: true };
}
