import { useState, type FormEvent } from "react";
import { Navigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, KeyRound, UserPlus } from "lucide-react";
import { useAuth } from "@/auth/AuthProvider";
import { errorMessage } from "@/lib/errors";
import { ROLE_LABEL, type FarmRole } from "@/lib/types";
import { adminUsuarios, gerarSenha, useIsAdmin, type Usuario } from "./api";

const KEY = ["admin-usuarios"];

export function Usuarios() {
  const { isAdmin, loading } = useIsAdmin();
  if (loading) return null;
  if (!isAdmin) return <Navigate to="/" replace />;
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Usuários</h1>
        <p className="mt-1 max-w-2xl text-sm text-stone-600">
          Só você vê esta tela. O site não tem cadastro aberto: toda conta nasce aqui. Crie a conta, passe o e-mail e a senha para a
          pessoa, e ela entra pelo botão Entrar.
        </p>
      </div>
      <NovaConta />
      <Lista />
    </div>
  );
}

function NovaConta() {
  const qc = useQueryClient();
  const [nome, setNome] = useState("");
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState(gerarSenha);
  const [erro, setErro] = useState<string | null>(null);
  const [criada, setCriada] = useState<{ nome: string; email: string; senha: string } | null>(null);

  const criar = useMutation({
    mutationFn: () => adminUsuarios({ action: "criar", nome, email, senha }),
    onSuccess: () => {
      setCriada({ nome: nome.trim(), email: email.trim().toLowerCase(), senha });
      setNome("");
      setEmail("");
      setSenha(gerarSenha());
      qc.invalidateQueries({ queryKey: KEY });
    },
    onError: (e) => setErro(errorMessage(e)),
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    setCriada(null);
    criar.mutate();
  }

  return (
    <form onSubmit={onSubmit} className="card space-y-4">
      <h2 className="font-semibold">Criar conta</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="u-nome">Nome</label>
          <input id="u-nome" className="input" value={nome} onChange={(e) => setNome(e.target.value)} maxLength={120} autoComplete="off" required />
        </div>
        <div>
          <label className="label" htmlFor="u-email">E-mail</label>
          <input id="u-email" type="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" required />
        </div>
      </div>
      <div>
        <label className="label" htmlFor="u-senha">Senha provisória</label>
        <div className="flex gap-2">
          <input
            id="u-senha"
            className="input font-medium tracking-wide"
            value={senha}
            onChange={(e) => setSenha(e.target.value)}
            minLength={8}
            maxLength={72}
            autoComplete="new-password"
            required
          />
          <button type="button" className="btn-secondary shrink-0" onClick={() => setSenha(gerarSenha())}>
            Gerar outra
          </button>
        </div>
        <p className="mt-1 text-xs text-stone-500">Pelo menos 8 caracteres. Se a pessoa esquecer, você gera uma nova senha aqui na lista.</p>
      </div>

      {erro && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{erro}</p>}
      {criada && <ContaCriada {...criada} />}

      <button className="btn-primary" disabled={criar.isPending}>
        <UserPlus className="h-4 w-4" />
        {criar.isPending ? "Criando..." : "Criar conta"}
      </button>
    </form>
  );
}

function ContaCriada({ nome, email, senha }: { nome: string; email: string; senha: string }) {
  const [copiado, setCopiado] = useState(false);
  const texto = `Seu acesso à KN3 Agropecuária:\nSite: ${window.location.origin}\nE-mail: ${email}\nSenha: ${senha}`;
  return (
    <div className="rounded-lg border border-pasto/30 bg-pasto/5 px-4 py-3 text-sm" role="status">
      <p className="font-medium text-stone-900">Conta de {nome} criada. Passe estes dados para a pessoa:</p>
      <dl className="mt-2 grid grid-cols-[4.5rem_1fr] gap-y-1 text-stone-700">
        <dt className="text-stone-500">E-mail</dt>
        <dd className="break-all">{email}</dd>
        <dt className="text-stone-500">Senha</dt>
        <dd className="font-medium tracking-wide">{senha}</dd>
      </dl>
      <button
        type="button"
        className="btn-secondary btn-sm mt-3"
        onClick={async () => {
          await navigator.clipboard.writeText(texto);
          setCopiado(true);
        }}
      >
        <Copy className="h-3.5 w-3.5" />
        {copiado ? "Copiado" : "Copiar mensagem"}
      </button>
      <p className="mt-3 text-stone-600">
        Para a pessoa ver a sua fazenda, adicione o e-mail em Configurações, na parte Equipe. Se ela tiver fazenda própria, ela cadastra ao
        entrar.
      </p>
    </div>
  );
}

function dataCurta(iso: string | null): string {
  if (!iso) return "Nunca entrou";
  return new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "short", year: "numeric" });
}

