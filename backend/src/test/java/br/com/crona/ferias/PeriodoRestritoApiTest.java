package br.com.crona.ferias;

import br.com.crona.compartilhado.RelogioConfig;
import com.jayway.jsonpath.JsonPath;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

import java.time.LocalDate;

import static org.hamcrest.Matchers.hasSize;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Cadastros 3b: períodos restritos (EMP-05), de ponta a ponta, com o efeito na simulação. */
class PeriodoRestritoApiTest extends ComBiaTestBase {

    private Long rafael;
    private Long engenharia;
    private Long rh;

    @BeforeEach
    void ids() {
        rafael = idDoColaborador("rafael.costa@demo.crona");
        engenharia = jdbc.queryForObject("SELECT id FROM departamento WHERE nome = 'Engenharia' AND empresa_id = ?",
                Long.class, empresaDemo);
        rh = jdbc.queryForObject("SELECT id FROM departamento WHERE nome = 'RH' AND empresa_id = ?",
                Long.class, empresaDemo);
    }

    private String corpo(String motivo, LocalDate inicio, LocalDate fim, Long departamento, String tipo) {
        return """
                {"motivo": "%s", "dataInicio": "%s", "dataFim": "%s", "departamentoId": %s, "tipo": "%s"}
                """.formatted(motivo, inicio, fim, departamento, tipo);
    }

    private ResultActions criar(String corpo) throws Exception {
        return mockMvc.perform(post("/periodos-restritos").with(como(rafael, "ADMIN"))
                .contentType(MediaType.APPLICATION_JSON).content(corpo));
    }

    private Long criarId(String motivo, LocalDate inicio, LocalDate fim, Long departamento, String tipo) throws Exception {
        var json = criar(corpo(motivo, inicio, fim, departamento, tipo))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        return ((Number) JsonPath.read(json, "$.id")).longValue();
    }

