import { HttpErrorResponse } from '@angular/common/http';
import { afterNextRender, Component, computed, inject, Injector, signal } from '@angular/core';
import { forkJoin } from 'rxjs';

import { Icone } from '../compartilhado/icone';
import { DepartamentoResumo, PeriodoRestrito, Problema } from '../nucleo/modelos';
import { CadastrosApi } from './cadastros-api';
import { PainelPeriodo } from './painel-periodo';
import { datasDoPeriodo, duracao, separar } from './periodos.regras';

type Aba = 'proximos' | 'passados';

/**
 * Cadastros > Períodos restritos (EMP-05, só o RH): a lista separada em próximos e passados,
 * com o painel lateral para criar e editar e a exclusão confirmada na própria linha.
 */
@Component({
  selector: 'crona-periodos',
  imports: [Icone, PainelPeriodo],
  templateUrl: './periodos.html',
  styleUrl: './periodos.css',
})
export class Periodos {
  private readonly api = inject(CadastrosApi);
  private readonly injector = inject(Injector);

  protected readonly estado = signal<'carregando' | 'pronto' | 'erro'>('carregando');
  protected readonly periodos = signal<PeriodoRestrito[]>([]);
  protected readonly departamentos = signal<DepartamentoResumo[]>([]);
  protected readonly aba = signal<Aba>('proximos');

  private readonly hoje = new Date().toLocaleDateString('sv-SE'); // "2026-11-30" no fuso do navegador
  protected readonly separados = computed(() => separar(this.periodos(), this.hoje));
  protected readonly visiveis = computed(() => this.separados()[this.aba()]);

  /** null = fechado; 'novo' = criar; um período = editar. */
  protected readonly painel = signal<'novo' | PeriodoRestrito | null>(null);
  private abriuPainel: HTMLElement | null = null;

  protected readonly excluindo = signal<number | null>(null);
  protected readonly erroAoExcluir = signal<string | null>(null);
  protected readonly ocupado = signal(false);
  protected readonly feito = signal<string | null>(null);

  protected readonly datasDoPeriodo = datasDoPeriodo;
  protected readonly duracao = duracao;

  constructor() {
    this.carregar();
  }

  protected carregar(recarga = false): void {
    if (!recarga) {
      this.estado.set('carregando');
    }
    forkJoin({ periodos: this.api.periodosRestritos(), departamentos: this.api.departamentos() }).subscribe({
      next: ({ periodos, departamentos }) => {
        this.periodos.set(periodos);
        this.departamentos.set(departamentos);
        this.estado.set('pronto');
      },
      error: () => this.estado.set('erro'),
    });
  }

  // ------------------------------------------------------------------ painel

  protected abrirNovo(evento: Event): void {
    this.abrirPainel('novo', evento);
  }

  protected abrirEdicao(periodo: PeriodoRestrito, evento: Event): void {
    this.abrirPainel(periodo, evento);
  }

  private abrirPainel(qual: 'novo' | PeriodoRestrito, evento: Event): void {
    this.abriuPainel = evento.currentTarget as HTMLElement;
    this.feito.set(null);
    this.excluindo.set(null);
    this.painel.set(qual);
  }

  protected fecharPainel(): void {
    this.painel.set(null);
    const voltar = this.abriuPainel;
    setTimeout(() => voltar?.focus());
  }

  protected salvou(mensagem: string): void {
    this.painel.set(null);
    this.feito.set(mensagem);
    this.carregar(true);
    this.focarDepois('feito');
  }

  // ------------------------------------------------------------------ excluir

  protected pedirExclusao(periodo: PeriodoRestrito): void {
    this.feito.set(null);
    this.erroAoExcluir.set(null);
    this.excluindo.set(periodo.id);
    this.focarDepois(`voltar-excluir-${periodo.id}`);
  }

  protected cancelarExclusao(periodo: PeriodoRestrito): void {
    this.excluindo.set(null);
    this.focarDepois(`excluir-${periodo.id}`);
  }

  protected excluir(periodo: PeriodoRestrito): void {
    this.ocupado.set(true);
    this.erroAoExcluir.set(null);
    this.api.excluirPeriodo(periodo.id).subscribe({
      next: () => {
        this.ocupado.set(false);
        this.excluindo.set(null);
        this.feito.set(`Período “${periodo.motivo}” excluído.`);
        this.carregar(true);
        this.focarDepois('feito');
      },
      error: (resposta: HttpErrorResponse) => {
        this.ocupado.set(false);
        this.erroAoExcluir.set((resposta.error as Problema | null)?.detail ?? 'Não foi possível excluir o período.');
      },
    });
  }

  private focarDepois(id: string): void {
    afterNextRender(() => document.getElementById(id)?.focus(), { injector: this.injector });
  }
}