function Lista() {
  const { user } = useAuth();
  const usuarios = useQuery({
    queryKey: KEY,
    queryFn: async () => (await adminUsuarios<{ usuarios: Usuario[] }>({ action: "listar" })).usuarios,
  });

  return (
    <div className="card space-y-3">
      <h2 className="font-semibold">Contas</h2>
      {usuarios.isLoading && <p className="text-sm text-stone-500">Carregando...</p>}
      {usuarios.error && <p className="text-sm text-red-700">{errorMessage(usuarios.error)}</p>}
      <ul className="divide-y divide-stone-100">
        {usuarios.data?.map((u) => <Linha key={u.id} u={u} eu={u.id === user?.id} />)}
      </ul>
    </div>
  );
}

function Linha({ u, eu }: { u: Usuario; eu: boolean }) {
  const qc = useQueryClient();
  const [erro, setErro] = useState<string | null>(null);
  const [novaSenha, setNovaSenha] = useState<string | null>(null);
  const [senhaSalva, setSenhaSalva] = useState<string | null>(null);

  const bloqueio = useMutation({
    mutationFn: (desativar: boolean) => adminUsuarios({ action: desativar ? "desativar" : "reativar", user_id: u.id }),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
    onError: (e) => setErro(errorMessage(e)),
  });

  const senha = useMutation({
    mutationFn: (s: string) => adminUsuarios({ action: "senha", user_id: u.id, senha: s }),
    onSuccess: (_d, s) => {
      setSenhaSalva(s);
      setNovaSenha(null);
    },
    onError: (e) => setErro(errorMessage(e)),
  });

  const nome = u.nome || u.email;
  const papel = (p: string) => ROLE_LABEL[p as FarmRole] ?? p;

  return (
    <li className={`py-3 ${u.desativado ? "opacity-60" : ""}`}>
      <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1">
          <p className="font-medium text-stone-900">
            {nome}
            {eu && <span className="ml-2 text-xs font-normal text-stone-500">(você)</span>}
            {u.admin && <span className="ml-2 rounded bg-ouro/15 px-1.5 py-0.5 text-xs font-medium text-stone-800">Administrador</span>}
            {u.desativado && <span className="ml-2 rounded bg-stone-200 px-1.5 py-0.5 text-xs font-medium text-stone-700">Desativada</span>}
          </p>
          {u.nome && <p className="break-all text-sm text-stone-500">{u.email}</p>}
          <p className="mt-1 text-xs text-stone-500">
            {u.fazendas.length
              ? u.fazendas.map((f) => `${f.nome} (${papel(f.papel).toLowerCase()})`).join(", ")
              : "Sem fazenda ainda"}
            {". "}
            Último acesso: {dataCurta(u.ultimo_acesso)}
          </p>
        </div>
        <div className="flex shrink-0 gap-1">
          <button type="button" className="btn-ghost btn-sm" onClick={() => { setErro(null); setSenhaSalva(null); setNovaSenha(gerarSenha()); }}>
            <KeyRound className="h-3.5 w-3.5" />
            Nova senha
          </button>
          {!eu &&
            (u.desativado ? (
              <button type="button" className="btn-ghost btn-sm" disabled={bloqueio.isPending} onClick={() => bloqueio.mutate(false)}>
                Reativar
              </button>
            ) : (
              <button
                type="button"
                className="btn-danger btn-sm"
                disabled={bloqueio.isPending}
                onClick={() => {
                  if (window.confirm(`Desativar a conta de ${nome}? A pessoa não consegue mais entrar até você reativar. Nada é apagado.`)) {
                    setErro(null);
                    bloqueio.mutate(true);
                  }
                }}
              >
                Desativar
              </button>
            ))}
        </div>
      </div>

      {novaSenha !== null && (
        <form
          className="mt-3 flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            senha.mutate(novaSenha);
          }}
        >
          <label className="sr-only" htmlFor={`senha-${u.id}`}>Nova senha de {nome}</label>
          <input
            id={`senha-${u.id}`}
            className="input max-w-xs font-medium tracking-wide"
            value={novaSenha}
            onChange={(e) => setNovaSenha(e.target.value)}
            minLength={8}
            maxLength={72}
            autoComplete="new-password"
            required
          />
          <button className="btn-primary btn-sm" disabled={senha.isPending}>{senha.isPending ? "Salvando..." : "Salvar senha"}</button>
          <button type="button" className="btn-ghost btn-sm" onClick={() => setNovaSenha(null)}>Cancelar</button>
        </form>
      )}
      {senhaSalva && (
        <p className="mt-2 text-sm text-stone-700" role="status">
          Senha trocada. A nova senha de {nome} é <span className="font-medium tracking-wide">{senhaSalva}</span>.
        </p>
      )}
      {erro && <p className="mt-2 text-sm text-red-700">{erro}</p>}
    </li>
  );
}
