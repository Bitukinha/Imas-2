import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { listRegistrosPeriodo } from "@/server/registros";
import { listImasAtivos } from "@/server/imas";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
} from "@/components/ui/accordion";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  AlertTriangle,
  CalendarClock,
  CalendarOff,
  FileDown,
  Magnet,
  ListChecks,
} from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { PeriodoFilter } from "@/components/PeriodoFilter";
import { periodoInicial, resolverPeriodo, type Periodo } from "@/lib/periodo";
import {
  calcularPendencias,
  fimBuscaRegistros,
  SLOTS,
  slotLabel,
  useAgora,
  type PendenciaItem,
  type Slot,
} from "@/lib/pendencias";
import { diaKey } from "@/lib/turno";
import { exportPendenciasPdf } from "@/lib/export-pdf";
import { createParadas, listParadas } from "@/server/paradas";

type AlvoParada = { key: string; dia: Date; turno?: "A" | "B" | "C" };

export const Route = createFileRoute("/_authenticated/pendencias")({
  component: PendenciasPage,
});

function formatDia(dia: Date) {
  return dia.toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" });
}

const vazioPorSlot = (): Record<Slot, number> => ({ A: 0, B: 0, C: 0, D: 0 });

function PendenciasPage() {
  const [periodo, setPeriodo] = useState<Periodo>(() => periodoInicial("7d"));
  const [filtroSlot, setFiltroSlot] = useState<"all" | Slot>("all");
  const [exportando, setExportando] = useState(false);
  /** Dia (e turno opcional) a marcar como parado — abre a confirmação. */
  const [marcarParado, setMarcarParado] = useState<AlvoParada | null>(null);
  const qc = useQueryClient();
  const agora = useAgora();
  const hojeKey = diaKey(agora);

  // Recalcula quando muda o dia, para "Hoje"/"Últimos N dias" acompanharem a data atual.
  const resolvido = useMemo(
    () => resolverPeriodo(periodo, agora),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [periodo, hojeKey],
  );
  const inicio = resolvido.inicio ?? new Date(0);

  const { data: imasAtivos, isLoading: loadingImas } = useQuery({
    queryKey: ["imas-ativos"],
    queryFn: () => listImasAtivos(),
  });

  const { data: registros, isLoading: loadingRegistros } = useQuery({
    queryKey: ["pendencias-registros", inicio.toISOString(), resolvido.fim.toISOString()],
    queryFn: () =>
      listRegistrosPeriodo({
        data: { de: inicio.toISOString(), ate: fimBuscaRegistros(resolvido.fim).toISOString() },
      }),
  });

  const { data: paradas, isLoading: loadingParadas } = useQuery({
    queryKey: ["dias-parados"],
    queryFn: () => listParadas(),
  });

  const registrarParada = useMutation({
    mutationFn: (alvo: AlvoParada) =>
      createParadas({
        data: {
          de: alvo.key,
          ate: alvo.key,
          turno: alvo.turno,
          motivo: "Marcado pela tela de pendências",
        },
      }),
    onSuccess: (_, alvo) => {
      toast.success(
        alvo.turno ? `Turno ${alvo.turno} marcado como parado` : "Dia marcado como parado",
      );
      qc.invalidateQueries({ queryKey: ["dias-parados"] });
      setMarcarParado(null);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const isLoading = loadingImas || loadingRegistros || loadingParadas;
  const temDiarios = imasAtivos?.some((i) => i.frequencia === "diaria") ?? false;
  const slotsVisiveis = SLOTS.filter((s) => s !== "D" || temDiarios);

  const pendencias = useMemo<PendenciaItem[]>(() => {
    if (!imasAtivos || !registros || !paradas) return [];
    return calcularPendencias(imasAtivos, registros, paradas, inicio, resolvido.fim, agora)
      .pendencias;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imasAtivos, registros, paradas, resolvido]);

  const pendenciasFiltradas = useMemo(
    () => (filtroSlot === "all" ? pendencias : pendencias.filter((p) => p.slot === filtroSlot)),
    [pendencias, filtroSlot],
  );

  const porIma = useMemo(() => {
    const map = new Map<
      string,
      {
        imaCodigo: string;
        setorNome: string;
        total: number;
        porSlot: Record<Slot, number>;
        dias: Record<Slot, PendenciaItem[]>;
      }
    >();
    pendenciasFiltradas.forEach((p) => {
      const cur = map.get(p.imaId) ?? {
        imaCodigo: p.imaCodigo,
        setorNome: p.setorNome,
        total: 0,
        porSlot: vazioPorSlot(),
        dias: { A: [], B: [], C: [], D: [] },
      };
      cur.total++;
      cur.porSlot[p.slot]++;
      cur.dias[p.slot].push(p);
      map.set(p.imaId, cur);
    });
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [pendenciasFiltradas]);

  const porSlot = useMemo(() => {
    const map = Object.fromEntries(
      SLOTS.map((s) => [s, { total: 0, imas: new Set<string>() }]),
    ) as Record<Slot, { total: number; imas: Set<string> }>;
    pendenciasFiltradas.forEach((p) => {
      map[p.slot].total++;
      map[p.slot].imas.add(p.imaCodigo);
    });
    return map;
  }, [pendenciasFiltradas]);

  const porDia = useMemo(() => {
    const map = new Map<
      string,
      { dia: Date; total: number; porSlot: Record<Slot, PendenciaItem[]> }
    >();
    pendenciasFiltradas.forEach((p) => {
      const cur = map.get(p.diaKey) ?? {
        dia: p.dia,
        total: 0,
        porSlot: { A: [], B: [], C: [], D: [] },
      };
      cur.total++;
      cur.porSlot[p.slot].push(p);
      map.set(p.diaKey, cur);
    });
    return Array.from(map.entries())
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([key, v]) => ({ key, ...v }));
  }, [pendenciasFiltradas]);

  const piorSlot = useMemo(
    () => slotsVisiveis.reduce((pior, s) => (porSlot[s].total > porSlot[pior].total ? s : pior)),
    [porSlot, slotsVisiveis],
  );
  const piorDia = porDia.length > 0 ? [...porDia].sort((a, b) => b.total - a.total)[0] : null;

  const handleExportPdf = async () => {
    setExportando(true);
    try {
      await exportPendenciasPdf({
        periodoTitulo: resolvido.titulo,
        periodoArquivo: resolvido.arquivo,
        filtroTitulo: filtroSlot === "all" ? "Todos os turnos" : slotLabel(filtroSlot),
        slots: slotsVisiveis,
        porIma,
        pendencias: [...pendenciasFiltradas].sort(
          (a, b) => b.diaKey.localeCompare(a.diaKey) || a.slot.localeCompare(b.slot),
        ),
      });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao exportar PDF");
    } finally {
      setExportando(false);
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-24 w-full" />
        <div className="grid gap-4 md:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Pendências</h1>
          <p className="text-sm text-muted-foreground">
            Limpezas ainda não registradas, por ímã, turno e dia
          </p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <Select value={filtroSlot} onValueChange={(v) => setFiltroSlot(v as "all" | Slot)}>
            <SelectTrigger className="w-full sm:w-40">
              <SelectValue placeholder="Turno" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos os turnos</SelectItem>
              {slotsVisiveis.map((s) => (
                <SelectItem key={s} value={s}>
                  {slotLabel(s)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <PeriodoFilter value={periodo} onChange={setPeriodo} />
          <Button variant="outline" onClick={handleExportPdf} disabled={exportando}>
            <FileDown className="mr-2 h-4 w-4" />
            {exportando ? "Exportando..." : "Exportar PDF"}
          </Button>
        </div>
      </div>

      {/* KPI CARDS */}
      <div className="grid gap-4 md:grid-cols-4">
        <KpiCard
          title="Pendências no período"
          value={pendenciasFiltradas.length}
          icon={<AlertTriangle className="h-4 w-4 text-destructive" />}
          hint={resolvido.titulo}
          accent={pendenciasFiltradas.length > 0 ? "destructive" : undefined}
        />
        <KpiCard
          title="Ímãs com pendência"
          value={porIma.length}
          icon={<Magnet className="h-4 w-4" />}
          hint={`de ${imasAtivos?.length ?? 0} ímãs ativos`}
        />
        <KpiCard
          title="Turno mais crítico"
          value={pendenciasFiltradas.length > 0 ? slotLabel(piorSlot) : "—"}
          icon={<ListChecks className="h-4 w-4" />}
          hint={
            pendenciasFiltradas.length > 0
              ? `${porSlot[piorSlot].total} pendências`
              : "Sem pendências"
          }
        />
        <KpiCard
          title="Dia com mais pendências"
          value={piorDia ? formatDia(piorDia.dia) : "—"}
          icon={<CalendarClock className="h-4 w-4" />}
          hint={piorDia ? `${piorDia.total} pendências` : "Sem pendências"}
        />
      </div>

      {/* SOMA POR TURNO */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Soma por turno</CardTitle>
          <CardDescription>Pendências de cada turno em {resolvido.titulo.toLowerCase()}</CardDescription>
        </CardHeader>
        <CardContent>
          <div
            className={`grid gap-3 sm:grid-cols-2 ${slotsVisiveis.length === 4 ? "lg:grid-cols-5" : "lg:grid-cols-4"}`}
          >
            {slotsVisiveis.map((s) => {
              const total = porSlot[s].total;
              const pct =
                pendenciasFiltradas.length > 0
                  ? Math.round((total / pendenciasFiltradas.length) * 100)
                  : 0;
              return (
                <div key={s} className="rounded-lg border p-3">
                  <div className="text-sm text-muted-foreground">{slotLabel(s)}</div>
                  <div
                    className={`mt-1 text-2xl font-bold ${total > 0 ? "text-destructive" : "text-foreground"}`}
                  >
                    {total}
                  </div>
                  <div className="text-xs text-muted-foreground">{pct}% do total</div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-destructive" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
            <div className="rounded-lg border bg-muted/40 p-3">
              <div className="text-sm text-muted-foreground">Total</div>
              <div className="mt-1 text-2xl font-bold">{pendenciasFiltradas.length}</div>
              <div className="mt-2 text-xs text-muted-foreground">
                {filtroSlot === "all" ? "Todos os turnos" : slotLabel(filtroSlot)}
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      <Tabs defaultValue="ima">
        <TabsList>
          <TabsTrigger value="ima">Por ímã</TabsTrigger>
          <TabsTrigger value="turno">Por turno</TabsTrigger>
          <TabsTrigger value="dia">Por dia</TabsTrigger>
        </TabsList>

        {/* POR ÍMÃ */}
        <TabsContent value="ima">
          <Card>
            <CardHeader>
              <CardTitle>Pendências por ímã</CardTitle>
              <CardDescription>Ímãs com limpezas não registradas no período</CardDescription>
            </CardHeader>
            <CardContent>
              {porIma.length === 0 ? (
                <EmptyState />
              ) : (
                <>
                  <div className="space-y-3 md:hidden">
                    {porIma.map((i) => (
                      <div key={i.imaCodigo} className="rounded-lg border p-3">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="font-medium">{i.imaCodigo}</div>
                            <div className="text-xs text-muted-foreground">{i.setorNome}</div>
                          </div>
                          <Badge variant="destructive">{i.total}</Badge>
                        </div>
                        <div className="mt-2 flex flex-wrap gap-1">
                          {slotsVisiveis.map((s) =>
                            i.porSlot[s] > 0 ? (
                              <DiasPendentesPopover
                                key={s}
                                titulo={`${i.imaCodigo} — ${slotLabel(s)}`}
                                dias={i.dias[s]}
                              >
                                <Badge variant="outline" className="cursor-pointer">
                                  {slotLabel(s)}: {i.porSlot[s]}
                                </Badge>
                              </DiasPendentesPopover>
                            ) : null,
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                  <Table className="hidden md:table">
                    <TableHeader>
                      <TableRow>
                        <TableHead>Ímã</TableHead>
                        <TableHead>Setor</TableHead>
                        {slotsVisiveis.map((s) => (
                          <TableHead key={s}>{slotLabel(s)}</TableHead>
                        ))}
                        <TableHead className="text-right">Total</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {porIma.map((i) => (
                        <TableRow key={i.imaCodigo}>
                          <TableCell className="font-medium">{i.imaCodigo}</TableCell>
                          <TableCell>{i.setorNome}</TableCell>
                          {slotsVisiveis.map((s) => (
                            <TableCell key={s}>
                              {i.porSlot[s] > 0 ? (
                                <DiasPendentesPopover
                                  titulo={`${i.imaCodigo} — ${slotLabel(s)}`}
                                  dias={i.dias[s]}
                                >
                                  <Badge
                                    variant="destructive"
                                    className="cursor-pointer hover:ring-2 hover:ring-destructive/30"
                                  >
                                    {i.porSlot[s]}
                                  </Badge>
                                </DiasPendentesPopover>
                              ) : (
                                <span className="text-muted-foreground">—</span>
                              )}
                            </TableCell>
                          ))}
                          <TableCell className="text-right font-semibold">{i.total}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                    <TableFooter>
                      <TableRow>
                        <TableCell className="font-semibold" colSpan={2}>
                          Total
                        </TableCell>
                        {slotsVisiveis.map((s) => (
                          <TableCell key={s} className="font-semibold">
                            {porSlot[s].total}
                          </TableCell>
                        ))}
                        <TableCell className="text-right font-semibold">
                          {pendenciasFiltradas.length}
                        </TableCell>
                      </TableRow>
                    </TableFooter>
                  </Table>
                </>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* POR TURNO */}
        <TabsContent value="turno">
          <div
            className={`grid gap-4 ${slotsVisiveis.length === 4 ? "md:grid-cols-2 xl:grid-cols-4" : "md:grid-cols-3"}`}
          >
            {slotsVisiveis.map((s) => (
              <Card key={s}>
                <CardHeader>
                  <CardTitle>{slotLabel(s)}</CardTitle>
                  <CardDescription>
                    {porSlot[s].total} pendências no período
                    {s === "D" && " · 1 limpeza por dia, seg a sex"}
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  {porSlot[s].total === 0 ? (
                    <p className="text-sm text-muted-foreground">Sem pendências.</p>
                  ) : (
                    <div className="space-y-2">
                      <div className="text-xs text-muted-foreground">
                        {porSlot[s].imas.size} ímã(s) afetado(s)
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {porIma
                          .filter((i) => i.porSlot[s] > 0)
                          .slice(0, 12)
                          .map((i) => (
                            <Badge key={i.imaCodigo} variant="outline">
                              {i.imaCodigo} ({i.porSlot[s]})
                            </Badge>
                          ))}
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        </TabsContent>

        {/* POR DIA */}
        <TabsContent value="dia">
          <Card>
            <CardHeader>
              <CardTitle>Pendências por dia</CardTitle>
              <CardDescription>Dias úteis (segunda a sexta) com limpezas em aberto</CardDescription>
            </CardHeader>
            <CardContent>
              {porDia.length === 0 ? (
                <EmptyState />
              ) : (
                <Accordion type="multiple" className="w-full">
                  {porDia.map((d) => (
                    <AccordionItem key={d.key} value={d.key}>
                      <AccordionTrigger>
                        <div className="flex flex-1 items-center justify-between pr-4">
                          <span className="capitalize">{formatDia(d.dia)}</span>
                          <Badge variant="destructive">{d.total} pendências</Badge>
                        </div>
                      </AccordionTrigger>
                      <AccordionContent>
                        <div className="mb-3 flex flex-wrap items-center gap-2">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setMarcarParado({ key: d.key, dia: d.dia })}
                          >
                            <CalendarOff className="mr-2 h-4 w-4" /> Marcar dia como parado
                          </Button>
                          {(["A", "B", "C"] as const)
                            .filter((t) => d.porSlot[t].length > 0)
                            .map((t) => (
                              <Button
                                key={t}
                                size="sm"
                                variant="ghost"
                                onClick={() =>
                                  setMarcarParado({ key: d.key, dia: d.dia, turno: t })
                                }
                              >
                                Só turno {t} parado
                              </Button>
                            ))}
                        </div>
                        <div
                          className={`grid gap-3 ${slotsVisiveis.length === 4 ? "sm:grid-cols-4" : "sm:grid-cols-3"}`}
                        >
                          {slotsVisiveis.map((s) => (
                            <div key={s}>
                              <div className="mb-1 text-xs font-medium text-muted-foreground">
                                {slotLabel(s)} ({d.porSlot[s].length})
                              </div>
                              {d.porSlot[s].length === 0 ? (
                                <span className="text-xs text-muted-foreground">
                                  Sem pendências
                                </span>
                              ) : (
                                <div className="flex flex-wrap gap-1">
                                  {d.porSlot[s].map((p) => (
                                    <Badge key={p.imaId} variant="outline">
                                      {p.imaCodigo}
                                    </Badge>
                                  ))}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      </AccordionContent>
                    </AccordionItem>
                  ))}
                </Accordion>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <AlertDialog open={!!marcarParado} onOpenChange={(o) => !o && setMarcarParado(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {marcarParado?.turno
                ? `Marcar turno ${marcarParado.turno} como parado?`
                : "Marcar dia como parado?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {marcarParado && (
                <>
                  <span className="capitalize">{formatDia(marcarParado.dia)}</span>
                  {marcarParado.turno ? `, turno ${marcarParado.turno}` : " (dia todo)"}, para todos
                  os setores. As limpezas desse período deixam de contar como pendência e na
                  aderência. Dá para desfazer na tela "Dias parados".
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={registrarParada.isPending}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={registrarParada.isPending}
              onClick={(e) => {
                e.preventDefault();
                if (marcarParado) registrarParada.mutate(marcarParado);
              }}
            >
              {registrarParada.isPending ? "Salvando..." : "Marcar como parado"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** Lista os dias de pendência de um ímã num turno, ao clicar no número. */
function DiasPendentesPopover({
  titulo,
  dias,
  children,
}: {
  titulo: string;
  dias: PendenciaItem[];
  children: React.ReactNode;
}) {
  const ordenados = [...dias].sort((a, b) => b.diaKey.localeCompare(a.diaKey));
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" aria-label={`Ver dias: ${titulo}`} className="rounded-md">
          {children}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-64 p-3" align="start">
        <div className="text-sm font-medium">{titulo.trim()}</div>
        <div className="mb-2 text-xs text-muted-foreground">
          {dias.length} {dias.length === 1 ? "dia sem limpeza" : "dias sem limpeza"}
        </div>
        <ul className="max-h-64 space-y-1 overflow-y-auto">
          {ordenados.map((p) => (
            <li key={p.diaKey} className="flex items-center justify-between gap-2 text-sm">
              <span className="capitalize">
                {p.dia.toLocaleDateString("pt-BR", {
                  weekday: "short",
                  day: "2-digit",
                  month: "2-digit",
                  year: "numeric",
                })}
              </span>
              {!p.atrasado && (
                <Badge variant="outline" className="text-xs">
                  Em andamento
                </Badge>
              )}
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

function EmptyState() {
  return (
    <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
      Nenhuma pendência no período selecionado.
    </div>
  );
}

function KpiCard({
  title,
  value,
  icon,
  hint,
  accent,
}: {
  title: string;
  value: string | number;
  icon: React.ReactNode;
  hint?: string;
  accent?: "success" | "destructive";
}) {
  const accentColor =
    accent === "success"
      ? "text-success"
      : accent === "destructive"
        ? "text-destructive"
        : "text-foreground";
  return (
    <Card>
      <CardContent className="p-5">
        <div className="flex items-center justify-between">
          <div className="text-sm text-muted-foreground">{title}</div>
          <div className="rounded-md bg-muted p-1.5">{icon}</div>
        </div>
        <div className={`mt-2 text-2xl font-bold ${accentColor}`}>{value}</div>
        {hint && <div className="mt-1 text-xs text-muted-foreground">{hint}</div>}
      </CardContent>
    </Card>
  );
}
