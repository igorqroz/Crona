package br.com.crona.ferias;

import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.support.ServletUriComponentsBuilder;

import java.util.List;

/**
 * Cadastros 3b: períodos restritos (EMP-05), só o RH.
 *
 * GET    /periodos-restritos        todos (a tela separa próximos e passados)
 * POST   /periodos-restritos        cria (201)
 * PUT    /periodos-restritos/{id}   altera
 * DELETE /periodos-restritos/{id}   exclui (204)
 */
@RestController
@RequestMapping("/periodos-restritos")
public class PeriodoRestritoController {

    private final PeriodoRestritoService service;

    public PeriodoRestritoController(PeriodoRestritoService service) {
        this.service = service;
    }

    @PreAuthorize("hasAuthority('REGRAS_GERENCIAR')")
    @GetMapping
    public List<PeriodoRestritoResposta> listar() {
        return service.listar();
    }

    @PreAuthorize("hasAuthority('REGRAS_GERENCIAR')")
    @PostMapping
    public ResponseEntity<PeriodoRestritoResposta> criar(@Valid @RequestBody PeriodoRestritoRequisicao dados) {
        var criado = service.criar(dados);
        var localizacao = ServletUriComponentsBuilder.fromCurrentRequest()
                .path("/{id}").buildAndExpand(criado.id()).toUri();
        return ResponseEntity.created(localizacao).body(criado);
    }

    @PreAuthorize("hasAuthority('REGRAS_GERENCIAR')")
    @PutMapping("/{id}")
    public PeriodoRestritoResposta alterar(@PathVariable Long id, @Valid @RequestBody PeriodoRestritoRequisicao dados) {
        return service.alterar(id, dados);
    }

    @PreAuthorize("hasAuthority('REGRAS_GERENCIAR')")
    @DeleteMapping("/{id}")
    public ResponseEntity<Void> excluir(@PathVariable Long id) {
        service.excluir(id);
        return ResponseEntity.noContent().build();
    }
}
