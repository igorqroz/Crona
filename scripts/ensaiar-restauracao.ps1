<#
.SYNOPSIS
    Ensaia a restauração de um backup do Crona num PostgreSQL temporário.

.DESCRIPTION
    Um backup que nunca foi restaurado é só uma esperança. Este script:
      1. cria um PostgreSQL TEMPORÁRIO, em outra porta e em uma pasta temporária;
      2. restaura o backup nele;
      3. mostra o que voltou (tabelas, linhas e versão do Flyway);
      4. apaga o PostgreSQL temporário.

    Nada é gravado no seu banco `crona`, e não é preciso a senha do superusuário "postgres".

    Sem -Arquivo, ele faz na hora um backup do banco local e COMPARA o restaurado com o
    original: linhas e conteúdo de cada tabela, sequências, restrições e índices.

.EXAMPLE
    .\scripts\ensaiar-restauracao.ps1
    Ensaio completo com o banco local.

.EXAMPLE
    .\scripts\ensaiar-restauracao.ps1 -Arquivo "$HOME\Crona-backups\crona-remoto-neondb-20261205-100000.dump"
    Confere se um backup já feito (da produção, por exemplo) restaura.
#>
param(
    [string]$Arquivo,
    [int]$PortaTemporaria = 5499,
    [int]$PortaLocal = 5432,
    [string]$PastaDoPostgres = 'C:\Program Files\PostgreSQL\18\bin'
)

$ErrorActionPreference = 'Stop'

function Get-Ferramenta([string]$nome) {
    $caminho = Join-Path $PastaDoPostgres "$nome.exe"
    if (-not (Test-Path $caminho)) {
        throw "Não encontrei o $nome em '$PastaDoPostgres'. Informe a pasta com -PastaDoPostgres."
    }
    return $caminho
}

$initdb = Get-Ferramenta 'initdb'
$pgCtl = Get-Ferramenta 'pg_ctl'
$createdb = Get-Ferramenta 'createdb'
$pgDump = Get-Ferramenta 'pg_dump'
$pgRestore = Get-Ferramenta 'pg_restore'
$psql = Get-Ferramenta 'psql'

if ($Arquivo -and -not (Test-Path $Arquivo)) { throw "Arquivo não encontrado: $Arquivo" }
if (Get-NetTCPConnection -LocalPort $PortaTemporaria -State Listen -ErrorAction SilentlyContinue) {
    throw "A porta $PortaTemporaria está em uso. Escolha outra com -PortaTemporaria."
}

# Roda uma consulta e devolve as linhas. As consultas não usam aspas duplas de propósito:
# o PowerShell 5.1 não as repassa direito para programas externos.
function Invoke-Consulta([int]$porta, [string]$usuario, [string]$senha, [string]$sql) {
    $env:PGPASSWORD = $senha
    $linhas = & $psql -X -h 127.0.0.1 -p $porta -U $usuario -d crona -At -v ON_ERROR_STOP=1 -c $sql
    if ($LASTEXITCODE -ne 0) { throw "A consulta falhou na porta ${porta}: $sql" }
    return $linhas
}

# A "impressão digital" do banco: uma linha por tabela, sequência, restrição e índice.
function Get-Retrato([int]$porta, [string]$usuario, [string]$senha) {
    $tabelas = Invoke-Consulta $porta $usuario $senha "select tablename from pg_tables where schemaname = 'public'"
    foreach ($tabela in $tabelas) {
        $resumo = Invoke-Consulta $porta $usuario $senha ("select count(*) || ' linhas, conteudo ' || " +
            "md5(coalesce(string_agg(t::text, chr(10) order by convert_to(t::text, 'UTF8')), '')) from public.$tabela t")
        "tabela $tabela : $resumo"
    }
    Invoke-Consulta $porta $usuario $senha ("select 'sequencia ' || sequencename || ' : ' || coalesce(last_value::text, 'sem uso') " +
        "from pg_sequences where schemaname = 'public'")
    Invoke-Consulta $porta $usuario $senha ("select 'restricao ' || conrelid::regclass || ' ' || conname " +
        "from pg_constraint where connamespace = 'public'::regnamespace")
    Invoke-Consulta $porta $usuario $senha "select 'indice ' || tablename || ' ' || indexname from pg_indexes where schemaname = 'public'"
}

$pastaTemporaria = Join-Path ([IO.Path]::GetTempPath()) ('crona-ensaio-' + [guid]::NewGuid().ToString('N'))
$dados = Join-Path $pastaTemporaria 'dados'
$registro = Join-Path $pastaTemporaria 'postgres.log'

