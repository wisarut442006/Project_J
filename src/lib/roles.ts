// Shared between server and client: role codes, RBAC matrix for screens

export const ROLES = {
  OWNER: "OWNER",
  RECEPTIONIST: "RECEPTIONIST",
  VET: "VET",
  NURSE: "NURSE",
  MANAGER: "MANAGER",
} as const;
export type Role = (typeof ROLES)[keyof typeof ROLES];

export const ROLE_LABEL: Record<Role, string> = {
  OWNER: "เจ้าของสัตว์",
  RECEPTIONIST: "พนักงานต้อนรับ",
  VET: "สัตวแพทย์",
  NURSE: "พยาบาล / ผู้ช่วยสัตวแพทย์",
  MANAGER: "ผู้จัดการ",
};

export const STAFF: Role[] = ["RECEPTIONIST", "VET", "NURSE", "MANAGER"];
export const ALL_ROLES: Role[] = ["OWNER", "RECEPTIONIST", "VET", "NURSE", "MANAGER"];

export type NavItem = { href: string; label: string; icon: string; roles: Role[] };

// The 13 screens (login + portal are outside the staff shell)
export const NAV: NavItem[] = [
  { href: "/dashboard", label: "ภาพรวมคลินิก", icon: "dashboard", roles: STAFF },
  { href: "/patients", label: "ทะเบียนเจ้าของและสัตว์", icon: "paw", roles: STAFF },
  { href: "/appointments", label: "ระบบนัดหมาย", icon: "calendar", roles: STAFF },
  { href: "/queue", label: "คิวตรวจรายวัน", icon: "queue", roles: STAFF },
  { href: "/opd", label: "บันทึกการตรวจรักษา", icon: "stethoscope", roles: ["VET", "MANAGER"] },
  { href: "/vaccines", label: "ตารางวัคซีน", icon: "syringe", roles: STAFF },
  { href: "/inventory", label: "คลังยาแยกล็อต", icon: "pill", roles: ["RECEPTIONIST", "VET", "NURSE", "MANAGER"] },
  { href: "/hotel", label: "รับฝากเลี้ยง", icon: "home", roles: ["RECEPTIONIST", "MANAGER"] },
  { href: "/billing", label: "คิดเงินและใบเสร็จ", icon: "receipt", roles: ["RECEPTIONIST", "MANAGER"] },
  { href: "/reports", label: "รายงาน", icon: "chart", roles: ["MANAGER"] },
  { href: "/settings", label: "ผู้ใช้งานและสิทธิ์", icon: "settings", roles: ["MANAGER"] },
];

export function canAccessPath(roles: Role[], path: string): boolean {
  if (path.startsWith("/portal")) return roles.includes("OWNER");
  const item = NAV.find((n) => path === n.href || path.startsWith(n.href + "/"));
  if (!item) return true;
  return item.roles.some((r) => roles.includes(r));
}

export function homeFor(roles: Role[]): string {
  if (roles.includes("MANAGER") || roles.includes("RECEPTIONIST")) return "/dashboard";
  if (roles.includes("VET") || roles.includes("NURSE")) return "/queue";
  return "/portal";
}
