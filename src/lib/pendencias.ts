import { useEffect, useState } from "react";
import {
  diaKey,
  diaOperacional,
  diasPrevistosLista,
  inicioTurnos,
  TURNOS,
  type Turno,
} from "@/lib/turno";

/**
 * Turnos A/B/C para ímãs de frequência "turno"; "D" = ímãs em horário comercial
 * (1 limpeza por dia, das 08:00 às 17:00, nos dias previstos na escala).
 */
export type Slot = Turno | "D";
export const SLOTS: Slot[] = ["A", "B", "C", "D"];

export function slotLabel(s: Slot) {
  return s === "D" ? "Comercial (08–17)" : `Turno ${s}`;
}

/** Janela de cada slot em minutos a partir das 00:00 do dia operacional (C passa da meia-noite). */
function janelasDoDia(dia: Date): Record<Slot, [number, number]> {
  const inicio = inicioTurnos(dia);
  const diaSeguinte = new Date(dia);
  diaSeguinte.setDate(diaSeguinte.getDate() + 1);
  return {
    A: [inicio.A, inicio.B],
    B: [inicio.B, inicio.C],
    C: [inicio.C, 24 * 60 + inicioTurnos(diaSeguinte).A],
    D: [8 * 60, 17 * 60],
  };
}

function emMinutos(dia: Date, minutos: number) {
  const d = new Date(dia);
  d.setHours(0, minutos, 0, 0);
  return d;
}

export type ImaRef = {
  id: string;
  codigo: string;
  setorId: string;
  setorNome: string | null;
  frequencia: "turno" | "diaria";
};

type RegistroRef = { imaId: string; turno: string; dataHora: string | Date };

/** Dia parado (AAAA-MM-DD). setorId/imaId/turno nulos = vale para todos os setores/imas/turnos. */
export type ParadaRef = {
  data: string;
  setorId: string | null;
  imaId?: string | null;
  turno: string | null;
};

/**
 * Indica se o slot do ímã nesse dia está dentro de uma parada (sem limpeza prevista).
 * O horário comercial (D) cruza os turnos A e B, então só é dispensado por parada do dia todo.
 */
function criarVerificadorParadas(paradas: ParadaRef[]) {
  const porDia = new Map<string, ParadaRef[]>();
  for (const p of paradas) {
    const lista = porDia.get(p.data) ?? [];
    lista.push(p);
    porDia.set(p.data, lista);
  }
  return (dKey: string, ima: Pick<ImaRef, "id" | "setorId">, slot: Slot) =>
    (porDia.get(dKey) ?? []).some(
      (p) =>
        (p.setorId === null || p.setorId === ima.setorId) &&
        (!p.imaId || p.imaId === ima.id) &&
        (p.turno === null || (slot !== "D" && p.turno === slot)),
    );
}

/** Dia inteiro parado para todos os setores e imas — não conta como dia útil. */
export function diaTodoParado(paradas: ParadaRef[], dKey: string) {
  return paradas.some((p) => p.data === dKey && p.setorId === null && !p.imaId && p.turno === null);
}

export type PendenciaItem = {
  diaKey: string;
  dia: Date;
  slot: Slot;
  imaId: string;
  imaCodigo: string;
  setorNome: string;
  /** true quando a janela do turno/horário comercial já terminou. */
  atrasado: boolean;
};

export type ResultadoPendencias = {
  pendencias: PendenciaItem[];
  /** Limpezas que deveriam ter sido feitas no período, por slot. */
  esperadosPorSlot: Record<Slot, number>;
  esperados: number;
};

/**
 * Limpezas esperadas e não registradas nos dias operacionais entre `inicio` e `fim`
 * (escala 5x2, segunda a sexta; antes de INICIO_ESCALA_5X2, 6x1 de segunda a sábado).
 * Sábado e domingo são extras: não geram pendência nem contam na aderência.
 * - Ímã "turno": 1 limpeza por turno (A, B, C); só conta depois que o turno começou.
 * - Ímã "diaria" (comercial): 1 limpeza por dia em qualquer horário; só conta a partir das 08:00.
 * - Dias/turnos parados (`paradas`) não têm limpeza prevista.
 */
export function calcularPendencias(
  imas: ImaRef[],
  registros: RegistroRef[],
  paradas: ParadaRef[],
  inicio: Date,
  fim: Date,
  agora = new Date(),
): ResultadoPendencias {
  const feitosTurno = new Set<string>();
  const feitosDia = new Set<string>();
  for (const r of registros) {
    const dKey = diaKey(diaOperacional(new Date(r.dataHora)));
    feitosTurno.add(`${r.imaId}|${r.turno}|${dKey}`);
    feitosDia.add(`${r.imaId}|${dKey}`);
  }

  const limite = fim < agora ? fim : agora;
  const parado = criarVerificadorParadas(paradas);

  const esperadosPorSlot: Record<Slot, number> = { A: 0, B: 0, C: 0, D: 0 };
  const pendencias: PendenciaItem[] = [];

  for (const dia of diasPrevistosLista(inicio, limite)) {
    const dKey = diaKey(dia);
    const janelas = janelasDoDia(dia);
    for (const ima of imas) {
      const slots: Slot[] = ima.frequencia === "diaria" ? ["D"] : TURNOS;
      for (const slot of slots) {
        const [ini, fimJanela] = janelas[slot];
        if (agora < emMinutos(dia, ini)) continue; // ainda não começou
        if (parado(dKey, ima, slot)) continue;
        esperadosPorSlot[slot]++;
        const feito =
          slot === "D"
            ? feitosDia.has(`${ima.id}|${dKey}`)
            : feitosTurno.has(`${ima.id}|${slot}|${dKey}`);
        if (!feito) {
          pendencias.push({
            diaKey: dKey,
            dia,
            slot,
            imaId: ima.id,
            imaCodigo: ima.codigo,
            setorNome: ima.setorNome ?? "—",
            atrasado: agora >= emMinutos(dia, fimJanela),
          });
        }
      }
    }
  }

  const esperados = SLOTS.reduce((acc, s) => acc + esperadosPorSlot[s], 0);
  return { pendencias, esperadosPorSlot, esperados };
}

/**
 * Registros que pertencem aos dias operacionais de [inicio, fim] vão até o fim do
 * turno C, na manhã do dia seguinte a `fim`. Use este limite ao buscar registros para pendências.
 */
export function fimBuscaRegistros(fim: Date) {
  const d = new Date(fim);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + 1);
  d.setHours(0, inicioTurnos(d).A, 0, 0);
  return d;
}

/**
 * Data/hora atual que se atualiza sozinha a cada minuto — usada para que alertas e
 * pendências "virem" quando muda o turno ou o dia, sem precisar recarregar a página.
 */
export function useAgora(intervaloMs = 60_000) {
  const [agora, setAgora] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setAgora(new Date()), intervaloMs);
    return () => clearInterval(id);
  }, [intervaloMs]);
  return agora;
}
