import { HttpErrorResponse } from '@angular/common/http';
import { afterNextRender, Component, computed, ElementRef, inject, input, OnInit, output, signal, viewChild } from '@angular/core';

import { Icone } from '../compartilhado/icone';
import { DadosDoPeriodo, DepartamentoResumo, PeriodoRestrito, TipoDeRestricao } from '../nucleo/modelos';
import { CadastrosApi } from './cadastros-api';
import { ErrosDoPeriodo, errosDoPeriodo, validarPeriodo } from './periodos.regras';

/**
 * O painel lateral de Períodos restritos: novo (periodo = null) ou editar.
 * Mesma janela do painel de Colaboradores (role=dialog, foco preso, Esc/X/fundo fecham).
 */
@Component({
  selector: 'crona-painel-periodo',
  imports: [Icone],
  templateUrl: './painel-periodo.html',
  styleUrl: './painel-colaborador.css',
  host: { '(keydown)': 'tecla($event)' },
})
export class PainelPeriodo implements OnInit {
  private readonly api = inject(CadastrosApi);

  readonly periodo = input<PeriodoRestrito | null>(null);
  readonly departamentos = input<DepartamentoResumo[]>([]);

  readonly fechou = output<void>();
  readonly salvou = output<string>();

  private readonly janela = viewChild.required<ElementRef<HTMLElement>>('janela');

  protected readonly novo = computed(() => this.periodo() === null);

  protected readonly motivo = signal('');
  protected readonly dataInicio = signal('');
  protected readonly dataFim = signal('');
  protected readonly departamentoId = signal<number | null>(null);
  protected readonly tipo = signal<TipoDeRestricao>('ALERTA');

  protected readonly erros = signal<ErrosDoPeriodo>({});
  protected readonly erroGeral = signal<string | null>(null);
  protected readonly ocupado = signal(false);

  protected readonly tipos: { valor: TipoDeRestricao; nome: string; descricao: string }[] = [
    { valor: 'ALERTA', nome: 'Alerta', descricao: 'O pedido pode ser enviado. Quem aprova vê o aviso e decide.' },
    { valor: 'BLOQUEIO', nome: 'Bloqueio', descricao: 'O pedido não pode ser enviado. A pessoa vê o motivo e escolhe outras datas.' },
  ];

  constructor() {
    afterNextRender(() => document.getElementById('periodo-motivo')?.focus());
  }

  ngOnInit(): void {
    const p = this.periodo();
    if (p) {
      this.motivo.set(p.motivo);
      this.dataInicio.set(p.dataInicio);
      this.dataFim.set(p.dataFim);
      this.departamentoId.set(p.departamento?.id ?? null);
      this.tipo.set(p.tipo);
    }
  }

  protected salvar(): void {
    const dados: DadosDoPeriodo = {
      motivo: this.motivo().trim(),
      dataInicio: this.dataInicio(),
      dataFim: this.dataFim(),
      departamentoId: this.departamentoId(),
      tipo: this.tipo(),
    };
    const erros = validarPeriodo(dados);
    this.erros.set(erros);
    this.erroGeral.set(null);
    if (Object.keys(erros).length > 0) {
      setTimeout(() => this.janela().nativeElement.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    const p = this.periodo();
    const chamada = p ? this.api.alterarPeriodo(p.id, dados) : this.api.criarPeriodo(dados);
    this.ocupado.set(true);
    chamada.subscribe({
      next: (salvo) => {
        this.ocupado.set(false);
        this.salvou.emit(p ? `Período “${salvo.motivo}” salvo.` : `Período “${salvo.motivo}” criado.`);
      },
      error: (resposta: HttpErrorResponse) => {
        this.ocupado.set(false);
        const { campos, geral } = errosDoPeriodo(resposta);
        this.erros.set(campos);
        this.erroGeral.set(geral);
      },
    });
  }

  protected mudou(campo: keyof ErrosDoPeriodo, alterar: () => void): void {
    alterar();
    if (this.erros()[campo]) {
      this.erros.update(({ [campo]: _, ...resto }) => resto);
    }
  }

  protected valor(evento: Event): string {
    return (evento.target as HTMLInputElement | HTMLSelectElement).value;
  }

  protected numeroOuNulo(valor: string): number | null {
    return valor === '' ? null : Number(valor);
  }

  /** Esc fecha; Tab e Shift+Tab ficam dentro da janela. */
  protected tecla(evento: KeyboardEvent): void {
    if (evento.key === 'Escape') {
      evento.preventDefault();
      this.fechou.emit();
      return;
    }
    if (evento.key !== 'Tab') {
      return;
    }
    const focaveis = Array.from(
      this.janela().nativeElement.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), select:not([disabled])',
      ),
    );
    const primeiro = focaveis[0];
    const ultimo = focaveis[focaveis.length - 1];
    if (evento.shiftKey && document.activeElement === primeiro) {
      evento.preventDefault();
      ultimo.focus();
    } else if (!evento.shiftKey && document.activeElement === ultimo) {
      evento.preventDefault();
      primeiro.focus();
    }
  }
}