$ambienteAntes = @{}
foreach ($nome in 'PGPASSWORD', 'PGCLIENTENCODING', 'PGTZ', 'PGDATESTYLE', 'PGSSLMODE') {
    $ambienteAntes[$nome] = [Environment]::GetEnvironmentVariable($nome)
}
$ligado = $false
$comparar = -not $Arquivo
$senhaLocal = if ($env:PGPASSWORD) { $env:PGPASSWORD } else { 'crona_dev' }

try {
    # Mesmo fuso e mesmo formato de data nos dois lados, senão a comparação acusa diferença falsa.
    $env:PGCLIENTENCODING = 'UTF8'
    $env:PGTZ = 'UTC'
    $env:PGDATESTYLE = 'ISO'
    $env:PGSSLMODE = $null

    New-Item -ItemType Directory -Force $pastaTemporaria | Out-Null

    if ($comparar) {
        Write-Host "1/4 Fazendo um backup do banco local..."
        $Arquivo = Join-Path $pastaTemporaria 'ensaio.dump'
        $env:PGPASSWORD = $senhaLocal
        & $pgDump -h 127.0.0.1 -p $PortaLocal -U crona -d crona -Fc -f $Arquivo
        if ($LASTEXITCODE -ne 0) { throw 'O pg_dump falhou.' }
    }
    else {
        Write-Host "1/4 Usando o backup: $Arquivo"
    }

    Write-Host "2/4 Criando um PostgreSQL temporário na porta $PortaTemporaria..."
    # Senha sorteada, que só existe durante o ensaio.
    $senhaTemporaria = [guid]::NewGuid().ToString('N')
    $arquivoDaSenha = Join-Path $pastaTemporaria 'senha.txt'
    Set-Content -Path $arquivoDaSenha -Value $senhaTemporaria -Encoding ascii
    & $initdb -D $dados -U postgres -A scram-sha-256 "--pwfile=$arquivoDaSenha" -E UTF8 --locale=C | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'O initdb falhou.' }
    Add-Content -Path (Join-Path $dados 'postgresql.auto.conf') -Encoding ascii -Value @(
        "port = $PortaTemporaria",
        "listen_addresses = '127.0.0.1'")
    & $pgCtl -D $dados -l $registro -w start
    if ($LASTEXITCODE -ne 0) { throw "O PostgreSQL temporário não subiu. Veja: $registro" }
    $ligado = $true

    Write-Host "3/4 Restaurando..."
    $env:PGPASSWORD = $senhaTemporaria
    & $createdb -h 127.0.0.1 -p $PortaTemporaria -U postgres crona
    if ($LASTEXITCODE -ne 0) { throw 'Não foi possível criar o banco temporário.' }
    # --no-owner e --no-privileges: o dono original (ex.: o usuário do Neon) não existe aqui.
    & $pgRestore -h 127.0.0.1 -p $PortaTemporaria -U postgres -d crona --no-owner --no-privileges --exit-on-error $Arquivo
    if ($LASTEXITCODE -ne 0) { throw 'A restauração falhou: este backup NÃO serve como está.' }

    Write-Host "4/4 Conferindo o que voltou..."
    $restaurado = @(Get-Retrato $PortaTemporaria 'postgres' $senhaTemporaria | Sort-Object)
    Write-Host ""
    $restaurado | Where-Object { $_ -like 'tabela *' } | ForEach-Object { Write-Host ('  ' + ($_ -replace ', conteudo .*$', '')) }
    $versao = Invoke-Consulta $PortaTemporaria 'postgres' $senhaTemporaria ("select version from flyway_schema_history " +
        "where success and version is not null order by installed_rank desc limit 1")
    Write-Host "  versão do banco (Flyway): $versao"
    Write-Host ""

    if ($comparar) {
        $original = @(Get-Retrato $PortaLocal 'crona' $senhaLocal | Sort-Object)
        $diferencas = @(Compare-Object -ReferenceObject $original -DifferenceObject $restaurado)
        if ($diferencas.Count -gt 0) {
            $diferencas | Format-Table -AutoSize -Wrap | Out-String | Write-Host
            throw ("O restaurado é DIFERENTE do original ('<=' só no original, '=>' só no restaurado). " +
                "Se alguém usou o banco durante o ensaio, rode de novo.")
        }
        Write-Host "OK: o banco restaurado é igual ao original ($($original.Count) itens comparados)."
    }
    else {
        Write-Host "OK: o backup restaurou sem erros. Confira se as quantidades acima fazem sentido."
    }
}
finally {
    if ($ligado) { & $pgCtl -D $dados -m fast -w stop | Out-Null }
    if (Test-Path $pastaTemporaria) { Remove-Item $pastaTemporaria -Recurse -Force -Confirm:$false }
    foreach ($nome in $ambienteAntes.Keys) { [Environment]::SetEnvironmentVariable($nome, $ambienteAntes[$nome]) }
}
