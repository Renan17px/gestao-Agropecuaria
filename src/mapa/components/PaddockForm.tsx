import { useState, type FormEvent } from "react";
import { X } from "lucide-react";
import { STATUS_LABEL, type PaddockStatus } from "../data/paddocks";
import { formatHa } from "../ndvi";

export interface FormValues {
  nome: string;
  tipo_capim: string;
  status: PaddockStatus;
}

const CAPINS = ["Marandu", "Piatã", "Xaraés", "Decumbens", "Humidícola", "Mombaça", "Tanzânia", "Massai", "Zuri", "Tifton 85", "Coastcross", "Estrela-africana", "Andropogon"];

interface Props {
  editing: boolean;
  values: FormValues;
  areaHa: number | null;
  existingNames: string[];
  saving: boolean;
  deleting: boolean;
  serverError: string | null;
  canDelete: boolean;
  onChange(v: FormValues): void;
  onSave(): void;
  onCancel(): void;
  onRedraw(): void;
  onDelete(): void;
}

export function PaddockForm({ editing, values, areaHa, existingNames, saving, deleting, serverError, canDelete, onChange, onSave, onCancel, onRedraw, onDelete }: Props) {
  const [touched, setTouched] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const nome = values.nome.trim();
  const dup = existingNames.some((n) => n.trim().toLocaleLowerCase("pt-BR") === nome.toLocaleLowerCase("pt-BR"));
  const nomeErro = !nome ? "Dê um nome ao piquete, como “Baixada” ou “Piquete 3”." : nome.length > 60 ? "Use até 60 letras no nome." : dup ? "Já existe um piquete com esse nome. Escolha outro." : null;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (!nomeErro) onSave();
  };

  return (
    <form onSubmit={submit} aria-labelledby="form-titulo" className="flex flex-col" noValidate>
      <header className="flex items-start gap-2 px-4 pt-3.5">
        <h2 id="form-titulo" className="flex-1 text-[20px] leading-tight font-semibold">
          {editing ? "Editar piquete" : "Novo piquete"}
        </h2>
        <button type="button" className="btn btn-leve btn-icone -mr-1.5 -mt-1" aria-label="Cancelar e fechar" onClick={onCancel}>
          <X className="h-5 w-5" aria-hidden />
        </button>
      </header>

      <div className="flex flex-col gap-3 px-4 py-3">
        <div>
          <label htmlFor="piquete-nome" className="rotulo">
            Nome
          </label>
          <input
            id="piquete-nome"
            className="campo"
            value={values.nome}
            maxLength={60}
            autoFocus
            aria-invalid={touched && !!nomeErro}
            aria-describedby={touched && nomeErro ? "piquete-nome-erro" : undefined}
            onBlur={() => setTouched(true)}
            onChange={(e) => onChange({ ...values, nome: e.target.value })}
          />
          {touched && nomeErro && (
            <p id="piquete-nome-erro" className="mt-1 text-[12px] text-barro-texto">
              {nomeErro}
            </p>
          )}
        </div>
        <div>
          <label htmlFor="piquete-capim" className="rotulo">
            Tipo de capim
          </label>
          <input id="piquete-capim" className="campo" list="lista-capins" maxLength={60} placeholder="Ex.: Marandu" value={values.tipo_capim} onChange={(e) => onChange({ ...values, tipo_capim: e.target.value })} />
          <datalist id="lista-capins">
            {CAPINS.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </div>
        <div>
          <label htmlFor="piquete-status" className="rotulo">
            Situação
          </label>
          <select id="piquete-status" className="campo" value={values.status} onChange={(e) => onChange({ ...values, status: e.target.value as PaddockStatus })}>
            {(Object.keys(STATUS_LABEL) as PaddockStatus[]).map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </div>
        <div className="flex items-center justify-between gap-2 rounded-lg bg-nevoa px-3 py-2">
          <div>
            <p className="text-[12px] text-tinta-suave">Área calculada</p>
            <p className="num text-[16px] font-semibold">{areaHa != null ? formatHa(areaHa) : "—"}</p>
          </div>
          {editing && (
            <button type="button" className="btn btn-leve" onClick={onRedraw}>
              Redesenhar contorno
            </button>
          )}
        </div>
        {serverError && (
          <p role="alert" className="text-[14px] text-barro-texto">
            {serverError}
          </p>
        )}
      </div>

      <div className="flex gap-2 border-t border-nevoa px-4 py-3">
        <button type="button" className="btn btn-leve" onClick={onCancel}>
          Cancelar
        </button>
        <button type="submit" className="btn btn-principal flex-1" disabled={saving}>
          {saving ? "Salvando piquete" : "Salvar piquete"}
        </button>
      </div>

      {editing && canDelete && (
        <div className="border-t border-nevoa px-4 py-3">
          {confirmDelete ? (
            <div role="alertdialog" aria-labelledby="apagar-titulo" className="flex flex-col gap-2">
              <p id="apagar-titulo" className="text-[14px]">
                Apagar “{nome}”? O contorno e o histórico do piquete saem do mapa. Isso não pode ser desfeito.
              </p>
              <div className="flex gap-2">
                <button type="button" className="btn btn-leve" onClick={() => setConfirmDelete(false)} autoFocus>
                  Manter piquete
                </button>
                <button type="button" className="btn btn-alerta" onClick={onDelete} disabled={deleting}>
                  {deleting ? "Apagando" : "Apagar piquete"}
                </button>
              </div>
            </div>
          ) : (
            <button type="button" className="btn btn-alerta" onClick={() => setConfirmDelete(true)}>
              Apagar piquete
            </button>
          )}
        </div>
      )}
    </form>
  );
}
