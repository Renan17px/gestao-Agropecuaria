const KNOWN: Array<[RegExp, string]> = [
  [/Invalid login credentials/i, "E-mail ou senha incorretos."],
  [/Email not confirmed/i, "Confirme seu e-mail antes de entrar. Veja sua caixa de entrada."],
  [/User already registered/i, "Já existe uma conta com esse e-mail."],
  [/Password should be at least/i, "A senha precisa ter pelo menos 8 caracteres."],
  [/row-level security/i, "Você não tem permissão para essa ação."],
  [/permission denied/i, "Você não tem permissão para essa ação."],
  [/feedlot_pens_lote_unico/i, "Esse lote já está em outra baia. Tire ele de lá primeiro."],
  [/feedlot_pens_nome_unico/i, "Já existe uma baia com esse nome."],
  [/feedlot_settings_farm_id_fabricacao/i, "O responsável precisa ser membro da fazenda."],
];

export function errorMessage(err: unknown): string {
  const msg = err instanceof Error ? err.message : typeof err === "object" && err && "message" in err ? String((err as { message: unknown }).message) : String(err);
  for (const [re, pt] of KNOWN) if (re.test(msg)) return pt;
  return msg;
}
