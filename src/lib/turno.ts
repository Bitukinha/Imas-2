export type Turno = "A" | "B" | "C";

export const TURNOS: Turno[] = ["A", "B", "C"];

/** Primeiro dia da escala 5x2 (AAAA-MM-DD). Dias anteriores continuam na escala 6x1. */
export const INICIO_ESCALA_5X2 = "2026-12-16";

/** Início de cada turno em minutos a partir das 00:00. Cada turno termina quando o próximo começa. */
type InicioTurnos = Record<Turno, number>;

/** Escala 6x1 (segunda a sábado): A 06:00–14:20, B 14:20–22:40, C 22:40–06:00. */
const INICIOS_6X1: InicioTurnos = { A: 6 * 60, B: 14 * 60 + 20, C: 22 * 60 + 40 };

/** Escala 5x2 (segunda a sexta): A 06:10–14:22, B 14:22–22:22, C 22:22–06:10. */
const INICIOS_5X2: InicioTurnos = { A: 6 * 60 + 10, B: 14 * 60 + 22, C: 22 * 60 + 22 };

/** Chave AAAA-MM-DD em horário local, para agrupar/comparar datas por dia. */
export function diaKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function isEscala5x2(dia: Date) {
  return diaKey(dia) >= INICIO_ESCALA_5X2;
}

/** Início dos turnos (em minutos) na escala vigente no dia. */
export function inicioTurnos(dia: Date): InicioTurnos {
  return isEscala5x2(dia) ? INICIOS_5X2 : INICIOS_6X1;
}

function minutosDoDia(date: Date) {
  return date.getHours() * 60 + date.getMinutes();
}

export function turnoAtual(date = new Date()): Turno {
  const minutos = minutosDoDia(date);
  const inicio = inicioTurnos(date);
  if (minutos >= inicio.A && minutos < inicio.B) return "A";
  if (minutos >= inicio.B && minutos < inicio.C) return "B";
  return "C";
}

function formatarHora(minutos: number) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(Math.floor(minutos / 60))}:${p(minutos % 60)}`;
}

/** Nome do turno com os horários da escala vigente no dia (padrão: hoje). */
export function turnoLabel(t: Turno, dia = new Date()): string {
  const inicio = inicioTurnos(dia);
  const fim = { A: inicio.B, B: inicio.C, C: inicio.A }[t];
  return `Turno ${t} (${formatarHora(inicio[t])} – ${formatarHora(fim)})`;
}

/**
 * Dia com limpeza prevista: segunda a sexta na escala 5x2 (segunda a sábado na 6x1).
 */
export function isDiaPrevisto(dia: Date): boolean {
  const dow = dia.getDay(); // 0 dom, 6 sab
  if (dow === 0) return false;
  return dow !== 6 || !isEscala5x2(dia);
}

/** Dias previstos na escala entre duas datas (inclusive), às 00:00. */
export function diasPrevistosLista(inicio: Date, fim: Date): Date[] {
  const dias: Date[] = [];
  const d = new Date(inicio);
  d.setHours(0, 0, 0, 0);
  const end = new Date(fim);
  end.setHours(0, 0, 0, 0);
  while (d <= end) {
    if (isDiaPrevisto(d)) dias.push(new Date(d));
    d.setDate(d.getDate() + 1);
  }
  return dias;
}

/**
 * Dia operacional: o turno C atravessa a meia-noite, então tudo que acontece antes do início
 * do turno A pertence ao dia anterior (dia em que o turno C começou).
 */
export function diaOperacional(date: Date): Date {
  const d = new Date(date);
  if (minutosDoDia(d) < inicioTurnos(d).A) d.setDate(d.getDate() - 1);
  d.setHours(0, 0, 0, 0);
  return d;
}

/** Momento em que começou o turno em andamento (o turno C pode ter começado ontem). */
export function inicioTurnoAtual(date = new Date()): Date {
  const t = turnoAtual(date);
  const dia = new Date(date);
  dia.setHours(0, 0, 0, 0);
  const base = t === "C" ? diaOperacional(date) : dia;
  const inicio = new Date(base);
  inicio.setMinutes(inicioTurnos(base)[t]);
  return inicio;
}

/** Limpeza feita em sábado ou domingo na escala 5x2: trabalho extra, fora da aderência. */
export function isExtra(dataHora: string | Date): boolean {
  const dia = diaOperacional(new Date(dataHora));
  return isEscala5x2(dia) && !isDiaPrevisto(dia);
}
