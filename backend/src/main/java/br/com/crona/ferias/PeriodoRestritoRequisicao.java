package br.com.crona.ferias;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.LocalDate;

/** Cadastros 3b: o que a tela manda para criar ou alterar um período restrito. departamentoId nulo = empresa toda. */
public record PeriodoRestritoRequisicao(
        @NotBlank(message = "Informe o motivo.")
        @Size(max = 200, message = "O motivo pode ter no máximo 200 caracteres.")
        String motivo,

        @NotNull(message = "Informe o primeiro dia.")
        LocalDate dataInicio,

        @NotNull(message = "Informe o último dia.")
        LocalDate dataFim,

        Long departamentoId,

        @NotNull(message = "Informe o que acontece com um pedido nessas datas.")
        PeriodoRestrito.Tipo tipo
) {
}
