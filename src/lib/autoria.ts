/**
 * Quem lançou e quem editou um registro (colunas created_by, editado_por e
 * editado_em, gravadas pelo banco no trigger registrar_autoria).
 */
export interface Autoria {
  created_by?: string | null;
  editado_por?: string | null;
  editado_em?: string | null;
}

/** Nome para mostrar: "você", o nome da pessoa, "sem nome" ou "ex-membro da equipe". */
export function nomeAutor(id: string, nomes: Map<string, string | null>, eu: string | null): string {
  if (id === eu) return "você";
  if (!nomes.has(id)) return "ex-membro da equipe";
  return nomes.get(id)?.trim() || "membro sem nome";
}

function quando(iso: string, agora = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const outroAno = d.getFullYear() !== agora.getFullYear();
  const data = d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", ...(outroAno ? { year: "2-digit" } : {}) });
  const hora = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  return `${data} ${hora}`;
}

/**
 * Duas linhas curtas: quem lançou ("por Ana") e, se alguém mudou depois,
 * quem editou e quando ("editado por Bruno · 18/12 14:30").
 */
export function linhasQuemFez(
  row: Autoria,
  nomes: Map<string, string | null>,
  eu: string | null,
  agora = new Date(),
): { lancou: string | null; editou: string | null } {
  const lancou = row.created_by ? `por ${nomeAutor(row.created_by, nomes, eu)}` : null;
  let editou: string | null = null;
  if (row.editado_por) {
    const em = row.editado_em ? quando(row.editado_em, agora) : "";
    editou = `editado por ${nomeAutor(row.editado_por, nomes, eu)}${em ? ` · ${em}` : ""}`;
  }
  return { lancou, editou };
}
