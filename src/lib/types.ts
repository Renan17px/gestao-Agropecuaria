export type FarmRole = "dono" | "gerente" | "vaqueiro";

export const ROLE_LABEL: Record<FarmRole, string> = {
  dono: "Dono",
  gerente: "Gerente",
  vaqueiro: "Vaqueiro",
};

export interface Farm {
  id: string;
  name: string;
  city: string | null;
  state: string | null;
  created_at: string;
}

export interface MyFarm extends Farm {
  role: FarmRole;
}

export interface FarmMember {
  farm_id: string;
  user_id: string;
  role: FarmRole;
  created_at: string;
  full_name: string | null;
}

export const canManageMembers = (role: FarmRole | undefined) => role === "dono" || role === "gerente";
