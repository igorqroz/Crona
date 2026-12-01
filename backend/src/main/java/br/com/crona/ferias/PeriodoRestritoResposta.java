package br.com.crona.ferias;

import br.com.crona.compartilhado.ReferenciaResposta;

import java.time.LocalDate;

/** Um período restrito na API. departamento nulo = vale para a empresa toda. */
public record PeriodoRestritoResposta(Long id, String motivo, LocalDate dataInicio, LocalDate dataFim,
                                      ReferenciaResposta departamento, PeriodoRestrito.Tipo tipo) {

    static PeriodoRestritoResposta de(PeriodoRestrito p) {
        var departamento = p.getDepartamento() == null ? null
                : new ReferenciaResposta(p.getDepartamento().getId(), p.getDepartamento().getNome());
        return new PeriodoRestritoResposta(p.getId(), p.getMotivo(), p.getDataInicio(), p.getDataFim(),
                departamento, p.getTipo());
    }
}
