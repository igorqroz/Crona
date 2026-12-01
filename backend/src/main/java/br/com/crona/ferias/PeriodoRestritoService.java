package br.com.crona.ferias;

import br.com.crona.compartilhado.erro.RecursoNaoEncontradoException;
import br.com.crona.compartilhado.erro.RegraVioladaException;
import br.com.crona.departamento.Departamento;
import br.com.crona.departamento.DepartamentoRepository;
import br.com.crona.empresa.EmpresaAtual;
import br.com.crona.empresa.EmpresaRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

/**
 * Cadastros 3b (EMP-05): os períodos restritos da empresa de quem está logado.
 * Os pedidos já são conferidos contra eles pelo SimulacaoService; aqui é só o cadastro.
 * Um período no passado pode ser salvo (serve de registro).
 */
@Service
public class PeriodoRestritoService {

    private final PeriodoRestritoRepository periodoRepository;
    private final DepartamentoRepository departamentoRepository;
    private final EmpresaRepository empresaRepository;
    private final EmpresaAtual empresaAtual;

    public PeriodoRestritoService(PeriodoRestritoRepository periodoRepository,
                                  DepartamentoRepository departamentoRepository,
                                  EmpresaRepository empresaRepository,
                                  EmpresaAtual empresaAtual) {
        this.periodoRepository = periodoRepository;
        this.departamentoRepository = departamentoRepository;
        this.empresaRepository = empresaRepository;
        this.empresaAtual = empresaAtual;
    }

    @Transactional(readOnly = true)
    public List<PeriodoRestritoResposta> listar() {
        return periodoRepository.findByEmpresaIdOrderByDataInicioAsc(empresaAtual.id()).stream()
                .map(PeriodoRestritoResposta::de)
                .toList();
    }

    @Transactional
    public PeriodoRestritoResposta criar(PeriodoRestritoRequisicao dados) {
        var periodo = new PeriodoRestrito(empresaRepository.getReferenceById(empresaAtual.id()), dados.motivo(),
                dados.dataInicio(), dados.dataFim(), departamentoDaEmpresa(dados.departamentoId()), dados.tipo());
        return PeriodoRestritoResposta.de(periodoRepository.save(periodo));
    }

    @Transactional
    public PeriodoRestritoResposta alterar(Long id, PeriodoRestritoRequisicao dados) {
        var periodo = buscarDaEmpresa(id);
        periodo.alterar(dados.motivo(), dados.dataInicio(), dados.dataFim(),
                departamentoDaEmpresa(dados.departamentoId()), dados.tipo());
        return PeriodoRestritoResposta.de(periodo);
    }

    @Transactional
    public void excluir(Long id) {
        periodoRepository.delete(buscarDaEmpresa(id));
    }

    private PeriodoRestrito buscarDaEmpresa(Long id) {
        return periodoRepository.findByIdAndEmpresaId(id, empresaAtual.id())
                .orElseThrow(() -> new RecursoNaoEncontradoException("Período " + id + " não encontrado."));
    }

    private Departamento departamentoDaEmpresa(Long departamentoId) {
        if (departamentoId == null) {
            return null;
        }
        return departamentoRepository.findByIdAndEmpresaId(departamentoId, empresaAtual.id())
                .orElseThrow(() -> new RegraVioladaException("Departamento " + departamentoId + " não encontrado."));
    }
}