    private ResultActions simularBia() throws Exception {
        return mockMvc.perform(post("/minhas-ferias/simulacao").with(como(biaId, "COLABORADOR"))
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"inicio": "%s", "diasGozo": 10}
                        """.formatted(segunda)));
    }

    @Test
    @DisplayName("POST cria (201, com Location e o departamento), e o GET lista em ordem de início")
    void criarEListar() throws Exception {
        criar(corpo("  Fechamento do ano ", segunda.plusDays(30), segunda.plusDays(33), engenharia, "BLOQUEIO"))
                .andExpect(status().isCreated())
                .andExpect(header().exists("Location"))
                .andExpect(jsonPath("$.motivo").value("Fechamento do ano"))
                .andExpect(jsonPath("$.departamento.nome").value("Engenharia"))
                .andExpect(jsonPath("$.tipo").value("BLOQUEIO"));
        criarId("Alta temporada", segunda, segunda, null, "ALERTA");

        var json = mockMvc.perform(get("/periodos-restritos").with(como(rafael, "ADMIN")))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        java.util.List<String> inicios = JsonPath.read(json, "$[*].dataInicio");
        org.assertj.core.api.Assertions.assertThat(inicios).isSorted();
        mockMvc.perform(get("/periodos-restritos").with(como(rafael, "ADMIN")))
                .andExpect(jsonPath("$[?(@.motivo == 'Alta temporada')]", hasSize(1)));
    }

    @Test
    @DisplayName("PUT altera (e pode voltar a valer para a empresa toda); DELETE exclui (204) e some")
    void alterarEExcluir() throws Exception {
        Long id = criarId("Inventário", segunda, segunda.plusDays(2), engenharia, "ALERTA");

        mockMvc.perform(put("/periodos-restritos/" + id).with(como(rafael, "ADMIN"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(corpo("Inventário geral", segunda, segunda.plusDays(4), null, "BLOQUEIO")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.motivo").value("Inventário geral"))
                .andExpect(jsonPath("$.departamento").doesNotExist())
                .andExpect(jsonPath("$.dataFim").value(segunda.plusDays(4).toString()));

        mockMvc.perform(delete("/periodos-restritos/" + id).with(como(rafael, "ADMIN")))
                .andExpect(status().isNoContent());
        mockMvc.perform(get("/periodos-restritos").with(como(rafael, "ADMIN")))
                .andExpect(jsonPath("$[?(@.id == " + id + ")]", hasSize(0)));
    }

    @Test
    @DisplayName("um período que já passou pode ser salvo (serve de registro)")
    void passado() throws Exception {
        LocalDate ontem = LocalDate.now(RelogioConfig.FUSO).minusDays(1);
        criarId("Registro", ontem.minusDays(3), ontem, null, "ALERTA");
    }

    @Nested
    @DisplayName("o que é recusado")
    class Recusado {

        @Test
        @DisplayName("sem motivo, datas e tipo: 400 com o erro em cada campo")
        void campos() throws Exception {
            criar("{}")
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.erros.motivo").value("Informe o motivo."))
                    .andExpect(jsonPath("$.erros.dataInicio").value("Informe o primeiro dia."))
                    .andExpect(jsonPath("$.erros.dataFim").value("Informe o último dia."))
                    .andExpect(jsonPath("$.erros.tipo").exists());
        }

        @Test
        @DisplayName("motivo só com espaços ou com 201 letras: 400; 200 letras pode")
        void motivo() throws Exception {
            criar(corpo("   ", segunda, segunda, null, "ALERTA")).andExpect(status().isBadRequest());
            criar(corpo("a".repeat(201), segunda, segunda, null, "ALERTA")).andExpect(status().isBadRequest());
            criar(corpo("a".repeat(200), segunda, segunda, null, "ALERTA")).andExpect(status().isCreated());
        }

        @Test
        @DisplayName("fim antes do início: 422, e na alteração também, sem mudar nada")
        void fimAntesDoInicio() throws Exception {
            criar(corpo("Errado", segunda, segunda.minusDays(1), null, "ALERTA"))
                    .andExpect(status().isUnprocessableContent());

            Long id = criarId("Certo", segunda, segunda.plusDays(2), null, "ALERTA");
            mockMvc.perform(put("/periodos-restritos/" + id).with(como(rafael, "ADMIN"))
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(corpo("Mudou", segunda, segunda.minusDays(1), null, "BLOQUEIO")))
                    .andExpect(status().isUnprocessableContent());
            mockMvc.perform(get("/periodos-restritos").with(como(rafael, "ADMIN")))
                    .andExpect(jsonPath("$[?(@.id == " + id + ")].motivo").value("Certo"));
        }

        @Test
        @DisplayName("departamento que não existe: 422; período que não existe: 404")
        void inexistentes() throws Exception {
            criar(corpo("X", segunda, segunda, 999999L, "ALERTA")).andExpect(status().isUnprocessableContent());
            mockMvc.perform(delete("/periodos-restritos/999999").with(como(rafael, "ADMIN")))
                    .andExpect(status().isNotFound());
            mockMvc.perform(put("/periodos-restritos/999999").with(como(rafael, "ADMIN"))
                            .contentType(MediaType.APPLICATION_JSON).content(corpo("X", segunda, segunda, null, "ALERTA")))
                    .andExpect(status().isNotFound());
        }

        @Test
        @DisplayName("período de OUTRA empresa: 404 ao alterar ou excluir, e não aparece na lista")
        void outraEmpresa() throws Exception {
            Long outra = jdbc.queryForObject(
                    "INSERT INTO empresa (razao_social, cnpj) VALUES ('Outra Ltda', '99888777000166') RETURNING id", Long.class);
            Long alheio = jdbc.queryForObject("""
                    INSERT INTO periodo_restrito (empresa_id, tipo, data_inicio, data_fim, motivo)
                    VALUES (?, 'BLOQUEIO', ?, ?, 'Segredo da outra') RETURNING id
                    """, Long.class, outra, segunda, segunda);

            mockMvc.perform(get("/periodos-restritos").with(como(rafael, "ADMIN")))
                    .andExpect(jsonPath("$[?(@.id == " + alheio + ")]", hasSize(0)));
            mockMvc.perform(delete("/periodos-restritos/" + alheio).with(como(rafael, "ADMIN")))
                    .andExpect(status().isNotFound());
        }

        @Test
        @DisplayName("só o RH: colaborador e gestor levam 403 em todas as operações")
        void soORh() throws Exception {
            Long id = criarId("Fechamento", segunda, segunda, null, "ALERTA");
            for (var pessoa : new Object[][] {{biaId, "COLABORADOR"}, {robertoId, "GESTOR"}}) {
                var quem = como((Long) pessoa[0], (String) pessoa[1]);
                mockMvc.perform(get("/periodos-restritos").with(quem)).andExpect(status().isForbidden());
                mockMvc.perform(post("/periodos-restritos").with(quem).contentType(MediaType.APPLICATION_JSON)
                        .content(corpo("X", segunda, segunda, null, "ALERTA"))).andExpect(status().isForbidden());
                mockMvc.perform(put("/periodos-restritos/" + id).with(quem).contentType(MediaType.APPLICATION_JSON)
                        .content(corpo("X", segunda, segunda, null, "ALERTA"))).andExpect(status().isForbidden());
                mockMvc.perform(delete("/periodos-restritos/" + id).with(quem)).andExpect(status().isForbidden());
            }
        }
    }

    /* A Bia é da Engenharia e simula 10 dias a partir de "segunda". */
    @Nested
    @DisplayName("o efeito no pedido de férias (EMP-05)")
    class Efeito {

        @Test
        @DisplayName("BLOQUEIO do departamento dela: impedimento com o motivo; excluir libera")
        void bloqueio() throws Exception {
            Long id = criarId("Fechamento do ano", segunda.plusDays(2), segunda.plusDays(3), engenharia, "BLOQUEIO");
            simularBia()
                    .andExpect(jsonPath("$.verificacoes[?(@.regra == 'EMP-05')].resultado").value("IMPEDIMENTO"))
                    .andExpect(jsonPath("$.podeEnviar").value(false));

            mockMvc.perform(delete("/periodos-restritos/" + id).with(como(rafael, "ADMIN")))
                    .andExpect(status().isNoContent());
            simularBia().andExpect(jsonPath("$.podeEnviar").value(true));
        }

        @Test
        @DisplayName("ALERTA para a empresa toda: ponto de atenção, mas pode enviar")
        void alerta() throws Exception {
            criarId("Alta temporada", segunda, segunda, null, "ALERTA");

            simularBia()
                    .andExpect(jsonPath("$.verificacoes[?(@.regra == 'EMP-05')].resultado").value("ATENCAO"))
                    .andExpect(jsonPath("$.podeEnviar").value(true));
        }

        @Test
        @DisplayName("BLOQUEIO de OUTRO departamento não afeta a Bia")
        void outroDepartamento() throws Exception {
            criarId("Fechamento da folha", segunda, segunda.plusDays(5), rh, "BLOQUEIO");

            simularBia().andExpect(jsonPath("$.podeEnviar").value(true));
        }
    }
}
