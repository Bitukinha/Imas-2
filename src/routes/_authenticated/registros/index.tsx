import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Plus,
  ImageIcon,
  FileDown,
  FolderDown,
  Trash2,
  Pencil,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { isExtra } from "@/lib/turno";
import { SignedImage } from "@/components/SignedImage";
import { EditarRegistroDialog } from "@/components/EditarRegistroDialog";
import { deleteRegistro, listRegistros, listRegistrosParaExport } from "@/server/registros";
import { listSetores } from "@/server/setores";
import { PeriodoFilter } from "@/components/PeriodoFilter";
import { periodoInicial, resolverPeriodo, type Periodo } from "@/lib/periodo";
import {
  exportRegistrosPdf,
  exportRegistroDetalhePdf,
  exportRegistrosDetalhadosZip,
} from "@/lib/export-pdf";

export const Route = createFileRoute("/_authenticated/registros/")({
  component: RegistrosPage,
});

type TurnoFiltro = "all" | "A" | "B" | "C";
type StatusFiltro = "all" | "conforme" | "nao_conforme";

function RegistrosPage() {
  const qc = useQueryClient();
  const [filtroTurno, setFiltroTurno] = useState<TurnoFiltro>("all");
  const [filtroStatus, setFiltroStatus] = useState<StatusFiltro>("all");
  const [filtroSetor, setFiltroSetor] = useState<string>("all");
  const [periodo, setPeriodo] = useState<Periodo>(() => periodoInicial("tudo"));
  const [openId, setOpenId] = useState<string | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [exportando, setExportando] = useState(false);
  const [baixandoZip, setBaixandoZip] = useState(false);
  const [progressoZip, setProgressoZip] = useState<{ feito: number; total: number } | null>(null);

  const { data: setores } = useQuery({
    queryKey: ["setores"],
    queryFn: () => listSetores(),
  });

  const resolvido = resolverPeriodo(periodo);
  const filtros = {
    turno: filtroTurno === "all" ? undefined : filtroTurno,
    status: filtroStatus === "all" ? undefined : filtroStatus,
    setorId: filtroSetor === "all" ? undefined : filtroSetor,
    de: resolvido.inicio?.toISOString(),
    // "Todo o período" não limita a data final, para não esconder registros recém-criados.
    ate: periodo.preset === "tudo" ? undefined : resolvido.fim.toISOString(),
  } as const;

  const { data, isLoading } = useQuery({
    queryKey: ["registros", filtroTurno, filtroStatus, filtroSetor, filtros.de, filtros.ate, page],
    queryFn: () => listRegistros({ data: { ...filtros, page } }),
  });

  const registros = data?.items ?? [];
  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / (data?.pageSize ?? 1)));

  useEffect(() => {
    setPage(1);
  }, [filtroTurno, filtroStatus, filtroSetor, filtros.de, filtros.ate]);

  useEffect(() => {
    if (!isLoading && registros.length === 0 && page > 1) setPage(page - 1);
  }, [isLoading, registros.length, page]);

  const excluir = useMutation({
    mutationFn: (id: string) => deleteRegistro({ data: { id } }),
    onSuccess: () => {
      toast.success("Registro removido");
      qc.invalidateQueries({ queryKey: ["registros"] });
      setOpenId(null);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const exportarPdf = async () => {
    setExportando(true);
    try {
      const todos = await listRegistrosParaExport({ data: filtros });
      if (todos.length === 0) {
        toast.error("Nenhum registro para exportar");
        return;
      }
      await exportRegistrosPdf(todos, resolvido);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro ao exportar PDF");
    } finally {
      setExportando(false);
    }
  };

  const baixarTodosPdfs = async () => {
    setBaixandoZip(true);
    setProgressoZip(null);
    try {
      const todos = await listRegistrosParaExport({ data: filtros });
      if (todos.length === 0) {
        toast.error("Nenhum registro para baixar");
        return;
      }
      await exportRegistrosDetalhadosZip(
        todos,
        (feito, total) => setProgressoZip({ feito, total }),
        resolvido,
      );
      toast.success(`${todos.length} PDFs baixados`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro ao gerar os PDFs");
    } finally {
      setBaixandoZip(false);
      setProgressoZip(null);
    }
  };

  const detalhe = registros.find((r) => r.id === openId) ?? null;
  const editando = registros.find((r) => r.id === editId) ?? null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Registros de limpeza</h1>
          <p className="text-sm text-muted-foreground">
            Histórico de verificações realizadas nos turnos
          </p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button variant="outline" disabled={total === 0 || exportando} onClick={exportarPdf}>
            <FileDown className="mr-2 h-4 w-4" /> {exportando ? "Exportando..." : "Exportar PDF"}
          </Button>
          <Button variant="outline" disabled={total === 0 || baixandoZip} onClick={baixarTodosPdfs}>
            <FolderDown className="mr-2 h-4 w-4" />
            {baixandoZip
              ? progressoZip
                ? `Gerando ${progressoZip.feito}/${progressoZip.total}...`
                : "Preparando..."
              : "Baixar todos PDFs"}
          </Button>
          <Button asChild>
            <Link to="/registros/novo">
              <Plus className="mr-2 h-4 w-4" /> Novo registro
            </Link>
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        <PeriodoFilter value={periodo} onChange={setPeriodo} permitirTudo />
        <Select value={filtroTurno} onValueChange={(v) => setFiltroTurno(v as TurnoFiltro)}>
          <SelectTrigger className="w-full sm:w-40">
            <SelectValue placeholder="Turno" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos os turnos</SelectItem>
            <SelectItem value="A">Turno A</SelectItem>
            <SelectItem value="B">Turno B</SelectItem>
            <SelectItem value="C">Turno C</SelectItem>
          </SelectContent>
        </Select>
        <Select value={filtroStatus} onValueChange={(v) => setFiltroStatus(v as StatusFiltro)}>
          <SelectTrigger className="w-full sm:w-48">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos os status</SelectItem>
            <SelectItem value="conforme">Conforme</SelectItem>
            <SelectItem value="nao_conforme">Não conforme</SelectItem>
          </SelectContent>
        </Select>
        <Select value={filtroSetor} onValueChange={setFiltroSetor}>
          <SelectTrigger className="w-full sm:w-48">
            <SelectValue placeholder="Setor" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos os setores</SelectItem>
            {setores?.map((s) => (
              <SelectItem key={s.id} value={s.id}>
                {s.nome}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Últimos registros</CardTitle>
          <CardDescription>
            {total} registros · {resolvido.titulo}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <p className="text-sm text-muted-foreground">Carregando...</p>
          ) : registros.length > 0 ? (
            <>
              {/* Lista em cartões — telas pequenas */}
              <div className="space-y-3 md:hidden">
                {registros.map((r) => (
                  <div key={r.id} className="w-full rounded-lg border p-3">
                    <button onClick={() => setOpenId(r.id)} className="w-full text-left">
                      <div className="flex items-start justify-between gap-2">
                        <div className="font-medium">{r.imaCodigo}</div>
                        {r.status === "conforme" ? (
                          <Badge className="bg-success text-success-foreground">Conforme</Badge>
                        ) : (
                          <Badge variant="destructive">Não conforme</Badge>
                        )}
                      </div>
                      <div className="mt-1 text-sm text-muted-foreground">{r.setorNome}</div>
                      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <Badge variant="outline">Turno {r.turno}</Badge>
                        {isExtra(r.dataHora) && <Badge variant="secondary">Extra</Badge>}
                        <span>{new Date(r.dataHora).toLocaleString("pt-BR")}</span>
                      </div>
                      <div className="mt-1 text-xs text-muted-foreground">
                        Responsável: {r.responsavelNome ?? "—"}
                      </div>
                    </button>
                    <div className="mt-2 flex justify-end gap-1 border-t pt-2">
                      <Button size="sm" variant="ghost" onClick={() => setEditId(r.id)}>
                        <Pencil className="mr-1 h-4 w-4" /> Editar
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-destructive hover:text-destructive"
                        onClick={() => {
                          if (confirm("Excluir este registro?")) excluir.mutate(r.id);
                        }}
                      >
                        <Trash2 className="mr-1 h-4 w-4" /> Excluir
                      </Button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Tabela — telas médias e maiores */}
              <Table className="hidden md:table">
                <TableHeader>
                  <TableRow>
                    <TableHead>Data/Hora</TableHead>
                    <TableHead>Turno</TableHead>
                    <TableHead>Ímã</TableHead>
                    <TableHead>Setor</TableHead>
                    <TableHead>Responsável</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="w-32" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {registros.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell>{new Date(r.dataHora).toLocaleString("pt-BR")}</TableCell>
                      <TableCell>
                        <Badge variant="outline">Turno {r.turno}</Badge>
                        {isExtra(r.dataHora) && (
                          <Badge variant="secondary" className="ml-1">
                            Extra
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="font-medium">{r.imaCodigo}</TableCell>
                      <TableCell>{r.setorNome}</TableCell>
                      <TableCell className="text-sm">{r.responsavelNome ?? "—"}</TableCell>
                      <TableCell>
                        {r.status === "conforme" ? (
                          <Badge className="bg-success text-success-foreground">Conforme</Badge>
                        ) : (
                          <Badge variant="destructive">Não conforme</Badge>
                        )}
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1">
                          <Button size="icon" variant="ghost" onClick={() => setOpenId(r.id)}>
                            <ImageIcon className="h-4 w-4" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            title="Editar"
                            onClick={() => setEditId(r.id)}
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            onClick={() => {
                              if (confirm("Excluir este registro?")) excluir.mutate(r.id);
                            }}
                          >
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>

              <div className="mt-4 flex items-center justify-between gap-3">
                <p className="text-sm text-muted-foreground">
                  Página {page} de {totalPages}
                </p>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    <ChevronLeft className="mr-1 h-4 w-4" /> Anterior
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  >
                    Próxima <ChevronRight className="ml-1 h-4 w-4" />
                  </Button>
                </div>
              </div>
            </>
          ) : (
            <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
              Nenhum registro encontrado.
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={!!openId} onOpenChange={(o) => !o && setOpenId(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
              <DialogTitle>Detalhes do registro</DialogTitle>
              {detalhe && (
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => exportRegistroDetalhePdf(detalhe)}
                  >
                    <FileDown className="mr-2 h-4 w-4" /> Exportar PDF
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setEditId(detalhe.id);
                      setOpenId(null);
                    }}
                  >
                    <Pencil className="mr-2 h-4 w-4" /> Editar
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="text-destructive hover:text-destructive"
                    onClick={() => {
                      if (confirm("Excluir este registro?")) excluir.mutate(detalhe.id);
                    }}
                  >
                    <Trash2 className="mr-2 h-4 w-4" /> Excluir
                  </Button>
                </div>
              )}
            </div>
          </DialogHeader>
          {detalhe && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 text-sm">
                <Info
                  label="Data/Hora"
                  value={new Date(detalhe.dataHora).toLocaleString("pt-BR")}
                />
                <Info
                  label="Turno"
                  value={`Turno ${detalhe.turno}${isExtra(detalhe.dataHora) ? " (extra)" : ""}`}
                />
                <Info label="Ímã" value={detalhe.imaCodigo ?? "—"} />
                <Info label="Setor" value={detalhe.setorNome ?? "—"} />
                <Info label="Responsável" value={detalhe.responsavelNome ?? "—"} />
                <Info label="Monitor" value={detalhe.monitorNome ?? "—"} />
              </div>
              {detalhe.acaoTomada && (
                <div>
                  <div className="text-xs font-medium text-muted-foreground">Ação tomada</div>
                  <p className="text-sm">{detalhe.acaoTomada}</p>
                </div>
              )}
              {detalhe.observacoes && (
                <div>
                  <div className="text-xs font-medium text-muted-foreground">Observações</div>
                  <p className="text-sm">{detalhe.observacoes}</p>
                </div>
              )}
              <div className="grid gap-3 sm:grid-cols-3">
                {detalhe.fotoConformeId && (
                  <FotoBlock title="Conforme" id={detalhe.fotoConformeId} />
                )}
                {detalhe.fotoSujoId && <FotoBlock title="Ímã sujo" id={detalhe.fotoSujoId} />}
                {detalhe.fotoLimpoId && <FotoBlock title="Após limpeza" id={detalhe.fotoLimpoId} />}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <EditarRegistroDialog registro={editando} onClose={() => setEditId(null)} />
    </div>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-xs font-medium text-muted-foreground">{label}</div>
      <div>{value}</div>
    </div>
  );
}

function FotoBlock({ title, id }: { title: string; id: string }) {
  return (
    <div>
      <div className="mb-1 text-xs font-medium text-muted-foreground">{title}</div>
      <SignedImage path={id} className="h-32 w-full rounded border object-cover" />
    </div>
  );
}
